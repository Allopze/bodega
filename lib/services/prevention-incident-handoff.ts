import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { roles, userRoles, users } from "@/db/schema"
import { createNotifications, getUserIdsWithPermissionForWorksite, notifyAfterCommit } from "@/lib/services/notifications"
import { resolveWorksiteOwners, type NoticeOwnerRule } from "@/lib/services/notification-owners"
import { listNoticeOwnerNames } from "@/lib/services/permission-holders"
import { loadQueueHolders } from "@/lib/services/mantencion/queue-holders"
import { SIGN_OWN_WORK_PERMISSION } from "@/lib/services/prevention-signing"
import { COMMITTEE_ONLY_SKIPPED_TASKS, INCIDENT_TASK_HANDOFF, type Re20TaskId } from "@/lib/prevention/incident-handoff"
import { isCommitteeMemberView } from "@/lib/prevention/incident-committee-view"
import { RE20_TASK_DEFINITIONS } from "@/lib/prevention/incidents"

/**
 * Avisos de traspaso del evento (F1): cada entrega avisa a quien sigue. Siempre después del commit
 * (`notifyAfterCommit`), con `dedupeKey`, a quien puede actuar según `NOTICE_OWNER_RULES`, y sin el actor.
 */
interface IncidentRef { id: string; code: string; worksiteId: string }

const href = (incidentId: string, stage?: string | null) =>
  `/prevencion/incidentes/${incidentId}${stage ? `?etapa=${stage}` : ""}`

async function ownersOf(rules: readonly NoticeOwnerRule[], worksiteId: string, opts: {
  exclude: readonly string[]
  /** Quien no puede resolver la tarea aunque tenga el permiso: se saca ANTES de elegir nivel (sube al global si era el único local). */
  excludeBeforeLevel?: readonly string[]
  /** Si hay responsable nombrado, va solo a él. */
  nominal?: readonly (string | null | undefined)[]
  /** Los responsables nombrados se suman a los dueños. */
  alsoNominal?: readonly (string | null | undefined)[]
  mode?: "all" | "local_first"
}) {
  const groups = await Promise.all(rules.map((rule) => resolveWorksiteOwners(rule, worksiteId, {
    exclude: opts.exclude,
    excludeBeforeLevel: opts.excludeBeforeLevel,
    nominalUserIds: opts.nominal,
    mode: opts.nominal?.some(Boolean) ? "nominal" : opts.mode,
  })))
  const extra = (opts.alsoNominal ?? []).filter((id): id is string => Boolean(id) && !opts.exclude.includes(id as string))
  return [...new Set([...groups.flat(), ...extra])]
}

/** Evento nuevo → triage y notificación de la faena; si es grave o fatal (D5), también los globales. */
export function noticeIncidentReported(incident: IncidentRef & { fatalOrSerious: boolean; unsure: boolean }, actorId: string) {
  notifyAfterCommit(async () => {
    const recipients = await ownersOf(["incidents_triage", "incidents_notify"], incident.worksiteId, {
      exclude: [actorId], mode: incident.fatalOrSerious ? "all" : "local_first",
    })
    await createNotifications(recipients, {
      type: "system_alert",
      title: incident.unsure ? `Evento por clasificar: ${incident.code}` : `Evento nuevo: ${incident.code}`,
      body: incident.unsure
        ? "Quien lo reportó no sabe si es un accidente grave o fatal. Revísalo ahora y, si corresponde, avisa a la Inspección del Trabajo y a la SEREMI de Salud."
        : incident.fatalOrSerious
          ? "Evento grave o fatal: clasifícalo ahora y avisa de inmediato a la Inspección del Trabajo y a la SEREMI de Salud."
          : "Hay un evento nuevo por clasificar. Revísalo y define los avisos legales que corresponden.",
      entityType: "prevention_incident",
      entityId: incident.id,
      entityHref: href(incident.id),
      dedupeKey: `incident-reported:${incident.id}`,
      // Accidente grave o fatal (D4): lo único del reporte que no puede esperar a que alguien abra la plataforma.
      ...(incident.fatalOrSerious ? { push: "incident_serious" as const } : {}),
    })
  })
}

/**
 * Quién puede abrir los datos reservados de la DIAT en la faena, dicho para el final de un aviso a alguien que no puede
 * (F90): los mismos a quienes les llega «Te toca: DIAT» (`incidents_notify_sensitive`, local primero y luego global).
 */
async function whoCanOpenReservedData(worksiteId: string, notFor: string): Promise<string> {
  const names = await listNoticeOwnerNames({ rule: "incidents_notify_sensitive", worksiteId, exclude: [notFor], limit: 3 }).catch(() => [])
  const who = names.length === 0 ? "Prevención de Riesgos"
    : names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} o ${names.at(-1)}`
  return ` Tu perfil no abre datos reservados, que la DIAT necesita: pídele a ${who} que la complete.`
}

/**
 * El triage asigna al responsable de la DIAT: se le avisa a él, con el enlace a esa etapa. La DIAT está tras el velo de
 * datos reservados: si quien la recibe no puede abrirlos (el selector del triage deja elegirlo), el aviso dice quién sí.
 */
export function noticeDiatResponsible(incident: IncidentRef, responsibleUserId: string | null | undefined, actorId: string) {
  if (!responsibleUserId || responsibleUserId === actorId) return
  notifyAfterCommit(async () => {
    const canOpen = (await getUserIdsWithPermissionForWorksite("prevention:incidents:view_sensitive", incident.worksiteId)).includes(responsibleUserId)
    await createNotifications([responsibleUserId], {
      type: "system_alert",
      title: `Eres responsable de la DIAT: ${incident.code}`,
      body: `Prepara y registra la presentación de la DIAT dentro de las 24 h desde que se conoció el evento.${canOpen ? "" : await whoCanOpenReservedData(incident.worksiteId, responsibleUserId)}`,
      entityType: "prevention_incident",
      entityId: incident.id,
      entityHref: href(incident.id, "diat"),
      dedupeKey: `incident-diat-owner:${incident.id}:${responsibleUserId}`,
    })
  })
}

/**
 * F106: quiénes son sólo del comité (`isCommitteeMemberView`: rol `cphs` sin triage ni revisión de calidad, por el rol o
 * por una concesión directa), el mismo criterio con que la cola de «Mis pendientes» les quita el preliminar y la investigación.
 */
async function committeeOnlyUserIds(): Promise<string[]> {
  const members = await db.select({ userId: userRoles.userId }).from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(roles.name, "cphs"), eq(users.isActive, true)))
  const memberIds = [...new Set(members.map((member) => member.userId))]
  if (memberIds.length === 0) return []
  const holders = await loadQueueHolders(["prevention:incidents:triage", "prevention:incidents:review_quality"])
  const triage = new Set((holders.get("prevention:incidents:triage") ?? []).map((holder) => holder.userId))
  const quality = new Set((holders.get("prevention:incidents:review_quality") ?? []).map((holder) => holder.userId))
  return memberIds.filter((id) => isCommitteeMemberView({ roles: ["cphs"], canTriage: triage.has(id), canReviewQuality: quality.has(id) }))
}

/** A quien le toca `taskId` del RE-20: nominal si la tarea tiene responsable; el comité suma a su responsable (D6). */
export function noticeRe20Task(args: {
  incident: IncidentRef
  taskId: Re20TaskId
  tasks: ReadonlyArray<{ id: string; responsibleUserId?: string | null }>
  actorId: string
  /** Tarea que se entregó y cuándo: es la llave de la deduplicación. */
  from: { taskId: string; at: string }
}) {
  const { incident, taskId } = args
  const handoff = INCIDENT_TASK_HANDOFF[taskId]
  const named = args.tasks.find((task) => task.id === taskId)?.responsibleUserId
  notifyAfterCommit(async () => {
    // F106: el preliminar y el informe definitivo no son del comité. Se saca ANTES de elegir nivel: si era el único titular
    // local, el aviso sube al siguiente nivel en vez de quedarse con quien no lo resuelve. Un responsable nombrado manda.
    const committeeOnly = !named && COMMITTEE_ONLY_SKIPPED_TASKS.includes(taskId) ? await committeeOnlyUserIds() : []
    const recipients = await ownersOf([handoff.rule], incident.worksiteId, {
      exclude: [args.actorId],
      ...(committeeOnly.length > 0 ? { excludeBeforeLevel: committeeOnly } : {}),
      ...(handoff.withNominal ? { alsoNominal: [named] } : { nominal: [named] }),
    })
    const label = RE20_TASK_DEFINITIONS.find((task) => task.id === taskId)?.label ?? taskId
    await createNotifications(recipients, {
      type: "system_alert",
      title: `Te toca en ${incident.code}: ${label}`,
      body: `${handoff.ask}.`,
      entityType: "prevention_incident",
      entityId: incident.id,
      entityHref: href(incident.id, handoff.stage),
      dedupeKey: `re20:${incident.id}:${args.from.taskId}:${args.from.at}`,
    })
  })
}

/**
 * El caso pasa a verificación (lo cierra Jefatura) o se cierra (lo sabe el comité y quien lo reportó).
 *
 * D18: quien terminó el informe definitivo y el equipo investigador (`investigationInvolvedUserIds`, los mismos
 * hechos de la guarda de cierre) no pueden cerrar, salvo con `prevention:sign_own_work`: no reciben «Verifica y
 * cierra», y si eran los únicos dueños locales el aviso sube al nivel siguiente.
 */
export function noticeIncidentStatus(
  incident: IncidentRef & { status: "pending_verification" | "closed"; reportedByUserId?: string | null },
  actorId: string,
  opts: { investigationInvolvedUserIds?: readonly string[] } = {},
) {
  notifyAfterCommit(async () => {
    const pending = incident.status === "pending_verification"
    const involved = pending ? [...new Set(opts.investigationInvolvedUserIds ?? [])] : []
    let cannotClose: string[] = []
    if (involved.length > 0) {
      const exempt = new Set(((await loadQueueHolders([SIGN_OWN_WORK_PERMISSION])).get(SIGN_OWN_WORK_PERMISSION) ?? []).map((holder) => holder.userId))
      cannotClose = involved.filter((id) => !exempt.has(id))
    }
    const recipients = await ownersOf([pending ? "incidents_close" : "cphs_manage"], incident.worksiteId, {
      exclude: [actorId], excludeBeforeLevel: cannotClose, ...(pending ? {} : { alsoNominal: [incident.reportedByUserId] }),
    })
    await createNotifications(recipients, {
      type: "system_alert",
      title: pending ? `Verifica y cierra: ${incident.code}` : `Incidente cerrado: ${incident.code}`,
      body: pending
        ? "Las medidas están listas y verificadas. Revisa el expediente y cierra el incidente."
        : "El expediente quedó cerrado.",
      entityType: "prevention_incident",
      entityId: incident.id,
      entityHref: href(incident.id),
      dedupeKey: `incident-status:${incident.id}:${incident.status}`,
    })
  })
}
