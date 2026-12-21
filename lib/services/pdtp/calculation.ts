/**
 * lib/services/pdtp/calculation.ts
 *
 * «Ver cálculo»: explica de dónde sale el número de una actividad del PDTP en
 * una faena y un mes. No calcula por su cuenta: lee las mismas entradas que el
 * indicador de cumplimiento (`loadPdtpActivityCalculationSources`, en
 * `compliance.ts`), decide la cobertura por personas distintas con la misma
 * función pura (`pdtpDistinctSubjectsMonth`) y toma el aporte formal del mismo
 * cómputo mensual. Por eso lo que se explica y lo que se mide no pueden
 * divergir; lo fija `pdtp-training-coverage.test.ts`.
 *
 * Lo propio de este módulo es la parte que el indicador no guarda: cada
 * registro con su motivo («Cuenta», «Repetido», «No cuenta», «Pendiente de
 * revisión», «Anulado») y, en las coberturas por personas, quiénes faltan.
 * Los nombres de las personas sólo salen si quien consulta puede verlas; si no,
 * va el conteo.
 *
 * Cada registro que cuenta dice de dónde viene (la sesión y su curso, la
 * inspección y su plantilla, la capacitación del programa anual) y por qué vía
 * cuenta (el vínculo operativo con su vigencia, o la compatibilidad de catálogo).
 * Y un número en cero se explica: población sin definir, programa todavía no
 * activo o período sin registros son tres cosas distintas.
 */

import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  pdtpAccreditationBindings,
  pdtpActivities,
  pdtpActivityInstrumentLinks,
  pdtpActivityWorksiteExclusions,
  pdtpExecutions,
  pdtpPrograms,
  preventionCourseAttendees,
  preventionCourseSessions,
  preventionInspectionRuns,
  preventionInspectionTemplates,
  preventionTrainingCatalogItems,
  preventionTrainingOccurrences,
  workerCapabilities,
  workers,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { chileDateParts, formatDate, todayInChile } from "@/lib/utils"
import {
  ATTENDANCE_ANNULLED_NOTE_PREFIX,
  attendanceCountsForPdtp,
  trainingAttendanceSourceId,
} from "@/lib/services/pdtp-adapters/training-session-accreditation-connector"
import {
  loadPdtpActivityCalculationSources,
  pdtpCountedExecuted,
  pdtpDistinctSubjectsMonth,
  type PdtpActivityCalculationSource,
} from "./compliance"
import {
  PDTP_CALCULATION_RECORD_LABELS,
  type PdtpActivityCalculation,
  type PdtpCalculationEmptyReason,
  type PdtpCalculationRecord,
  type PdtpCalculationRecordStatus,
} from "./instrument-links-contract"
import { resolvePdtpNominalRoster } from "./subject-registry"
import { listAccessiblePdtpProgramWorksites } from "./worksites"

export type PdtpCalculationAccess = {
  userId: string
  permissions: readonly string[]
  scope: WorksiteScope
}

export type PdtpCalculationInput = {
  activityId: string
  /** `null` = todas las faenas del programa dentro del alcance de quien consulta. */
  worksiteId?: string | null
  /** El año lo fija el programa de la actividad; se acepta para que el panel lo pase sin pensar. */
  year?: number
  /** 1–12. Por omisión, el mes en curso (o diciembre en un año pasado). */
  month?: number
}

const NOT_FOUND = "Actividad no encontrada o fuera de tu alcance."
const MAX_RECORDS = 1000

/** Quien puede ver a una persona trabajadora: los mismos permisos que abren su ficha preventiva. */
const WORKER_VIEW_PERMISSIONS = ["sst:view", "sst:evaluate_acompanamiento", "prevention:risk_information:view", "prevention:training:view"] as const

function canSeeWorkers(access: PdtpCalculationAccess): boolean {
  return WORKER_VIEW_PERMISSIONS.some((permission) => access.permissions.includes(permission))
}

const RECORD_ORDER: Record<PdtpCalculationRecordStatus, number> = {
  accepted: 0, duplicate: 1, pending: 2, rejected: 3, revoked: 4,
}

const SOURCE_LABELS: Record<string, string> = {
  capacitacion_sesion: "Sesión de capacitación",
  capacitacion_ocurrencia: "Capacitación del programa anual",
  capacitacion: "Capacitación",
  inspeccion: "Inspección",
  documento: "Documento",
  emergencia: "Simulacro de emergencia",
  epp: "Entrega de EPP",
}

function lastDayOf(year: number, month: number): string {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

function defaultMonth(year: number): number {
  const today = chileDateParts()
  if (year < today.year) return 12
  if (year > today.year) return 1
  return today.month
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10
}

/** «7 registros cuentan · 2 registros sin contar»: lo que la lista ya muestra, dicho en el titular. */
function recordsSentence(accepted: number, uncounted: number): string | null {
  const parts: string[] = []
  if (accepted > 0) parts.push(accepted === 1 ? "1 registro cuenta" : `${accepted} registros cuentan`)
  if (uncounted > 0) parts.push(uncounted === 1 ? "1 registro sin contar" : `${uncounted} registros sin contar`)
  return parts.length > 0 ? parts.join(" · ") : null
}

function pendingWord(count: number): string {
  return count === 1 ? "1 pendiente" : `${count} pendientes`
}

type ExecutionRow = {
  id: string
  status: string
  subjectKey: string | null
  month: number
  week: number
  sourceType: string | null
  sourceId: string | null
  executedAt: string | null
  executedQuantity: number
  origin: string
  rejectionReason: string | null
  metadata: unknown
}

function metadataOf(row: ExecutionRow): Record<string, unknown> {
  return row.metadata && typeof row.metadata === "object" ? row.metadata as Record<string, unknown> : {}
}

/** Día aproximado de una ejecución sin hora: el primer día de su semana PDTP. */
function executionDay(year: number, row: ExecutionRow): string {
  if (row.executedAt) return todayInChile(row.executedAt)
  const day = Math.min(28, (row.week - 1) * 7 + 1)
  return `${year}-${String(row.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

/** Estado de una ejecución que NO es aprobada, con su motivo. */
function nonApprovedOutcome(row: ExecutionRow): { status: PdtpCalculationRecordStatus; reason: string } {
  const metadata = metadataOf(row)
  if (row.status === "rejected") {
    return { status: "rejected", reason: row.rejectionReason ? `Rechazada en la revisión: ${row.rejectionReason}` : "Rechazada en la revisión." }
  }
  if (row.status === "draft" && typeof metadata.revokedAt === "string") {
    const why = typeof metadata.revocationReason === "string" ? metadata.revocationReason : "El registro de origen se anuló."
    return { status: "revoked", reason: `Anulado: ${why}` }
  }
  if (row.status === "submitted") {
    return { status: "pending", reason: "Espera la revisión: cuenta recién cuando se aprueba." }
  }
  return { status: "pending", reason: "Borrador sin enviar a revisión." }
}

/* ── De dónde viene un registro y por qué vía cuenta ─────────────────── */

type OriginLookups = {
  sessions: Map<string, { title: string; date: string; itemId: string | null }>
  courses: Map<string, { code: string; title: string }>
  runs: Map<string, { code: string; template: string }>
  links: Map<string, { validFrom: string; validUntil: string | null }>
}

function stringOf(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

/** Una sola lectura por clase de origen para todos los registros de la lista. */
async function loadOriginLookups(rows: readonly ExecutionRow[]): Promise<OriginLookups> {
  const sessionIds = new Set<string>()
  const runIds = new Set<string>()
  const linkIds = new Set<string>()
  const itemIds = new Set<string>()
  for (const row of rows) {
    const metadata = metadataOf(row)
    const sessionId = stringOf(metadata.sessionId)
    if (row.sourceType === "capacitacion_sesion" && sessionId) sessionIds.add(sessionId)
    if (row.sourceType === "inspeccion" && row.sourceId) runIds.add(row.sourceId)
    const linkId = stringOf(metadata.instrumentLinkId)
    if (linkId) linkIds.add(linkId)
    const itemId = stringOf(metadata.trainingCatalogItemId)
    if (itemId) itemIds.add(itemId)
  }
  const sessionDate = sql<string>`coalesce(${preventionCourseSessions.endsOn}, ${preventionCourseSessions.startsOn})`
  const sessionItem = sql<string | null>`coalesce(${preventionCourseSessions.trainingCatalogItemId}, ${preventionTrainingOccurrences.catalogItemId})`
  const [sessionRows, runRows, linkRows] = await Promise.all([
    sessionIds.size === 0 ? [] : db.select({
      id: preventionCourseSessions.id, title: preventionCourseSessions.title, date: sessionDate, itemId: sessionItem,
    }).from(preventionCourseSessions)
      .leftJoin(preventionTrainingOccurrences, eq(preventionTrainingOccurrences.id, preventionCourseSessions.trainingOccurrenceId))
      .where(inArray(preventionCourseSessions.id, [...sessionIds])),
    runIds.size === 0 ? [] : db.select({
      id: preventionInspectionRuns.id, code: preventionInspectionRuns.code, template: preventionInspectionTemplates.name,
    }).from(preventionInspectionRuns)
      .innerJoin(preventionInspectionTemplates, eq(preventionInspectionTemplates.id, preventionInspectionRuns.templateId))
      .where(inArray(preventionInspectionRuns.id, [...runIds])),
    linkIds.size === 0 ? [] : db.select({
      id: pdtpActivityInstrumentLinks.id, validFrom: pdtpActivityInstrumentLinks.validFrom, validUntil: pdtpActivityInstrumentLinks.validUntil,
    }).from(pdtpActivityInstrumentLinks).where(inArray(pdtpActivityInstrumentLinks.id, [...linkIds])),
  ])
  for (const row of sessionRows) if (row.itemId) itemIds.add(row.itemId)
  const courseRows = itemIds.size === 0 ? [] : await db.select({
    id: preventionTrainingCatalogItems.id, code: preventionTrainingCatalogItems.code, title: preventionTrainingCatalogItems.title,
  }).from(preventionTrainingCatalogItems).where(inArray(preventionTrainingCatalogItems.id, [...itemIds]))
  return {
    sessions: new Map(sessionRows.map((row) => [row.id, { title: row.title, date: row.date, itemId: row.itemId }])),
    courses: new Map(courseRows.map((row) => [row.id, { code: row.code, title: row.title }])),
    runs: new Map(runRows.map((row) => [row.id, { code: row.code, template: row.template }])),
    links: new Map(linkRows.map((row) => [row.id, { validFrom: row.validFrom, validUntil: row.validUntil }])),
  }
}

/**
 * De dónde viene el registro («sesión «Manejo defensivo» del 12-03-2027 (curso
 * CUR-001)») y por qué vía cuenta («el vínculo operativo vigente desde el
 * 01-01-2027», o «la compatibilidad de catálogo de la actividad»). Nunca nombra
 * a una persona. Lo que no se puede resolver se dice en genérico, sin inventar.
 */
function describeOrigin(row: ExecutionRow, lookups: OriginLookups): { source: string | null; route: string | null } {
  const metadata = metadataOf(row)
  let source: string | null = null
  if (row.sourceType === "capacitacion_sesion") {
    const session = stringOf(metadata.sessionId) ? lookups.sessions.get(stringOf(metadata.sessionId)!) : undefined
    const itemId = session?.itemId ?? stringOf(metadata.trainingCatalogItemId)
    const course = itemId ? lookups.courses.get(itemId) : undefined
    source = session
      ? `sesión «${session.title}» del ${formatDate(session.date)}${course ? ` (curso ${course.code})` : ""}`
      : "sesión de capacitación"
  } else if (row.sourceType === "capacitacion_ocurrencia") {
    const code = stringOf(metadata.catalogCode)
    const title = stringOf(metadata.catalogTitle)
    source = title ? `capacitación «${title}»${code ? ` (${code})` : ""} del programa anual` : "capacitación del programa anual"
  } else if (row.sourceType === "capacitacion") {
    source = "capacitación de EPP"
  } else if (row.sourceType === "inspeccion") {
    const run = row.sourceId ? lookups.runs.get(row.sourceId) : undefined
    source = run ? `inspección ${run.code} (plantilla «${run.template}»)` : "inspección"
  } else if (row.sourceType) {
    source = (SOURCE_LABELS[row.sourceType] ?? "registro de otro módulo").toLocaleLowerCase("es-CL")
  }

  let route: string | null = null
  if (row.origin === "integration") {
    if (metadata.accreditedVia === "instrument_link") {
      const link = stringOf(metadata.instrumentLinkId) ? lookups.links.get(stringOf(metadata.instrumentLinkId)!) : undefined
      route = link
        ? `el vínculo operativo vigente desde el ${formatDate(link.validFrom)}${link.validUntil ? ` hasta el ${formatDate(link.validUntil)}` : ""}`
        : "el vínculo operativo con el instrumento"
    } else {
      route = "la compatibilidad de catálogo de la actividad"
    }
  }
  return { source, route }
}

/** «Cuenta: <origen>, acreditada por <vía>.» Sin origen conocido, la frase se acorta sin inventar. */
function acceptedReason(row: ExecutionRow, lookups: OriginLookups, lead: string): string {
  if (row.origin !== "integration") return "Carga manual aprobada."
  const { source, route } = describeOrigin(row, lookups)
  const from = source ? `${lead}: ${source}` : lead
  return route ? `${from}, acreditada por ${route}.` : `${from}, aprobada.`
}

/* ── Cobertura por personas distintas ────────────────────────────────── */

type SessionAttendanceRow = {
  sessionId: string
  sessionStatus: string
  title: string
  kind: string
  durationMinutes: number
  date: string
  itemId: string | null
  workerId: string
  attended: boolean
  minutes: number | null
  evaluationResult: string | null
  evaluationNote: string | null
}

type NoPopulation = "not_configured" | "not_nominal" | "pending_classification"

type WorksiteOutcome = {
  worksiteId: string
  worksiteName: string
  numerator: number
  denominator: number | null
  threshold: number | null
  met: boolean | null
  targetPercent: number | null
  formal: { planned: number; executed: number }
  records: PdtpCalculationRecord[]
  pendingSubjects: Array<{ subjectKey: string; label: string }>
  pendingCount: number
  /** Cobertura por personas: la faena no tiene a nadie en el padrón nominal, y por qué. */
  noPopulation: NoPopulation | null
  /** Hubo un mes planificado ya terminado sin que nadie quedara contado (sólo cuenta con el programa activo). */
  overdue: boolean
  /** Texto de una faena cuando se explica sola (las coberturas por personas lo arman aparte). */
  summaryCore: string
  emptyReason: PdtpCalculationEmptyReason | null
  /** Modos por cantidad: hay algo contra qué medir (plan, casos con plazo o población). */
  hasCases: boolean
  /** Registros que cuentan y registros que no (pendientes, rechazados, anulados, repetidos). */
  acceptedCount: number
  uncountedCount: number
  /** Qué falta para poder medir, cuando no hay casos («Sin ejecuciones planificadas en el período»). */
  noCasesTail: string | null
}

/** Cómo se nombra a la población en las frases: «conductores capacitados» o «personas con «Conduce vehículos» capacitadas». */
type Population = { noun: string; participle: string; capability: string | null }

function sumFormal(src: PdtpActivityCalculationSource, month: number): { planned: number; executed: number } {
  return src.formalByMonth.slice(0, month).reduce(
    (total, entry) => ({ planned: total.planned + entry.planned, executed: total.executed + entry.executed }),
    { planned: 0, executed: 0 },
  )
}

async function populationOf(activity: { subjectSource: string | null; subjectCapabilityCodes: string[] | null }): Promise<Population> {
  if (activity.subjectSource === "trabajadores_capacidad" && activity.subjectCapabilityCodes?.length) {
    const rows = await db.select({ name: workerCapabilities.name }).from(workerCapabilities)
      .where(inArray(workerCapabilities.code, activity.subjectCapabilityCodes))
      .orderBy(asc(workerCapabilities.name))
    const names = rows.map((row) => row.name.trim()).filter(Boolean)
    // Un nombre de una palabra es el sustantivo («Conductores»); uno largo suele ser una acción
    // («Conduce vehículos») y no se conjuga: se cita.
    if (names.length === 1 && !/\s/.test(names[0]!)) return { noun: names[0]!.toLocaleLowerCase("es-CL"), participle: "capacitados", capability: names[0]! }
    if (names.length > 0) {
      return { noun: `personas con ${names.map((name) => `«${name}»`).join(" o ")}`, participle: "capacitadas", capability: names.join(" o ") }
    }
  }
  return { noun: "trabajadores de la faena", participle: "capacitados", capability: null }
}

/** Los cursos (ítems del catálogo) vinculados a la actividad en esa faena y período. */
async function linkedCourseIds(
  activity: { id: string; catalogActivityId: string | null },
  worksiteId: string,
  periodStart: string,
  periodEnd: string,
): Promise<string[]> {
  const [viaLinks, viaCatalog] = await Promise.all([
    db.select({ itemId: pdtpAccreditationBindings.sourceId })
      .from(pdtpActivityInstrumentLinks)
      .innerJoin(pdtpAccreditationBindings, eq(pdtpAccreditationBindings.id, pdtpActivityInstrumentLinks.bindingId))
      .where(and(
        eq(pdtpActivityInstrumentLinks.activityId, activity.id),
        eq(pdtpAccreditationBindings.sourceType, "capacitacion_ocurrencia"),
        eq(pdtpAccreditationBindings.eventType, "close"),
        or(isNull(pdtpActivityInstrumentLinks.worksiteId), eq(pdtpActivityInstrumentLinks.worksiteId, worksiteId)),
        lte(pdtpActivityInstrumentLinks.validFrom, periodEnd),
        or(isNull(pdtpActivityInstrumentLinks.validUntil), gt(pdtpActivityInstrumentLinks.validUntil, periodStart)),
      )),
    activity.catalogActivityId
      ? db.select({ itemId: pdtpAccreditationBindings.sourceId }).from(pdtpAccreditationBindings).where(and(
        eq(pdtpAccreditationBindings.catalogActivityId, activity.catalogActivityId),
        eq(pdtpAccreditationBindings.sourceType, "capacitacion_ocurrencia"),
        eq(pdtpAccreditationBindings.eventType, "close"),
        eq(pdtpAccreditationBindings.applicationScope, "catalog"),
        eq(pdtpAccreditationBindings.isActive, true),
      ))
      : Promise.resolve([]),
  ])
  return [...new Set([...viaLinks, ...viaCatalog].map((row) => row.itemId))]
}

async function explainDistinctWorksite(
  src: PdtpActivityCalculationSource,
  worksite: { id: string; name: string },
  ctx: {
    activity: { id: string; catalogActivityId: string | null; subjectSource: string | null; subjectCapabilityCodes: string[] | null }
    month: number
    year: number
    periodStart: string
    periodEnd: string
    seeWorkers: boolean
    openCourses: boolean
    population: Population
    programActive: boolean
  },
): Promise<WorksiteOutcome> {
  const roster = await resolvePdtpNominalRoster({
    subjectSource: ctx.activity.subjectSource,
    capabilityCodes: ctx.activity.subjectCapabilityCodes,
    worksiteId: worksite.id,
  })
  const labels = new Map(roster.members.map((member) => [member.subjectKey, member.label]))
  const distinct = src.distinct ?? { roster: [], executions: [] }
  const rosterSet = new Set(distinct.roster)
  const plannedInMonth = src.plannedByMonth[ctx.month - 1] ?? 0
  const calc = pdtpDistinctSubjectsMonth({
    roster: distinct.roster, executions: distinct.executions, month: ctx.month, plannedInMonth, targetPercent: src.targetPercent,
  })
  const formal = sumFormal(src, ctx.month)

  // Registros: lo que quedó en el libro y las asistencias nativas de los cursos vinculados.
  const executions = await db.select({
    id: pdtpExecutions.id,
    status: pdtpExecutions.status,
    subjectKey: pdtpExecutions.subjectKey,
    month: pdtpExecutions.month,
    week: pdtpExecutions.week,
    sourceType: pdtpExecutions.sourceType,
    sourceId: pdtpExecutions.sourceId,
    executedAt: pdtpExecutions.executedAt,
    executedQuantity: pdtpExecutions.executedQuantity,
    origin: pdtpExecutions.origin,
    rejectionReason: pdtpExecutions.rejectionReason,
    metadata: pdtpExecutions.sourceMetadataJson,
  }).from(pdtpExecutions).where(and(
    eq(pdtpExecutions.activityId, ctx.activity.id),
    eq(pdtpExecutions.worksiteId, worksite.id),
    eq(pdtpExecutions.year, ctx.year),
    lte(pdtpExecutions.month, ctx.month),
    isNotNull(pdtpExecutions.subjectKey),
  )).orderBy(asc(pdtpExecutions.month), asc(pdtpExecutions.week), asc(pdtpExecutions.createdAt), asc(pdtpExecutions.id))

  const courseIds = await linkedCourseIds(ctx.activity, worksite.id, ctx.periodStart, ctx.periodEnd)
  const sessionDate = sql<string>`coalesce(${preventionCourseSessions.endsOn}, ${preventionCourseSessions.startsOn})`
  const itemId = sql<string | null>`coalesce(${preventionCourseSessions.trainingCatalogItemId}, ${preventionTrainingOccurrences.catalogItemId})`
  const attendances: SessionAttendanceRow[] = courseIds.length === 0 ? [] : await db.select({
    sessionId: preventionCourseSessions.id,
    sessionStatus: preventionCourseSessions.status,
    title: preventionCourseSessions.title,
    kind: preventionCourseSessions.kind,
    durationMinutes: preventionCourseSessions.durationMinutes,
    date: sessionDate,
    itemId,
    workerId: preventionCourseAttendees.workerId,
    attended: preventionCourseAttendees.attended,
    minutes: preventionCourseAttendees.minutes,
    evaluationResult: preventionCourseAttendees.evaluationResult,
    evaluationNote: preventionCourseAttendees.evaluationNote,
  }).from(preventionCourseAttendees)
    .innerJoin(preventionCourseSessions, eq(preventionCourseSessions.id, preventionCourseAttendees.sessionId))
    .leftJoin(preventionTrainingOccurrences, eq(preventionTrainingOccurrences.id, preventionCourseSessions.trainingOccurrenceId))
    .where(and(
      eq(preventionCourseSessions.worksiteId, worksite.id),
      inArray(itemId, courseIds),
      gte(sessionDate, ctx.periodStart),
      lte(sessionDate, ctx.periodEnd),
    ))
    .orderBy(asc(sessionDate), asc(preventionCourseSessions.id), asc(preventionCourseAttendees.workerId))

  const attendanceBySource = new Map(attendances.map((row) => [trainingAttendanceSourceId(row.sessionId, row.workerId), row]))
  const subjectKeys = new Set<string>()
  const draft: Array<Omit<PdtpCalculationRecord, "subjectLabel"> & { subjectKey: string }> = []
  const courseHref = (id: string | null) => (ctx.openCourses && id ? `/prevencion/capacitacion?vista=cursos&curso=${encodeURIComponent(id)}` : null)

  const lookups = await loadOriginLookups(executions)

  // 1. Cada ejecución del libro, en orden de llegada: la primera evidencia válida de una persona cuenta; las demás, repetidas.
  const counted = new Map<string, string>()
  const matchedAttendance = new Set<string>()
  for (const execution of executions) {
    const subjectKey = execution.subjectKey!
    const attendance = execution.sourceId ? attendanceBySource.get(execution.sourceId) : undefined
    if (execution.sourceId && attendance) matchedAttendance.add(execution.sourceId)
    const sourceLabel = SOURCE_LABELS[execution.sourceType ?? ""] ?? "Registro nominal"
    const occurredOn = attendance?.date ?? executionDay(ctx.year, execution)
    const label = attendance ? `Asistencia a «${attendance.title}» · ${formatDate(attendance.date)}` : `${sourceLabel} · ${formatDate(occurredOn)}`
    let status: PdtpCalculationRecordStatus
    let reason: string
    if (execution.status === "approved") {
      if (!rosterSet.has(subjectKey)) {
        status = "rejected"
        // La población puede salir de la dotación o de una capacidad: no se
        // afirma que la persona dejó la faena, sólo que la regla no la mide.
        reason = "No cuenta: la persona no está en la población que mide esta actividad en la faena (por ejemplo, no tiene la capacidad requerida)."
      } else if (counted.has(subjectKey)) {
        status = "duplicate"
        reason = `Repetido: esta persona ya cuenta con la evidencia del ${formatDate(counted.get(subjectKey)!)}; esta no suma de nuevo.`
      } else {
        counted.set(subjectKey, occurredOn)
        status = "accepted"
        reason = acceptedReason(execution, lookups, "Primera evidencia válida de esta persona")
      }
    } else {
      ({ status, reason } = nonApprovedOutcome(execution))
    }
    subjectKeys.add(subjectKey)
    draft.push({
      id: execution.id, label, occurredOn, status, reason, subjectKey,
      href: courseHref(attendance?.itemId ?? (typeof metadataOf(execution).trainingCatalogItemId === "string" ? metadataOf(execution).trainingCatalogItemId as string : null)),
    })
  }

  // 2. Asistencias de las sesiones de los cursos vinculados que nunca llegaron al libro, con por qué.
  for (const attendance of attendances) {
    const sourceId = trainingAttendanceSourceId(attendance.sessionId, attendance.workerId)
    if (matchedAttendance.has(sourceId)) continue
    const subjectKey = `worker:${attendance.workerId}`
    const annulled = attendance.evaluationNote?.startsWith(ATTENDANCE_ANNULLED_NOTE_PREFIX) ?? false
    const validity = attendanceCountsForPdtp(attendance, attendance)
    let status: PdtpCalculationRecordStatus
    let reason: string
    if (attendance.sessionStatus === "anulada") {
      status = "revoked"; reason = "Anulado: la sesión se anuló."
    } else if (annulled) {
      status = "revoked"; reason = `Anulado: ${attendance.evaluationNote!.slice(ATTENDANCE_ANNULLED_NOTE_PREFIX.length)}`
    } else if (attendance.sessionStatus === "borrador") {
      status = "pending"; reason = "La sesión sigue abierta: aporta cuando se cierra."
    } else if (!validity.valid) {
      status = "rejected"; reason = `No cuenta: ${validity.reason}`
    } else if (!rosterSet.has(subjectKey)) {
      status = "rejected"; reason = "Fuera de la población: la persona no pertenece al padrón de la faena."
    } else {
      status = "pending"
      reason = "Pendiente de acreditar: aún no llega al programa (programa sin activar, faena fuera del programa o el curso no está vinculado en esta fecha)."
    }
    subjectKeys.add(subjectKey)
    draft.push({
      id: `${attendance.sessionId}:${attendance.workerId}`,
      label: `Asistencia a «${attendance.title}» · ${formatDate(attendance.date)}`,
      occurredOn: attendance.date, status, reason, subjectKey, href: courseHref(attendance.itemId),
    })
  }

  // Nombres: sólo para quien puede ver personas. Una persona que ya salió del padrón también se nombra.
  const names = new Map(labels)
  if (ctx.seeWorkers) {
    const missing = [...subjectKeys].filter((key) => !names.has(key)).map((key) => key.replace(/^worker:/, ""))
    if (missing.length > 0) {
      const rows = await db.select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName })
        .from(workers).where(inArray(workers.id, missing))
      for (const row of rows) names.set(`worker:${row.id}`, `${row.firstName} ${row.lastName}`.trim())
    }
  }
  const records: PdtpCalculationRecord[] = draft
    .sort((left, right) => RECORD_ORDER[left.status] - RECORD_ORDER[right.status]
      || (left.occurredOn ?? "").localeCompare(right.occurredOn ?? "") || left.id.localeCompare(right.id))
    .slice(0, MAX_RECORDS)
    .map(({ subjectKey, ...record }) => ({ ...record, subjectLabel: ctx.seeWorkers ? names.get(subjectKey) ?? null : null }))

  // Pendientes: quienes están en el padrón y todavía no cuentan.
  const countedSubjects = new Set(distinct.executions.filter((row) => row.month <= ctx.month).map((row) => row.subjectKey))
  const pending = distinct.roster.filter((key) => !countedSubjects.has(key))
  const rosterEmpty = distinct.roster.length === 0
  const pendingCount = pending.length
  const pendingSubjects = pending
    .map((key) => ({ subjectKey: key, label: labels.get(key) ?? key }))
    .sort((left, right) => left.label.localeCompare(right.label))

  // Un mes planificado que ya terminó sin que nadie quedara contado, con el programa activo, está vencido.
  const today = todayInChile()
  const overdue = ctx.programActive && distinct.roster.length > 0 && countedSubjects.size === 0
    && src.plannedByMonth.slice(0, ctx.month).some((planned, index) => planned > 0 && lastDayOf(ctx.year, index + 1) < today)
  const noPopulation: NoPopulation | null = rosterEmpty
    ? (roster.status === "not_configured" || roster.status === "not_nominal" ? roster.status : "pending_classification")
    : null
  return {
    worksiteId: worksite.id,
    worksiteName: worksite.name,
    numerator: calc.numerator,
    denominator: rosterEmpty ? null : calc.rosterSize,
    threshold: rosterEmpty ? null : calc.threshold,
    // Un programa que no está activo todavía no se evalúa: sin «meta no alcanzada».
    met: rosterEmpty || !ctx.programActive ? null : calc.met,
    targetPercent: src.targetPercent,
    formal,
    records,
    pendingSubjects,
    pendingCount,
    noPopulation,
    overdue,
    summaryCore: "",
    emptyReason: rosterEmpty ? "missing_data" : (records.length === 0 && overdue ? "overdue" : null),
    hasCases: !rosterEmpty,
    acceptedCount: records.filter((record) => record.status === "accepted").length,
    uncountedCount: records.filter((record) => record.status !== "accepted").length,
    noCasesTail: null,
  }
}

/** Texto del programa cuando todavía no puede acreditar nada; `null` con el programa activo. */
function programNote(status: string): string | null {
  if (status === "active") return null
  return status === "draft" ? "El programa todavía no está activo" : "El programa ya no está activo"
}

function percentText(value: number): string {
  return `${Number(value)} %`
}

/** La frase de una cobertura por personas distintas, para una faena o para varias. */
function distinctSummary(input: {
  numerator: number
  denominator: number
  threshold: number
  targetPercent: number | null
  met: boolean
  pendingCount: number
  hasRecords: boolean
  population: Population
  contributing: number
  withoutPopulation: number
  note: string | null
}): string {
  const where = input.contributing > 1 ? ` en ${input.contributing} faenas` : ""
  const parts = [`${input.numerator} de ${input.denominator} ${input.population.noun} ${input.population.participle}${where}`]
  if (!input.hasRecords && input.numerator === 0) {
    parts.push(`Meta: ${input.threshold}${input.targetPercent != null ? ` (${percentText(input.targetPercent)})` : ""}`)
    parts.push(input.note ?? "Todavía no hay registros en el período")
  } else {
    parts.push(input.met ? "Meta alcanzada" : "Meta pendiente", pendingWord(input.pendingCount))
    if (input.note) parts.push(input.note)
  }
  if (input.withoutPopulation > 0) {
    parts.push(`Sin ${input.population.noun} en ${input.withoutPopulation === 1 ? "1 faena" : `${input.withoutPopulation} faenas`}`)
  }
  return parts.join(" · ")
}

/** Por qué no hay población que medir: la causa real, sin pedir «declarar cuántas personas». */
function noPopulationSummary(reason: NoPopulation, population: Population, worksites: number, source: string | null): string {
  const where = worksites > 1 ? `las ${worksites} faenas` : "la faena"
  if (reason === "not_configured") return "La actividad no tiene una capacidad configurada: no se sabe a quiénes alcanza."
  if (reason === "not_nominal") return "La población de esta actividad no identifica personas: no se puede medir por personas distintas."
  if (source === "trabajadores_capacidad") {
    const capability = population.capability ? `la capacidad «${population.capability}»` : "las capacidades configuradas"
    return `Nadie en ${where} tiene ${capability}: asígnala a los cargos para definir la población.`
  }
  return `${worksites > 1 ? "Las faenas no tienen" : "La faena no tiene"} trabajadores activos: no hay población que medir.`
}

/* ── Otros modos ─────────────────────────────────────────────────────── */

async function explainQuantityWorksite(
  src: PdtpActivityCalculationSource,
  worksite: { id: string; name: string },
  ctx: { year: number; month: number; indicatorMode: string; programActive: boolean },
): Promise<WorksiteOutcome> {
  const { month } = ctx
  const upTo = <T>(values: readonly T[]) => values.slice(0, month)
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)
  const formal = sumFormal(src, month)

  let numerator = 0
  let denominator: number | null = null
  let threshold: number | null = null
  let met: boolean | null = null
  let core: string
  let hasCases = true
  let noCasesTail = ""
  if (ctx.indicatorMode === "closed_on_time") {
    denominator = sum(upTo(src.closedOnTime.planned))
    numerator = sum(upTo(src.closedOnTime.executed))
    hasCases = denominator > 0
    noCasesTail = "Sin casos con plazo en el período"
    core = hasCases ? `${numerator} de ${denominator} casos cerrados a tiempo` : noCasesTail
  } else if (ctx.indicatorMode === "coverage") {
    // Cobertura por cantidad: el mes evaluado contra su padrón (o, sin padrón, lo planificado).
    const planned = src.plannedByMonth[month - 1] ?? 0
    const padron = src.padronByMonth[month - 1] ?? null
    const target = padron ?? planned
    numerator = src.executedByMonth[month - 1] ?? 0
    hasCases = target > 0
    if (hasCases) {
      denominator = target
      threshold = src.targetPercent != null ? Math.ceil((target * src.targetPercent) / 100) : target
      met = ctx.programActive ? threshold > 0 && numerator >= threshold : null
    }
    noCasesTail = "Sin población ni planificación en el mes"
    core = hasCases ? `${numerator} de ${target} registros en el mes · ${met ? "Meta alcanzada" : "Meta pendiente"}` : noCasesTail
  } else {
    denominator = sum(upTo(src.plannedByMonth))
    numerator = upTo(src.executedByMonth).reduce((total, executed, index) => total + pdtpCountedExecuted(src.plannedByMonth[index] ?? 0, executed), 0)
    hasCases = denominator > 0
    noCasesTail = "Sin ejecuciones planificadas en el período"
    core = hasCases ? `${numerator} de ${denominator} realizadas` : noCasesTail
  }

  const rows = await db.select({
    id: pdtpExecutions.id,
    status: pdtpExecutions.status,
    subjectKey: pdtpExecutions.subjectKey,
    month: pdtpExecutions.month,
    week: pdtpExecutions.week,
    sourceType: pdtpExecutions.sourceType,
    sourceId: pdtpExecutions.sourceId,
    executedAt: pdtpExecutions.executedAt,
    executedQuantity: pdtpExecutions.executedQuantity,
    origin: pdtpExecutions.origin,
    rejectionReason: pdtpExecutions.rejectionReason,
    metadata: pdtpExecutions.sourceMetadataJson,
  }).from(pdtpExecutions).where(and(
    eq(pdtpExecutions.activityId, src.activity.id),
    eq(pdtpExecutions.worksiteId, worksite.id),
    eq(pdtpExecutions.year, ctx.year),
    lte(pdtpExecutions.month, month),
  )).orderBy(asc(pdtpExecutions.month), asc(pdtpExecutions.week), asc(pdtpExecutions.createdAt), asc(pdtpExecutions.id))

  const lookups = await loadOriginLookups(rows)
  const records: PdtpCalculationRecord[] = rows.map((row) => {
    const occurredOn = executionDay(ctx.year, row)
    const sourceLabel = row.origin === "integration" ? (SOURCE_LABELS[row.sourceType ?? ""] ?? "Registro de otro módulo") : "Carga manual"
    const outcome: { status: PdtpCalculationRecordStatus; reason: string } = row.status === "approved"
      ? { status: "accepted", reason: acceptedReason(row, lookups, "Cuenta") }
      : nonApprovedOutcome(row)
    return {
      id: row.id,
      label: `${sourceLabel} · ${formatDate(occurredOn)}${row.executedQuantity > 1 ? ` · ${row.executedQuantity}` : ""}`,
      occurredOn,
      status: outcome.status,
      reason: outcome.reason,
      subjectLabel: null,
      href: null,
    }
  }).sort((left, right) => RECORD_ORDER[left.status] - RECORD_ORDER[right.status]
    || (left.occurredOn ?? "").localeCompare(right.occurredOn ?? "") || left.id.localeCompare(right.id)).slice(0, MAX_RECORDS)

  const acceptedCount = records.filter((record) => record.status === "accepted").length
  const uncountedCount = records.length - acceptedCount
  // El titular no puede contradecir la lista: sin nada contra qué medir pero con registros, se dicen los registros.
  if (!hasCases && records.length > 0) core = [recordsSentence(acceptedCount, uncountedCount), noCasesTail].filter(Boolean).join(" · ")

  // «Vencida» sólo con el programa activo: en un borrador nada es exigible todavía.
  let emptyReason: PdtpCalculationEmptyReason | null = null
  if (records.length > 0) emptyReason = null
  else if (!hasCases) emptyReason = ctx.indicatorMode === "closed_on_time" || formal.planned === 0 ? "no_cases" : "missing_data"
  else emptyReason = formal.planned > 0 && ctx.programActive ? "overdue" : "no_cases"

  return {
    worksiteId: worksite.id,
    worksiteName: worksite.name,
    numerator,
    denominator,
    threshold,
    met,
    targetPercent: ctx.indicatorMode === "coverage" ? src.targetPercent : null,
    formal,
    records,
    pendingSubjects: [],
    pendingCount: 0,
    noPopulation: null,
    overdue: false,
    summaryCore: core,
    emptyReason,
    hasCases,
    acceptedCount,
    uncountedCount,
    noCasesTail: hasCases ? null : noCasesTail,
  }
}

/* ── Entrada pública ─────────────────────────────────────────────────── */

function emptyCalculation(base: {
  activityId: string
  worksiteId: string | null
  year: number
  periodStart: string
  periodEnd: string
  indicatorMode: string
  counting: PdtpActivityCalculation["counting"]
}, reason: PdtpCalculationEmptyReason, summary: string): PdtpActivityCalculation {
  return {
    ...base,
    numerator: 0,
    denominator: null,
    targetPercent: null,
    threshold: null,
    realPercent: null,
    met: null,
    formal: null,
    summary,
    pendingSubjects: null,
    pendingSubjectCount: null,
    records: [],
    emptyReason: reason,
  }
}

/**
 * Explica el cálculo de una actividad en una faena (o en todas las del alcance)
 * hasta el fin de un mes. Lanza «no encontrada o fuera de tu alcance» si la
 * actividad no existe o ninguna de las faenas pedidas está en el alcance.
 */
export async function explainPdtpActivityCalculation(
  rawInput: PdtpCalculationInput,
  access: PdtpCalculationAccess,
): Promise<PdtpActivityCalculation> {
  if (!access.permissions.includes("prevention:pdtp:view") || access.scope.mode === "none") throw new Error(NOT_FOUND)
  const activityId = String(rawInput?.activityId ?? "").trim()
  if (!activityId) throw new Error(NOT_FOUND)

  const [activity] = await db.select({
    id: pdtpActivities.id,
    programId: pdtpActivities.programId,
    n: pdtpActivities.n,
    title: pdtpActivities.activity,
    status: pdtpActivities.status,
    indicatorMode: pdtpActivities.indicatorMode,
    coverageCounting: pdtpActivities.coverageCounting,
    subjectSource: pdtpActivities.subjectSource,
    subjectCapabilityCodes: pdtpActivities.subjectCapabilityCodes,
    catalogActivityId: pdtpActivities.catalogActivityId,
    programYear: pdtpPrograms.year,
    programStatus: pdtpPrograms.status,
  }).from(pdtpActivities)
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivities.programId))
    .where(eq(pdtpActivities.id, activityId))
    .limit(1)
  if (!activity) throw new Error(NOT_FOUND)

  const year = activity.programYear
  const requestedMonth = Number.isInteger(rawInput.month) && rawInput.month! >= 1 && rawInput.month! <= 12 ? rawInput.month! : null
  const month = requestedMonth ?? defaultMonth(year)
  const periodStart = `${year}-01-01`
  const periodEnd = lastDayOf(year, month)
  const counting = activity.coverageCounting === "distinct_subjects" ? "distinct_subjects" as const : "quantity" as const
  const base = {
    activityId: activity.id,
    worksiteId: rawInput.worksiteId ?? null,
    year,
    periodStart,
    periodEnd,
    indicatorMode: activity.indicatorMode,
    counting,
  }

  // Faenas: las del programa dentro del alcance de quien consulta; nunca más.
  const accessible = await listAccessiblePdtpProgramWorksites(activity.programId, access.scope.mode === "all" ? "all" : access.scope.ids)
  const requested = rawInput.worksiteId ? accessible.filter((worksite) => worksite.id === rawInput.worksiteId) : accessible
  if (requested.length === 0) throw new Error(NOT_FOUND)

  if (activity.status !== "active") {
    return emptyCalculation(base, "not_applicable", "La actividad está retirada: no se mide en el programa.")
  }
  const excluded = await db.select({ worksiteId: pdtpActivityWorksiteExclusions.worksiteId })
    .from(pdtpActivityWorksiteExclusions)
    .where(and(eq(pdtpActivityWorksiteExclusions.activityId, activity.id), inArray(pdtpActivityWorksiteExclusions.worksiteId, requested.map((worksite) => worksite.id))))
  const excludedIds = new Set(excluded.map((row) => row.worksiteId))
  const targets = requested.filter((worksite) => !excludedIds.has(worksite.id))
  if (targets.length === 0) {
    return emptyCalculation(base, "not_applicable", "La actividad no aplica en esta faena: está excluida del programa de la faena.")
  }

  const sources = await loadPdtpActivityCalculationSources(activity.programId, targets.map((worksite) => worksite.id), activity.id)
  const worksiteOutcomes: WorksiteOutcome[] = []
  const seeWorkers = canSeeWorkers(access)
  const isDistinct = activity.indicatorMode === "coverage" && counting === "distinct_subjects"
  const population = await populationOf(isDistinct ? activity : { subjectSource: null, subjectCapabilityCodes: null })
  const programActive = activity.programStatus === "active"
  const note = programNote(activity.programStatus)
  for (const worksite of targets) {
    const src = sources.get(worksite.id)
    if (!src) continue
    worksiteOutcomes.push(isDistinct
      ? await explainDistinctWorksite(src, worksite, {
        activity, month, year, periodStart, periodEnd, seeWorkers,
        openCourses: access.permissions.includes("prevention:training:view"), population, programActive,
      })
      : await explainQuantityWorksite(src, worksite, { year, month, indicatorMode: activity.indicatorMode, programActive }))
  }
  if (worksiteOutcomes.length === 0) {
    return emptyCalculation(base, "not_applicable", "La actividad no tiene casos en el programa de esta faena.")
  }

  const many = worksiteOutcomes.length > 1
  const records = many
    ? worksiteOutcomes.flatMap((outcome) => outcome.records.map((record) => ({ ...record, label: `${outcome.worksiteName} · ${record.label}` })))
      .sort((left, right) => RECORD_ORDER[left.status] - RECORD_ORDER[right.status]).slice(0, MAX_RECORDS)
    : worksiteOutcomes[0]!.records

  /* Cobertura por personas: las faenas sin nadie en el padrón no suman ni restan (no hay a quién medir ahí);
   * sólo si NINGUNA tiene población falta de verdad el padrón. */
  const withPopulation = isDistinct ? worksiteOutcomes.filter((outcome) => outcome.noPopulation === null) : worksiteOutcomes
  if (isDistinct && withPopulation.length === 0) {
    const reason = worksiteOutcomes.find((outcome) => outcome.noPopulation === "not_configured")?.noPopulation
      ?? worksiteOutcomes.find((outcome) => outcome.noPopulation === "not_nominal")?.noPopulation
      ?? "pending_classification"
    return {
      ...base,
      worksiteId: many ? null : worksiteOutcomes[0]!.worksiteId,
      numerator: 0,
      denominator: null,
      targetPercent: worksiteOutcomes[0]!.targetPercent,
      threshold: null,
      realPercent: null,
      met: null,
      formal: worksiteOutcomes.reduce((total, outcome) => ({
        planned: total.planned + outcome.formal.planned, executed: total.executed + outcome.formal.executed,
      }), { planned: 0, executed: 0 }),
      summary: noPopulationSummary(reason, population, worksiteOutcomes.length, activity.subjectSource),
      pendingSubjects: seeWorkers ? [] : null,
      pendingSubjectCount: 0,
      records,
      emptyReason: "missing_data",
    }
  }

  // Una faena: tal cual. Varias: se suman las cifras y la meta se cumple si se cumple en todas.
  const sum = (read: (outcome: WorksiteOutcome) => number) => withPopulation.reduce((total, outcome) => total + read(outcome), 0)
  const numerator = sum((outcome) => outcome.numerator)
  const denominators = withPopulation.map((outcome) => outcome.denominator)
  const nothingToMeasure = !isDistinct && worksiteOutcomes.every((outcome) => !outcome.hasCases)
  const denominator = !nothingToMeasure && denominators.every((value) => value !== null) ? sum((outcome) => outcome.denominator ?? 0) : null
  const thresholds = withPopulation.map((outcome) => outcome.threshold)
  const threshold = thresholds.every((value) => value !== null) ? sum((outcome) => outcome.threshold ?? 0) : null
  const mets = withPopulation.map((outcome) => outcome.met)
  const met = mets.some((value) => value === null) ? null : mets.every(Boolean)
  const targets_ = new Set(withPopulation.map((outcome) => outcome.targetPercent))
  const targetPercent = targets_.size === 1 ? [...targets_][0]! : null
  const formal = {
    planned: sum((outcome) => outcome.formal.planned),
    executed: sum((outcome) => outcome.formal.executed),
  }
  const pendingCount = isDistinct ? sum((outcome) => outcome.pendingCount) : null
  const pendingSubjects = isDistinct && seeWorkers
    ? withPopulation.flatMap((outcome) => outcome.pendingSubjects.map((subject) => ({
      subjectKey: subject.subjectKey,
      label: many ? `${subject.label} · ${outcome.worksiteName}` : subject.label,
    })))
    : null

  let summary: string
  if (isDistinct && denominator !== null && threshold !== null) {
    summary = distinctSummary({
      numerator, denominator, threshold, targetPercent, met: Boolean(met), pendingCount: pendingCount ?? 0,
      hasRecords: records.length > 0, population, contributing: withPopulation.length,
      withoutPopulation: worksiteOutcomes.length - withPopulation.length, note,
    })
  } else if (!isDistinct && worksiteOutcomes.every((outcome) => !outcome.hasCases)) {
    // Nada contra qué medir en ninguna faena: no es «0 de 0»; se dicen los registros que hay y qué falta.
    summary = [
      recordsSentence(sum((outcome) => outcome.acceptedCount), sum((outcome) => outcome.uncountedCount)),
      worksiteOutcomes[0]!.noCasesTail,
    ].filter(Boolean).join(" · ")
  } else if (many) {
    summary = `${numerator}${denominator !== null ? ` de ${denominator}` : ""} en ${worksiteOutcomes.length} faenas`
  } else {
    summary = worksiteOutcomes[0]!.summaryCore
  }
  // Un programa que todavía no acredita nada se dice, también en los demás modos, cuando no hay registros.
  if (!isDistinct && note && records.length === 0) summary = `${summary} · ${note}`

  let emptyReason: PdtpCalculationEmptyReason | null
  if (isDistinct) {
    emptyReason = records.length === 0 && withPopulation.some((outcome) => outcome.overdue) ? "overdue" : null
  } else {
    emptyReason = worksiteOutcomes.every((outcome) => outcome.emptyReason !== null)
      ? (worksiteOutcomes.find((outcome) => outcome.emptyReason !== "no_cases")?.emptyReason ?? "no_cases")
      : null
  }

  return {
    ...base,
    worksiteId: many ? null : worksiteOutcomes[0]!.worksiteId,
    numerator,
    denominator,
    targetPercent,
    threshold,
    realPercent: denominator && denominator > 0 ? roundPercent((numerator / denominator) * 100) : null,
    met,
    formal,
    summary,
    pendingSubjects,
    pendingSubjectCount: pendingCount,
    records,
    emptyReason,
  }
}

/** Rótulos de los estados de un registro, para quien arma la vista. */
export { PDTP_CALCULATION_RECORD_LABELS }
