/**
 * lib/services/pdtp-adapters/epp-training-accreditation-connector.ts
 *
 * N°63 («Capacitar sobre uso, reposición y eliminación de EPP»), por persona
 * (PER-10 / PER-11). Tiene dos vías que antes se sumaban sin saberlo:
 *
 * 1. la casilla `capacitacion_epp` del acta de trabajador nuevo
 *    (`worker-onboarding-connector.ts`), y
 * 2. la asistencia a una sesión `epp_art13` de 60 min o más
 *    (`lib/services/prevention-courses.ts`).
 *
 * Las dos acreditan con el MISMO sourceType y sourceId (`epp-persona:<worker>:<año>`),
 * así que la clave idempotente del motor las trata como un solo hecho: una persona
 * cuenta una vez por año aunque tenga acta y sesión. No es una obligación
 * (la N°63 es a demanda y no se mide por plazo), de modo que acredita directo.
 *
 * Las sesiones enlazadas a una ocurrencia del catálogo (CAP-03) NO pasan por
 * acá: la ocurrencia ya acredita la N°63 de la faena
 * (`capacitacion_ocurrencia`), y sumar la persona duplicaría el hecho.
 */

import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { preventionCourseAttendees, preventionCourseSessions, workers } from "@/db/schema"
import { EPP_MIN_MINUTES } from "@/lib/prevention/courses"
import { recordPdtpFulfillmentEvent } from "@/lib/services/pdtp/fulfillment"
import { logger } from "@/lib/logger"

export const EPP_TRAINING_ACTIVITY_NUMBER = 63

/** Clave compartida por el acta y la sesión: una persona, un año. */
export function eppTrainingSourceId(workerId: string, plainDate: string): string {
  return `epp-persona:${workerId}:${plainDate.slice(0, 4)}`
}

/** Mediodía UTC de la fecha civil: el motor ubica el período contando el día en Chile. */
function anchor(plainDate: string): string {
  return `${plainDate.slice(0, 10)}T12:00:00.000Z`
}

/** Acredita la N°63 de una persona. Idempotente por persona y año. */
export async function accreditWorkerEppTraining(input: {
  workerId: string
  worksiteId: string
  plainDate: string
  evidenceRef: string
  origin: "acta" | "sesion"
  refId: string
}): Promise<void> {
  await recordPdtpFulfillmentEvent({
    sourceType: "capacitacion",
    sourceId: eppTrainingSourceId(input.workerId, input.plainDate),
    worksiteId: input.worksiteId,
    activityNumbers: [EPP_TRAINING_ACTIVITY_NUMBER],
    occurredAt: anchor(input.plainDate),
    executedQuantity: 1,
    evidenceRef: input.evidenceRef,
    metadata: { workerId: input.workerId, origin: input.origin, refId: input.refId, plainDate: input.plainDate },
  })
}

/**
 * Tras cerrar una sesión `epp_art13` sin ocurrencia: acredita a cada asistente
 * con ≥ 60 min y sin evaluación reprobada. Nunca tumba el cierre de la sesión.
 */
export async function onEppCourseSessionClosed(sessionId: string): Promise<{ accredited: number }> {
  try {
    const [session] = await db.select({
      id: preventionCourseSessions.id,
      kind: preventionCourseSessions.kind,
      status: preventionCourseSessions.status,
      worksiteId: preventionCourseSessions.worksiteId,
      startsOn: preventionCourseSessions.startsOn,
      durationMinutes: preventionCourseSessions.durationMinutes,
      trainingOccurrenceId: preventionCourseSessions.trainingOccurrenceId,
    }).from(preventionCourseSessions).where(eq(preventionCourseSessions.id, sessionId)).limit(1)
    if (!session || session.kind !== "epp_art13" || session.status !== "cerrada" || session.trainingOccurrenceId) return { accredited: 0 }

    const attendees = await db.select({
      workerId: preventionCourseAttendees.workerId,
      attended: preventionCourseAttendees.attended,
      minutes: preventionCourseAttendees.minutes,
      evaluationResult: preventionCourseAttendees.evaluationResult,
    }).from(preventionCourseAttendees).where(eq(preventionCourseAttendees.sessionId, sessionId))
    const eligible = attendees.filter((a) => a.attended && (a.minutes ?? session.durationMinutes) >= EPP_MIN_MINUTES && a.evaluationResult !== "reprobado")
    if (eligible.length === 0) return { accredited: 0 }

    // La acreditación es de la faena de la persona dentro del programa; la sesión ya validó que pertenecen a `session.worksiteId`.
    const present = await db.select({ id: workers.id }).from(workers)
      .where(and(inArray(workers.id, eligible.map((a) => a.workerId)), eq(workers.worksiteId, session.worksiteId)))
    for (const worker of present) {
      await accreditWorkerEppTraining({
        workerId: worker.id,
        worksiteId: session.worksiteId,
        plainDate: session.startsOn,
        evidenceRef: `Sesión de capacitación de EPP (art. 13): ${session.id}`,
        origin: "sesion",
        refId: session.id,
      })
    }
    return { accredited: present.length }
  } catch (error) {
    logger.error({ err: error, sessionId }, "[epp-training-connector] No se pudo acreditar la N°63 de la sesión.")
    return { accredited: 0 }
  }
}
