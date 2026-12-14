import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { users } from "@/db/schema"
import type { NotificationType } from "@/db/schema/audit"
import { logger } from "@/lib/logger"
import { notifyAfterCommit, notifyManyUser } from "@/lib/services/notification-create"
import { resolveWorksiteOwners, type NoticeOwnerRule } from "@/lib/services/notification-owners"

/**
 * Avisos de los pedidos del mecánico a su jefatura (`mant_mechanic_requests`). Es el ÚNICO lugar que sabe a quién le llega
 * cada pedido: quien puede resolverlo en la faena del destino, con la misma regla de dueño que su fila de «Mis pendientes»
 * (`NOTICE_OWNER_RULES`). Las funciones del pedido sólo arman un plan DENTRO de la transacción; el envío ocurre DESPUÉS del
 * commit (`dispatchRequestNotifications`), porque las notificaciones escriben por el `db` global y enviarlas adentro las
 * dejaría vivas aunque la transacción se revirtiera. El mecánico que pide nunca se avisa a sí mismo.
 *
 * | Pedido            | Tipo de aviso     | Le llega a                                      | Enlace  | Dedupe                  |
 * |-------------------|-------------------|-------------------------------------------------|---------|-------------------------|
 * | OT (`work_order`) | `mant_ot_created` | quien asigna OT en la faena (`ot_manage`)       | la OT   | `mant-request:<pedido>` |
 *
 * Un pedido nuevo se agrega aquí (un evento más en `RequestNoticeEvent`, `TYPE`, `recipients` y `sendRequestNotification`), no
 * en el flujo que lo pide.
 */

export type RequestNoticeEvent = "work_order_requested"

export interface RequestNotificationPlan {
  event: RequestNoticeEvent
  /** El pedido (`mant_mechanic_requests.id`): parte de la clave de deduplicación. */
  requestId: string
  /** La faena del destino: de ella sale quién decide. */
  worksiteId: string
  /** Quien pide: nunca se avisa a sí mismo. */
  actorUserId: string
  actorName: string
  /** «KA-135 · Camión»; `null` si el destino no tiene equipo. */
  equipment: string | null
  /** La línea del pedido. */
  text: string
  /** `work_order_requested`: la OT que nació. */
  workOrder?: { id: string; folio: string }
}

const DETAIL_MAX = 240

function clip(text: string): string {
  const clean = text.replace(/\s+/gu, " ").trim()
  return clean.length > DETAIL_MAX ? `${clean.slice(0, DETAIL_MAX - 1)}…` : clean
}

const TYPE: Record<RequestNoticeEvent, NotificationType> = {
  work_order_requested: "mant_ot_created",
}

const OWNER_RULE: Record<RequestNoticeEvent, NoticeOwnerRule> = {
  work_order_requested: "ot_manage",
}

async function recipients(plan: RequestNotificationPlan): Promise<string[]> {
  const owners = await resolveWorksiteOwners(OWNER_RULE[plan.event], plan.worksiteId, { exclude: [plan.actorUserId] })
  if (owners.length === 0) return []
  // Una cuenta dada de baja no recibe avisos ni correos (los titulares ya vienen activos; se vuelve a mirar por si cambió en el entretanto).
  const rows = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, owners), eq(users.isActive, true)))
  const active = new Set(rows.map((row) => row.id))
  return owners.filter((id) => active.has(id))
}

export async function sendRequestNotification(plan: RequestNotificationPlan): Promise<void> {
  const userIds = await recipients(plan)
  if (userIds.length === 0) return
  const text = clip(plan.text)
  const order = plan.workOrder!
  await notifyManyUser(userIds, {
    type: TYPE[plan.event],
    title: `Piden una orden de trabajo${plan.equipment ? ` para ${plan.equipment.split(" · ")[0]}` : ""}`,
    body: [
      `${plan.actorName} pide la OT ${order.folio}`,
      plan.equipment,
      `«${text}»`,
      "Quedó por asignar, a nombre de quien la pide.",
    ].filter(Boolean).join(" · "),
    entityType: "mant_work_order",
    entityId: order.id,
    entityHref: `/mantencion/ot/${order.id}`,
    dedupeKey: `mant-request:${plan.requestId}`,
  })
}

/**
 * Dispara los avisos; llamar SÓLO cuando `db.transaction` ya resolvió. Un aviso que falla no rompe el pedido que ya se
 * confirmó: queda en el log.
 */
export function dispatchRequestNotifications(plans: readonly RequestNotificationPlan[]): void {
  if (plans.length === 0) return
  notifyAfterCommit(async () => {
    for (const plan of plans) {
      try {
        await sendRequestNotification(plan)
      } catch (error) {
        logger.error(`[notifications] no se pudo enviar el aviso «${plan.event}» del pedido ${plan.requestId}`, error)
      }
    }
  })
}
