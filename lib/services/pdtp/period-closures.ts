/**
 * lib/services/pdtp/period-closures.ts
 *
 * Cierre mensual del Programa de Trabajo Preventivo por faena (Fase 4, G4).
 *
 * ## Qué es un cierre
 *
 * Un cierre congela **una foto** (`snapshotJson`) de cómo se veía el mes de
 * una faena en el momento en que alguien lo dio por terminado: el documento
 * RE-36 completo, los indicadores de cumplimiento, el índice integral, el
 * reporte de gestión acumulado hasta ese mes, los desvíos declarados y el
 * avance por objetivo. Esa foto es el producto, no una caché: el export del
 * cierre (`app/api/prevencion/pdtp/cierres/[closureId]/export/route.ts`)
 * renderiza **desde el JSON**, sin volver a consultar la base. Meses después,
 * con el programa ya modificado, la descarga sigue produciendo exactamente el
 * Excel que se firmó.
 *
 * ## Qué bloquea
 *
 * Mientras el mes está `closed`, ninguna escritura manual sobre celdas de ese
 * mes/faena pasa: `assertPdtpPeriodOpen` se invoca **dentro de la transacción**
 * de cada escritura (`markPdtpExecution`, `approvePdtpExecution`,
 * `rejectPdtpExecution`, `recordPdtpDeviation`, `withdrawPdtpDeviation`,
 * `setPdtpActivityOverride`), no antes y por fuera — mismo criterio que la
 * exclusión mutua celda-desvío: una comprobación fuera de la transacción es
 * una lectura obsoleta en cuanto otra transacción cierra el mes.
 *
 * Un desvío `reprogrammed` toca **dos** celdas (origen y destino), así que se
 * comprueban los dos meses: si el destino está cerrado, mover planificado
 * hacia allá alteraría un mes ya congelado.
 *
 * ## Qué NO bloquea, y por qué existe `driftedSinceClose`
 *
 * La acreditación por integración (`accreditPdtpFromEvent`) **no** se bloquea.
 * Un hecho operacional que ocurre en otro módulo —una inspección, una entrega
 * de EPP, un cierre de indicadores— no puede fallar porque alguien cerró un
 * mes en Prevención: el evento es real y perderlo sería peor que aceptarlo
 * tarde. La consecuencia es que la base viva puede separarse de la foto, y eso
 * se dice en voz alta en vez de esconderse: `getPdtpPeriodClosure` recalcula
 * el snapshot y compara digests (`driftedSinceClose`). Se muestra sólo en el
 * detalle del cierre, donde hay espacio para explicarlo.
 *
 * ## Qué no toca
 *
 * Los cierres **no** entran en la huella firmada del programa
 * (`content-digest.ts`): son operación posterior a la firma, igual que los
 * overrides de meta y los desvíos.
 */

import { createHash } from "node:crypto"
import { and, desc, eq, sql } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpActivities,
  pdtpExecutionDeviations,
  pdtpExecutions,
  pdtpPeriodClosures,
  pdtpPrograms,
  preventionExperts,
  users,
  worksites,
  type PdtpPeriodClosure,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { getActiveExpert } from "@/lib/services/prevention-experts"
import { closePdtpPeriodSchema, reopenPdtpPeriodSchema } from "@/lib/validation/prevention"
import { MONTH_NAMES } from "@/lib/utils"
import {
  addPdtpChangeLogEntry,
  assertWorksiteAccess,
  isActivePdtpWorksite,
  type WorksiteScope,
} from "./helpers"
import { assertPdtpWorksiteCanOperateProgram } from "./worksites"
import { recordPdtpClosureCphsDelivery } from "./period-closure-distribution"
import { assertPdtpProgramAcceptsPeriod } from "./version-window"
import { buildPdtpRe36Document, type PdtpRe36Document, type PdtpRe36DeviationRow } from "./re36-document"
import { getPdtpComplianceWithIntegral, cutPdtpComplianceIndicatorsToMonth, pdtpCountedExecuted, type PdtpComplianceIndicators, type PdtpIntegralCompliance } from "./compliance"
import { getPdtpManagementReport, type PdtpManagementReport } from "./management-report"
import { currentPdtpPeriod, pdtpActivationPeriod } from "./period"
import { pdtpMonthLabel as monthLabel } from "./period-guard"
import { enqueueGeneratedDocumentTx } from "@/lib/services/generated-documents/enqueue"
import { countPendingPdtpScheduledOutcomesForMonth } from "./scheduled-outcome-review"

/* ── Corte reproducible ──────────────────────────────────────────────────── */

const CHILE_OFFSET_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Santiago",
  timeZoneName: "longOffset",
})

/** Desfase de Chile respecto de UTC, en milisegundos, en un instante dado. */
function chileOffsetMs(at: Date): number {
  const label = CHILE_OFFSET_FORMAT.formatToParts(at).find((part) => part.type === "timeZoneName")?.value ?? ""
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(label)
  // Chile no ha estado nunca fuera de UTC-3/UTC-4; el respaldo sólo evita un
  // NaN si el runtime no soporta `longOffset`.
  if (!match) return -4 * 60 * 60 * 1000
  const sign = match[1] === "-" ? -1 : 1
  return sign * ((Number(match[2]) * 60 + Number(match[3])) * 60 * 1000)
}

/**
 * Último instante del mes, en hora de Chile, como ISO.
 *
 * El corte del cierre **tiene que ser determinista**: `driftedSinceClose`
 * recalcula el snapshot y compara digests, así que si el `asOf` fuera "ahora"
 * el digest cambiaría en cada recálculo y todo cierre aparecería desviado
 * desde el primer segundo. Por eso el corte se deriva del período, no del
 * reloj — y se mide en hora de Chile, que es la que usa la faena: un corte en
 * UTC dejaría fuera del mes lo registrado entre las 21:00 y la medianoche del
 * último día.
 *
 * Dos pasadas para resolver el desfase: la primera aproxima el instante con el
 * desfase vigente a la medianoche UTC, la segunda lo corrige con el desfase
 * vigente en el instante aproximado (relevante sólo si el cambio de hora cae
 * justo ahí).
 */
export function pdtpPeriodCutoffIso(year: number, month: number): string {
  const nextYear = month === 12 ? year + 1 : year
  const nextMonthIndex = month === 12 ? 0 : month
  const nextMonthUtc = Date.UTC(nextYear, nextMonthIndex, 1)
  const firstGuess = nextMonthUtc - chileOffsetMs(new Date(nextMonthUtc))
  const startOfNextMonth = nextMonthUtc - chileOffsetMs(new Date(firstGuess))
  return new Date(startOfNextMonth - 1).toISOString()
}

/* ── Identidad y digest ──────────────────────────────────────────────────── */

/**
 * Id determinista del cierre. No usa `nanoid()` a propósito: el cierre de un
 * mes es único por (programa, faena, año, mes) y el `ON CONFLICT` que
 * incrementa la versión necesita poder nombrar la fila sin leerla antes.
 */
export function pdtpPeriodClosureId(programId: string, worksiteId: string, year: number, month: number): string {
  return `pdtp-close-${programId}-${worksiteId}-${year}-${String(month).padStart(2, "0")}`
}

/** JSON canónico: claves ordenadas en todos los niveles, para que dos objetos
 * equivalentes produzcan siempre el mismo texto y, con él, el mismo digest. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`
}

/**
 * Digest de la foto: sha256 del JSON canónico, **menos el control de cambios**.
 *
 * `re36.changeControl` es una bitácora que crece sola — y el propio cierre
 * escribe una entrada en ella (`closure:AAAA-MM`). Si entrara en el digest,
 * recalcular la foto un segundo después de cerrarla ya daría un hash distinto
 * y **todo cierre nacería desviado**, dejando `driftedSinceClose` sin ningún
 * significado. Lo que el digest tiene que responder es "¿cambió lo medido del
 * mes?" (planificado, ejecutado, desvíos, indicadores, objetivos), no "¿alguien
 * escribió una línea de bitácora?".
 *
 * La bitácora sigue guardada dentro de `snapshotJson`, y por lo tanto en el
 * Excel del cierre: lo que se excluye es su participación en la comparación,
 * no su presencia en la foto.
 */
export function pdtpClosureSnapshotDigest(snapshot: PdtpPeriodClosureSnapshot): string {
  // `integral` tampoco entra: es una cifra corrida del año (su eje de
  // ejecución es el anual y sus ejes de verificación y cierre miran todas las
  // acciones abiertas), así que cambia con el trabajo de meses posteriores.
  // Se guarda en la foto como referencia, pero no mide "lo del mes" (W1-N02).
  // PRG-17 / PRG-05: el reporte de gestión ganó `counts`, `retired` y
  // `objectiveId` después de que se firmaron los primeros cierres. No entran a
  // la huella: si entraran, todo cierre anterior aparecería «con cambios».
  // `ownDateCells` del RE-36, por lo mismo: repite en la grilla lo que
  // `isoCalendar` y los indicadores ya aportan a la huella.
  // `peopleGoal` del reporte tampoco: cuenta las personas de todo el año, así
  // que se mueve con el trabajo de meses posteriores, como `integral`.
  const { counts: _counts, ...reportWithoutCounts } = snapshot.managementReport
  const comparable = {
    ...snapshot,
    re36: {
      ...snapshot.re36,
      changeControl: null,
      sheets: snapshot.re36.sheets.map((sheet) => ({ ...sheet, rows: sheet.rows.map(({ ownDateCells: _ownDateCells, ...row }) => row) })),
    },
    integral: null,
    managementReport: {
      ...reportWithoutCounts,
      activities: snapshot.managementReport.activities.map(({ retired: _retired, objectiveId: _objectiveId, peopleGoal: _peopleGoal, ...row }) => row),
    },
  }
  return createHash("sha256").update(canonicalJson(comparable)).digest("hex")
}

/* ── Snapshot ────────────────────────────────────────────────────────────── */

export type PdtpPeriodClosureObjective = {
  code: string
  name: string
  planned: number
  executed: number
  /** Fracción 0-1, con el mismo techo de sobrecumplimiento del indicador. */
  percent: number | null
}

/**
 * La regla con que se midió la foto. En la 1 el reporte de gestión y los
 * objetivos sólo leían la grilla de semanas; desde la 2 cuentan también las
 * actividades con fecha o frecuencia propia.
 *
 * Una foto se recalcula siempre con su propia regla: la fórmula nueva rige los
 * cierres nuevos y un mes ya firmado no aparece «con cambios» por ella.
 */
export type PdtpPeriodClosureSchemaVersion = 1 | 2
const CURRENT_CLOSURE_SCHEMA_VERSION: PdtpPeriodClosureSchemaVersion = 2

export type PdtpPeriodClosureSnapshot = {
  schemaVersion: PdtpPeriodClosureSchemaVersion
  cutoff: { year: number; month: number; asOf: string }
  re36: PdtpRe36Document
  indicators: PdtpComplianceIndicators
  integral: PdtpIntegralCompliance | null
  managementReport: PdtpManagementReport
  deviations: PdtpRe36DeviationRow[]
  objectives: PdtpPeriodClosureObjective[]
  programVersion: { version: number; contentDigest: string | null }
}

/**
 * Avance por objetivo, derivado de las filas del propio documento RE-36 en
 * vez de recalculado con una segunda consulta.
 *
 * Es deliberado: el cierre promete que su foto es coherente consigo misma, y
 * un cálculo paralelo podría discrepar del documento congelado por cualquier
 * diferencia de criterio (techo de sobrecumplimiento, filtro de vigencia,
 * modos de indicador). Las filas se deduplican por actividad porque las hojas
 * del RE-36 son subconjuntos **solapados** —la actividad 6 vive en "GENERAL" y
 * en la hoja de cargo—, y sumarlas sin deduplicar contaría dos veces lo mismo.
 * Sólo se acumulan los meses hasta el corte.
 *
 * Una actividad con fecha propia se mide por `ownDateCells`, las celdas que
 * dibuja el RE-36; `countOwnDates: false` reproduce la regla de los cierres de
 * `schemaVersion` 1, que sólo miraba `cells`.
 */
export function objectivesFromRe36(
  document: PdtpRe36Document,
  cutoffMonth: number,
  { countOwnDates = true }: { countOwnDates?: boolean } = {},
): PdtpPeriodClosureObjective[] {
  const seenActivityIds = new Set<string>()
  const totals = new Map<string, { code: string; name: string; planned: number; executed: number }>()

  for (const sheet of document.sheets) {
    for (const row of sheet.rows) {
      if (seenActivityIds.has(row.activityId)) continue
      seenActivityIds.add(row.activityId)
      const code = row.objectiveCode ?? "sin-objetivo"
      const name = row.objectiveName ?? "Sin objetivo declarado"
      const entry = totals.get(code) ?? { code, name, planned: 0, executed: 0 }
      const cells = countOwnDates ? row.ownDateCells ?? row.cells : row.cells
      for (let month = 1; month <= cutoffMonth; month++) {
        let monthPlanned = 0
        let monthExecuted = 0
        for (let week = 1; week <= 4; week++) {
          const cell = cells[(month - 1) * 4 + (week - 1)]
          if (!cell) continue
          monthPlanned += cell.p ?? 0
          monthExecuted += cell.e ?? 0
        }
        // PREV-C02: mismo tope que el indicador, por actividad y mes. Una
        // actividad sobreejecutada no cubre a otra del mismo objetivo.
        entry.planned += monthPlanned
        entry.executed += pdtpCountedExecuted(monthPlanned, monthExecuted)
      }
      totals.set(code, entry)
    }
  }

  return [...totals.values()]
    .map((entry) => ({
      code: entry.code,
      name: entry.name,
      planned: entry.planned,
      executed: entry.executed,
      percent: entry.planned > 0 ? Math.round((entry.executed / entry.planned) * 100) / 100 : null,
    }))
    .sort((left, right) => left.code.localeCompare(right.code))
}

/**
 * Construye la foto del mes. Puro de escritura: no persiste nada, así que
 * sirve tanto para cerrar como para recalcular y detectar desviaciones.
 */
export async function buildPdtpPeriodClosureSnapshot(input: {
  programId: string
  worksiteId: string
  year: number
  month: number
  scope: WorksiteScope
  /** Sólo al recalcular una foto ya guardada: la regla con que se firmó. */
  schemaVersion?: PdtpPeriodClosureSchemaVersion
}): Promise<PdtpPeriodClosureSnapshot> {
  assertWorksiteAccess(input.worksiteId, input.scope)
  const schemaVersion = input.schemaVersion ?? CURRENT_CLOSURE_SCHEMA_VERSION
  const countOwnDates = schemaVersion >= 2

  const [program] = await db.select({
    version: pdtpPrograms.version,
    contentDigest: pdtpPrograms.contentDigest,
  }).from(pdtpPrograms).where(eq(pdtpPrograms.id, input.programId)).limit(1)
  if (!program) throw new Error("Programa PDTP no encontrado.")

  const asOf = pdtpPeriodCutoffIso(input.year, input.month)

  const [re36, { indicators, integral }, managementReport] = await Promise.all([
    buildPdtpRe36Document({
      programId: input.programId,
      worksiteId: input.worksiteId,
      scope: input.scope,
      asOf,
      cutoffMonth: input.month,
    }),
    // I12: indicador e integral de un solo cálculo, mismas cifras.
    getPdtpComplianceWithIntegral(input.programId, input.worksiteId),
    getPdtpManagementReport({
      programId: input.programId,
      worksiteId: input.worksiteId,
      scope: input.scope,
      filters: { monthFrom: 1, monthTo: input.month },
      countOwnDates,
    }),
  ])
  if (!indicators) throw new Error("No se pudo calcular el indicador de cumplimiento del programa para esta faena.")
  if (!managementReport) throw new Error("No se pudo calcular el reporte de gestión del programa para esta faena.")

  return {
    schemaVersion,
    cutoff: { year: input.year, month: input.month, asOf },
    re36,
    // W1-N02: el indicador se congela al mes del corte. Sin recortarlo, lo
    // aprobado en un mes posterior (y `toDate` medido contra hoy) cambiaba la
    // foto y todo cierre aparecía desviado en cuanto se operaba el mes
    // siguiente.
    indicators: cutPdtpComplianceIndicatorsToMonth(indicators, input.month),
    integral,
    managementReport,
    deviations: re36.deviations,
    objectives: objectivesFromRe36(re36, input.month, { countOwnDates }),
    programVersion: { version: program.version, contentDigest: program.contentDigest },
  }
}

/* ── Bloqueo de escrituras ───────────────────────────────────────────────── */

/**
 * El guard vive en `period-guard.ts` (sin las importaciones pesadas del
 * snapshot) y se reexporta acá para que quien piense en "cierres" lo encuentre
 * donde lo espera. Ver ese archivo para el porqué de la separación.
 */
export { assertPdtpPeriodOpen } from "./period-guard"

/* ── Cerrar / reabrir ────────────────────────────────────────────────────── */

async function loadClosableContext(programId: string, worksiteId: string, year: number, month: number, scope: WorksiteScope) {
  assertWorksiteAccess(worksiteId, scope)
  if (!await isActivePdtpWorksite(worksiteId)) {
    throw new Error("La faena no existe o está inactiva.")
  }

  const [program] = await db.select({
    id: pdtpPrograms.id,
    status: pdtpPrograms.status,
    year: pdtpPrograms.year,
    version: pdtpPrograms.version,
    activatedAt: pdtpPrograms.activatedAt,
  }).from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
  if (!program) throw new Error("Programa PDTP no encontrado.")
  if (program.year !== year) {
    throw new Error(`El cierre debe corresponder al año del programa (${program.year}).`)
  }
  // PREV-C05-B (D24): la versión vigente cierra sus meses, y una versión
  // reemplazada cierra los de su ventana. El mes pertenece a la versión que
  // era dueña de su primera semana: el mes en que se activó la sucesora lo
  // cierra la versión anterior sólo si todavía era suyo al comenzar.
  if (program.status !== "active") {
    await assertPdtpProgramAcceptsPeriod(programId, { year, month, week: 1 }, db, {
      notAcceptingMessage: "Solo se puede cerrar el mes de un programa PDTP en estado activo, o un mes propio de una versión reemplazada.",
      beforeActivationMessage: "El programa aún no estaba activo en ese mes: no hay nada que cerrar.",
    })
  }
  await assertPdtpWorksiteCanOperateProgram(programId, worksiteId)

  // No se cierra un mes que todavía no termina de ocurrir: la foto sería de un
  // mes a medias y la versión siguiente reemplazaría la que ya se distribuyó.
  // PREV-I02: el mes en curso tampoco; la comparación era `>` y lo dejaba pasar.
  const current = currentPdtpPeriod()
  if (year > current.year || (year === current.year && month > current.month)) {
    throw new Error("No se puede cerrar un mes que aún no ocurre.")
  }
  if (year === current.year && month === current.month) {
    throw new Error(`El mes de ${monthLabel(year, month)} aún no termina: solo se puede cerrar un mes ya terminado.`)
  }

  // Ni un mes anterior a la activación: ahí el programa no exigía nada, así
  // que no hay nada que congelar (y el resto del módulo ya filtra esas celdas).
  const activation = pdtpActivationPeriod(program.activatedAt)
  if (activation && (year < activation.year || (year === activation.year && month < activation.month))) {
    throw new Error("El programa aún no estaba activo en ese mes: no hay nada que cerrar.")
  }

  await assertNoPendingSubmissions(db, programId, worksiteId, year, month)
  await assertNoPendingNotApplicable(db, programId, worksiteId, year, month)

  return program
}

/**
 * PREV-C07: un "No aplica" en revisión todavía cuenta en el denominador. Si
 * el mes se congela así, aprobarlo después ya no cambia la foto —y el guard de
 * mes cerrado impide aprobarlo—. Se exige revisarlo antes, igual que los
 * envíos pendientes.
 */
async function countPendingNotApplicable(client: DB | Tx, programId: string, worksiteId: string, year: number, month: number): Promise<number> {
  const [row] = await client.select({ pending: sql<number>`count(*)::int` })
    .from(pdtpExecutionDeviations)
    .innerJoin(pdtpActivities, eq(pdtpActivities.id, pdtpExecutionDeviations.activityId))
    .where(and(
      eq(pdtpActivities.programId, programId),
      eq(pdtpExecutionDeviations.worksiteId, worksiteId),
      eq(pdtpExecutionDeviations.year, year),
      eq(pdtpExecutionDeviations.month, month),
      eq(pdtpExecutionDeviations.status, "pending_review"),
    ))
  // PREV-C07 sobre ocurrencias (0334): un "no aplica" o una cancelación de
  // ocurrencia en revisión también cuenta todavía; mismo motivo, misma regla.
  return Number(row?.pending ?? 0)
    + await countPendingPdtpScheduledOutcomesForMonth(client, { programId, worksiteId, year, month })
}

async function countPendingSubmissions(client: DB | Tx, programId: string, worksiteId: string, year: number, month: number): Promise<number> {
  const [row] = await client.select({ pending: sql<number>`count(*)::int` })
    .from(pdtpExecutions)
    .innerJoin(pdtpActivities, eq(pdtpActivities.id, pdtpExecutions.activityId))
    .where(and(
      eq(pdtpActivities.programId, programId),
      eq(pdtpExecutions.worksiteId, worksiteId),
      eq(pdtpExecutions.year, year),
      eq(pdtpExecutions.month, month),
      eq(pdtpExecutions.status, "submitted"),
    ))
  return Number(row?.pending ?? 0)
}

async function assertNoPendingNotApplicable(client: DB | Tx, programId: string, worksiteId: string, year: number, month: number) {
  const pending = await countPendingNotApplicable(client, programId, worksiteId, year, month)
  if (pending > 0) {
    const label = pending === 1 ? '1 desvío ("no aplica" o reprogramación) en revisión' : `${pending} desvíos ("no aplica" o reprogramación) en revisión`
    throw new Error(`El mes de ${monthLabel(year, month)} tiene ${label} en esta faena. Apruébalos o recházalos en Aprobaciones antes de cerrarlo.`)
  }
}

async function assertNoPendingSubmissions(client: DB | Tx, programId: string, worksiteId: string, year: number, month: number) {
  const pending = await countPendingSubmissions(client, programId, worksiteId, year, month)
  if (pending > 0) {
    const label = pending === 1 ? "1 envío pendiente de aprobación" : `${pending} envíos pendientes de aprobación`
    throw new Error(`El mes de ${monthLabel(year, month)} tiene ${label} en esta faena. Apruébalos o recházalos antes de cerrarlo.`)
  }
}

/**
 * PRG-13: lo que impide cerrar el mes, para mostrarlo ANTES de pulsar «Cerrar
 * mes» (en la ficha y en el diálogo). Son los mismos conteos que hacen fallar
 * `closePdtpPeriod`; cada bloqueo trae la acción para resolverlo.
 */
export type PdtpPeriodCloseBlocker = {
  key: "submissions" | "deviations" | "not_started" | "not_ended" | "no_program_month" | "already_closed"
  message: string
  /** Enlace a donde se resuelve, si lo hay. */
  href?: string
  actionLabel?: string
  /** El destino es la bandeja de aprobaciones: quien cierra no siempre puede abrirla. */
  hrefRequiresApproval?: boolean
}

/** Un mes cerrado no es algo que «falte resolver»: la ficha lo dice de otra forma. */
export function isPdtpPeriodAlreadyClosed(blockers: readonly PdtpPeriodCloseBlocker[]): boolean {
  return blockers.some((blocker) => blocker.key === "already_closed")
}

/** Volver a cerrar borra la firma, la entrega al CPHS y la distribución: antes hay que reabrir. */
function alreadyClosedMessage(year: number, month: number): string {
  const name = MONTH_NAMES[month - 1] ?? String(month)
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year} ya está cerrado. Para corregirlo, reábrelo desde Cierres.`
}

function closureOfPeriod(programId: string, worksiteId: string, year: number, month: number) {
  return and(
    eq(pdtpPeriodClosures.programId, programId),
    eq(pdtpPeriodClosures.worksiteId, worksiteId),
    eq(pdtpPeriodClosures.year, year),
    eq(pdtpPeriodClosures.month, month),
  )
}

export async function getPdtpPeriodCloseBlockers(input: {
  programId: string
  worksiteId: string
  year: number
  month: number
  now?: { year: number; month: number }
}): Promise<PdtpPeriodCloseBlocker[]> {
  const [existing] = await db.select({ status: pdtpPeriodClosures.status }).from(pdtpPeriodClosures)
    .where(closureOfPeriod(input.programId, input.worksiteId, input.year, input.month)).limit(1)
  // Cerrado: lo demás no importa hasta que se reabra.
  if (existing?.status === "closed") {
    return [{
      key: "already_closed",
      message: alreadyClosedMessage(input.year, input.month),
      href: `/prevencion/pdtp/${input.programId}/cierres`,
      actionLabel: "Ver cierres",
    }]
  }
  const blockers: PdtpPeriodCloseBlocker[] = []
  const label = monthLabel(input.year, input.month)
  const current = input.now ?? currentPdtpPeriod()
  if (input.year > current.year || (input.year === current.year && input.month > current.month)) {
    blockers.push({ key: "not_started", message: `${label} aún no ocurre: no hay nada que cerrar.` })
  } else if (input.year === current.year && input.month === current.month) {
    blockers.push({ key: "not_ended", message: `${label} aún no termina: solo se puede cerrar un mes ya terminado.` })
  }
  const [program] = await db.select({ activatedAt: pdtpPrograms.activatedAt }).from(pdtpPrograms)
    .where(eq(pdtpPrograms.id, input.programId)).limit(1)
  const activation = pdtpActivationPeriod(program?.activatedAt ?? null)
  if (activation && (input.year < activation.year || (input.year === activation.year && input.month < activation.month))) {
    blockers.push({ key: "no_program_month", message: `El programa aún no estaba activo en ${label}: no hay nada que cerrar.` })
  }
  const [submissions, deviations] = await Promise.all([
    countPendingSubmissions(db, input.programId, input.worksiteId, input.year, input.month),
    countPendingNotApplicable(db, input.programId, input.worksiteId, input.year, input.month),
  ])
  if (submissions > 0) {
    blockers.push({
      key: "submissions",
      message: `${submissions === 1 ? "1 envío sin aprobar" : `${submissions} envíos sin aprobar`} en ${label}.`,
      href: `/prevencion/pdtp/aprobaciones?programId=${input.programId}&faena=${input.worksiteId}`,
      actionLabel: "Ir a aprobar",
      hrefRequiresApproval: true,
    })
  }
  if (deviations > 0) {
    blockers.push({
      key: "deviations",
      message: `${deviations === 1 ? "1 desvío («no aplica» o reprogramación) por resolver" : `${deviations} desvíos («no aplica» o reprogramación) por resolver`} en ${label}.`,
      href: `/prevencion/pdtp/aprobaciones?programId=${input.programId}&faena=${input.worksiteId}`,
      actionLabel: "Ir a resolver",
      hrefRequiresApproval: true,
    })
  }
  return blockers
}

export async function closePdtpPeriod(
  input: unknown,
  userId: string,
  scope: WorksiteScope,
): Promise<PdtpPeriodClosure> {
  const data = closePdtpPeriodSchema.parse(input)
  const program = await loadClosableContext(data.programId, data.worksiteId, data.year, data.month, scope)

  const snapshot = await buildPdtpPeriodClosureSnapshot({
    programId: data.programId,
    worksiteId: data.worksiteId,
    year: data.year,
    month: data.month,
    scope,
  })
  const digest = pdtpClosureSnapshotDigest(snapshot)
  const now = new Date().toISOString()
  const id = pdtpPeriodClosureId(data.programId, data.worksiteId, data.year, data.month)

  return db.transaction(async (tx) => {
    await assertNoPendingSubmissions(tx, data.programId, data.worksiteId, data.year, data.month)
    await assertNoPendingNotApplicable(tx, data.programId, data.worksiteId, data.year, data.month)
    // Informe mensual de avance (art. 52 N°15 DS 44): lo firma el experto
    // vigente. Si quien cierra es el experto, firma al cerrar; si es otra
    // persona, queda pendiente de su firma. Sin experto registrado se cierra
    // igual (la ficha avisa y enlaza al Departamento de Prevención).
    const expert = await getActiveExpert(tx)
    const expertId = expert?.id ?? null
    const expertSignedAt = expert && expert.userId === userId ? now : null
    const [previous] = await tx.select({ version: pdtpPeriodClosures.version, status: pdtpPeriodClosures.status, digest: pdtpPeriodClosures.digest })
      .from(pdtpPeriodClosures)
      .where(closureOfPeriod(data.programId, data.worksiteId, data.year, data.month))
      .limit(1).for("update")
    if (previous?.status === "closed") throw new Error(alreadyClosedMessage(data.year, data.month))

    const [closure] = await tx.insert(pdtpPeriodClosures).values({
      id,
      programId: data.programId,
      worksiteId: data.worksiteId,
      year: data.year,
      month: data.month,
      status: "closed",
      version: 1,
      snapshotJson: snapshot,
      digest,
      closedByUserId: userId,
      closedAt: now,
      closeReason: data.reason,
      distributionJson: [],
      expertId,
      expertSignedAt,
      createdAt: now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: [pdtpPeriodClosures.programId, pdtpPeriodClosures.worksiteId, pdtpPeriodClosures.year, pdtpPeriodClosures.month],
      set: {
        status: "closed",
        version: sql`${pdtpPeriodClosures.version} + 1`,
        snapshotJson: snapshot,
        digest,
        closedByUserId: userId,
        closedAt: now,
        closeReason: data.reason,
        // La reapertura anterior deja de describir el estado vigente.
        reopenedByUserId: null,
        reopenedAt: null,
        reopenReason: null,
        // Una foto nueva todavía no se distribuyó: el reenvío es una decisión
        // explícita, no algo heredado del cierre anterior.
        distributedAt: null,
        distributionJson: [],
        // Una foto nueva es un informe nuevo: firma y entrega al CPHS se repiten.
        expertId,
        expertSignedAt,
        deliveredToCphsAt: null,
        updatedAt: now,
      },
      // La primera vez no hay fila que bloquear: si otro cierre la insertó
      // mientras tanto, no se pisa.
      setWhere: eq(pdtpPeriodClosures.status, "reopened"),
    }).returning()
    if (!closure) throw new Error(alreadyClosedMessage(data.year, data.month))

    await addPdtpChangeLogEntry(
      data.programId, program.version, userId,
      `closure:${data.year}-${String(data.month).padStart(2, "0")}`,
      previous ? { status: previous.status, version: previous.version, digest: previous.digest } : null,
      { status: "closed", version: closure.version, digest, worksiteId: data.worksiteId, reason: data.reason },
      `Informe mensual de ${monthLabel(data.year, data.month)} cerrado (versión ${closure.version}). Motivo: ${data.reason}`,
      tx,
    )

    await recordAudit({
      userId,
      action: "close",
      entityType: "pdtp_period_closure",
      entityId: closure.id,
      entityCode: `${data.year}-${String(data.month).padStart(2, "0")}`,
      oldState: previous ? { status: previous.status, version: previous.version, digest: previous.digest } : undefined,
      newState: { status: "closed", version: closure.version, digest, worksiteId: data.worksiteId, programId: data.programId },
      reason: data.reason,
    }, tx)

    // El RE-36 congelado queda en Cloudreve con la versión de este cierre:
    // volver a cerrar el mes sobrescribe la foto, así que cada versión es su
    // propia copia.
    await enqueueGeneratedDocumentTx(tx, {
      kind: "pdtp_cierre",
      entityId: closure.id,
      milestone: "cierre",
      revision: closure.version,
      worksiteId: data.worksiteId,
      occurredAt: now,
      documentYear: data.year,
      actorUserId: userId,
    })

    return closure
  })
}

/**
 * Reabre un cierre. **Conserva el snapshot**: la foto ya se distribuyó y
 * borrarla dejaría sin respaldo lo que se envió. Lo que cambia es que el mes
 * vuelve a admitir escrituras.
 */
export async function reopenPdtpPeriod(
  input: { closureId: string; reason: string },
  userId: string,
  scope: WorksiteScope,
): Promise<PdtpPeriodClosure> {
  const data = reopenPdtpPeriodSchema.parse(input)

  return db.transaction(async (tx) => {
    const [closure] = await tx.select().from(pdtpPeriodClosures)
      .where(eq(pdtpPeriodClosures.id, data.closureId)).limit(1).for("update")
    if (!closure) throw new Error("Cierre PDTP no encontrado.")
    assertWorksiteAccess(closure.worksiteId, scope)
    if (closure.status === "reopened") throw new Error("Este mes ya está reabierto.")
    // PREV-C03.6: el cierre anual se apoya en los cierres mensuales; reabrir un
    // mes de un año cerrado le quitaría el sustento sin que nadie lo note.
    // FOR SHARE: `closePdtpProgramYear` toma las versiones del año FOR UPDATE.
    // Sin este lock la reapertura leía `yearClosedAt` nulo mientras el cierre
    // anual —que ya había contado este mes como cerrado— seguía en curso, y el
    // año quedaba cerrado sobre un mes reabierto.
    const [owner] = await tx.select({ year: pdtpPrograms.year, yearClosedAt: pdtpPrograms.yearClosedAt })
      .from(pdtpPrograms).where(eq(pdtpPrograms.id, closure.programId)).limit(1).for("share")
    if (owner?.yearClosedAt) {
      throw new Error(`El año ${owner.year} está cerrado formalmente: sus meses ya no se pueden reabrir.`)
    }

    const now = new Date().toISOString()
    const [updated] = await tx.update(pdtpPeriodClosures).set({
      status: "reopened",
      reopenedByUserId: userId,
      reopenedAt: now,
      reopenReason: data.reason,
      updatedAt: now,
    }).where(and(
      eq(pdtpPeriodClosures.id, data.closureId),
      eq(pdtpPeriodClosures.status, "closed"),
    )).returning()
    if (!updated) throw new Error("El cierre cambió de estado antes de poder reabrirse. Actualiza la página e inténtalo nuevamente.")

    const [program] = await tx.select({ version: pdtpPrograms.version })
      .from(pdtpPrograms).where(eq(pdtpPrograms.id, closure.programId)).limit(1)

    await addPdtpChangeLogEntry(
      closure.programId, program?.version ?? 1, userId,
      `closure:${closure.year}-${String(closure.month).padStart(2, "0")}`,
      { status: "closed", version: closure.version },
      { status: "reopened", reason: data.reason, worksiteId: closure.worksiteId },
      `Mes de ${monthLabel(closure.year, closure.month)} reabierto. Motivo: ${data.reason}`,
      tx,
    )

    await recordAudit({
      userId,
      action: "close",
      entityType: "pdtp_period_closure",
      entityId: closure.id,
      entityCode: `${closure.year}-${String(closure.month).padStart(2, "0")}`,
      oldState: { status: "closed", version: closure.version },
      newState: { status: "reopened", version: closure.version, worksiteId: closure.worksiteId },
      reason: data.reason,
    }, tx)

    return updated
  })
}

/* ── Firma del experto ───────────────────────────────────────────────────── */

/**
 * «Firmar informe»: el experto en prevención vigente firma el informe mensual
 * que cerró otra persona (art. 52 N°15 DS 44). Sólo él puede: la firma
 * es de la persona inscrita, no de quien tiene el permiso de cerrar.
 */
export async function signPdtpPeriodClosureAsExpert(
  input: { closureId: string },
  userId: string,
  scope: WorksiteScope,
): Promise<PdtpPeriodClosure> {
  const signed = await db.transaction(async (tx) => {
    const [closure] = await tx.select().from(pdtpPeriodClosures)
      .where(eq(pdtpPeriodClosures.id, input.closureId)).limit(1).for("update")
    if (!closure) throw new Error("Informe mensual no encontrado.")
    assertWorksiteAccess(closure.worksiteId, scope)
    if (closure.status !== "closed") throw new Error("Este mes está reabierto: ciérralo de nuevo antes de firmar el informe.")
    if (closure.expertSignedAt) return closure

    const expert = await getActiveExpert(tx)
    if (!expert) throw new Error("No hay un experto en prevención registrado. Regístralo en Departamento de Prevención.")
    if (expert.userId !== userId) {
      throw new Error(`Solo ${expert.fullName}, experto en prevención vigente, puede firmar este informe.`)
    }
    const now = new Date().toISOString()
    const [updated] = await tx.update(pdtpPeriodClosures).set({
      expertId: expert.id,
      expertSignedAt: now,
      updatedAt: now,
    }).where(and(eq(pdtpPeriodClosures.id, closure.id), eq(pdtpPeriodClosures.status, "closed"))).returning()
    if (!updated) throw new Error("El informe cambió antes de poder firmarse. Actualiza la página e inténtalo nuevamente.")

    const [program] = await tx.select({ version: pdtpPrograms.version })
      .from(pdtpPrograms).where(eq(pdtpPrograms.id, closure.programId)).limit(1)
    await addPdtpChangeLogEntry(
      closure.programId, program?.version ?? 1, userId,
      `closure:${closure.year}-${String(closure.month).padStart(2, "0")}`,
      { expertSignedAt: null },
      { expertSignedAt: now, expertId: expert.id, worksiteId: closure.worksiteId },
      `Informe mensual de ${monthLabel(closure.year, closure.month)} firmado por el experto ${expert.fullName}.`,
      tx,
    )
    await recordAudit({
      userId,
      action: "close",
      entityType: "pdtp_period_closure",
      entityId: closure.id,
      entityCode: `${closure.year}-${String(closure.month).padStart(2, "0")}`,
      oldState: { expertSignedAt: null },
      newState: { expertSignedAt: now, expertId: expert.id },
    }, tx)
    return updated
  })
  // Si el informe ya se había distribuido sin la firma, la entrega al CPHS
  // (art. 52 N°15) se registra ahora que el experto firmó.
  if (signed.distributedAt && !signed.deliveredToCphsAt) {
    const [worksite] = await db.select({ name: worksites.name })
      .from(worksites).where(eq(worksites.id, signed.worksiteId)).limit(1)
    const deliveredToCphsAt = await recordPdtpClosureCphsDelivery(signed, worksite?.name ?? "la faena", userId, new Date().toISOString())
    return { ...signed, deliveredToCphsAt }
  }
  return signed
}

/* ── Lecturas ────────────────────────────────────────────────────────────── */

export type PdtpPeriodClosureListRow = PdtpPeriodClosure & { worksiteName: string; closedByName: string; expertName: string | null }

/** Cierres de un programa, más recientes primero, acotados al alcance. */
export async function listPdtpPeriodClosures(
  programId: string,
  scope: WorksiteScope,
  worksiteId?: string,
): Promise<PdtpPeriodClosureListRow[]> {
  if (scope !== "all" && scope.length === 0) return []
  if (worksiteId) assertWorksiteAccess(worksiteId, scope)

  const rows = await db.select({
    closure: pdtpPeriodClosures,
    worksiteName: worksites.name,
    closedByName: users.name,
    expertName: preventionExperts.fullName,
  }).from(pdtpPeriodClosures)
    .innerJoin(worksites, eq(pdtpPeriodClosures.worksiteId, worksites.id))
    .innerJoin(users, eq(pdtpPeriodClosures.closedByUserId, users.id))
    .leftJoin(preventionExperts, eq(pdtpPeriodClosures.expertId, preventionExperts.id))
    .where(and(
      eq(pdtpPeriodClosures.programId, programId),
      worksiteId ? eq(pdtpPeriodClosures.worksiteId, worksiteId) : undefined,
    ))
    .orderBy(desc(pdtpPeriodClosures.year), desc(pdtpPeriodClosures.month), desc(pdtpPeriodClosures.updatedAt))

  return rows
    .filter((row) => scope === "all" || scope.includes(row.closure.worksiteId))
    .map(({ closure, worksiteName, closedByName, expertName }) => ({ ...closure, worksiteName, closedByName, expertName }))
}

/**
 * Detalle de un cierre, con `driftedSinceClose`: recalcula la foto del mes con
 * los datos vigentes y la regla con que se firmó, y compara el digest. `true`
 * significa que algo del mes cambió desde el cierre — típicamente una
 * acreditación por integración, que a propósito no se bloquea. No corrige nada:
 * avisa, para que quien lee el documento congelado sepa que la base ya no dice
 * exactamente eso.
 */
export async function getPdtpPeriodClosure(
  closureId: string,
  scope: WorksiteScope,
): Promise<(PdtpPeriodClosure & { driftedSinceClose: boolean; expertName: string | null }) | null> {
  const [closure] = await db.select().from(pdtpPeriodClosures)
    .where(eq(pdtpPeriodClosures.id, closureId)).limit(1)
  if (!closure) return null
  assertWorksiteAccess(closure.worksiteId, scope)

  let driftedSinceClose = false
  try {
    const recomputed = await buildPdtpPeriodClosureSnapshot({
      programId: closure.programId,
      worksiteId: closure.worksiteId,
      year: closure.year,
      month: closure.month,
      scope,
      schemaVersion: (closure.snapshotJson as Partial<PdtpPeriodClosureSnapshot>).schemaVersion ?? 1,
    })
    driftedSinceClose = pdtpClosureSnapshotDigest(recomputed) !== closure.digest
  } catch {
    // Si la foto ya no se puede reconstruir (el programa cambió de forma, una
    // hoja desapareció), eso también es una desviación respecto de lo cerrado.
    driftedSinceClose = true
  }

  const [expert] = closure.expertId
    ? await db.select({ fullName: preventionExperts.fullName }).from(preventionExperts)
      .where(eq(preventionExperts.id, closure.expertId)).limit(1)
    : []
  return { ...closure, driftedSinceClose, expertName: expert?.fullName ?? null }
}

/** Último cierre de un programa (para el resumen "Último cierre: MM/AAAA"). */
/**
 * D6 (plan de pendientes): qué cierres vigentes quedarían desviados con el
 * cálculo actual. Recalcula cada foto con `getPdtpPeriodClosure` —la misma
 * comparación de digest que ve la pantalla— y **no escribe nada**: está pensado
 * para correr antes de un despliegue que cambia la fórmula, con un usuario de
 * solo lectura (`scripts/report-pdtp-closure-drift.ts`).
 */
export async function reportPdtpPeriodClosureDrift(): Promise<{
  checked: number
  drifted: Array<{ closureId: string; programId: string; worksiteId: string; year: number; month: number }>
}> {
  const closures = await db.select({ id: pdtpPeriodClosures.id }).from(pdtpPeriodClosures)
    .where(eq(pdtpPeriodClosures.status, "closed"))
  const drifted: Array<{ closureId: string; programId: string; worksiteId: string; year: number; month: number }> = []
  for (const { id } of closures) {
    const closure = await getPdtpPeriodClosure(id, "all")
    if (closure?.driftedSinceClose) {
      drifted.push({ closureId: closure.id, programId: closure.programId, worksiteId: closure.worksiteId, year: closure.year, month: closure.month })
    }
  }
  return { checked: closures.length, drifted }
}

export async function getLatestPdtpPeriodClosure(
  programId: string,
  scope: WorksiteScope,
): Promise<PdtpPeriodClosureListRow | null> {
  const rows = await listPdtpPeriodClosures(programId, scope)
  return rows[0] ?? null
}
