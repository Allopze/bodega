import { and, eq, inArray, isNotNull, or } from "drizzle-orm"
import { todayInChile } from "@/lib/utils"
import { logger } from "@/lib/logger"
import { db } from "@/db"
import {
  preventionIncidentNotifications,
  preventionIncidents,
} from "@/db/schema"
import { markOverdueIncidentNotifications } from "@/lib/services/prevention-incidents"
import { IMMEDIATE_NOTICE_TYPES, formatElapsed, isImmediateNoticeType, notificationLaneLabel } from "@/lib/prevention/incidents"
import {
  createNotifications,
  getUserIdsWithPermissionForWorksite,
} from "@/lib/services/notifications"

export interface IncidentReminderResult {
  upcomingLanes: number
  overdueLanes: number
  fatalImmediateLanes: number
  notifiedUsers: number
  /** Entidades omitidas por error, para que una corrida degradada sea visible. */
  errors: number
}

export async function runPreventionIncidentReminders(now = new Date()): Promise<IncidentReminderResult> {
  // Contador de entidades omitidas por error: viaja en el JSON del cron para
  // que una corrida degradada sea visible en vez de parecer exitosa.
  let errors = 0
  await markOverdueIncidentNotifications({ now })
  const lanes = await db.select({
    lane: preventionIncidentNotifications,
    incidentCode: preventionIncidents.code,
    worksiteId: preventionIncidents.worksiteId,
    incidentStatus: preventionIncidents.status,
    knownAt: preventionIncidents.knownAt,
    fatalOrSerious: preventionIncidents.isFatalOrSerious,
  }).from(preventionIncidentNotifications)
    .innerJoin(preventionIncidents, and(
      inArray(preventionIncidentNotifications.status, ["pending", "overdue"]),
      // Los avisos inmediatos (DT/SEREMI) no tienen plazo, pero sí recordatorio (INC-22).
      or(isNotNull(preventionIncidentNotifications.deadlineAt), inArray(preventionIncidentNotifications.notificationType, [...IMMEDIATE_NOTICE_TYPES])),
      eq(preventionIncidentNotifications.incidentId, preventionIncidents.id),
    ))

  // Pre-resolver permission lookups per worksite
  const uniqueWorksiteIds = [...new Set(lanes.map((l) => l.worksiteId))]
  const notifyByWs = new Map<string, string[]>()
  const closeByWs = new Map<string, string[]>()
  await Promise.all(uniqueWorksiteIds.map(async (wsId) => {
    const [notifiers, closers] = await Promise.all([
      getUserIdsWithPermissionForWorksite("prevention:incidents:notify", wsId),
      getUserIdsWithPermissionForWorksite("prevention:incidents:close", wsId),
    ])
    notifyByWs.set(wsId, notifiers)
    closeByWs.set(wsId, closers)
  }))

  const notified = new Set<string>()
  let upcomingLanes = 0
  let overdueLanes = 0
  let fatalImmediateLanes = 0
  const nowMs = now.getTime()
  // Día civil CHILENO, no UTC: con `toISOString()` una corrida a las 20:30 de
  // Chile grababa la clave con la fecha del día siguiente, y la corrida de la
  // mañana quedaba deduplicada — el carril DT/SEREMI atrasado perdía su
  // recordatorio. Es el peor sitio posible para un corrimiento de día.
  const day = todayInChile(now)

  for (const { lane, incidentCode, worksiteId, fatalOrSerious, knownAt } of lanes) {
    try {
      const isImmediateFatalLane = fatalOrSerious && isImmediateNoticeType(lane.notificationType)
      // Un aviso inmediato no tiene plazo: nunca «próximo a vencer» ni «vencido» por
      // reloj. Sólo es «atrasado» cuando `markOverdueIncidentNotifications` lo escaló
      // (status overdue, a la hora de conocerse el evento sin aviso registrado).
      if (!lane.deadlineAt && !isImmediateFatalLane) continue
      const remainingMs = lane.deadlineAt && !isImmediateFatalLane ? new Date(lane.deadlineAt).getTime() - nowMs : Number.POSITIVE_INFINITY
      // Dos tramos antes del plazo (PV-1): a 12 h y a 6 h. Cada uno con su `dedupeKey`.
      const isUpcoming = lane.status === "pending" && remainingMs > 0 && remainingMs <= 12 * 60 * 60 * 1000
      const isOverdue = lane.status === "overdue" || remainingMs <= 0
      if (!isImmediateFatalLane && !isUpcoming && !isOverdue) continue

      const owners = lane.responsibleUserId ? [lane.responsibleUserId] : []
      const managers = notifyByWs.get(worksiteId) ?? []
      const recipients = [...new Set([...owners, ...managers])]
      recipients.forEach((id) => notified.add(id))
      if (isImmediateFatalLane) fatalImmediateLanes++
      else if (isOverdue) overdueLanes++
      else upcomingLanes++

      const urgency = isImmediateFatalLane
        ? "Notificación fatal/grave inmediata"
        : isOverdue
          ? "Notificación legal atrasada"
          : "Notificación legal próxima a vencer"
      await createNotifications(recipients, {
        type: "system_alert",
        title: `${urgency}: ${incidentCode}`,
        body: isImmediateFatalLane
          ? `${notificationLaneLabel(lane.notificationType)} · inmediato (han pasado ${formatElapsed(nowMs - new Date(knownAt).getTime())} desde que se conoció). La plataforma no avisa a la autoridad: registra el aviso cuando lo hagas.`
          : `${notificationLaneLabel(lane.notificationType)} · plazo ${lane.deadlineAt}. El sistema controla la presentación y evidencia; no declara envío automático a la autoridad.`,
        entityType: "prevention_incident",
        entityId: lane.incidentId,
        entityHref: `/prevencion/incidentes/${lane.incidentId}`,
        dedupeKey: `incident-notification:${lane.id}:${isImmediateFatalLane ? "immediate" : isOverdue ? `overdue:${day}` : remainingMs <= 6 * 60 * 60 * 1000 ? "six-hours" : "twelve-hours"}`,
      })

      // Escalamiento a Jefatura: el aviso inmediato sólo cuando ya pasó la hora
      // sin registro (status overdue); los demás carriles, al vencer su plazo.
      if (isOverdue) {
        const escalation = closeByWs.get(worksiteId) ?? []
        escalation.forEach((id) => notified.add(id))
        await createNotifications(escalation, {
          type: "system_alert",
          title: `Escalamiento: ${notificationLaneLabel(lane.notificationType)} · ${incidentCode}`,
          body: isImmediateFatalLane
            ? "Evento fatal/grave sin aviso registrado a la autoridad después de la hora de tolerancia interna: confirmar el aviso, las medidas inmediatas y la suspensión antes de cualquier reinicio."
            : `El plazo ${lane.deadlineAt} fue superado y el carril sigue sin evidencia de presentación.`,
          entityType: "prevention_incident",
          entityId: lane.incidentId,
          entityHref: `/prevencion/incidentes/${lane.incidentId}`,
          dedupeKey: `incident-notification-escalation:${lane.id}:${isImmediateFatalLane ? "immediate" : day}`,
        })
      }
    } catch (error) {
      errors++
      logger.error("[prevention-incident-reminders] entidad omitida por error", error)
    }
  }

  return { upcomingLanes, overdueLanes, fatalImmediateLanes, notifiedUsers: notified.size, errors }
}
