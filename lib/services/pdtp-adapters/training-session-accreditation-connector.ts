/**
 * lib/services/pdtp-adapters/training-session-accreditation-connector.ts
 *
 * Lo que una sesión de un curso aporta al PDTP cuando el curso está vinculado a
 * una actividad (`capacitacion_ocurrencia` + `close`, con el id del ítem del
 * catálogo). Dos clases de hecho, las dos con `sourceType = capacitacion_sesion`
 * y las dos autoaprobadas por quien cerró la sesión:
 *
 * - **La sesión** (`sesion:<id>`), una por sesión, sin sujeto: la unidad de las
 *   actividades que cuentan sesiones. Sólo si la sesión NO viene de una
 *   ocurrencia del programa anual: la ocurrencia ya aporta la suya
 *   (`capacitacion_ocurrencia`) y sumar la sesión contaría dos veces lo mismo.
 * - **Cada asistencia válida** (`asistencia:<sesión>:<persona>`), con
 *   `subjectKey = worker:<persona>`: lo que cuentan las coberturas por personas
 *   distintas. Una ejecución por persona y sesión; que la misma persona
 *   asista a dos sesiones no la cuenta dos veces (el cálculo cuenta sujetos
 *   distintos), y anular una de las dos conserva a la persona si la otra sigue
 *   válida.
 *
 * **Sólo por vínculos operativos.** Estos hechos se rutean únicamente por
 * `instrumentBindingIds` (los vínculos de actividad a curso), nunca con
 * `catalogActivityIds` ni números heredados. Los bindings de catálogo de un
 * curso (p. ej. los números heredados de CAP-03, materializados como `catalog`)
 * los acredita la ocurrencia, como siempre: una sesión no puede sumar de más ni
 * cambiar en silencio cómo cuentan esas actividades históricas.
 *
 * **Durabilidad.** El hecho se deja PENDIENTE en el libro dentro de la misma
 * transacción de la sesión (`recordTrainingSessionClosePending`, etc.) y se
 * procesa después del commit (`processTrainingLedgerWork`), como las
 * ocurrencias: si el proceso cae o el motor falla, el hecho queda en el libro y
 * el reconciliador lo reintenta. Lo mismo vale para las revocaciones. Nunca
 * tumba el cierre ni la anulación por lo que pase en el motor.
 *
 * La reconciliación de un vínculo posterior a las sesiones
 * (`training-native-fact-provider.ts`) usa los mismos constructores de hecho y
 * `emitTrainingFact`, así que comparten claves idempotentes.
 *
 * **EPP (N°63).** El camino de EPP (`epp-training-accreditation-connector.ts`)
 * sigue siendo suyo: la N°63 por persona y año, con su propio sourceType y
 * sourceId (`capacitacion` / `epp-persona:<persona>:<año>`). Lo único que este
 * conector agrega es la REVOCACIÓN de esa fuente cuando se anula la asistencia
 * (o la sesión) de quien ya no tiene otra evidencia EPP válida del año en la
 * faena: ni otra asistencia válida a una sesión `epp_art13` sin ocurrencia ni el
 * acta de ingreso que usa la misma clave. Si tiene otra, no se toca nada.
 */

import { and, eq, inArray, isNull, like } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpFulfillmentEvents,
  preventionCourseAttendees,
  preventionCourseSessions,
  preventionTrainingOccurrences,
  sstEvaluations,
  sstResponses,
  workers,
} from "@/db/schema"
import { logger } from "@/lib/logger"
import { EPP_MIN_MINUTES } from "@/lib/prevention/courses"
import { resolvePdtpAccreditationTarget } from "@/lib/services/pdtp/accreditation-bindings"
import type { AccreditationInput, RevocationInput } from "@/lib/services/pdtp/accreditation"
import {
  recordPdtpFulfillmentEvent,
  recordPdtpFulfillmentRevocation,
  recordPendingPdtpFulfillmentEvent,
  recordPendingPdtpFulfillmentRevocation,
} from "@/lib/services/pdtp/fulfillment"
import { pdtpWorkerSubjectKey } from "@/lib/services/pdtp/instrument-links-contract"
import { eppTrainingSourceId } from "./epp-training-accreditation-connector"
import { onboardingActivityNumbers } from "./worker-onboarding-connector"

type Client = DB | Tx

/** sourceType de los hechos de una sesión (unidad y asistencias). */
export const TRAINING_SESSION_SOURCE_TYPE = "capacitacion_sesion" as const

/**
 * Prefijo de la nota que deja una asistencia anulada (`annulCourseAttendee`): es
 * lo que distingue una asistencia anulada de una ausencia, porque la tabla no
 * tiene columna propia y las dos dejan `attended = false`.
 */
export const ATTENDANCE_ANNULLED_NOTE_PREFIX = "Asistencia anulada: "

export function trainingSessionUnitSourceId(sessionId: string): string {
  return `sesion:${sessionId}`
}

export function trainingAttendanceSourceId(sessionId: string, workerId: string): string {
  return `asistencia:${sessionId}:${workerId}`
}

/** El hecho que se entrega al libro: el del motor más lo que el nominal necesita. */
export type TrainingFactInput = AccreditationInput & {
  subjectKey?: string | null
  instrumentBindingIds?: string[]
}

/** Mediodía UTC de la fecha civil: el motor ubica el período contando el día en Chile. */
function anchor(plainDate: string): string {
  return `${plainDate.slice(0, 10)}T12:00:00.000Z`
}

/** El curso dueño de la sesión: el propio, o el de su ocurrencia en las sesiones anteriores a la columna. */
export async function resolveSessionCourseItemId(sessionId: string, client: Client = db): Promise<string | null> {
  const [row] = await client.select({
    own: preventionCourseSessions.trainingCatalogItemId,
    fromOccurrence: preventionTrainingOccurrences.catalogItemId,
  }).from(preventionCourseSessions)
    .leftJoin(preventionTrainingOccurrences, eq(preventionTrainingOccurrences.id, preventionCourseSessions.trainingOccurrenceId))
    .where(eq(preventionCourseSessions.id, sessionId))
    .limit(1)
  return row?.own ?? row?.fromOccurrence ?? null
}

/**
 * ¿Esta asistencia es un aporte válido? Asistió, no reprobó y, en las
 * capacitaciones de EPP, cumplió los 60 minutos de la regla existente. Es la
 * misma condición para emitir el hecho y para explicar por qué no cuenta.
 */
export function attendanceCountsForPdtp(
  attendee: { attended: boolean; minutes: number | null; evaluationResult: string | null },
  session: { kind: string; durationMinutes: number },
): { valid: true } | { valid: false; reason: string } {
  if (!attendee.attended) return { valid: false, reason: "No asistió o su asistencia se anuló." }
  if (attendee.evaluationResult === "reprobado") return { valid: false, reason: "Reprobó la evaluación." }
  if (session.kind === "epp_art13" && (attendee.minutes ?? session.durationMinutes) < EPP_MIN_MINUTES) {
    return { valid: false, reason: `Asistió menos de ${EPP_MIN_MINUTES} minutos, el mínimo de la capacitación de EPP.` }
  }
  return { valid: true }
}

/**
 * A qué actividades apunta un hecho: SÓLO a los vínculos operativos de las
 * compatibilidades del curso. El tipo no admite catálogo ni números: un hecho de
 * sesión que los llevara contaría en las actividades históricas del curso.
 */
export type TrainingFactRouting = { instrumentBindingIds: string[] }

/** Lo de una sesión que hace falta para armar sus hechos. */
export type TrainingSessionFactContext = {
  id: string
  worksiteId: string
  startsOn: string
  endsOn: string | null
  title: string
  trainingOccurrenceId: string | null
  /** Quien cerró la sesión (o, en su defecto, quien la creó): aprueba sus hechos. */
  actorUserId: string
  /** El curso dueño de la sesión. */
  itemId: string
}

/**
 * El día en que la sesión se realizó: el de término si lo hay, si no el de
 * inicio. Es la fecha de todos sus hechos, tanto al emitirlos al cerrar como al
 * reconciliarlos después con un vínculo.
 */
export function trainingSessionFactDate(session: { startsOn: string; endsOn: string | null }): string {
  return (session.endsOn ?? session.startsOn).slice(0, 10)
}

function baseFactInput(session: TrainingSessionFactContext, routing: TrainingFactRouting) {
  return {
    sourceType: TRAINING_SESSION_SOURCE_TYPE,
    worksiteId: session.worksiteId,
    occurredAt: anchor(trainingSessionFactDate(session)),
    executedQuantity: 1,
    autoApproveByUserId: session.actorUserId,
    actorUserId: session.actorUserId,
    ...routing,
  } as const
}

/** La unidad de la sesión (`sesion:<id>`): sin sujeto; sólo si la sesión no viene de una ocurrencia. */
export function trainingSessionUnitFact(session: TrainingSessionFactContext, routing: TrainingFactRouting): TrainingFactInput {
  return {
    ...baseFactInput(session, routing),
    sourceId: trainingSessionUnitSourceId(session.id),
    evidenceRef: `Sesión de capacitación: ${session.id}`,
    metadata: { factKind: "sesion", sessionId: session.id, trainingCatalogItemId: session.itemId, title: session.title },
  }
}

/** La asistencia de una persona (`asistencia:<sesión>:<persona>`), con su sujeto nominal. */
export function trainingAttendanceFact(session: TrainingSessionFactContext, workerId: string, routing: TrainingFactRouting): TrainingFactInput {
  return {
    ...baseFactInput(session, routing),
    sourceId: trainingAttendanceSourceId(session.id, workerId),
    subjectKey: pdtpWorkerSubjectKey(workerId),
    evidenceRef: `Asistencia a sesión de capacitación: ${session.id}`,
    metadata: { factKind: "asistencia", sessionId: session.id, workerId, trainingCatalogItemId: session.itemId },
  }
}

/**
 * El hecho tal como lo acredita el conector, sin destino: lo que la
 * reconciliación necesita (`PdtpNativeFact.accreditation`) cuando la sesión ya
 * tiene fila en el libro por OTRO vínculo del mismo curso y hay que contarla en
 * una actividad nueva sin reescribir esa fila. Misma fecha (`endsOn ?? startsOn`),
 * actor, evidencia, `subjectKey` y autoaprobación que la emisión normal; la
 * reconciliación agrega `instrumentBindingIds` y `onlyActivityIds`.
 */
export function trainingFactAccreditation(input: TrainingFactInput): Omit<TrainingFactInput, "catalogActivityIds" | "instrumentBindingIds"> {
  const { catalogActivityIds: _catalogActivityIds, instrumentBindingIds: _instrumentBindingIds, ...rest } = input
  void _catalogActivityIds
  void _instrumentBindingIds
  return rest
}

/**
 * Emite UN hecho por el libro. Es el único camino de escritura de este
 * conector: el cierre de la sesión y la reconciliación de un vínculo pasan por
 * acá, así que comparten claves idempotentes. Nunca lanza (el libro absorbe el
 * fallo y queda reprocesable).
 */
export async function emitTrainingFact(input: TrainingFactInput): Promise<void> {
  await recordPdtpFulfillmentEvent(input)
}

/* ── Trabajo del libro: pendiente en la transacción, proceso tras el commit ── */

/** Lo que una operación dejó pendiente en el libro y hay que procesar después del commit. */
export type TrainingLedgerWork = {
  facts: TrainingFactInput[]
  revocations: RevocationInput[]
}

const NO_WORK = (): TrainingLedgerWork => ({ facts: [], revocations: [] })

/**
 * Procesa tras el commit lo que la transacción dejó pendiente: acredita los
 * hechos y aplica las revocaciones por el libro (el mismo camino que las
 * ocurrencias). Lo que falle queda `pending`/`error` en el libro y lo reintenta
 * el reconciliador diario. Nunca lanza.
 */
export async function processTrainingLedgerWork(work: TrainingLedgerWork): Promise<void> {
  try {
    for (const fact of work.facts) await emitTrainingFact(fact)
    for (const revocation of work.revocations) await recordPdtpFulfillmentRevocation(revocation)
  } catch (error) {
    logger.error({ err: error }, "[training-session-connector] No se pudo procesar lo pendiente en el libro; lo reintenta el reconciliador.")
  }
}

async function revocableLedgerSources(client: Client, sourceType: string, sourceIds: string[]): Promise<Set<string>> {
  if (sourceIds.length === 0) return new Set()
  const rows = await client.select({ sourceId: pdtpFulfillmentEvents.sourceId }).from(pdtpFulfillmentEvents).where(and(
    eq(pdtpFulfillmentEvents.sourceType, sourceType),
    eq(pdtpFulfillmentEvents.eventType, "completed"),
    inArray(pdtpFulfillmentEvents.sourceId, sourceIds),
  ))
  return new Set(rows.map((row) => row.sourceId))
}

/**
 * Dentro de la transacción en que una sesión queda `cerrada`: deja PENDIENTES en
 * el libro la unidad (si no viene de una ocurrencia) y un hecho por asistente
 * válido, y devuelve lo que hay que procesar tras el commit. Si el curso no
 * tiene vínculos (compatibilidades activas) no escribe nada. Si falla el
 * libro, falla la transacción: la sesión y su rastro en el libro van juntos.
 */
export async function recordTrainingSessionClosePending(tx: Tx, sessionId: string): Promise<TrainingLedgerWork> {
  const [session] = await tx.select({
    id: preventionCourseSessions.id,
    kind: preventionCourseSessions.kind,
    status: preventionCourseSessions.status,
    worksiteId: preventionCourseSessions.worksiteId,
    startsOn: preventionCourseSessions.startsOn,
    endsOn: preventionCourseSessions.endsOn,
    durationMinutes: preventionCourseSessions.durationMinutes,
    title: preventionCourseSessions.title,
    trainingOccurrenceId: preventionCourseSessions.trainingOccurrenceId,
    closedByUserId: preventionCourseSessions.closedByUserId,
    createdByUserId: preventionCourseSessions.createdByUserId,
  }).from(preventionCourseSessions).where(eq(preventionCourseSessions.id, sessionId)).limit(1)
  if (!session || session.status !== "cerrada") return NO_WORK()

  const itemId = await resolveSessionCourseItemId(sessionId, tx)
  if (!itemId) return NO_WORK()
  // Sin `legacyActivityNumbers` y sólo los vínculos operativos: ver el docblock.
  const target = await resolvePdtpAccreditationTarget({
    sourceType: "capacitacion_ocurrencia",
    sourceId: itemId,
    eventType: "close",
  }, tx)
  const instrumentBindingIds = target.instrumentBindingIds ?? []
  if (instrumentBindingIds.length === 0) return NO_WORK()

  const context: TrainingSessionFactContext = {
    id: session.id,
    worksiteId: session.worksiteId,
    startsOn: session.startsOn,
    endsOn: session.endsOn,
    title: session.title,
    trainingOccurrenceId: session.trainingOccurrenceId,
    actorUserId: session.closedByUserId ?? session.createdByUserId,
    itemId,
  }
  const routing: TrainingFactRouting = { instrumentBindingIds }
  const facts: TrainingFactInput[] = []
  if (!session.trainingOccurrenceId) facts.push(trainingSessionUnitFact(context, routing))

  const attendees = await tx.select({
    workerId: preventionCourseAttendees.workerId,
    attended: preventionCourseAttendees.attended,
    minutes: preventionCourseAttendees.minutes,
    evaluationResult: preventionCourseAttendees.evaluationResult,
  }).from(preventionCourseAttendees).where(eq(preventionCourseAttendees.sessionId, sessionId))
  const eligible = attendees.filter((attendee) => attendanceCountsForPdtp(attendee, session).valid)
  if (eligible.length > 0) {
    // La acreditación es de la faena de la sesión: sólo cuentan quienes hoy son de ella.
    const present = await tx.select({ id: workers.id }).from(workers)
      .where(and(inArray(workers.id, eligible.map((attendee) => attendee.workerId)), eq(workers.worksiteId, session.worksiteId)))
    for (const worker of present) facts.push(trainingAttendanceFact(context, worker.id, routing))
  }

  for (const fact of facts) await recordPendingPdtpFulfillmentEvent(fact, tx)
  return { facts, revocations: [] }
}

/* ── EPP: ¿sigue habiendo evidencia de la N°63 de la persona? ──────────── */

/**
 * ¿Tiene la persona, en esa faena y año, otra evidencia EPP válida que sostenga
 * la N°63 (`capacitacion` / `epp-persona:<persona>:<año>`)? Esa clave la comparten
 * las asistencias válidas a sesiones `epp_art13` sin ocurrencia y la casilla de
 * capacitación de EPP del acta de ingreso conforme: mientras quede una, la
 * ejecución sigue respaldada. Se lee dentro de la transacción de la anulación,
 * así que la asistencia o la sesión que se anula ya no cuentan.
 */
async function eppEvidenceRemains(client: Client, input: { workerId: string; worksiteId: string; year: string }): Promise<boolean> {
  const attendances = await client.select({
    kind: preventionCourseSessions.kind,
    durationMinutes: preventionCourseSessions.durationMinutes,
    attended: preventionCourseAttendees.attended,
    minutes: preventionCourseAttendees.minutes,
    evaluationResult: preventionCourseAttendees.evaluationResult,
  }).from(preventionCourseAttendees)
    .innerJoin(preventionCourseSessions, eq(preventionCourseSessions.id, preventionCourseAttendees.sessionId))
    .where(and(
      eq(preventionCourseAttendees.workerId, input.workerId),
      eq(preventionCourseSessions.worksiteId, input.worksiteId),
      eq(preventionCourseSessions.kind, "epp_art13"),
      eq(preventionCourseSessions.status, "cerrada"),
      isNull(preventionCourseSessions.trainingOccurrenceId),
      like(preventionCourseSessions.startsOn, `${input.year}-%`),
    ))
  if (attendances.some((row) => attendanceCountsForPdtp(row, row).valid)) return true

  const actas = await client.select({ id: sstEvaluations.id, resultadoFinal: sstEvaluations.resultadoFinal }).from(sstEvaluations)
    .where(and(
      eq(sstEvaluations.workerId, input.workerId),
      eq(sstEvaluations.worksiteId, input.worksiteId),
      eq(sstEvaluations.definicionCode, "trabajador_nuevo"),
      eq(sstEvaluations.estado, "cerrado"),
      like(sstEvaluations.fechaEvaluacion, `${input.year}-%`),
    ))
  if (actas.length === 0) return false
  const responses = await client.select({
    evaluationId: sstResponses.evaluationId,
    seccionId: sstResponses.seccionId,
    itemId: sstResponses.itemId,
    estado: sstResponses.estado,
  }).from(sstResponses).where(inArray(sstResponses.evaluationId, actas.map((acta) => acta.id)))
  return actas.some((acta) => onboardingActivityNumbers({
    responses: responses.filter((response) => response.evaluationId === acta.id),
    resultadoFinal: acta.resultadoFinal,
  }).includes(EPP_ACTIVITY_NUMBER))
}

/** N°63: «Capacitar sobre uso, reposición y eliminación de EPP». */
const EPP_ACTIVITY_NUMBER = 63

/**
 * Revocaciones de la N°63 por persona al anular la asistencia o la sesión de
 * una capacitación de EPP sin ocurrencia: sólo para quien ya no tiene otra
 * evidencia válida del año. Sólo se revoca lo que llegó al libro.
 */
async function eppRevocations(tx: Tx, input: {
  session: { kind: string; worksiteId: string; startsOn: string; trainingOccurrenceId: string | null }
  workerIds: string[]
  userId: string
  reason: string
}): Promise<RevocationInput[]> {
  const { session } = input
  if (session.kind !== "epp_art13" || session.trainingOccurrenceId || input.workerIds.length === 0) return []
  const year = session.startsOn.slice(0, 4)
  const orphaned: string[] = []
  for (const workerId of input.workerIds) {
    if (!(await eppEvidenceRemains(tx, { workerId, worksiteId: session.worksiteId, year }))) orphaned.push(workerId)
  }
  const sourceIds = orphaned.map((workerId) => eppTrainingSourceId(workerId, session.startsOn))
  const inLedger = await revocableLedgerSources(tx, "capacitacion", sourceIds)
  return sourceIds.filter((sourceId) => inLedger.has(sourceId)).map((sourceId) => ({
    sourceType: "capacitacion" as const,
    sourceId,
    worksiteId: session.worksiteId,
    revokedBy: input.userId,
    reason: input.reason,
  }))
}

/**
 * Dentro de la transacción que anula una sesión cerrada: deja PENDIENTES las
 * revocaciones de su unidad y de la asistencia de cada persona (sólo de lo que
 * llegó al libro) y, si era de EPP sin ocurrencia, de la N°63 de quien se queda
 * sin otra evidencia. Se llama DESPUÉS de marcar la sesión como anulada.
 */
export async function recordTrainingSessionAnnulPending(
  tx: Tx,
  sessionId: string,
  actor: { userId: string; reason: string },
): Promise<TrainingLedgerWork> {
  const [session] = await tx.select({
    kind: preventionCourseSessions.kind,
    worksiteId: preventionCourseSessions.worksiteId,
    startsOn: preventionCourseSessions.startsOn,
    durationMinutes: preventionCourseSessions.durationMinutes,
    trainingOccurrenceId: preventionCourseSessions.trainingOccurrenceId,
  }).from(preventionCourseSessions).where(eq(preventionCourseSessions.id, sessionId)).limit(1)
  if (!session) return NO_WORK()
  const attendees = await tx.select({
    workerId: preventionCourseAttendees.workerId,
    attended: preventionCourseAttendees.attended,
    minutes: preventionCourseAttendees.minutes,
    evaluationResult: preventionCourseAttendees.evaluationResult,
  }).from(preventionCourseAttendees).where(eq(preventionCourseAttendees.sessionId, sessionId))

  const candidates = [
    ...(session.trainingOccurrenceId ? [] : [trainingSessionUnitSourceId(sessionId)]),
    ...attendees.filter((attendee) => attendee.attended).map((attendee) => trainingAttendanceSourceId(sessionId, attendee.workerId)),
  ]
  const inLedger = await revocableLedgerSources(tx, TRAINING_SESSION_SOURCE_TYPE, candidates)
  const revocations: RevocationInput[] = candidates.filter((sourceId) => inLedger.has(sourceId)).map((sourceId) => ({
    sourceType: TRAINING_SESSION_SOURCE_TYPE,
    sourceId,
    worksiteId: session.worksiteId,
    revokedBy: actor.userId,
    reason: actor.reason,
  }))
  revocations.push(...await eppRevocations(tx, {
    session,
    workerIds: attendees.filter((attendee) => attendanceCountsForPdtp(attendee, session).valid).map((attendee) => attendee.workerId),
    userId: actor.userId,
    reason: actor.reason,
  }))
  for (const revocation of revocations) await recordPendingPdtpFulfillmentRevocation(revocation, tx)
  return { facts: [], revocations }
}

/**
 * Dentro de la transacción que anula la asistencia de UNA persona: deja
 * PENDIENTE la revocación de su hecho en esa sesión (si llegó al libro) y, si la
 * sesión era de EPP sin ocurrencia y la persona queda sin otra evidencia, la de
 * su N°63. `wasValid`: la asistencia contaba antes de anularse. Se llama
 * DESPUÉS de dejar la asistencia en `attended = false`.
 */
export async function recordTrainingAttendeeAnnulPending(tx: Tx, input: {
  sessionId: string
  workerId: string
  wasValid: boolean
  userId: string
  reason: string
}): Promise<TrainingLedgerWork> {
  const [session] = await tx.select({
    kind: preventionCourseSessions.kind,
    worksiteId: preventionCourseSessions.worksiteId,
    startsOn: preventionCourseSessions.startsOn,
    trainingOccurrenceId: preventionCourseSessions.trainingOccurrenceId,
  }).from(preventionCourseSessions).where(eq(preventionCourseSessions.id, input.sessionId)).limit(1)
  if (!session) return NO_WORK()
  const sourceId = trainingAttendanceSourceId(input.sessionId, input.workerId)
  const inLedger = await revocableLedgerSources(tx, TRAINING_SESSION_SOURCE_TYPE, [sourceId])
  const revocations: RevocationInput[] = inLedger.has(sourceId)
    ? [{ sourceType: TRAINING_SESSION_SOURCE_TYPE, sourceId, worksiteId: session.worksiteId, revokedBy: input.userId, reason: input.reason }]
    : []
  if (input.wasValid) {
    revocations.push(...await eppRevocations(tx, { session, workerIds: [input.workerId], userId: input.userId, reason: input.reason }))
  }
  for (const revocation of revocations) await recordPendingPdtpFulfillmentRevocation(revocation, tx)
  return { facts: [], revocations }
}
