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
 * Va por el libro (`recordPdtpFulfillmentEvent`), después del commit de la
 * sesión: el hecho queda durable y, si el motor no pudo acreditar (programa en
 * borrador, faena fuera del programa), el reconciliador lo reintenta. Nunca
 * tumba el cierre ni la anulación.
 *
 * La reconciliación de un vínculo posterior a las sesiones
 * (`training-native-fact-provider.ts`) usa los mismos constructores de hecho y
 * `emitTrainingFact`, así que comparten claves idempotentes.
 *
 * No toca el camino de EPP (`epp-training-accreditation-connector.ts`): la N°63
 * por persona y año sigue siendo suya, con su propio sourceType y sourceId. Acá
 * sólo se emite cuando el curso tiene un destino resuelto por
 * `resolvePdtpAccreditationTarget`; sin vínculo ni binding no se escribe nada.
 */

import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import {
  preventionCourseAttendees,
  preventionCourseSessions,
  preventionTrainingOccurrences,
  workers,
} from "@/db/schema"
import { logger } from "@/lib/logger"
import { EPP_MIN_MINUTES } from "@/lib/prevention/courses"
import { resolvePdtpAccreditationTarget } from "@/lib/services/pdtp/accreditation-bindings"
import type { AccreditationInput } from "@/lib/services/pdtp/accreditation"
import { recordPdtpFulfillmentEvent, recordPdtpFulfillmentRevocation } from "@/lib/services/pdtp/fulfillment"
import {
  hasPdtpAccreditationTarget,
  pdtpWorkerSubjectKey,
  type PdtpAccreditationTargetLike,
} from "@/lib/services/pdtp/instrument-links-contract"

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
export async function resolveSessionCourseItemId(sessionId: string): Promise<string | null> {
  const [row] = await db.select({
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

/** A qué actividades apunta un hecho: el destino resuelto del curso, o un único vínculo (reconciliación). */
export type TrainingFactRouting = Pick<TrainingFactInput, "catalogActivityIds" | "instrumentBindingIds">

function routingOf(target: PdtpAccreditationTargetLike): TrainingFactRouting {
  return {
    ...(target.catalogActivityIds?.length ? { catalogActivityIds: target.catalogActivityIds } : {}),
    ...(target.instrumentBindingIds?.length ? { instrumentBindingIds: target.instrumentBindingIds } : {}),
  }
}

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
 * Emite UN hecho por el libro. Es el único camino de escritura de este
 * conector: el cierre de la sesión y la reconciliación de un vínculo pasan por
 * acá, así que comparten claves idempotentes. Nunca lanza (el libro absorbe el
 * fallo y queda reprocesable).
 */
export async function emitTrainingFact(input: TrainingFactInput): Promise<void> {
  await recordPdtpFulfillmentEvent(input)
}

/**
 * Tras cerrar una sesión: emite la unidad (si no viene de una ocurrencia) y un
 * hecho por asistente válido. Idempotente: el motor deduplica por actividad,
 * faena, sourceType y sourceId, así que reintentar no duplica ni acredita dos
 * veces. Nunca lanza.
 */
export async function onTrainingSessionClosed(sessionId: string): Promise<{ unit: boolean; attendances: number }> {
  const none = { unit: false, attendances: 0 }
  try {
    const [session] = await db.select({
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
    if (!session || session.status !== "cerrada") return none

    const itemId = await resolveSessionCourseItemId(sessionId)
    if (!itemId) return none
    // Sin `legacyActivityNumbers` a propósito: los números heredados del ítem
    // (p. ej. la N°63 de CAP-03) los acredita la ocurrencia, no cada sesión.
    const target = await resolvePdtpAccreditationTarget({
      sourceType: "capacitacion_ocurrencia",
      sourceId: itemId,
      eventType: "close",
    })
    if (!hasPdtpAccreditationTarget(target)) return none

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
    const routing = routingOf(target)

    let unit = false
    if (!session.trainingOccurrenceId) {
      await emitTrainingFact(trainingSessionUnitFact(context, routing))
      unit = true
    }

    const attendees = await db.select({
      workerId: preventionCourseAttendees.workerId,
      attended: preventionCourseAttendees.attended,
      minutes: preventionCourseAttendees.minutes,
      evaluationResult: preventionCourseAttendees.evaluationResult,
    }).from(preventionCourseAttendees).where(eq(preventionCourseAttendees.sessionId, sessionId))
    const eligible = attendees.filter((attendee) => attendanceCountsForPdtp(attendee, session).valid)
    if (eligible.length === 0) return { unit, attendances: 0 }

    // La acreditación es de la faena de la sesión: sólo cuentan quienes hoy son de ella.
    const present = await db.select({ id: workers.id }).from(workers)
      .where(and(inArray(workers.id, eligible.map((attendee) => attendee.workerId)), eq(workers.worksiteId, session.worksiteId)))
    for (const worker of present) await emitTrainingFact(trainingAttendanceFact(context, worker.id, routing))
    return { unit, attendances: present.length }
  } catch (error) {
    logger.error({ err: error, sessionId }, "[training-session-connector] No se pudieron emitir los hechos de la sesión.")
    return none
  }
}

/**
 * Tras anular una sesión: revoca la unidad y la asistencia de cada persona que
 * había asistido. Revocar lo que nunca se acreditó no hace nada. Nunca lanza.
 */
export async function onTrainingSessionAnnulled(
  sessionId: string,
  actor: { userId: string; reason: string },
): Promise<void> {
  try {
    const [session] = await db.select({
      worksiteId: preventionCourseSessions.worksiteId,
      trainingOccurrenceId: preventionCourseSessions.trainingOccurrenceId,
    }).from(preventionCourseSessions).where(eq(preventionCourseSessions.id, sessionId)).limit(1)
    if (!session) return
    if (!session.trainingOccurrenceId) {
      await recordPdtpFulfillmentRevocation({
        sourceType: TRAINING_SESSION_SOURCE_TYPE,
        sourceId: trainingSessionUnitSourceId(sessionId),
        worksiteId: session.worksiteId,
        revokedBy: actor.userId,
        reason: actor.reason,
      })
    }
    const attendees = await db.select({ workerId: preventionCourseAttendees.workerId })
      .from(preventionCourseAttendees)
      .where(and(eq(preventionCourseAttendees.sessionId, sessionId), eq(preventionCourseAttendees.attended, true)))
    for (const attendee of attendees) {
      await recordPdtpFulfillmentRevocation({
        sourceType: TRAINING_SESSION_SOURCE_TYPE,
        sourceId: trainingAttendanceSourceId(sessionId, attendee.workerId),
        worksiteId: session.worksiteId,
        revokedBy: actor.userId,
        reason: actor.reason,
      })
    }
  } catch (error) {
    logger.error({ err: error, sessionId }, "[training-session-connector] No se pudo revocar el aporte de la sesión anulada.")
  }
}

/** Tras anular una asistencia: revoca sólo el hecho de esa persona en esa sesión. Nunca lanza. */
export async function onTrainingAttendeeAnnulled(input: {
  sessionId: string
  workerId: string
  worksiteId: string
  userId: string
  reason: string
}): Promise<void> {
  try {
    await recordPdtpFulfillmentRevocation({
      sourceType: TRAINING_SESSION_SOURCE_TYPE,
      sourceId: trainingAttendanceSourceId(input.sessionId, input.workerId),
      worksiteId: input.worksiteId,
      revokedBy: input.userId,
      reason: input.reason,
    })
  } catch (error) {
    logger.error({ err: error, sessionId: input.sessionId, workerId: input.workerId }, "[training-session-connector] No se pudo revocar la asistencia anulada.")
  }
}
