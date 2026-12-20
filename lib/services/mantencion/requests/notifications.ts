import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { users } from "@/db/schema"
import type { NotificationType } from "@/db/schema/audit"
import { logger } from "@/lib/logger"
import type { CorrectionTarget } from "@/lib/mantencion/contracts"
import { otLabel } from "@/lib/mantencion/work-order-states"
import { notifyAfterCommit, notifyManyUser } from "@/lib/services/notification-create"
import { resolveWorksiteOwners, type NoticeOwnerRule } from "@/lib/services/notification-owners"

/**
 * Avisos de los pedidos del mecánico a su jefatura (`mant_mechanic_requests`). Es el ÚNICO lugar que sabe a quién le llega
 * cada pedido: quien puede resolverlo en la faena del destino, con la misma regla de dueño que su fila de «Mis pendientes»
 * (`NOTICE_OWNER_RULES`). Las funciones del pedido sólo arman un plan DENTRO de la transacción; el envío ocurre DESPUÉS del
 * commit (`dispatchRequestNotifications`), porque las notificaciones escriben por el `db` global y enviarlas adentro las
 * dejaría vivas aunque la transacción se revirtiera. El mecánico que pide nunca se avisa a sí mismo: se saca ANTES de decidir el nivel, así que si era el único dueño local el aviso sube al global.
 *
 * | Pedido                | Tipo de aviso               | Le llega a                                     | Enlace       | Dedupe                     |
 * |-----------------------|-----------------------------|------------------------------------------------|--------------|----------------------------|
 * | OT (`work_order`)     | `mant_ot_created`           | quien asigna OT en la faena (`ot_manage`)      | la OT        | `mant-request:<pedido>`    |
 * | corregir un registro  | `mant_correction_requested` | quien anula en la faena (`mant_records_void`)  | el registro  | `mant-correction:<pedido>` |
 * | corregir un ingreso   | `mant_correction_requested` | quien asigna OT en la faena (`ot_manage`)      | la OT        | `mant-correction:<pedido>` |
 * | corregir una nota     | `mant_correction_requested` | quien resuelve notas en la faena (`np_manage`) | la nota      | `mant-correction:<pedido>` |
 *
 * Un pedido nuevo se agrega aquí (un evento más en `RequestNoticeEvent`, `TYPE`, `recipients` y `sendRequestNotification`), no
 * en el flujo que lo pide.
 */

export type RequestNoticeEvent = "work_order_requested" | "correction_requested"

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
  /** `correction_requested`: qué se pide corregir. `label` es el folio o el código («MC-BIO-0101», «NP-2026-0003», «OT-BIO-0007»). */
  target?: { type: CorrectionTarget; id: string; label: string | null }
}

const DETAIL_MAX = 240

function clip(text: string): string {
  const clean = text.replace(/\s+/gu, " ").trim()
  return clean.length > DETAIL_MAX ? `${clean.slice(0, DETAIL_MAX - 1)}…` : clean
}

const TYPE: Record<RequestNoticeEvent, NotificationType> = {
  work_order_requested: "mant_ot_created",
  correction_requested: "mant_correction_requested",
}

/** Quién resuelve cada destino de una corrección: la regla de dueño de su fila de «Mis pendientes». */
export const CORRECTION_OWNER_RULES: Record<CorrectionTarget, NoticeOwnerRule> = {
  record: "mant_records_void",
  entry: "ot_manage",
  note: "np_manage",
}

/** El enlace de PC de cada destino de una corrección. */
export function correctionHref(target: { type: CorrectionTarget; id: string }): string {
  switch (target.type) {
    case "record": return `/mantencion/registros/${encodeURIComponent(target.id)}`
    case "entry": return `/mantencion/ot/${encodeURIComponent(target.id)}`
    case "note": return `/mantencion/notas-pedido/${encodeURIComponent(target.id)}`
  }
}

/** «el registro MC-BIO-0101», «el ingreso a taller de la OT-BIO-0007», «la nota de pedido NP-2026-0003»; sin folio, sólo el qué. */
function correctionSubject(target: { type: CorrectionTarget; label: string | null }): string {
  switch (target.type) {
    case "record": return `el registro${target.label ? ` ${target.label}` : ""}`
    case "entry": return `el ingreso a taller de la ${target.label ? otLabel(target.label) : "OT"}`
    case "note": return `la nota de pedido${target.label ? ` ${target.label}` : ""}`
  }
}

const TARGET_ENTITY: Record<CorrectionTarget, string> = {
  record: "mant_record",
  entry: "mant_work_order",
  note: "mant_parts_note",
}

function ruleOf(plan: RequestNotificationPlan): NoticeOwnerRule {
  return plan.event === "work_order_requested" ? "ot_manage" : CORRECTION_OWNER_RULES[plan.target!.type]
}

async function recipients(plan: RequestNotificationPlan): Promise<string[]> {
  const owners = await resolveWorksiteOwners(ruleOf(plan), plan.worksiteId, { excludeBeforeLevel: [plan.actorUserId] })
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
  if (plan.event === "correction_requested") {
    const target = plan.target!
    await notifyManyUser(userIds, {
      type: TYPE.correction_requested,
      title: `Piden corregir ${correctionSubject(target)}`,
      body: [`${plan.actorName} pide la corrección`, plan.equipment, `«${text}»`].filter(Boolean).join(" · "),
      entityType: TARGET_ENTITY[target.type],
      entityId: target.id,
      entityHref: correctionHref(target),
      dedupeKey: `mant-correction:${plan.requestId}`,
    })
    return
  }
  const order = plan.workOrder!
  await notifyManyUser(userIds, {
    type: TYPE[plan.event],
    title: `Piden una orden de trabajo${plan.equipment ? ` para ${plan.equipment.split(" · ")[0]}` : ""}`,
    body: [
      `${plan.actorName} pide la ${otLabel(order.folio)}`,
      plan.equipment,
      `«${text}»`,
      "Quedó por asignar: al abrir «Asignar» viene elegido quien la pide.",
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
