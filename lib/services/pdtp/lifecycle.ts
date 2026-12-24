import { and, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { pdtpActivities, pdtpActivitySchedule, pdtpPrograms } from "@/db/schema"
import { logger } from "@/lib/logger"
import { notifyAfterCommit } from "@/lib/services/notification-create"
import { notifyPdtpPendingApproval, type PdtpPendingApprovalArgs } from "./approval-notify"
import { countOf, todayInChile } from "@/lib/utils"
import { addPdtpChangeLogEntry } from "./helpers"
import { handoverPdtpWorksiteAssignees } from "./assignees"
import { handoverPdtpOperationalLayer } from "./operational-handover"
import { computePdtpProgramContentDigest, computePdtpProgramContentDigestForStoredVersion } from "./content-digest"
import { assertPdtpFulfillmentCoverage, type PdtpCoverageScope, type PdtpFulfillmentCoverageIssue } from "./fulfillment"
import {
  assertAllRequiredPdtpApprovalStepsApproved,
  decidePdtpApprovalStep,
  ensureDefaultPdtpApprovalSteps,
  listPdtpApprovalProgress,
} from "./approval-flow"
import { materializePdtpScheduledInstances, programRange } from "./scheduled-instances"
import { expandPdtpScheduleDefinition, hasPdtpOwnCalendar } from "./schedule-definition"
import { pdtpActivityDisplayTitleSql } from "./activity-title-sql"
import { isPdtpLegalFolderActivity, listPdtpActivityDocumentRequirements } from "./document-requirements"
import { sweepPdtpLegalFolders } from "@/lib/services/pdtp-adapters/legal-folder-connector"
import { reconcilePdtpTriggerEvents } from "./trigger-events"
import { declaresPdtpWorksites, listPdtpProgramOperatingWorksiteIds } from "./worksites"
import { enqueueGeneratedDocumentTx } from "@/lib/services/generated-documents/enqueue"
import { pdtpRe36EntityId } from "@/lib/services/generated-documents/kinds"
import { getPdtpMiperGateBlockers } from "./miper-coverage"
import {
  minimumContentLabel,
  normalizeMinimumContentCoverage,
  normalizeMinimumContentReasons,
  reviewMinimumContent,
  type MinimumContentCandidate,
  type MinimumContentRow,
} from "@/lib/prevention/pdtp/minimum-content"
import { parseLegalRepresentativeDeclaration } from "@/lib/prevention/pdtp/legal-representative"
import { isIncompletePdtpDemandActivity, needsPdtpScheduleDecision, PDTP_WORKSITES_BLOCKER } from "@/lib/prevention/pdtp/submit-requirements"

/**
 * Qué clasificaciones de la compuerta 81/81 frenan el ciclo de vida, con el
 * texto con que se le nombran al operador. Ser clave de este mapa ES ser
 * bloqueante: así la etiqueta y la regla no pueden separarse.
 *
 * Sólo están las dos que se arreglan DENTRO del programa: una actividad sin
 * mecanismo de acreditación clasificado (o cuyo destino todavía cae a la
 * planilla genérica) no tiene dónde cumplirse, y una cuyo responsable no mapea
 * a un rol real o cuyo destino no tiene un ejecutor acreditador válido no tiene
 * quién la cumpla. Ninguna se resuelve fuera del PDTP, así que dejarlas pasar
 * sería prometer trabajo imposible.
 *
 * El resto se informa y no frena nada. `config_required`, `instrument_required`
 * y `link_required` apuntan a instrumentos EXTERNOS —un curso, una plantilla,
 * una campaña, un plan de emergencia, un mapa de riesgos— que se crean, se
 * aprueban y se vinculan después de firmar, sin invalidar el contenido firmado
 * (los vínculos viven fuera de la huella). Exigirlos para activar dejaba
 * el programa inutilizable hasta tener el catálogo completo, cuando lo que
 * corresponde es lo contrario: se activa y se usa, y esas actividades
 * simplemente no acreditan cumplimiento mientras su instrumento no exista o no
 * esté vigente. `decision_required` nunca frena nada.
 */
const BLOCKING_COVERAGE_LABELS = {
  code_gap: "sin definir cómo se comprueba que se cumplió",
  destination_not_configured: "sin definir dónde se registra",
  // Cubre los dos casos que la compuerta clasifica igual: el responsable no
  // mapea a ningún rol, o mapea a uno que no tiene permiso en el módulo
  // donde el trabajo se registra. Decir sólo "no mapea a un rol real" mentía
  // en el segundo caso, que es el más común.
  permission_gap: "sin un responsable que pueda registrar el cumplimiento",
  executor_required: "sin definir quién puede registrarla",
  executor_permission_gap: "cuyos responsables no tienen permiso para registrarla",
} satisfies Partial<Record<PdtpFulfillmentCoverageIssue["status"], string>>

type BlockingCoverageStatus = keyof typeof BLOCKING_COVERAGE_LABELS

/**
 * Si esta clasificación frena el envío a revisión y la activación. Se exporta
 * porque el preflight de cableado (`scripts/preflight-pdtp-accreditation-wiring.ts`)
 * tenía la misma regla escrita a mano y las dos copias se separaron en cuanto
 * ésta cambió.
 */
export function pdtpCoverageIssueBlocksLifecycle(
  status: PdtpFulfillmentCoverageIssue["status"],
): status is BlockingCoverageStatus {
  return Object.hasOwn(BLOCKING_COVERAGE_LABELS, status)
}

function groupCoverageIssuesByStatus(issues: PdtpFulfillmentCoverageIssue[]): [PdtpFulfillmentCoverageIssue["status"], number[]][] {
  const byStatus = new Map<PdtpFulfillmentCoverageIssue["status"], number[]>()
  for (const issue of issues) {
    const list = byStatus.get(issue.status) ?? []
    list.push(issue.n)
    byStatus.set(issue.status, list)
  }
  return [...byStatus.entries()]
}

/** Agrupa los problemas bloqueantes de la compuerta 81/81 en mensajes
 *  legibles, uno por clasificación, en el mismo estilo que los otros
 *  bloqueadores de envío. La misma lista frena el envío a revisión y la
 *  activación: antes eran dos funciones que sólo se diferenciaban en si
 *  `instrument_required` contaba, y ya no cuenta en ninguna de las dos. */
function fulfillmentCoverageBlockers(issues: PdtpFulfillmentCoverageIssue[]): string[] {
  if (issues.length === 0) return []
  const messages: string[] = []
  for (const [status, numbers] of groupCoverageIssuesByStatus(issues)) {
    if (!pdtpCoverageIssueBlocksLifecycle(status)) continue
    messages.push(`${countOf(numbers.length, "actividad", "actividades")} ${BLOCKING_COVERAGE_LABELS[status]}: N°${numbers.join(", N°")}.`)
  }
  return messages
}

function lifecycleReason(value: string, label: string): string {
  const reason = value.trim()
  if (reason.length < 10) throw new Error(`${label} debe tener al menos 10 caracteres.`)
  if (reason.length > 3000) throw new Error(`${label} no puede superar 3000 caracteres.`)
  return reason
}

async function requireProgram(programId: string) {
  const [program] = await db.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
  if (!program) throw new Error("Programa PDTP no encontrado.")
  return program
}

export async function getActivePdtpProgram(year: number) {
  const [program] = await db.select().from(pdtpPrograms).where(
    and(eq(pdtpPrograms.year, year), eq(pdtpPrograms.status, "active")),
  ).orderBy(desc(pdtpPrograms.version)).limit(1)
  return program ?? null
}

/** PREV-C03.7: ver `operational-years.ts`. */
export { getPdtpOperationalYears } from "./operational-years"

type PdtpActivityRow = typeof pdtpActivities.$inferSelect

/**
 * Requisitos de contenido para enviar un programa a revisión, en el mismo orden
 * en que se comunican al operador.
 *
 * Vive aparte de la transacción porque la tarjeta de estado necesita mostrar el
 * bloqueo ANTES de que el envío falle: la regla es una sola, consultada desde
 * los dos lados.
 */
export function pdtpSubmitReviewBlockers(activities: PdtpActivityRow[]): string[] {
  // Una actividad retirada no participa del contenido que se revisa ni se
  // ejecuta: exigirle SLA o clasificación bloquearía el envío para siempre,
  // porque nadie vuelve a tocar una actividad ya retirada (hallazgo real: las
  // N°12, 14 y 21 quedaron retiradas con `needs_review` sin resolver y
  // bloqueaban el envío del programa 2026-09-02).
  const active = activities.filter((activity) => activity.status === "active")
  if (active.length === 0) return ["Agrega al menos una actividad antes de enviar el programa a revisión."]

  const blockers: string[] = []
  const unresolvedScheduleClassifications = active.filter(needsPdtpScheduleDecision)
  if (unresolvedScheduleClassifications.length > 0) {
    const n = unresolvedScheduleClassifications.length
    blockers.push(
      `${countOf(n, "actividad", "actividades")} aún ${n === 1 ? "requiere" : "requieren"} confirmar cuándo ${n === 1 ? "se realiza" : "se realizan"}. ` +
      "Clasifícalas como periódicas, a demanda o por evento antes de enviar el programa a revisión.",
    )
  }
  const incompleteDemandActivities = active.filter(isIncompletePdtpDemandActivity)
  if (incompleteDemandActivities.length > 0) {
    const n = incompleteDemandActivities.length
    blockers.push(
      `${countOf(n, "actividad", "actividades")} a demanda o por evento ${n === 1 ? "necesita" : "necesitan"} plazo, evidencia y, si es por evento, qué lo dispara.`,
    )
  }
  return blockers
}

/**
 * M-14 (auditoría 2026-09-28): una actividad periódica sin ninguna celda
 * planificada no entra al denominador y nadie lo nota: queda fuera del
 * cumplimiento en silencio. Se avisa en la tarjeta del programa antes de
 * enviarlo a revisión; no bloquea, porque puede ser deliberado (una actividad
 * que se planificará en la revisión de mitad de año).
 */
export async function getPdtpUnplannedScheduledWarnings(programId: string, client: Tx | typeof db = db): Promise<string[]> {
  const activities = await client.select().from(pdtpActivities).where(eq(pdtpActivities.programId, programId))
  const scheduled = activities.filter((activity) => activity.status === "active" && activity.scheduleMode === "scheduled")
  if (scheduled.length === 0) return []
  const planned = await client.selectDistinct({ activityId: pdtpActivitySchedule.activityId })
    .from(pdtpActivitySchedule)
    .where(and(inArray(pdtpActivitySchedule.activityId, scheduled.map((activity) => activity.id)), gt(pdtpActivitySchedule.plannedQuantity, 0)))
  const withCells = new Set(planned.map((row) => row.activityId))
  const [program] = await client.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
  const range = program ? programRange(program) : null
  // Con calendario propio mandan sus fechas: unas celdas sobrantes no cuentan.
  const unplanned = scheduled.filter((activity) => range && hasPdtpOwnCalendar(activity.scheduleDefinition)
    ? !hasPdtpScheduledDates(activity, range)
    : !withCells.has(activity.id))
  if (unplanned.length === 0) return []
  const list = unplanned.slice(0, 10).map((activity) => `N°${activity.n}`).join(", ")
  return [`${countOf(unplanned.length, "actividad periódica", "actividades periódicas")} no ${unplanned.length === 1 ? "tiene" : "tienen"} ninguna semana planificada (${list}${unplanned.length > 10 ? ", …" : ""}). Planifícalas o clasifícalas como a demanda antes de enviar el programa a revisión.`]
}

/** Una definición guardada que no se puede leer cuenta como «sin fechas»: este aviso no puede tumbar la página. */
function hasPdtpScheduledDates(activity: PdtpActivityRow, range: { startDate: string; endDate: string }): boolean {
  try {
    return expandPdtpScheduleDefinition(activity.scheduleDefinition!, range)
      .some((occurrence) => occurrence.plannedQuantity > 0)
  } catch (error) {
    logger.warn("[pdtp] Programación ilegible al revisar actividades sin fechas", { activityId: activity.id, error })
    return false
  }
}

/**
 * La carpeta de requisitos legales (N°19) se acredita cuando la faena tiene
 * vigentes los documentos que la actividad declara. Sin lista, "la carpeta
 * está completa" es trivialmente cierto y la actividad se acreditaría sola cada
 * mes; con un tipo inactivo, nadie puede cargar ese documento y el mes nunca
 * se acredita. Las dos cosas se frenan antes de firmar.
 */
export async function getPdtpLegalFolderBlockers(activities: PdtpActivityRow[], client: Tx | typeof db = db): Promise<string[]> {
  const folderActivities = activities.filter((activity) => activity.status === "active" && isPdtpLegalFolderActivity(activity))
  if (folderActivities.length === 0) return []
  const requirements = await listPdtpActivityDocumentRequirements(folderActivities.map((activity) => activity.id), client)
  const blockers: string[] = []
  for (const activity of folderActivities) {
    const own = requirements.filter((requirement) => requirement.activityId === activity.id)
    if (own.length === 0) {
      blockers.push(`La actividad N°${activity.n} no declara qué documentos debe contener la carpeta de requisitos legales.`)
    } else if (own.some((requirement) => !requirement.documentTypeIsActive)) {
      blockers.push(`La carpeta de la actividad N°${activity.n} exige un tipo documental inactivo; reactívalo o quítalo de la carpeta.`)
    }
  }
  return blockers
}

/**
 * PDTP-003: sin faenas ni declaración de que aplica a todas, el programa no se
 * puede activar. Se exige ya al enviarlo a revisión: antes se juntaban las dos
 * firmas y recién al activar aparecía el problema, con el contenido congelado.
 * Además la compuerta de la MIPER es por faena, así que sin faenas no exigía nada.
 */
export async function getPdtpWorksiteScopeBlockers(programId: string, client: Tx | typeof db = db): Promise<string[]> {
  return await declaresPdtpWorksites(programId, client) ? [] : [PDTP_WORKSITES_BLOCKER]
}

/** Los motivos por los que hoy no se puede enviar el programa a revisión. */
export async function getPdtpSubmitReviewBlockers(
  programId: string,
  /** Faenas visibles para quien mira: las MIPER de las demás se resumen sin nombrarlas. */
  visibleWorksiteIds: "all" | readonly string[] = "all",
): Promise<string[]> {
  const activities = await db.select().from(pdtpActivities).where(eq(pdtpActivities.programId, programId))
  const coverageIssues = await assertPdtpFulfillmentCoverage(programId)
  return [
    ...pdtpSubmitReviewBlockers(activities),
    ...await getPdtpLegalFolderBlockers(activities),
    ...fulfillmentCoverageBlockers(coverageIssues),
    ...await getPdtpWorksiteScopeBlockers(programId),
    // PRG-01: la MIPER vigente de cada faena debe quedar cubierta por el programa.
    ...await getPdtpMiperGateBlockers(programId, db, visibleWorksiteIds),
  ]
}

/**
 * PRG-03: contenido mínimo de los arts. 8, 13 y 16 DS 44, una fila por
 * elemento («Incluido» o «Falta»). Es una advertencia, nunca un bloqueo.
 *
 * `activities` son las vigentes del programa, para que quien lo envía diga cuál
 * cubre un elemento que el número no reconoce (F126).
 */
export async function getPdtpMinimumContentReview(
  programId: string,
): Promise<{ rows: MinimumContentRow[]; activities: MinimumContentCandidate[] }> {
  const activities = await db
    .select({ id: pdtpActivities.id, n: pdtpActivities.n, status: pdtpActivities.status, title: pdtpActivityDisplayTitleSql })
    .from(pdtpActivities).where(eq(pdtpActivities.programId, programId))
    // La recién creada lleva el N° más alto y es la que se viene a indicar.
    .orderBy(desc(pdtpActivities.n))
  return {
    rows: reviewMinimumContent(activities),
    activities: activities.filter((activity) => activity.status === "active").map(({ id, n, title }) => ({ id, n, title })),
  }
}

export type PdtpCoverageReport = {
  /** Actividades activas del programa: el denominador de la compuerta. */
  total: number
  /** Las que no tienen ningún problema declarado. */
  ready: number
  /** Problemas agrupados por clasificación, cada uno con sus actividades. */
  groups: Array<{
    status: PdtpFulfillmentCoverageIssue["status"]
    /**
     * `true` sólo para lo que se arregla dentro del programa —`code_gap`,
     * `destination_not_configured`, `permission_gap` y la configuración de ejecutores— y frena por igual el
     * envío a revisión y la activación.
     * Ver `pdtpCoverageIssueBlocksLifecycle`. Lo demás se muestra para que el operador
     * distinga pendientes de configuración de flujos segregados ya válidos.
     */
    blocks: boolean
    issues: PdtpFulfillmentCoverageIssue[]
  }>
}

/**
 * Orden de presentación de las clasificaciones, de más a menos urgente.
 *
 * Acá había un `COVERAGE_STATUS_LABELS` con el nombre visible de cada grupo, y
 * el informe los ordenaba alfabéticamente por ese texto — o sea, el orden en
 * pantalla dependía de con qué letra empezaba la frase. Los nombres se mudaron
 * a la UI (`habilitacion/readiness-copy.ts`): un servicio que corre dentro de
 * las compuertas de ciclo de vida no debería tener que editarse para ajustar
 * una redacción. Lo que sí es de dominio, y se queda, es **qué tan grave es
 * cada cosa**.
 */
const COVERAGE_STATUS_SEVERITY: PdtpFulfillmentCoverageIssue["status"][] = [
  // Frenan el ciclo de vida. Dentro del bloque, primero lo que no tiene
  // arreglo posible sin tocar el catálogo de actividades.
  "code_gap",
  "destination_not_configured",
  "permission_gap",
  "executor_required",
  "executor_permission_gap",
  // No frenan, pero la actividad no acredita mientras sigan así. Falta vincular
  // va primero: es lo único que se resuelve sin salir del flujo («Vincular») y
  // lo que más pesa en el día a día de Prevención.
  "link_required",
  "config_required",
  "instrument_required",
  "decision_required",
  // Confirmaciones positivas, al final.
  "segregated_valid",
  "ready",
]

function coverageSeverityRank(status: PdtpFulfillmentCoverageIssue["status"]): number {
  const rank = COVERAGE_STATUS_SEVERITY.indexOf(status)
  return rank === -1 ? COVERAGE_STATUS_SEVERITY.length : rank
}

/**
 * El informe por actividad de la compuerta, para mostrarlo antes de decidir la
 * activación. `getPdtpSubmitReviewBlockers` colapsa lo mismo a una línea por
 * clasificación —es lo que cabe en un mensaje de error—, así que sin esto la
 * clasificación existía en el tipo y había que leer la base actividad por
 * actividad. El ciclo de vida consulta la cobertura completa; las vistas
 * autenticadas pueden pasar el alcance visible para no revelar nombres de
 * faenas fuera de los permisos del usuario.
 */
export async function getPdtpCoverageReport(
  programId: string,
  options?: PdtpCoverageScope,
): Promise<PdtpCoverageReport> {
  const [activities, issues] = await Promise.all([
    db.select({ id: pdtpActivities.id }).from(pdtpActivities)
      .where(and(eq(pdtpActivities.programId, programId), eq(pdtpActivities.status, "active"))),
    assertPdtpFulfillmentCoverage(programId, db, options),
  ])
  const byStatus = new Map<PdtpFulfillmentCoverageIssue["status"], PdtpFulfillmentCoverageIssue[]>()
  for (const issue of issues) {
    const list = byStatus.get(issue.status) ?? []
    list.push(issue)
    byStatus.set(issue.status, list)
  }
  // `segregated_valid` es una confirmación positiva del contrato, no una
  // brecha. Se muestra en el desglose, pero no reduce el contador de listas.
  const withIssues = new Set(issues
    .filter((issue) => issue.status !== "segregated_valid")
    .map((issue) => issue.n))
  return {
    total: activities.length,
    ready: activities.length - withIssues.size,
    groups: [...byStatus.entries()]
      .map(([status, list]) => ({
        status,
        blocks: pdtpCoverageIssueBlocksLifecycle(status),
        issues: [...list].sort((a, b) => a.n - b.n),
      }))
      // Lo que frena el ciclo de vida primero, y dentro de cada bloque por
      // gravedad declarada — no por la inicial de su nombre.
      .sort((a, b) => Number(b.blocks) - Number(a.blocks) || coverageSeverityRank(a.status) - coverageSeverityRank(b.status)),
  }
}

/** Sólo le pasa a un programa enviado antes de que las faenas se exigieran al enviar: ya no se puede editar. */
export const PDTP_ACTIVATE_WITHOUT_WORKSITES = "El programa no declara faenas ni alcance corporativo (todas las faenas), y ya no se puede editar. "
  + "Archívalo y crea de nuevo el programa del año eligiendo sus faenas."

export async function submitPdtpProgramForReview(
  programId: string,
  userId: string,
  options: {
    minimumContentReasons?: Record<string, string>
    /** F126: actividad del programa que cubre cada elemento, declarada por quien envía. */
    minimumContentCoverage?: Record<string, string>
    /** T1-9: faenas visibles para quien envía; el mensaje de la MIPER no nombra las demás. */
    visibleWorksiteIds?: "all" | readonly string[]
  } = {},
) {
  // PD-3: el aviso al primer aprobador sale sólo de un envío nuevo (no de una
  // repetición idempotente) y después del commit.
  let firstApproverNotice: PdtpPendingApprovalArgs | null = null
  const submitted = await db.transaction(async (tx) => {
    const [program] = await tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
    if (!program) throw new Error("Programa PDTP no encontrado.")
    if (program.status === "in_review" && program.reviewStartedByUserId === userId && program.contentDigest) return program
    if (program.status !== "draft") throw new Error("Solo se pueden enviar a revisión programas en estado borrador.")
    if (program.approvedByJdprUserId || program.approvedByLegalUserId || program.contentDigest) {
      throw new Error("El borrador contiene firmas o una revisión previa y no puede reutilizarse.")
    }

    const activities = await tx.select().from(pdtpActivities)
      .where(eq(pdtpActivities.programId, programId))
    const [firstBlocker] = pdtpSubmitReviewBlockers(activities)
    // Se lanza sólo el primero: el mensaje viaja como texto único al operador y
    // concatenarlos lo dejaría fuera del límite de un error mostrable. El
    // mismo orden que `getPdtpSubmitReviewBlockers`: calendario/SLA antes que
    // la compuerta 81/81, porque un programa con clasificación pendiente tiene
    // un problema más básico que su cobertura de destinos.
    if (firstBlocker) throw new Error(firstBlocker)
    const [firstFolderBlocker] = await getPdtpLegalFolderBlockers(activities, tx)
    if (firstFolderBlocker) throw new Error(firstFolderBlocker)
    const [firstCoverageBlocker] = fulfillmentCoverageBlockers(await assertPdtpFulfillmentCoverage(programId, tx))
    if (firstCoverageBlocker) throw new Error(firstCoverageBlocker)
    const [scopeBlocker] = await getPdtpWorksiteScopeBlockers(programId, tx)
    if (scopeBlocker) throw new Error(scopeBlocker)
    // PRG-01 (art. 8 inc. 1 DS 44): sin MIPER vigente o con riesgos Importantes
    // e Intolerables sin medida vinculada a una actividad, no se envía.
    const miperBlockers = await getPdtpMiperGateBlockers(programId, tx, options.visibleWorksiteIds ?? "all")
    if (miperBlockers.length > 0) throw new Error(miperBlockers.join(" "))

    const steps = await ensureDefaultPdtpApprovalSteps(programId, tx)
    if (steps.length === 0) throw new Error("El programa debe tener al menos un paso de aprobación.")
    const { digest, snapshot } = await computePdtpProgramContentDigest(programId, tx)
    const now = new Date().toISOString()
    const [updated] = await tx.update(pdtpPrograms)
      .set({
        status: "in_review",
        contentDigest: digest,
        reviewSnapshotJson: snapshot,
        reviewStartedByUserId: userId,
        reviewStartedAt: now,
        updatedAt: now,
      })
      .where(and(
        eq(pdtpPrograms.id, programId),
        eq(pdtpPrograms.status, "draft"),
        eq(pdtpPrograms.contentVersion, program.contentVersion),
        eq(pdtpPrograms.updatedAt, program.updatedAt),
        isNull(pdtpPrograms.approvedByJdprUserId),
        isNull(pdtpPrograms.contentDigest),
      ))
      .returning()
    if (!updated) throw new Error("El programa cambió mientras se enviaba a revisión. Recarga e intenta nuevamente.")

    await addPdtpChangeLogEntry(
      programId,
      program.version,
      userId,
      "lifecycle",
      { status: program.status, contentVersion: program.contentVersion, contentDigest: null },
      { status: "in_review", contentVersion: program.contentVersion, contentDigest: digest },
      "Programa enviado a revisión con contenido y flujo de aprobación congelados.",
      tx,
    )
    // PRG-03: lo que faltaba del contenido mínimo, la actividad que se declaró
    // que lo cubre (F126) y el motivo de «No aplica» quedan en el control de
    // cambios del programa.
    const reasons = normalizeMinimumContentReasons(options.minimumContentReasons)
    const coverage = normalizeMinimumContentCoverage(options.minimumContentCoverage)
    const coveringIds = Object.values(coverage)
    const covering = new Map((coveringIds.length === 0 ? [] : await tx
      .select({ id: pdtpActivities.id, n: pdtpActivities.n, title: pdtpActivityDisplayTitleSql })
      .from(pdtpActivities)
      .where(and(
        eq(pdtpActivities.programId, programId),
        eq(pdtpActivities.status, "active"),
        inArray(pdtpActivities.id, coveringIds),
      ))).map((activity) => [activity.id, activity]))
    for (const row of reviewMinimumContent(activities)) {
      if (row.status === "included") continue
      const label = minimumContentLabel(row.key)
      const declaredId = coverage[row.key]
      const declared = declaredId ? covering.get(declaredId) : undefined
      if (declaredId && !declared) {
        throw new Error(`La actividad que indicaste para «${label}» ya no está vigente en este programa. Elige otra.`)
      }
      const reason = declared ? undefined : reasons[row.key]
      await addPdtpChangeLogEntry(
        programId, program.version, userId, "lifecycle:minimum_content", null,
        { key: row.key, status: declared ? "declared" : row.status, reason: reason ?? null, activityId: declared?.id ?? null },
        declared
          ? `Contenido mínimo (${row.basis}): «${label}» lo cubre la actividad N°${declared.n} «${declared.title}», según lo declaró quien envió el programa.`
          : row.status === "verify" && !reason
          ? `Contenido mínimo (${row.basis}): «${label}» sin evidencia explícita en el programa; verificar.`
          : reason
          ? `Contenido mínimo (${row.basis}): «${label}» no aplica. Motivo: ${reason}`
          : `Contenido mínimo (${row.basis}): falta «${label}» y se envió sin declarar motivo.`,
        tx,
      )
    }
    firstApproverNotice = {
      program: {
        id: updated.id,
        title: updated.title,
        contentVersion: updated.contentVersion,
        elaboratedByUserId: updated.elaboratedByUserId,
        reviewStartedByUserId: updated.reviewStartedByUserId,
      },
      steps,
      decisions: [],
      actorUserId: userId,
    }
    return updated
  })
  if (firstApproverNotice) {
    const notice: PdtpPendingApprovalArgs = firstApproverNotice
    notifyAfterCommit(() => notifyPdtpPendingApproval(notice))
  }
  return submitted
}

export type PdtpApprovalDecisionValue = "approved" | "rejected"

async function resolveStep(programId: string, stepCode: string) {
  const progress = await listPdtpApprovalProgress(programId)
  const step = progress.steps.find((item) => item.code === stepCode)
  if (!step) throw new Error(`Paso de aprobación no configurado: ${stepCode}.`)
  return step
}

export async function approvePdtpProgramJdpr(programId: string, userId: string) {
  const step = await resolveStep(programId, "jdpr")
  await decidePdtpApprovalStep({
    programId,
    stepId: step.id,
    actorUserId: userId,
    decision: "approved",
  })
  return requireProgram(programId)
}

/**
 * PRG-02 (art. 8 inc. 3 DS 44): quien firma el paso legal declara actuar como
 * representante legal según poder vigente. Sin la declaración la firma se rechaza.
 */
export async function signPdtpProgramLegal(
  programId: string,
  userId: string,
  declaration: { actingAs?: string | null; actingAsStatement?: string | null } | null | undefined,
) {
  const parsed = parseLegalRepresentativeDeclaration(declaration)
  if (!parsed) throw new Error("Para firmar el programa declara que actúas como representante legal según poder vigente.")
  const step = await resolveStep(programId, "legal")
  await decidePdtpApprovalStep({
    programId,
    stepId: step.id,
    actorUserId: userId,
    decision: "approved",
    actingAs: parsed.actingAs,
    actingAsStatement: parsed.actingAsStatement,
  })
  return requireProgram(programId)
}

export async function rejectPdtpApprovalStep(programId: string, stepCode: string, userId: string, reason: string) {
  const step = await resolveStep(programId, stepCode)
  await decidePdtpApprovalStep({
    programId,
    stepId: step.id,
    actorUserId: userId,
    decision: "rejected",
    reason,
  })
  return requireProgram(programId)
}

export async function rejectPdtpProgram(programId: string, userId: string, reason: string) {
  const progress = await listPdtpApprovalProgress(programId)
  const step = progress.steps.find((item) => item.isRequired && item.decision?.decision !== "approved")
    ?? progress.steps.at(-1)
  if (!step) throw new Error("El programa no tiene pasos de aprobación configurados.")
  return rejectPdtpApprovalStep(programId, step.code, userId, reason)
}

export async function activatePdtpProgram(
  programId: string,
  userId: string,
  /** T1-9: faenas visibles para quien activa; el mensaje de la MIPER no nombra las demás. */
  options: { visibleWorksiteIds?: "all" | readonly string[] } = {},
) {
  const activated = await db.transaction(async (tx) => {
    const [program] = await tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
    if (!program) throw new Error("Programa PDTP no encontrado.")
    if (program.status === "active" && program.activatedByUserId === userId && program.contentDigest) {
      const { digest } = await computePdtpProgramContentDigestForStoredVersion(programId, tx)
      if (digest !== program.contentDigest) throw new Error("El contenido activo no coincide con la versión firmada.")
      return program
    }
    if (program.status !== "in_review") throw new Error("Solo se pueden activar programas que estén en revisión.")
    if (!program.contentDigest) throw new Error("La revisión no tiene una huella de contenido válida.")

    // Compuerta 81/81: se comprueba después de los guards de estado (activar
    // un borrador es un error de flujo, no un problema de cobertura), pero
    // antes de tocar nada — no debe volver a ser posible activar un programa
    // que promete trabajo sin ofrecer dónde realizarlo. Es la misma lista que
    // frena el envío: lo que falta afuera (cursos, plantillas, planes, mapas)
    // se informa pero no impide activar, porque el programa tiene que poder
    // usarse mientras ese catálogo se completa.
    const [firstCoverageBlocker] = fulfillmentCoverageBlockers(await assertPdtpFulfillmentCoverage(programId, tx))
    if (firstCoverageBlocker) throw new Error(firstCoverageBlocker)
    // PRG-01: la misma compuerta de la MIPER vigente que al enviar a revisión;
    // rige para activaciones nuevas (un programa ya activo no se desactiva).
    const miperBlockers = await getPdtpMiperGateBlockers(programId, tx, options.visibleWorksiteIds ?? "all")
    if (miperBlockers.length > 0) throw new Error(miperBlockers.join(" "))
    // La carpeta ya está firmada, pero un tipo pudo desactivarse después de
    // enviar a revisión: activar así dejaría la N°19 imposible de acreditar.
    const [firstFolderBlocker] = await getPdtpLegalFolderBlockers(
      await tx.select().from(pdtpActivities).where(eq(pdtpActivities.programId, programId)),
      tx,
    )
    if (firstFolderBlocker) throw new Error(firstFolderBlocker)

    /**
     * PDTP-003 (auditoría 2026-09-14): un programa activo sin ninguna faena
     * declarada se aplicaba a TODAS —el motor de acreditación trata
     * `members.length === 0` como "cualquier faena"—, así que un programa
     * creado y activado antes de asignarle faenas absorbía las acreditaciones
     * de toda la organización y sus indicadores mezclaban faenas que nunca se
     * le asignaron. Podía ser deliberado, pero era indistinguible de un
     * programa a medio configurar.
     *
     * Aquí es donde la diferencia importa: activar es el acto que pone el
     * programa a recibir hechos. O lista faenas, o declara que las cubre
     * todas; lo que no puede es no decirlo.
     */
    if (!await declaresPdtpWorksites(programId, tx)) throw new Error(PDTP_ACTIVATE_WITHOUT_WORKSITES)

    await assertAllRequiredPdtpApprovalStepsApproved(programId, program.contentVersion, program.contentDigest, tx)
    const { digest } = await computePdtpProgramContentDigestForStoredVersion(programId, tx)
    if (digest !== program.contentDigest) {
      throw new Error("El contenido actual no coincide con la versión firmada. Debe abrirse una nueva revisión.")
    }

    const now = new Date().toISOString()
    const replaced = await tx.update(pdtpPrograms).set({ status: "closed", updatedAt: now })
      .where(and(eq(pdtpPrograms.year, program.year), eq(pdtpPrograms.status, "active"), ne(pdtpPrograms.id, programId)))
      .returning({ id: pdtpPrograms.id })

    const [updated] = await tx.update(pdtpPrograms)
      .set({ status: "active", activatedByUserId: userId, activatedAt: now, updatedAt: now })
      .where(and(
        eq(pdtpPrograms.id, programId),
        eq(pdtpPrograms.status, "in_review"),
        eq(pdtpPrograms.contentVersion, program.contentVersion),
        eq(pdtpPrograms.contentDigest, program.contentDigest),
        eq(pdtpPrograms.updatedAt, program.updatedAt),
      ))
      .returning()
    if (!updated) throw new Error("El programa cambió mientras se activaba. Recarga e intenta nuevamente.")

    // C05-A/C05-D: la capa operacional que ya no es de la versión anterior
    // —asignaciones nominales vigentes y desvíos abiertos de las semanas desde
    // esta activación— pasa a la que entra en vigencia, en la misma
    // transacción que cierra la anterior (`operational-handover.ts`).
    await handoverPdtpOperationalLayer(replaced.map((row) => row.id), programId, { today: todayInChile(), userId, activatedAt: now }, tx)
    // PREV-C03.1 (D20): el programa del año siguiente copiado desde el anterior
    // no reemplaza a nadie (el año anterior sigue activo hasta su cierre), pero
    // hereda sus asignaciones nominales vigentes al entrar en vigencia. Rigen
    // desde el 1 de enero del año nuevo (o desde hoy, si ya empezó) y sólo para
    // cuentas activas; las del año anterior quedan intactas.
    const copiedFrom = (updated.sourceMetadataJson as { copiedFrom?: { programId?: unknown; year?: unknown } } | null)?.copiedFrom
    if (
      replaced.length === 0
      && typeof copiedFrom?.programId === "string"
      && typeof copiedFrom.year === "number"
      && copiedFrom.year < updated.year
    ) {
      const today = todayInChile()
      const yearStart = `${updated.year}-01-01`
      await handoverPdtpWorksiteAssignees([copiedFrom.programId], programId, today > yearStart ? today : yearStart, tx, { onlyActiveUsers: true })
    }

    await addPdtpChangeLogEntry(
      programId,
      program.version,
      userId,
      "lifecycle",
      { status: program.status, contentVersion: program.contentVersion },
      { status: "active", contentVersion: program.contentVersion, contentDigest: program.contentDigest },
      "Programa activado sobre todos los pasos requeridos de la versión firmada.",
      tx,
    )

    // La planilla RE-36 del programa que entra en vigencia queda en Cloudreve,
    // una por faena operativa. Es la foto del programa aprobado: lo que cambie
    // después queda en los cierres mensuales.
    for (const worksiteId of await listPdtpProgramOperatingWorksiteIds(programId, tx)) {
      await enqueueGeneratedDocumentTx(tx, {
        kind: "pdtp_re36",
        entityId: pdtpRe36EntityId(programId, worksiteId),
        milestone: "vigente",
        revision: updated.version,
        worksiteId,
        occurredAt: now,
        documentYear: updated.year,
        actorUserId: userId,
      })
    }
    return updated
  })

  // La firma/activación y la materialización viven en pasos separados: la
  // primera transacción no debe mantener una conexión abierta mientras se
  // expanden recurrencias por faena. Todas estas operaciones son idempotentes;
  // si el proceso cae después de activar, el reconciliador puede retomarlas
  // sin duplicar ocurrencias. No se revierte una activación válida por un
  // fallo de infraestructura posterior.
  //
  // T6 (revisión de T5): antes era un solo try/catch que sólo dejaba un log,
  // así que un fallo del primer paso se saltaba los demás y nadie en la
  // plataforma se enteraba. Ahora cada paso corre por su cuenta y lo que falla
  // queda en el control de cambios del programa y en el resultado, para que la
  // acción lo diga.
  const postActivationWarnings: string[] = []
  const step = async (label: string, run: () => Promise<unknown>) => {
    try {
      await run()
    } catch (error) {
      logger.error({ error, programId, step: label }, "[pdtp-lifecycle] Falló un paso posterior a la activación.")
      postActivationWarnings.push(label)
    }
  }
  await step("materializar las ocurrencias programadas", () => materializePdtpScheduledInstances({ programId }))
  await step("reconciliar los eventos disparadores", () => reconcilePdtpTriggerEvents({ limit: 200 }))
  // N°19: una carpeta que ya estaba completa acredita el mes en curso desde
  // el día de la activación, sin esperar a la próxima carga ni al cron.
  await step("revisar la carpeta de requisitos legales", () => sweepPdtpLegalFolders({ programId }))
  // PREV-C03.4 (D22): las casillas del año (simulacros, CGRD, alcotest,
  // higiene y capacitación) nacen al activar el programa de ese año, en cada
  // faena operativa; con una revisión v+1 además se quitan las pendientes que
  // la versión nueva ya no planifica. Import dinámico: el agregador arrastra
  // los servicios de cada submódulo y no tiene por qué cargarse con el ciclo
  // de vida.
  await step("sembrar las casillas del año (simulacros, CGRD, alcotest, higiene y capacitación)", async () => {
    const { ensurePreventionProgramSlotsForProgram } = await import("@/lib/services/prevention-program-slots")
    await ensurePreventionProgramSlotsForProgram(programId)
  })
  if (postActivationWarnings.length > 0) {
    try {
      await addPdtpChangeLogEntry(
        programId,
        activated.version,
        userId,
        "lifecycle:post-activation",
        null,
        { failedSteps: postActivationWarnings },
        `El programa quedó activo, pero no se pudo ${postActivationWarnings.join("; ")}. `
        + "Los procesos programados lo reintentan; si persiste, avisa a soporte.",
      )
    } catch (error) {
      logger.error({ error, programId }, "[pdtp-lifecycle] No se pudo registrar el aviso posterior a la activación.")
    }
  }
  // PRG-04: la activación no se bloquea por la difusión previa ni por la
  // remisión al CPHS (art. 8 inc. 3 DS 44), pero si falta alguna se dice.
  // Import dinámico, como el agregador de casillas: no hace falta cargarlo con el ciclo.
  let diffusionGaps: { missingDiffusion: boolean; missingRemission: boolean; activatedWithout: boolean } | null = null
  try {
    const [{ getPdtpProgramDiffusionRecords }, { programDiffusionGaps }] = await Promise.all([
      import("./program-acknowledgments"),
      import("@/lib/prevention/pdtp/program-diffusion"),
    ])
    const records = await getPdtpProgramDiffusionRecords(programId)
    if (records) diffusionGaps = programDiffusionGaps({ programActive: true, ...records })
  } catch (error) {
    logger.error({ error, programId }, "[pdtp-lifecycle] No se pudo revisar la difusión registrada del programa.")
  }
  return { ...activated, postActivationWarnings, diffusionGaps }
}

export async function reopenRejectedPdtpProgram(programId: string, userId: string, rawReason: string) {
  const reason = lifecycleReason(rawReason, "El motivo de reapertura")
  return db.transaction(async (tx) => {
    const [program] = await tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
    if (!program) throw new Error("Programa PDTP no encontrado.")
    if (program.status === "draft" && program.lastReopenedByUserId === userId && program.lastReopenReason === reason) return program
    if (program.status !== "rejected") throw new Error("Solo se pueden reabrir programas rechazados.")

    const now = new Date().toISOString()
    const nextContentVersion = program.contentVersion + 1
    const [updated] = await tx.update(pdtpPrograms)
      .set({
        status: "draft",
        contentVersion: nextContentVersion,
        contentDigest: null,
        reviewSnapshotJson: null,
        reviewStartedByUserId: null,
        reviewStartedAt: null,
        approvedByJdprUserId: null,
        approvedByJdprAt: null,
        approvedByLegalUserId: null,
        approvedByLegalAt: null,
        activatedByUserId: null,
        activatedAt: null,
        rejectedByUserId: null,
        rejectedAt: null,
        rejectionReason: null,
        lastReopenedByUserId: userId,
        lastReopenedAt: now,
        lastReopenReason: reason,
        updatedAt: now,
      })
      .where(and(
        eq(pdtpPrograms.id, programId),
        eq(pdtpPrograms.status, "rejected"),
        eq(pdtpPrograms.contentVersion, program.contentVersion),
        eq(pdtpPrograms.updatedAt, program.updatedAt),
      ))
      .returning()
    if (!updated) throw new Error("El programa cambió mientras se reabría. Recarga e intenta nuevamente.")

    await addPdtpChangeLogEntry(
      programId,
      program.version,
      userId,
      "lifecycle",
      { status: program.status, contentVersion: program.contentVersion, contentDigest: program.contentDigest },
      { status: "draft", contentVersion: nextContentVersion, contentDigest: null, reason },
      `Programa reabierto como nueva versión de contenido: ${reason}`,
      tx,
    )
    return updated
  })
}

export async function archivePdtpProgram(programId: string, userId: string, rawReason: string) {
  const reason = lifecycleReason(rawReason, "El motivo de archivo")
  return db.transaction(async (tx) => {
    const [program] = await tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
    if (!program) throw new Error("Programa PDTP no encontrado.")
    if (program.status === "archived" && program.archivedByUserId === userId && program.archiveReason === reason) return program
    // PREV-C03.6: un año cerrado formalmente es evidencia del programa. Archivarlo
    // lo sacaría de las vistas y de la resolución de hechos por fecha.
    if (program.yearClosedAt) throw new Error(`El programa pertenece a un año cerrado (${program.year}): no se puede archivar.`)
    if (!["in_review", "rejected", "closed"].includes(program.status)) {
      throw new Error("Solo se pueden archivar programas revisados, rechazados o cerrados.")
    }

    const now = new Date().toISOString()
    const [updated] = await tx.update(pdtpPrograms)
      .set({ status: "archived", archivedByUserId: userId, archivedAt: now, archiveReason: reason, updatedAt: now })
      .where(and(
        eq(pdtpPrograms.id, programId),
        eq(pdtpPrograms.status, program.status),
        eq(pdtpPrograms.contentVersion, program.contentVersion),
        eq(pdtpPrograms.updatedAt, program.updatedAt),
      ))
      .returning()
    if (!updated) throw new Error("El programa cambió mientras se archivaba. Recarga e intenta nuevamente.")

    await addPdtpChangeLogEntry(
      programId,
      program.version,
      userId,
      "lifecycle",
      { status: program.status, contentVersion: program.contentVersion, contentDigest: program.contentDigest },
      { status: "archived", contentVersion: program.contentVersion, contentDigest: program.contentDigest, reason },
      `Programa archivado: ${reason}`,
      tx,
    )
    return updated
  })
}
