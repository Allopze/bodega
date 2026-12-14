/**
 * PV-9b (F48, D9): convocar una sesión avisa a los integrantes del comité que tienen cuenta y `prevention:cphs:view`.
 *
 * El padrón del comité son personas (`workers`), no usuarios: un integrante recibe el aviso si hay un usuario activo
 * enlazado a su ficha (`users.worker_id`) que además puede abrir el comité en la faena. Quien no lo tiene —sin cuenta o
 * sin acceso— no se entera por la plataforma: sus nombres vuelven al convocante para que les avise por otro medio.
 *
 * Todo ocurre DESPUÉS del commit de la convocatoria: si el aviso falla, la sesión ya quedó convocada y se dice. El
 * envío lleva `dedupeKey` por sesión y persona.
 */
import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { preventionCommitteeMembers, users, workers } from "@/db/schema"
import { MEETING_TYPE_LABELS } from "@/lib/prevention/cphs"
import { logger } from "@/lib/logger"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import { createNotifications, notifyAfterCommit } from "@/lib/services/notifications"
import { formatDateTime } from "@/lib/utils"

export interface MeetingConvening {
  /** A cuántos integrantes se les envía el aviso (sin contar a quien convoca). */
  notified: number
  /** Integrantes a quienes la plataforma no puede avisar: sin cuenta o sin acceso al comité. «Apellido, Nombre». */
  withoutAccount: string[]
  /** No se pudo resolver a quién avisar: la sesión quedó convocada pero nadie recibió el aviso. */
  noticeFailed?: boolean
}

export const NO_CONVENING: MeetingConvening = { notified: 0, withoutAccount: [] }

/** A quién avisar de la convocatoria y a quién habrá que avisarle por fuera. */
export async function resolveConveningRecipients(input: { committeeId: string; worksiteId: string; actorUserId: string }): Promise<{ userIds: string[]; withoutAccount: string[] }> {
  const members = await db.select({ workerId: preventionCommitteeMembers.workerId, firstName: workers.firstName, lastName: workers.lastName })
    .from(preventionCommitteeMembers)
    .innerJoin(workers, eq(workers.id, preventionCommitteeMembers.workerId))
    .where(and(eq(preventionCommitteeMembers.committeeId, input.committeeId), eq(preventionCommitteeMembers.status, "active")))
  if (members.length === 0) return { userIds: [], withoutAccount: [] }

  const accounts = await db.select({ id: users.id, workerId: users.workerId }).from(users)
    .where(and(inArray(users.workerId, members.map((member) => member.workerId)), eq(users.isActive, true)))
  const userByWorker = new Map(accounts.flatMap((account) => account.workerId ? [[account.workerId, account.id] as const] : []))
  // `all`: titulares locales y globales; la intersección con el padrón deja sólo a quienes integran el comité.
  const canOpen = new Set(await resolveWorksiteOwners("cphs_view", input.worksiteId, { mode: "all" }))

  const userIds = new Set<string>()
  const withoutAccount: string[] = []
  for (const member of members) {
    const userId = userByWorker.get(member.workerId)
    if (userId === input.actorUserId) continue // quien convoca ya lo sabe
    if (userId && canOpen.has(userId)) userIds.add(userId)
    else withoutAccount.push(`${member.lastName}, ${member.firstName}`)
  }
  return { userIds: [...userIds], withoutAccount: withoutAccount.sort((a, b) => a.localeCompare(b, "es")) }
}

/** El aviso a los integrantes. Llamar DESPUÉS del commit; `dedupeKey` por sesión. */
export function notifyMeetingConvened(meeting: {
  id: string
  code: string
  committeeId: string
  meetingType: string
  scheduledFor: string
  agenda: string
}, userIds: string[]): void {
  if (userIds.length === 0) return
  notifyAfterCommit(() => createNotifications(userIds, {
    type: "system_alert",
    title: `Te convocaron a una sesión del comité: ${meeting.code}`,
    body: `${MEETING_TYPE_LABELS[meeting.meetingType] ?? "Sesión"} el ${formatDateTime(meeting.scheduledFor)}. Tabla: ${meeting.agenda.length > 280 ? `${meeting.agenda.slice(0, 277)}…` : meeting.agenda}`,
    entityType: "prevention_committee_meeting",
    entityId: meeting.id,
    entityHref: `/prevencion/cphs/${meeting.committeeId}#sesiones`,
    dedupeKey: `cphs-meeting-convened:${meeting.id}`,
  }))
}

/**
 * Resuelve y despacha el aviso de una convocatoria ya confirmada. Nunca lanza: devuelve lo que la interfaz necesita para
 * decir la verdad (a cuántos se avisó, a quiénes hay que avisar por fuera, o que no se pudo).
 */
export async function noticeMeetingConvened(meeting: Parameters<typeof notifyMeetingConvened>[0] & { worksiteId: string }, actorUserId: string): Promise<MeetingConvening> {
  try {
    const recipients = await resolveConveningRecipients({ committeeId: meeting.committeeId, worksiteId: meeting.worksiteId, actorUserId })
    notifyMeetingConvened(meeting, recipients.userIds)
    return { notified: recipients.userIds.length, withoutAccount: recipients.withoutAccount }
  } catch (error) {
    logger.error("[prevention-cphs] no se pudo resolver a quién avisar de la convocatoria", error)
    return { notified: 0, withoutAccount: [], noticeFailed: true }
  }
}
