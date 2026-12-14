import { notifyManyUser } from "@/lib/services/notification-create"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"

/**
 * PV-4: único emisor de los avisos de CAPA al moverse (asignar, reasignar, enviar a verificación,
 * verificar, reabrir, cerrar, cancelar). Cada aviso va a quien sigue, DESPUÉS del commit
 * (`notifyAfterCommit` en el llamador) y con la `dedupeKey` que usa también el cron diario
 * (`prevention-capa-reminders`), calculada con la versión POSTERIOR a la transición: si el cron
 * corre después, no repite.
 */
type CapaNoticeRow = {
  id: string
  code: string
  worksiteId: string
  priority: string
  targetDate: string
  version: number
  status: string
  responsibleUserId: string | null
  createdByUserId: string
  completedByUserId?: string | null
  reopenedReason?: string | null
  cancellationReason?: string | null
}

const href = (row: CapaNoticeRow) => `/prevencion/capa/${row.id}`

function notice(row: CapaNoticeRow, title: string, body: string, dedupeKey: string) {
  return { type: "system_alert" as const, title, body, entityType: "prevention_capa", entityId: row.id, entityHref: href(row), dedupeKey }
}

const without = (ids: readonly (string | null | undefined)[], excluded: readonly (string | null | undefined)[]) =>
  [...new Set(ids.filter((id): id is string => Boolean(id) && !excluded.includes(id)))]

/** Asignada o reasignada: le avisa al responsable (si no es quien la asignó). Misma llave que el cron. */
export async function notifyCapaAssigned(row: CapaNoticeRow, actorUserId: string): Promise<void> {
  if (!row.responsibleUserId) return
  await notifyManyUser(without([row.responsibleUserId], [actorUserId]), notice(
    row,
    `CAPA asignada: ${row.code}`,
    `Tienes una acción ${row.priority} con plazo ${row.targetDate}. Revisa la medida, evidencia requerida y seguimiento.`,
    `capa-assigned:${row.id}:${row.responsibleUserId}:${row.targetDate}`,
  ))
}

/** Aviso del estado al que llegó la CAPA, a quien tiene el paso siguiente. */
export async function notifyCapaTransition(row: CapaNoticeRow, fromStatus: string, actorUserId: string): Promise<void> {
  const v = `${row.id}:v${row.version}`
  if (row.status === "pending_verification") {
    // Quien creó, es responsable o completó no puede verificar (segregación): no se le manda a una acción negada.
    const verifiers = await resolveWorksiteOwners("capa_verify", row.worksiteId, {
      exclude: [actorUserId, row.createdByUserId, row.responsibleUserId ?? "", row.completedByUserId ?? ""],
    })
    await notifyManyUser(verifiers, notice(row, `CAPA por verificar: ${row.code}`,
      "La implementación declarada requiere revisión de evidencia y eficacia antes del cierre.", `capa-pending-verification:${v}`))
    return
  }
  if (row.status === "verified") {
    const closers = await resolveWorksiteOwners("capa_close", row.worksiteId, { exclude: [actorUserId] })
    await notifyManyUser(closers, notice(row, `CAPA por cerrar: ${row.code}`,
      "Fue verificada y espera su cierre.", `capa-pending-close:${v}`))
    await notifyManyUser(without([row.createdByUserId], [actorUserId, ...closers]), notice(row, `CAPA verificada: ${row.code}`,
      "La acción que creaste fue verificada y queda a la espera del cierre.", `capa-verified:${v}`))
    return
  }
  const text = ({
    reopened: ["reabierta", `Se reabrió${row.reopenedReason ? `: ${row.reopenedReason}` : ""}. Retómala.`],
    closed: ["cerrada", "Quedó cerrada."],
    cancelled: ["cancelada", `Se canceló${row.cancellationReason ? `: ${row.cancellationReason}` : ""}.`],
  } as Record<string, [string, string]>)[row.status]
  if (!text || row.status === fromStatus) return
  // Reabierta: quien la hace es el responsable. Cerrada o cancelada: también el creador, que la inició.
  const to = row.status === "reopened" ? [row.responsibleUserId] : [row.responsibleUserId, row.createdByUserId]
  await notifyManyUser(without(to, [actorUserId]), notice(row, `CAPA ${text[0]}: ${row.code}`, text[1], `capa-${row.status}:${v}`))
}
