/**
 * lib/services/pdtp/subject-registry.ts
 *
 * De dónde sale el padrón de una actividad que se mide por cobertura.
 *
 * Antes el padrón era un número que alguien tecleaba en
 * `pdtp_activity_worksite_params.expected_subject_count`. Un número guardado es
 * una foto: envejece en cuanto entra o sale gente de un GES, y obligaba a
 * mantener a mano un dato que el sistema ya conoce. El módulo de higiene
 * resolvió esto mismo al revés —deriva la nómina de vigilancia de la pertenencia
 * al GES en vez de pedirla— y este archivo aplica ese criterio al programa
 * anual.
 *
 * Dos clases de fuente, con reglas distintas en el cálculo:
 *
 * - **Stock** — cuántos sujetos existen ahora. `dotacion`, `extintores`,
 *   `expuestos_ges`, `equipos`. El período no las afecta, así que se resuelven
 *   una vez por faena.
 * - **Flujo** — cuántos casos ocurrieron en el mes. `trabajadores_nuevos`. El
 *   denominador son los hechos, no el plan, y por eso debe contar incluso en
 *   meses sin calendario (ver `compliance.ts`).
 *
 * El override manual sigue existiendo y gana sobre lo derivado: es la escotilla
 * para un sujeto que todavía no tiene registro propio.
 */

import { and, eq, exists, gt, gte, inArray, isNull, lt, lte, ne, notExists, or, sql, type SQL } from "drizzle-orm"
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core"
import { db } from "@/db"
import {
  fuelVehicles,
  preventionEmergencyResourceTypes,
  preventionEmergencyResources,
  preventionExposureGroupMembers,
  preventionExposureGroups,
  preventionSurveillanceEnrollments,
  preventionSurveillancePrograms,
  sstEvaluations,
  workerCapabilities,
  workerCapabilityOverrides,
  workerPositionCapabilities,
  workerPositions,
  workers,
} from "@/db/schema"
import { LEGACY_SURVEILLANCE_EXEMPT_REASON_PLACEHOLDER } from "@/lib/prevention/hygiene"
import { WORKER_CAPABILITY_CODE_PATTERN } from "@/lib/services/worker-positions/normalization"
import { countOf, todayInChile } from "@/lib/utils"
import { pdtpWorkerSubjectKey } from "./instrument-links-contract"

/** Las fuentes que `pdtp_activities.subject_source` admite (CHECK en la tabla). */
export const PDTP_SUBJECT_SOURCES = [
  "dotacion",
  "extintores",
  "expuestos_ges",
  "equipos",
  "trabajadores_nuevos",
  "trabajadores_capacidad",
] as const

export type PdtpSubjectSource = (typeof PDTP_SUBJECT_SOURCES)[number]

/**
 * Las fuentes de flujo cuentan casos del período; las de stock, sujetos que
 * existen hoy. `compliance.ts` lo usa para decidir si una actividad sin
 * calendario en el mes debe contar de todos modos.
 */
const FLOW_SOURCES = new Set<PdtpSubjectSource>(["trabajadores_nuevos"])

export function isFlowSubjectSource(source: string | null): boolean {
  return source !== null && FLOW_SOURCES.has(source as PdtpSubjectSource)
}

export type PdtpSubjectPeriod = { year: number; month: number }

export type PdtpSubjectRosterOptions = {
  /** Códigos estables del catálogo de capacidades. Se usa sólo con
   * `trabajadores_capacidad`; varias capacidades se interpretan como OR. */
  capabilityCodes?: readonly string[] | null
}

export type PdtpSubjectRosterMember = {
  workerId: string
  workerName: string
  positionId: string | null
  positionName: string | null
  matchedCapabilities: Array<{
    code: string
    name: string
    source: "position" | "override"
  }>
}

export type PdtpSubjectRosterResolution = {
  source: PdtpSubjectSource
  status: "resolved" | "pending_classification" | "not_configured"
  count: number
  capabilityCodes: string[]
  members: PdtpSubjectRosterMember[]
  explanation: string
}

/** El padrón sin la nómina nominal: lo que el cálculo del indicador necesita. */
export type PdtpSubjectRosterSummary = Omit<PdtpSubjectRosterResolution, "members">

function monthBounds({ year, month }: PdtpSubjectPeriod): { from: string; to: string } {
  const from = `${year}-${String(month).padStart(2, "0")}-01`
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { from, to: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}` }
}

async function countOne(query: Promise<Array<{ count: number }>>): Promise<number> {
  const [row] = await query
  return row?.count ?? 0
}

/** Trabajadores activos de la faena. Sujeto de las actividades que barren la dotación. */
function countDotacion(worksiteId: string): Promise<number> {
  return countOne(db.select({ count: sql<number>`count(*)::int` }).from(workers)
    .where(and(eq(workers.worksiteId, worksiteId), eq(workers.isActive, true))))
}

/**
 * Extintores de la faena.
 *
 * `prevention_emergency_resources` ya es el inventario por faena —lo dice el
 * propio esquema de inspecciones: "no hace falta tabla nueva"— y la clase sale
 * del tipo. Un recurso fuera de servicio no se inspecciona, así que no es
 * denominador. Los recursos sin tipo tipado (el `kind` de texto libre legado) no
 * cuentan: no se puede afirmar que sean extintores.
 */
function countExtintores(worksiteId: string): Promise<number> {
  return countOne(db.select({ count: sql<number>`count(*)::int` })
    .from(preventionEmergencyResources)
    .innerJoin(preventionEmergencyResourceTypes, eq(preventionEmergencyResourceTypes.id, preventionEmergencyResources.typeId))
    .where(and(
      eq(preventionEmergencyResources.worksiteId, worksiteId),
      eq(preventionEmergencyResourceTypes.resourceClass, "extinguisher"),
      sql`${preventionEmergencyResources.status} <> 'out_of_service'`,
    )))
}

/**
 * ¿Tiene la membresía un ciclo vigente de vigilancia que cumpla `status`?
 *
 * «Vigente» es la matrícula más reciente —mayor `due_on`— de la persona en cada
 * programa activo: la que ningún ciclo posterior reemplazó. Se busca entre las
 * matrículas que salieron de ESTE GES (`group_id`), porque es la exposición por
 * la que la persona está en el padrón.
 *
 * **Qué cuenta como "posterior" (ronda de corrección de Task 11, Importante 3,
 * ronda 2/5).** Un ciclo con `due_on` mayor sólo desplaza al vigente cuando:
 * (a) sigue `pending` pero su propio vencimiento ya llegó (`due_on <= hoy`), o
 * (b) alguien ya actuó sobre él —cualquier estado que no sea `pending`—,
 * cualquiera sea su vencimiento. Un `pending` recién creado por
 * `syncSurveillanceRenewalTx` (la renovación automática de `attended`/`exempt`,
 * `lib/services/prevention-hygiene.ts`) vence típicamente un año después: sin
 * esta condición, ese `pending` desplazaba al ciclo recién resuelto —incluida
 * una exención— en el mismo instante en que se creaba, y la exención nunca
 * llegaba a ser observable como "vigente" para nadie. Con esto, el ciclo
 * resuelto (`attended`, `absent`, `exempt`) sigue siendo el vigente hasta que
 * el `pending` que lo sucede efectivamente vence, o hasta que alguien también
 * actúa sobre ese sucesor.
 *
 * **Y el propio candidato no puede ser "prematuro".** Relajar sólo la
 * condición de arriba no basta: un `pending` sin vencer nunca tiene su propio
 * posterior (nada existe todavía después de él), así que por esa sola regla
 * sería "vigente" el ciclo resuelto **y también**, al mismo tiempo, su
 * sucesor `pending` recién creado —dos filas vigentes a la vez para la misma
 * persona—, y `countExpuestosGes` volvía a contarla por el sucesor
 * (`exists(vigente no exento)`) sin que importara que el ciclo resuelto
 * también siguiera vigente. Por eso un candidato queda descartado cuando: es
 * `pending`, su vencimiento todavía no llega, **y** existe algún ciclo
 * anterior (`due_on` menor) de la misma persona/programa — ese anterior es el
 * que sigue mandando. Un `pending` sin ningún ciclo anterior (la matrícula
 * inicial de alguien, el caso normal y más común) no se descarta por esto: no
 * hay nada anterior que deba seguir mandando.
 */
function currentSurveillanceCycle(
  status: (column: AnyPgColumn) => SQL,
  today: string,
  options: { excludePlaceholderExemption?: boolean } = {},
) {
  const vigente = alias(preventionSurveillanceEnrollments, "ciclo_vigente")
  const posterior = alias(preventionSurveillanceEnrollments, "ciclo_posterior")
  const anterior = alias(preventionSurveillanceEnrollments, "ciclo_anterior")
  return db.select({ one: sql`1` })
    .from(vigente)
    .innerJoin(preventionSurveillancePrograms, and(
      eq(preventionSurveillancePrograms.id, vigente.programId),
      eq(preventionSurveillancePrograms.status, "active"),
    ))
    .where(and(
      eq(vigente.workerId, preventionExposureGroupMembers.workerId),
      eq(vigente.groupId, preventionExposureGroupMembers.groupId),
      status(vigente.status),
      // La exención legado con el texto placeholder (0323) no es una
      // justificación real: es "no consta por qué se eximió", no "se eximió
      // por esto". No cuenta como ciclo vigente exento, así que no descuenta
      // del padrón (ronda de corrección de Task 11, Importante 2).
      options.excludePlaceholderExemption
        ? ne(vigente.absenceReason, LEGACY_SURVEILLANCE_EXEMPT_REASON_PLACEHOLDER)
        : undefined,
      notExists(db.select({ one: sql`1` }).from(posterior).where(and(
        eq(posterior.programId, vigente.programId),
        eq(posterior.workerId, vigente.workerId),
        gt(posterior.dueOn, vigente.dueOn),
        or(
          ne(posterior.status, "pending"),
          lte(posterior.dueOn, today),
        ),
      ))),
      // El candidato mismo no puede ser un `pending` prematuro con historia
      // antes de él (ver el JSDoc). Expresado por su negación, con la misma
      // forma `or` que ya usa el bloque de arriba: es elegible si no es
      // `pending`, o si ya venció, o si no tiene ningún ciclo anterior.
      or(
        ne(vigente.status, "pending"),
        lte(vigente.dueOn, today),
        notExists(db.select({ one: sql`1` }).from(anterior).where(and(
          eq(anterior.programId, vigente.programId),
          eq(anterior.workerId, vigente.workerId),
          lt(anterior.dueOn, vigente.dueOn),
        ))),
      ),
    ))
}

/**
 * Personas que deben estar bajo vigilancia en la faena.
 *
 * Se cuenta distinto por trabajador: una persona en dos GES con vigilancia es un
 * sujeto, no dos. `left_on IS NULL` es la membresía vigente, que es el mismo
 * criterio con que el módulo arma la nómina al matricular.
 *
 * **Quien está eximido no es sujeto.** Una membresía sale del padrón cuando su
 * ciclo vigente en algún programa activo está en `exempt` y no tiene ningún otro
 * ciclo vigente que todavía la exija: eximida del audiométrico pero pendiente
 * de otro programa del mismo GES, sigue contando. Sin esto la persona eximida
 * seguía en el denominador de la cobertura de la N°50 y la bajaba sin que nadie
 * pudiera controlarla. La exención exige motivo en base (≥10) desde el mismo
 * cambio, así que descontar deja rastro.
 *
 * La exención es del ciclo, no de la persona: mientras el ciclo siguiente
 * —el que abrió sola `syncSurveillanceRenewalTx`, o el que abrió a mano
 * volver a matricular al grupo— siga `pending` y no venza, la exención sigue
 * siendo la vigente y sigue descontando: una exención con motivo real sí baja
 * el padrón durante su propio período, no sólo en teoría. El ciclo siguiente
 * recién creado no basta por sí solo para superarla —nace `pending` y sin
 * vencer, "prematuro" igual que el de la renovación automática—; sólo pasa a
 * ser el vigente cuando efectivamente vence, o cuando alguien actúa sobre él
 * (citarlo, por ejemplo: cualquier estado que deje de ser `pending`) — ver el
 * criterio de "posterior"/"prematuro" en `currentSurveillanceCycle`. La
 * exención de un programa suspendido o cerrado no descuenta: ese programa ya
 * no está controlando a nadie.
 *
 * **La exención legado sin motivo real no descuenta.** La migración 0323
 * marcó con un texto placeholder las exenciones previas a exigir motivo, sin
 * inventarles una justificación clínica. Contar esas filas como descuento
 * infla la cobertura con una exención que nadie puede explicar —el error
 * conservador es que la persona siga en el padrón, visible y corregible; el
 * contrario es cobertura inflada e invisible ante un fiscalizador (Rule
 * Priority #1)—, así que se excluyen por el texto exacto
 * (`LEGACY_SURVEILLANCE_EXEMPT_REASON_PLACEHOLDER`). Una exención nueva con
 * motivo real sí descuenta, como siempre.
 */
function countExpuestosGes(worksiteId: string): Promise<number> {
  return countOne(db.select({ count: sql<number>`count(distinct ${preventionExposureGroupMembers.workerId})::int` })
    .from(preventionExposureGroupMembers)
    .innerJoin(preventionExposureGroups, eq(preventionExposureGroups.id, preventionExposureGroupMembers.groupId))
    .where(and(eq(preventionExposureGroups.worksiteId, worksiteId), expuestosGesMembership(todayInChile()))))
}

/** Membresía que es padrón de vigilancia (ver `countExpuestosGes`), sin la faena. */
function expuestosGesMembership(today: string) {
  return and(
    eq(preventionExposureGroups.surveillanceRequired, true),
    eq(preventionExposureGroups.isActive, true),
    isNull(preventionExposureGroupMembers.leftOn),
    or(
      notExists(currentSurveillanceCycle((status) => eq(status, "exempt"), today, { excludePlaceholderExemption: true })),
      exists(currentSurveillanceCycle((status) => ne(status, "exempt"), today)),
    ),
  )
}

/** Vehículos y equipos activos de la faena. Padrón de las inspecciones de equipos. */
function countEquipos(worksiteId: string): Promise<number> {
  return countOne(db.select({ count: sql<number>`count(*)::int` }).from(fuelVehicles)
    .where(and(eq(fuelVehicles.worksiteId, worksiteId), eq(fuelVehicles.isActive, true))))
}

/**
 * Trabajadores nuevos del mes en la faena — la única fuente de flujo.
 *
 * Un trabajador es nuevo cuando se le hizo la evaluación de trabajador nuevo:
 * `workers` no tiene fecha de contratación y no se puede saber de antemano
 * cuándo entrará alguien, pero el acta sí registra cuándo se lo habilitó. Sólo
 * cuentan las cerradas: un borrador no prueba nada y el acta cerrada es
 * inmutable por DS 44.
 *
 * El acta cubre "personal nuevo, reubicado o con cambio de función", así que el
 * padrón es de habilitaciones y no sólo de contrataciones. Es lo correcto para
 * las actividades que mide: un cambio de puesto exige RIOHS y EPP del cargo
 * nuevo igual que un ingreso.
 */
function countTrabajadoresNuevos(worksiteId: string, period: PdtpSubjectPeriod): Promise<number> {
  const { from, to } = monthBounds(period)
  return countOne(db.select({ count: sql<number>`count(distinct ${sstEvaluations.workerId})::int` })
    .from(sstEvaluations)
    .where(and(
      eq(sstEvaluations.worksiteId, worksiteId),
      eq(sstEvaluations.definicionCode, "trabajador_nuevo"),
      eq(sstEvaluations.estado, "cerrado"),
      gte(sstEvaluations.fechaEvaluacion, from),
      lte(sstEvaluations.fechaEvaluacion, to),
    )))
}

function normalizeCapabilityCodes(codes: readonly string[] | null | undefined): string[] {
  return [...new Set((codes ?? [])
    .map((code) => code.trim().toLowerCase())
    .filter((code) => WORKER_CAPABILITY_CODE_PATTERN.test(code)))]
    .sort()
}

/**
 * Nómina explicable de trabajadores que poseen al menos una capacidad.
 *
 * La herencia de cargo es la regla general. Un override `exclude` elimina sólo
 * esa capacidad heredada y un `include` incorpora al trabajador aunque su
 * cargo no la tenga. Las dos ramas se consolidan por trabajador y capacidad,
 * por lo que una persona que conduce y además opera equipos sigue siendo un
 * solo sujeto del padrón.
 */
async function resolveCapabilityRoster(
  worksiteId: string,
  capabilityCodes: readonly string[] | null | undefined,
): Promise<PdtpSubjectRosterResolution> {
  const codes = normalizeCapabilityCodes(capabilityCodes)
  if (codes.length === 0) return { ...CAPABILITY_NOT_CONFIGURED, members: [] }

  const inheritedRows = await db.select({
    workerId: workers.id,
    firstName: workers.firstName,
    lastName: workers.lastName,
    positionId: workers.positionId,
    positionName: workerPositions.name,
    capabilityCode: workerCapabilities.code,
    capabilityName: workerCapabilities.name,
  })
    .from(workers)
    .innerJoin(workerPositions, eq(workerPositions.id, workers.positionId))
    .innerJoin(workerPositionCapabilities, eq(workerPositionCapabilities.positionId, workers.positionId))
    .innerJoin(workerCapabilities, eq(workerCapabilities.id, workerPositionCapabilities.capabilityId))
    .leftJoin(workerCapabilityOverrides, and(
      eq(workerCapabilityOverrides.workerId, workers.id),
      eq(workerCapabilityOverrides.capabilityId, workerCapabilities.id),
    ))
    .where(and(
      eq(workers.worksiteId, worksiteId),
      eq(workers.isActive, true),
      eq(workerCapabilities.isActive, true),
      inArray(workerCapabilities.code, codes),
      // Cualquier override reemplaza la herencia. Los include vuelven a entrar
      // por la segunda consulta y los exclude quedan correctamente fuera.
      isNull(workerCapabilityOverrides.id),
    ))

  const includedRows = await db.select({
    workerId: workers.id,
    firstName: workers.firstName,
    lastName: workers.lastName,
    positionId: workers.positionId,
    positionName: workerPositions.name,
    capabilityCode: workerCapabilities.code,
    capabilityName: workerCapabilities.name,
  })
    .from(workerCapabilityOverrides)
    .innerJoin(workers, eq(workers.id, workerCapabilityOverrides.workerId))
    .innerJoin(workerCapabilities, eq(workerCapabilities.id, workerCapabilityOverrides.capabilityId))
    .leftJoin(workerPositions, eq(workerPositions.id, workers.positionId))
    .where(and(
      eq(workers.worksiteId, worksiteId),
      eq(workers.isActive, true),
      eq(workerCapabilities.isActive, true),
      eq(workerCapabilityOverrides.mode, "include"),
      inArray(workerCapabilities.code, codes),
    ))

  const byWorker = new Map<string, PdtpSubjectRosterMember>()
  const addRow = (
    row: (typeof inheritedRows)[number] | (typeof includedRows)[number],
    source: "position" | "override",
  ) => {
    const member = byWorker.get(row.workerId) ?? {
      workerId: row.workerId,
      workerName: `${row.firstName} ${row.lastName}`.trim(),
      positionId: row.positionId,
      positionName: row.positionName,
      matchedCapabilities: [],
    }
    const existing = member.matchedCapabilities.find((capability) => capability.code === row.capabilityCode)
    if (existing) {
      // La inclusión individual es más informativa que la herencia si ambas
      // aparecen por datos anteriores a la restricción única.
      if (source === "override") existing.source = "override"
    } else {
      member.matchedCapabilities.push({
        code: row.capabilityCode,
        name: row.capabilityName,
        source,
      })
    }
    member.matchedCapabilities.sort((left, right) => left.code.localeCompare(right.code))
    byWorker.set(row.workerId, member)
  }
  for (const row of inheritedRows) addRow(row, "position")
  for (const row of includedRows) addRow(row, "override")

  const members = [...byWorker.values()].sort((left, right) =>
    left.workerName.localeCompare(right.workerName) || left.workerId.localeCompare(right.workerId))
  return { ...capabilityRosterSummary(codes, members.length), members }
}

/** Lo que dice el padrón por capacidad según cuántos trabajadores lo componen. */
function capabilityRosterSummary(codes: string[], count: number): PdtpSubjectRosterSummary {
  return {
    source: "trabajadores_capacidad",
    status: count > 0 ? "resolved" : "pending_classification",
    count,
    capabilityCodes: codes,
    explanation: count > 0
      ? `${countOf(count, "trabajador activo", "trabajadores activos")} de la faena ${count === 1 ? "cumple" : "cumplen"} al menos una capacidad configurada.`
      : "La faena no tiene trabajadores activos clasificados con las capacidades configuradas.",
  }
}

const CAPABILITY_NOT_CONFIGURED: PdtpSubjectRosterSummary = {
  source: "trabajadores_capacidad",
  status: "not_configured",
  count: 0,
  capabilityCodes: [],
  explanation: "La actividad no tiene capacidades configuradas para construir su padrón.",
}

/** Lo que dice el padrón de una fuente que sólo cuenta sujetos. */
function countRosterSummary(source: PdtpSubjectSource, count: number): PdtpSubjectRosterSummary {
  return {
    source,
    status: count > 0 ? "resolved" : "pending_classification",
    count,
    capabilityCodes: [],
    explanation: `${countOf(count, "sujeto resuelto", "sujetos resueltos")} desde la fuente ${source}.`,
  }
}

/**
 * Resuelve el padrón junto con evidencia entendible por una pantalla o reporte.
 * Las fuentes históricas conservan su contrato de conteo; la fuente de
 * capacidades añade la nómina nominal y el origen de cada coincidencia.
 */
export async function resolvePdtpSubjectRoster(
  source: string | null,
  worksiteId: string,
  period: PdtpSubjectPeriod,
  options: PdtpSubjectRosterOptions = {},
): Promise<PdtpSubjectRosterResolution | null> {
  if (source === "trabajadores_capacidad") {
    return resolveCapabilityRoster(worksiteId, options.capabilityCodes)
  }

  let count: number | null = null
  switch (source) {
    case "dotacion": count = await countDotacion(worksiteId); break
    case "extintores": count = await countExtintores(worksiteId); break
    case "expuestos_ges": count = await countExpuestosGes(worksiteId); break
    case "equipos": count = await countEquipos(worksiteId); break
    case "trabajadores_nuevos": count = await countTrabajadoresNuevos(worksiteId, period); break
    default: return null
  }
  return { ...countRosterSummary(source, count), members: [] }
}

export type PdtpNominalRosterMember = {
  /** `worker:<id>`: la misma identidad que llevan las ejecuciones nominales. */
  subjectKey: string
  workerId: string
  label: string
}

export type PdtpNominalRoster = {
  /**
   * `not_nominal`: la fuente sólo cuenta sujetos (extintores, GES, equipos,
   * trabajadores nuevos) y no puede decir quiénes son. Una cobertura por
   * personas distintas no se puede medir contra ella.
   */
  status: PdtpSubjectRosterResolution["status"] | "not_nominal"
  members: PdtpNominalRosterMember[]
}

/**
 * El padrón de una cobertura por personas distintas: quiénes son, no cuántos.
 *
 * Sólo las fuentes con identidades —`dotacion` y `trabajadores_capacidad`—
 * tienen padrón nominal; es lo que permite intersectar a las personas que
 * acreditaron con las que hoy deben estar capacitadas (una persona dada de
 * baja deja el numerador y el denominador a la vez). El padrón se lee vigente:
 * `workers` no guarda fechas de alta ni de baja, así que `asOf` queda en la
 * firma para cuando exista esa historia y hoy no cambia el resultado.
 *
 * No toca las funciones de conteo: el indicador histórico sigue usándolas.
 */
export async function resolvePdtpNominalRoster(input: {
  subjectSource: string | null
  capabilityCodes?: readonly string[] | null
  worksiteId: string
  asOf?: string
}): Promise<PdtpNominalRoster> {
  if (input.subjectSource === "trabajadores_capacidad") {
    const roster = await resolveCapabilityRoster(input.worksiteId, input.capabilityCodes)
    return {
      status: roster.status,
      members: roster.members.map((member) => ({
        subjectKey: pdtpWorkerSubjectKey(member.workerId),
        workerId: member.workerId,
        label: member.workerName,
      })),
    }
  }
  if (input.subjectSource === "dotacion") {
    const rows = await db.select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName })
      .from(workers)
      .where(and(eq(workers.worksiteId, input.worksiteId), eq(workers.isActive, true)))
    const members = rows
      .map((row) => ({ subjectKey: pdtpWorkerSubjectKey(row.id), workerId: row.id, label: `${row.firstName} ${row.lastName}`.trim() }))
      .sort((left, right) => left.label.localeCompare(right.label) || left.workerId.localeCompare(right.workerId))
    return { status: members.length > 0 ? "resolved" : "pending_classification", members }
  }
  return { status: "not_nominal", members: [] }
}

/**
 * Resuelve el padrón de una fuente. Devuelve `0` cuando el registro está vacío,
 * y quien llama decide qué hacer con eso — `compliance.ts` cae a la cantidad
 * planificada, porque un padrón de cero haría desaparecer la actividad del
 * denominador y eso premia el no configurar.
 */
export async function resolvePdtpSubjectCount(
  source: string | null,
  worksiteId: string,
  period: PdtpSubjectPeriod,
  options: PdtpSubjectRosterOptions = {},
): Promise<number | null> {
  return (await resolvePdtpSubjectRoster(source, worksiteId, period, options))?.count ?? null
}

/**
 * I12: el padrón de varias faenas y actividades con una consulta por fuente.
 *
 * Antes el indicador preguntaba por cada actividad de cobertura en cada faena,
 * y por las de flujo además mes por mes (12 consultas por actividad y faena).
 * Acá cada fuente pedida se cuenta **agrupada por faena** —y la de flujo, por
 * faena y mes— con las mismas condiciones que `resolvePdtpSubjectRoster`; las
 * de capacidad, una vez por conjunto de capacidades. `get` devuelve lo mismo
 * que `resolvePdtpSubjectRoster` sin la nómina nominal (`members`), que el
 * indicador no usa. Lo fija `pdtp-compliance-performance.test.ts`.
 */
export type PdtpSubjectRosterBatch = {
  get(
    source: string | null,
    worksiteId: string,
    period: PdtpSubjectPeriod,
    options?: PdtpSubjectRosterOptions,
  ): PdtpSubjectRosterSummary | null
}

export async function loadPdtpSubjectRosterBatch(
  requests: ReadonlyArray<{ source: string | null; capabilityCodes?: readonly string[] | null }>,
  worksiteIds: readonly string[],
  year: number,
): Promise<PdtpSubjectRosterBatch> {
  const worksites = [...new Set(worksiteIds)]
  const sources = new Set(requests.map((request) => request.source).filter((source): source is string => source !== null))
  const codeSets = new Map<string, string[]>()
  for (const request of requests) {
    if (request.source !== "trabajadores_capacidad") continue
    const codes = normalizeCapabilityCodes(request.capabilityCodes)
    if (codes.length > 0) codeSets.set(codes.join(","), codes)
  }
  const countsBySource = new Map<string, Map<string, number>>()
  const flowCounts = new Map<string, number>()
  const capabilityCounts = new Map<string, Map<string, number>>()
  const tally = (rows: Array<{ worksiteId: string | null; count: number }>) =>
    new Map(rows.filter((row) => row.worksiteId !== null).map((row) => [row.worksiteId!, row.count]))

  if (worksites.length > 0) {
    await Promise.all([
      sources.has("dotacion") && db.select({ worksiteId: workers.worksiteId, count: sql<number>`count(*)::int` }).from(workers)
        .where(and(inArray(workers.worksiteId, worksites), eq(workers.isActive, true)))
        .groupBy(workers.worksiteId)
        .then((rows) => countsBySource.set("dotacion", tally(rows))),
      sources.has("extintores") && db.select({ worksiteId: preventionEmergencyResources.worksiteId, count: sql<number>`count(*)::int` })
        .from(preventionEmergencyResources)
        .innerJoin(preventionEmergencyResourceTypes, eq(preventionEmergencyResourceTypes.id, preventionEmergencyResources.typeId))
        .where(and(
          inArray(preventionEmergencyResources.worksiteId, worksites),
          eq(preventionEmergencyResourceTypes.resourceClass, "extinguisher"),
          sql`${preventionEmergencyResources.status} <> 'out_of_service'`,
        ))
        .groupBy(preventionEmergencyResources.worksiteId)
        .then((rows) => countsBySource.set("extintores", tally(rows))),
      sources.has("expuestos_ges") && db.select({
        worksiteId: preventionExposureGroups.worksiteId,
        count: sql<number>`count(distinct ${preventionExposureGroupMembers.workerId})::int`,
      })
        .from(preventionExposureGroupMembers)
        .innerJoin(preventionExposureGroups, eq(preventionExposureGroups.id, preventionExposureGroupMembers.groupId))
        .where(and(inArray(preventionExposureGroups.worksiteId, worksites), expuestosGesMembership(todayInChile())))
        .groupBy(preventionExposureGroups.worksiteId)
        .then((rows) => countsBySource.set("expuestos_ges", tally(rows))),
      sources.has("equipos") && db.select({ worksiteId: fuelVehicles.worksiteId, count: sql<number>`count(*)::int` }).from(fuelVehicles)
        .where(and(inArray(fuelVehicles.worksiteId, worksites), eq(fuelVehicles.isActive, true)))
        .groupBy(fuelVehicles.worksiteId)
        .then((rows) => countsBySource.set("equipos", tally(rows))),
      // Flujo: el mes sale de los mismos límites por mes que la consulta
      // individual (`monthBounds`, comparación de texto en la base); una fecha
      // que no cae en ningún mes queda sin cubeta y no se cuenta, igual que
      // antes.
      sources.has("trabajadores_nuevos") && (() => {
        const months = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, ...monthBounds({ year, month: index + 1 }) }))
        const bucket = sql<number | null>`case ${sql.join(months.map(({ month, from, to }) =>
          sql`when ${sstEvaluations.fechaEvaluacion} >= ${from} and ${sstEvaluations.fechaEvaluacion} <= ${to} then ${month}::int`), sql` `)} end`
        return db.select({
          worksiteId: sstEvaluations.worksiteId,
          month: bucket,
          count: sql<number>`count(distinct ${sstEvaluations.workerId})::int`,
        })
          .from(sstEvaluations)
          .where(and(
            inArray(sstEvaluations.worksiteId, worksites),
            eq(sstEvaluations.definicionCode, "trabajador_nuevo"),
            eq(sstEvaluations.estado, "cerrado"),
            gte(sstEvaluations.fechaEvaluacion, months[0]!.from),
            lte(sstEvaluations.fechaEvaluacion, months[11]!.to),
          ))
          // Por posición: la expresión del mes lleva parámetros y no se puede repetir tal cual.
          .groupBy(sql`1`, sql`2`)
          .then((rows) => {
            for (const row of rows) {
              if (row.month !== null) flowCounts.set(`${row.worksiteId}:${Number(row.month)}`, row.count)
            }
          })
      })(),
      ...[...codeSets.entries()].map(async ([key, codes]) => {
        capabilityCounts.set(key, await countCapabilityRosterByWorksite(worksites, codes))
      }),
    ])
  }

  return {
    get(source, worksiteId, period, options = {}) {
      if (source === "trabajadores_capacidad") {
        const codes = normalizeCapabilityCodes(options.capabilityCodes)
        if (codes.length === 0) return CAPABILITY_NOT_CONFIGURED
        const counts = capabilityCounts.get(codes.join(","))
        if (!counts) throw new Error(`Padrón por capacidad no cargado: ${codes.join(",")}.`)
        return capabilityRosterSummary(codes, counts.get(worksiteId) ?? 0)
      }
      if (source === null || !(PDTP_SUBJECT_SOURCES as readonly string[]).includes(source)) return null
      if (!sources.has(source) || !worksites.includes(worksiteId)) {
        throw new Error(`Padrón no cargado: ${source} en ${worksiteId}.`)
      }
      if (source === "trabajadores_nuevos") {
        if (period.year !== year) throw new Error(`Padrón de flujo cargado para ${year}, no para ${period.year}.`)
        return countRosterSummary(source, flowCounts.get(`${worksiteId}:${period.month}`) ?? 0)
      }
      return countRosterSummary(source as PdtpSubjectSource, countsBySource.get(source)?.get(worksiteId) ?? 0)
    },
  }
}

/**
 * Cuántos trabajadores de cada faena componen el padrón por capacidad: las
 * mismas dos ramas que `resolveCapabilityRoster` (herencia de cargo sin
 * override, e inclusiones individuales), unidas por trabajador.
 */
async function countCapabilityRosterByWorksite(worksiteIds: string[], codes: string[]): Promise<Map<string, number>> {
  const [inheritedRows, includedRows] = await Promise.all([
    db.select({ workerId: workers.id, worksiteId: workers.worksiteId })
      .from(workers)
      .innerJoin(workerPositions, eq(workerPositions.id, workers.positionId))
      .innerJoin(workerPositionCapabilities, eq(workerPositionCapabilities.positionId, workers.positionId))
      .innerJoin(workerCapabilities, eq(workerCapabilities.id, workerPositionCapabilities.capabilityId))
      .leftJoin(workerCapabilityOverrides, and(
        eq(workerCapabilityOverrides.workerId, workers.id),
        eq(workerCapabilityOverrides.capabilityId, workerCapabilities.id),
      ))
      .where(and(
        inArray(workers.worksiteId, worksiteIds),
        eq(workers.isActive, true),
        eq(workerCapabilities.isActive, true),
        inArray(workerCapabilities.code, codes),
        isNull(workerCapabilityOverrides.id),
      )),
    db.select({ workerId: workers.id, worksiteId: workers.worksiteId })
      .from(workerCapabilityOverrides)
      .innerJoin(workers, eq(workers.id, workerCapabilityOverrides.workerId))
      .innerJoin(workerCapabilities, eq(workerCapabilities.id, workerCapabilityOverrides.capabilityId))
      .leftJoin(workerPositions, eq(workerPositions.id, workers.positionId))
      .where(and(
        inArray(workers.worksiteId, worksiteIds),
        eq(workers.isActive, true),
        eq(workerCapabilities.isActive, true),
        eq(workerCapabilityOverrides.mode, "include"),
        inArray(workerCapabilities.code, codes),
      )),
  ])
  const workersBySite = new Map<string, Set<string>>()
  for (const row of [...inheritedRows, ...includedRows]) {
    if (!row.worksiteId) continue
    const set = workersBySite.get(row.worksiteId) ?? new Set<string>()
    set.add(row.workerId)
    workersBySite.set(row.worksiteId, set)
  }
  return new Map([...workersBySite.entries()].map(([worksiteId, set]) => [worksiteId, set.size]))
}
