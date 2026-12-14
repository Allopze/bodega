import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { approvalDecisions, products, purchaseRequestItems, purchaseRequests } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { recordAudit, recordStatusChange } from "@/lib/audit"
import { itemHasNoActiveOrderSql, PENDING_PURCHASE_ITEM_STATUSES } from "@/lib/adquisiciones/pending-purchase"
import { TERMINAL_REQUEST_STATUSES } from "@/lib/approvals-queue"
import { resolveReplenishmentLinksTx } from "@/lib/services/epp-replenishment"
import { cancelEmergencyResourceServiceCaseTx } from "@/lib/services/emergency-resource-service"
import { lockRequestsForRollupTx, rollupRequestStatus } from "@/lib/services/item-state-module/rollup"
import { rejectUnavailableNoteLinesTx } from "@/lib/services/mantencion/parts-notes/request-link"
import { notifyPartsNoteItemRejected, type PartsNoteRejectedNotice } from "@/lib/services/mantencion/parts-notes/notifications"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import { notifyAfterCommit, notifyManyUser } from "@/lib/services/notifications"
import { UNAVAILABLE_REASON_MIN_LENGTH, UNAVAILABLE_REASON_PREFIX } from "./unavailable-items.constants"

/**
 * «No se consigue» desde Compras (A7, D35): quien compra comprobó que el repuesto no existe y lo dice donde está parado, en la cola de
 * `/compras`, en vez del rodeo de seis pantallas (anular la solicitud con un rol ajeno y que la línea vuelva a «pendiente» sin motivo).
 *
 * Un solo paso, en una transacción: el ítem de la solicitud queda `rejected` con el motivo, la solicitud recalcula su estado y la línea
 * de la nota de pedido que ese ítem compraba queda RECHAZADA con «No se consigue: {motivo}» (jefatura puede reabrirla: no es un callejón).
 * Cancela sólo ese ítem, no la solicitud entera: los demás ítems siguen su curso.
 *
 * Bloqueo, el mismo orden que `cancelRequest` y `rejectItem`: el ítem primero, la solicitud (padre) después, y recién entonces las
 * líneas de la nota (la OT `FOR SHARE`, luego las líneas por id). Dos «No se consigue» sobre el mismo ítem, o uno contra una
 * cancelación de la solicitud, se serializan: el segundo ve el estado ya movido y se rechaza sin tocar nada.
 */

export interface UnavailableItemInput {
  /** El ítem de la solicitud (`purchase_request_items.id`) que no se consigue. */
  itemId: string
  reason: string
  actor: { userId: string; email?: string | null }
  /** Faenas del alcance de quien actúa (`"all"` si es global). */
  scope: string[] | "all"
  /** Quien actúa también resuelve notas de pedido: jefatura no necesita el aviso de que hay una línea rechazada por reabrir. */
  actorResolvesNotes?: boolean
}

export interface UnavailableItemResult {
  requestId: string
  requestCode: string
  itemName: string
  /** Líneas de notas de pedido que quedaron rechazadas. */
  rejectedNoteLines: number
}


/** Mensajes en el vocabulario de quien compra, según en qué quedó el ítem. */
function whyNotPending(status: string): string {
  if (status === "rejected") return "Este ítem ya está rechazado."
  if (status === "draft" || status === "requested") return "Este ítem todavía espera la decisión de Aprobaciones."
  return "Este ítem ya no está pendiente de compra: quizá ya está en una orden de compra o ya llegó."
}

export async function markItemUnavailable(input: UnavailableItemInput): Promise<UnavailableItemResult> {
  const reasonText = input.reason?.trim() ?? ""
  if (reasonText.length < UNAVAILABLE_REASON_MIN_LENGTH) {
    throw new Error(`Escribe el motivo (al menos ${UNAVAILABLE_REASON_MIN_LENGTH} caracteres): qué buscaste y por qué no se consigue.`)
  }
  const reason = `${UNAVAILABLE_REASON_PREFIX}: ${reasonText}`

  let noteNotices: PartsNoteRejectedNotice[] = []
  const outcome = await db.transaction(async (tx) => {
    // 1. El ítem, bloqueado.
    const [item] = await tx
      .select({
        id: purchaseRequestItems.id,
        status: purchaseRequestItems.status,
        requestId: purchaseRequestItems.requestId,
        partsNoteItemId: purchaseRequestItems.partsNoteItemId,
        name: products.name,
        nameFree: purchaseRequestItems.productNameFree,
      })
      .from(purchaseRequestItems)
      .leftJoin(products, eq(products.id, purchaseRequestItems.productId))
      .where(eq(purchaseRequestItems.id, input.itemId))
      .for("update", { of: purchaseRequestItems })
    if (!item) throw new Error("El ítem ya no existe: recarga la página.")

    // 2. La solicitud (padre) DESPUÉS de los ítems, antes de la primera escritura.
    await lockRequestsForRollupTx(tx, [item.requestId])
    const [request] = await tx
      .select({ id: purchaseRequests.id, code: purchaseRequests.code, status: purchaseRequests.status, worksiteId: purchaseRequests.worksiteId, requesterId: purchaseRequests.requesterId })
      .from(purchaseRequests)
      .where(eq(purchaseRequests.id, item.requestId))
    if (!request) throw new Error("La solicitud ya no existe: recarga la página.")
    if (input.scope !== "all" && !input.scope.includes(request.worksiteId)) {
      throw new Error("No tienes acceso a la faena de esta solicitud")
    }

    // 3. Con todo bloqueado se valida: sólo un ítem aprobado, sin OC, de una solicitud viva.
    if ((TERMINAL_REQUEST_STATUSES as readonly string[]).includes(request.status)) {
      throw new Error(`La solicitud ${request.code} ya está ${request.status === "cancelled" ? "cancelada" : request.status === "closed" ? "cerrada" : "rechazada"}.`)
    }
    if (!(PENDING_PURCHASE_ITEM_STATUSES as readonly string[]).includes(item.status)) throw new Error(whyNotPending(item.status))
    const [uncovered] = await tx
      .select({ id: purchaseRequestItems.id })
      .from(purchaseRequestItems)
      .where(and(eq(purchaseRequestItems.id, item.id), itemHasNoActiveOrderSql))
    if (!uncovered) throw new Error("Este ítem ya está en una orden de compra: anula esa orden o su línea antes.")

    // 4. El ítem, rechazado con su motivo (la misma secuencia que `rejectItem`).
    const now = new Date().toISOString()
    const [updated] = await tx
      .update(purchaseRequestItems)
      .set({ status: "rejected", updatedAt: now })
      .where(and(eq(purchaseRequestItems.id, item.id), eq(purchaseRequestItems.status, item.status)))
      .returning({ id: purchaseRequestItems.id })
    if (!updated) throw new Error("El ítem ya no está disponible: otra persona lo resolvió al mismo tiempo.")
    await tx.insert(approvalDecisions).values({
      id: nanoid(), requestItemId: item.id, requestId: item.requestId, type: "reject",
      decidedBy: input.actor.userId, reason, roleContext: "compras",
    })
    await recordStatusChange({
      entityType: "request_item", entityId: item.id, fromStatus: item.status, toStatus: "rejected",
      changedBy: input.actor.userId, reason,
    }, tx)
    await recordAudit({
      userId: input.actor.userId, userEmail: input.actor.email ?? undefined, action: "status_change",
      entityType: "request_item", entityId: item.id, entityCode: request.code,
      oldState: { status: item.status }, newState: { status: "rejected", cause: "no_se_consigue" }, reason,
    }, tx)
    await resolveReplenishmentLinksTx(tx, [item.id])
    await cancelEmergencyResourceServiceCaseTx(tx, { requestItemId: item.id, actorUserId: input.actor.userId, reason })
    await rollupRequestStatus(item.requestId, tx, input.actor.userId)

    // 5. La línea de la nota de pedido que compraba este ítem: rechazada con el motivo, no devuelta a «pendiente».
    noteNotices = item.partsNoteItemId
      ? await rejectUnavailableNoteLinesTx(tx, { noteItemIds: [item.partsNoteItemId], requestItemId: item.id, actor: input.actor, reason })
      : []

    return {
      itemId: item.id, requestId: request.id, requestCode: request.code, requesterId: request.requesterId, worksiteId: request.worksiteId,
      itemName: item.name?.trim() || item.nameFree?.trim() || "Ítem sin nombre",
    }
  })

  // Con el COMMIT hecho: el autor de la nota (aviso de línea rechazada), quien pidió la solicitud y jefatura.
  for (const notice of noteNotices) notifyAfterCommit(() => notifyPartsNoteItemRejected(notice))
  notifyAfterCommit(() => notifyItemUnavailable({ ...outcome, reasonText, actorUserId: input.actor.userId, noteNotices, actorResolvesNotes: input.actorResolvesNotes ?? false }))

  return { requestId: outcome.requestId, requestCode: outcome.requestCode, itemName: outcome.itemName, rejectedNoteLines: noteNotices.length }
}

/**
 * Quien pidió la solicitud se entera (salvo que sea quien lo marcó o ya haya recibido el aviso como autor de la nota) y, si la línea de una
 * nota quedó rechazada y quien lo marcó no resuelve notas, jefatura de la faena también: es quien puede reabrirla.
 */
async function notifyItemUnavailable(input: {
  itemId: string
  requestId: string
  requestCode: string
  requesterId: string
  worksiteId: string
  itemName: string
  reasonText: string
  actorUserId: string
  noteNotices: readonly PartsNoteRejectedNotice[]
  actorResolvesNotes: boolean
}): Promise<void> {
  const authors = new Set(input.noteNotices.map((notice) => notice.authorUserId))
  if (input.requesterId !== input.actorUserId && !authors.has(input.requesterId)) {
    await notifyManyUser([input.requesterId], {
      type: "request_rejected",
      title: `No se consigue «${input.itemName}» de ${input.requestCode}`,
      body: `Compras no logró conseguirlo. Motivo: ${input.reasonText}`,
      entityType: "purchase_request",
      entityId: input.requestId,
      entityHref: `/solicitudes/${input.requestId}`,
      dedupeKey: `item-unavailable:${input.itemId}:solicitante`,
    })
  }
  if (input.noteNotices.length > 0 && !input.actorResolvesNotes) {
    const managers = await resolveWorksiteOwners("np_manage", input.worksiteId, { excludeBeforeLevel: [input.actorUserId] })
    for (const notice of input.noteNotices) {
      const recipients = managers.filter((id) => id !== notice.authorUserId && id !== input.requesterId)
      if (recipients.length === 0) continue
      await notifyManyUser(recipients, {
        type: "mant_np_rejected",
        title: `No se consigue «${notice.description}» de ${notice.code}`,
        body: `La línea quedó rechazada. Motivo: ${input.reasonText}. Puedes reabrirla desde la nota si aparece otra opción.`,
        entityType: "mant_parts_note",
        entityId: notice.noteId,
        entityHref: `/mantencion/notas-pedido/${notice.noteId}`,
        dedupeKey: `mant-np:${notice.noteItemId}:unavailable:${input.itemId}`,
      })
    }
  }
}
