/**
 * lib/services/pdtp-adapters/training-native-fact-provider.ts
 *
 * Proveedor de hechos nativos de Capacitación para la reconciliación de un
 * vínculo (`lib/services/pdtp/link-reconciliation.ts`): lista, desde las
 * sesiones verificables del curso, los hechos que aportarían a una actividad si
 * el curso hubiera estado vinculado cuando ocurrieron, y sabe emitir cada uno
 * por el conector normal (`training-session-accreditation-connector.ts`).
 *
 * Sirve para dos casos: se vinculó el curso DESPUÉS de dictar sesiones (no hay
 * fila en el libro, porque sin destino el conector no escribe nada), o la
 * emisión posterior al cierre falló antes de llegar al libro.
 *
 * - Sólo sesiones `cerrada` del curso (la propia columna o, en las anteriores a
 *   ella, la ocurrencia del ítem) con su fecha de realización en `[from, to)` y,
 *   si el vínculo es de una faena, de esa faena. La fecha es la misma que usa el
 *   conector al emitir (`trainingSessionFactDate`), así que una sesión cae en el
 *   mismo período de las dos maneras.
 * - Por sesión, la unidad (`sesion:<id>`, sólo si no viene de una ocurrencia) y un
 *   hecho por asistente válido (`asistencia:<sesión>:<persona>`). Una asistencia
 *   anulada, reprobada, ausente o de alguien que ya no es de la faena no se lista.
 * - Se omite la clase de hecho que ninguna actividad vinculada a esta
 *   compatibilidad puede contar (la unidad no cuenta en una cobertura por
 *   personas, ni la asistencia en una por cantidad), para que la vista previa no
 *   prometa lo que aplicar no va a poder acreditar.
 * - `accreditation` (lo mismo que acredita la emisión normal, sin destino: fecha
 *   propia, quien cerró, evidencia, `subjectKey` y autoaprobación) permite contar
 *   una sesión que YA tiene fila en el libro por otro vínculo del mismo curso
 *   (el curso ligado a la actividad A y después también a la B) sin reescribir
 *   esa fila ni tocar lo que A ya contó.
 * - `emit` escribe SÓLO ese hecho, con `instrumentBindingIds: [bindingId]`, sin
 *   catálogo ni números, y con las mismas claves idempotentes de la emisión
 *   normal: repetirlo no duplica.
 * - Las etiquetas no llevan datos personales.
 *
 * Este archivo no importa `link-reconciliation` en tiempo de ejecución (sólo sus
 * tipos): quien registra el proveedor es `training-native-fact-registration.ts`,
 * que sí lo hace.
 */

import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm"
import type { DB, Tx } from "@/db"
import {
  pdtpActivities,
  pdtpActivityInstrumentLinks,
  preventionCourseAttendees,
  preventionCourseSessions,
  preventionTrainingOccurrences,
  workers,
} from "@/db/schema"
import { formatDate } from "@/lib/utils"
import type { PdtpNativeFact, PdtpNativeFactProvider, PdtpNativeFactQuery } from "@/lib/services/pdtp/link-reconciliation"
import {
  TRAINING_SESSION_SOURCE_TYPE,
  attendanceCountsForPdtp,
  emitTrainingFact,
  trainingAttendanceFact,
  trainingAttendanceSourceId,
  trainingFactAccreditation,
  trainingSessionFactDate,
  trainingSessionUnitFact,
  trainingSessionUnitSourceId,
  type TrainingSessionFactContext,
} from "./training-session-accreditation-connector"

type Client = DB | Tx

/**
 * Tope de hechos que se listan por consulta: uno más que
 * `PDTP_RECONCILIATION_MAX_ITEMS` (500), para que la reconciliación sepa que hay
 * más y avise que quedó truncada. Un test lo mantiene alineado.
 */
export const TRAINING_NATIVE_FACT_LIMIT = 501
const SESSION_BATCH = 50

/** Qué clases de hecho puede contar alguna actividad vinculada a esta compatibilidad. */
async function neededFactKinds(client: Client, bindingId: string): Promise<{ unit: boolean; attendance: boolean }> {
  const rows = await client.select({
    indicatorMode: pdtpActivities.indicatorMode,
    coverageCounting: pdtpActivities.coverageCounting,
  }).from(pdtpActivityInstrumentLinks)
    .innerJoin(pdtpActivities, eq(pdtpActivities.id, pdtpActivityInstrumentLinks.activityId))
    .where(eq(pdtpActivityInstrumentLinks.bindingId, bindingId))
  if (rows.length === 0) return { unit: true, attendance: true }
  const distinct = (row: (typeof rows)[number]) => row.indicatorMode === "coverage" && row.coverageCounting === "distinct_subjects"
  return { unit: rows.some((row) => !distinct(row)), attendance: rows.some(distinct) }
}

export const trainingNativeFactProvider: PdtpNativeFactProvider = {
  async listFacts(query: PdtpNativeFactQuery, client: Client): Promise<PdtpNativeFact[]> {
    const needed = await neededFactKinds(client, query.bindingId)
    const itemId = sql<string | null>`coalesce(${preventionCourseSessions.trainingCatalogItemId}, ${preventionTrainingOccurrences.catalogItemId})`
    const sessionDate = sql<string>`coalesce(${preventionCourseSessions.endsOn}, ${preventionCourseSessions.startsOn})`
    const sessions = await client.select({
      id: preventionCourseSessions.id,
      kind: preventionCourseSessions.kind,
      worksiteId: preventionCourseSessions.worksiteId,
      startsOn: preventionCourseSessions.startsOn,
      endsOn: preventionCourseSessions.endsOn,
      durationMinutes: preventionCourseSessions.durationMinutes,
      title: preventionCourseSessions.title,
      trainingOccurrenceId: preventionCourseSessions.trainingOccurrenceId,
      closedByUserId: preventionCourseSessions.closedByUserId,
      createdByUserId: preventionCourseSessions.createdByUserId,
    }).from(preventionCourseSessions)
      .leftJoin(preventionTrainingOccurrences, eq(preventionTrainingOccurrences.id, preventionCourseSessions.trainingOccurrenceId))
      .where(and(
        eq(preventionCourseSessions.status, "cerrada"),
        eq(itemId, query.instrument.sourceId),
        query.worksiteId ? eq(preventionCourseSessions.worksiteId, query.worksiteId) : undefined,
        gte(sessionDate, query.from),
        query.to ? lt(sessionDate, query.to) : undefined,
      ))
      .orderBy(asc(sessionDate), asc(preventionCourseSessions.id))
      .limit(TRAINING_NATIVE_FACT_LIMIT)

    const bindingRouting = { instrumentBindingIds: [query.bindingId] }
    const facts: PdtpNativeFact[] = []
    for (let offset = 0; offset < sessions.length && facts.length < TRAINING_NATIVE_FACT_LIMIT; offset += SESSION_BATCH) {
      const batch = sessions.slice(offset, offset + SESSION_BATCH)
      const attendeesBySession = new Map<string, Array<{ workerId: string; attended: boolean; minutes: number | null; evaluationResult: string | null }>>()
      const presentWorkers = new Map<string, string>()
      if (needed.attendance) {
        const attendees = await client.select({
          sessionId: preventionCourseAttendees.sessionId,
          workerId: preventionCourseAttendees.workerId,
          attended: preventionCourseAttendees.attended,
          minutes: preventionCourseAttendees.minutes,
          evaluationResult: preventionCourseAttendees.evaluationResult,
        }).from(preventionCourseAttendees)
          .where(inArray(preventionCourseAttendees.sessionId, batch.map((session) => session.id)))
          .orderBy(asc(preventionCourseAttendees.sessionId), asc(preventionCourseAttendees.workerId))
        for (const attendee of attendees) {
          const list = attendeesBySession.get(attendee.sessionId) ?? []
          list.push(attendee)
          attendeesBySession.set(attendee.sessionId, list)
        }
        if (attendees.length > 0) {
          const rows = await client.select({ id: workers.id, worksiteId: workers.worksiteId }).from(workers)
            .where(inArray(workers.id, [...new Set(attendees.map((attendee) => attendee.workerId))]))
          for (const row of rows) presentWorkers.set(row.id, row.worksiteId)
        }
      }

      for (const session of batch) {
        const context: TrainingSessionFactContext = {
          id: session.id,
          worksiteId: session.worksiteId,
          startsOn: session.startsOn,
          endsOn: session.endsOn,
          title: session.title,
          trainingOccurrenceId: session.trainingOccurrenceId,
          actorUserId: session.closedByUserId ?? session.createdByUserId,
          itemId: query.instrument.sourceId,
        }
        const date = formatDate(trainingSessionFactDate(session))
        if (needed.unit && !session.trainingOccurrenceId) {
          const input = trainingSessionUnitFact(context, bindingRouting)
          facts.push({
            factKey: trainingSessionUnitSourceId(session.id),
            factSourceType: TRAINING_SESSION_SOURCE_TYPE,
            occurredAt: input.occurredAt,
            worksiteId: session.worksiteId,
            label: `Sesión del ${date}`,
            emit: () => emitTrainingFact(trainingSessionUnitFact(context, bindingRouting)),
            accreditation: trainingFactAccreditation(input),
          })
        }
        if (!needed.attendance) continue
        for (const attendee of attendeesBySession.get(session.id) ?? []) {
          // La misma condición que al emitir: válida y de una persona que hoy es de la faena de la sesión.
          if (!attendanceCountsForPdtp(attendee, session).valid) continue
          if (presentWorkers.get(attendee.workerId) !== session.worksiteId) continue
          const workerId = attendee.workerId
          const input = trainingAttendanceFact(context, workerId, bindingRouting)
          facts.push({
            factKey: trainingAttendanceSourceId(session.id, workerId),
            factSourceType: TRAINING_SESSION_SOURCE_TYPE,
            occurredAt: input.occurredAt,
            worksiteId: session.worksiteId,
            label: `Asistencia en sesión del ${date}`,
            emit: () => emitTrainingFact(trainingAttendanceFact(context, workerId, bindingRouting)),
            // Con `subjectKey` (no está en el tipo del contrato, pero la reconciliación lo reenvía tal cual al motor).
            accreditation: trainingFactAccreditation(input),
          })
        }
      }
    }
    return facts.slice(0, TRAINING_NATIVE_FACT_LIMIT)
  },
}
