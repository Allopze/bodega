/**
 * Borrado permanente de una solicitud que todavía no se compró.
 *
 * Desde 2026-11-30 no sólo borradores: también la solicitud en aprobación,
 * aprobada o «en compras» con su OC en borrador. Lo que no se borra nunca es
 * algo que ya salió hacia afuera o movió stock: OC emitida o anulada,
 * recepción, entrega o caso de recarga. Las decisiones de aprobación se borran
 * con la solicitud, pero antes quedan copiadas en la auditoría.
 *
 * NOTE: las constantes/tipos puros viven en requests-delete.constants.ts para
 * que los Client Components puedan importarlos sin arrastrar node:fs al bundle.
 */

import fs from "node:fs/promises"
import { and, asc, eq, inArray, isNull, ne, or } from "drizzle-orm"
import { db } from "@/db"
import {
  purchaseRequests,
  purchaseRequestItems,
  purchaseOrders,
  purchaseOrderItems,
  approvalDecisions,
  deliveryItems,
  traceabilityIntegrityCases,
  preventionEmergencyResourceServiceCases,
  repuestoQuotations,
  serviceQuotations,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { unlinkNoteItemsFromRequestTx } from "@/lib/services/mantencion/parts-notes/resolve"
import { resolveReplenishmentLinksTx } from "@/lib/services/epp-replenishment"
import { deleteOrderTx } from "@/lib/services/purchasing-module/purchase-orders-delete"
import {
  resolveQuotationAttachmentFile,
  resolveServiceQuotationFile,
} from "@/lib/storage/config"

import {
  DELETABLE_REQUEST_STATUSES,
  isDeleteBlockingItemStatus,
  isRequestDeletable,
} from "@/lib/services/requests-delete.constants"

export {
  DELETABLE_REQUEST_STATUSES,
  isRequestDeletable,
} from "@/lib/services/requests-delete.constants"
export type { DeletableRequestStatus } from "@/lib/services/requests-delete.constants"

interface DeleteRequestOpts {
  userEmail?: string
}

/**
 * ¿Algún ítem de la solicitud está en una OC viva que ya no es borrador? Es la
 * guarda de `deleteRequest`, sin lock, para que la ficha no ofrezca un botón
 * que el servicio va a rechazar.
 */
export async function requestHasIssuedOrder(requestId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: purchaseOrders.id })
    .from(purchaseOrderItems)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderItems.purchaseOrderId))
    .innerJoin(purchaseRequestItems, eq(purchaseRequestItems.id, purchaseOrderItems.requestItemId))
    .where(and(
      eq(purchaseRequestItems.requestId, requestId),
      isNull(purchaseOrders.deletedAt),
      ne(purchaseOrders.status, "draft"),
    ))
    .limit(1)
  return Boolean(row)
}

/**
 * Elimina permanentemente una solicitud sin compra emitida. Si sus ítems están
 * en una OC en borrador que no tiene nada más, la OC se elimina primero (igual
 * que «Eliminar» en Compras). Limpia además los PDF de cotizaciones (best-effort).
 *
 * Orden de locks — OC, ítems, padre — el mismo que `deleteOrder` y que
 * `cancelRequest` (ítems antes que padre), para no deadlockear con ellos.
 */
export async function deleteRequest(
  requestId: string,
  userId: string,
  opts?: DeleteRequestOpts,
): Promise<{ deletedOrderCodes: string[] }> {
  // R-25: rutas de archivos antes de la transacción, para limpiar el disco
  // después del commit.
  const [repuestoFiles, servicioFiles] = await Promise.all([
    db.select({ filePath: repuestoQuotations.filePath })
      .from(repuestoQuotations)
      .where(eq(repuestoQuotations.requestId, requestId)),
    db.select({ filePath: serviceQuotations.filePath })
      .from(serviceQuotations)
      .where(eq(serviceQuotations.requestId, requestId)),
  ])

  const deletedOrderCodes = await db.transaction(async (tx) => {
    // Lectura sin lock, sólo para cortar rápido los casos obvios.
    const precheck = await tx.query.purchaseRequests.findFirst({
      where: eq(purchaseRequests.id, requestId),
      columns: { id: true, status: true },
    })
    if (!precheck) throw new Error("Solicitud no encontrada")
    if (!isRequestDeletable(precheck.status)) {
      throw new Error(`No se puede eliminar una solicitud en estado '${precheck.status}'`)
    }

    // 1. OC que tocan algún ítem de la solicitud, lockeadas primero.
    const orderLines = await tx
      .select({
        orderId:       purchaseOrderItems.purchaseOrderId,
        requestItemId: purchaseOrderItems.requestItemId,
      })
      .from(purchaseOrderItems)
      .innerJoin(purchaseRequestItems, eq(purchaseRequestItems.id, purchaseOrderItems.requestItemId))
      .where(eq(purchaseRequestItems.requestId, requestId))
    const orderIds = [...new Set(orderLines.map((line) => line.orderId))].sort()
    const orders = orderIds.length > 0
      ? await tx
        .select({
          id: purchaseOrders.id,
          code: purchaseOrders.code,
          status: purchaseOrders.status,
          deletedAt: purchaseOrders.deletedAt,
        })
        .from(purchaseOrders)
        .where(inArray(purchaseOrders.id, orderIds))
        .orderBy(asc(purchaseOrders.id))
        .for("update")
      : []

    // 2. Ítems, después el padre (re-validado: el precheck pudo quedar viejo).
    const items = await tx
      .select({
        id:             purchaseRequestItems.id,
        status:         purchaseRequestItems.status,
        productId:      purchaseRequestItems.productId,
        productNameFree: purchaseRequestItems.productNameFree,
        quantity:       purchaseRequestItems.quantity,
        workerId:       purchaseRequestItems.workerId,
        partsNoteItemId: purchaseRequestItems.partsNoteItemId,
      })
      .from(purchaseRequestItems)
      .where(eq(purchaseRequestItems.requestId, requestId))
      .orderBy(asc(purchaseRequestItems.id))
      .for("update")
    const itemIds = items.map((item) => item.id)

    // Una OC armada entre la lectura de arriba y el lock de los ítems no
    // estaría lockeada ni revisada: con los ítems ya tomados, se relee.
    if (itemIds.length > 0) {
      const lateOrders = await tx
        .selectDistinct({ orderId: purchaseOrderItems.purchaseOrderId })
        .from(purchaseOrderItems)
        .where(inArray(purchaseOrderItems.requestItemId, itemIds))
      if (lateOrders.some((line) => !orderIds.includes(line.orderId))) {
        throw new Error("La solicitud fue modificada concurrentemente. Vuelve a intentarlo.")
      }
    }

    const [request] = await tx
      .select({
        id: purchaseRequests.id,
        code: purchaseRequests.code,
        status: purchaseRequests.status,
        requestType: purchaseRequests.requestType,
        worksiteId: purchaseRequests.worksiteId,
        requesterId: purchaseRequests.requesterId,
      })
      .from(purchaseRequests)
      .where(eq(purchaseRequests.id, requestId))
      .for("update")
    if (!request) throw new Error("Solicitud no encontrada")
    if (!isRequestDeletable(request.status)) {
      throw new Error(`No se puede eliminar una solicitud en estado '${request.status}'`)
    }

    // 3. Guardas: nada que haya salido hacia afuera o movido stock.
    if (items.some((item) => isDeleteBlockingItemStatus(item.status))) {
      throw new Error("No se puede eliminar: la solicitud ya tiene ítems comprados, recibidos o entregados")
    }

    const liveOrders = orders.filter((order) => order.deletedAt === null)
    const issuedOrders = liveOrders.filter((order) => order.status !== "draft")
    if (issuedOrders.length > 0) {
      throw new Error(
        `No se puede eliminar: la solicitud está en ${issuedOrders.map((o) => o.code).join(", ")}, ` +
        "que ya se emitió. Anula la OC desde Compras y cancela la solicitud.",
      )
    }

    const draftOrders = liveOrders // tras la guarda de arriba, todas en borrador
    if (draftOrders.length > 0) {
      // Una OC en borrador se elimina entera: sólo si no tiene líneas de otra
      // solicitud ni líneas sueltas que se perderían con ella.
      const foreignLines = await tx
        .selectDistinct({ orderId: purchaseOrderItems.purchaseOrderId })
        .from(purchaseOrderItems)
        .leftJoin(purchaseRequestItems, eq(purchaseRequestItems.id, purchaseOrderItems.requestItemId))
        .where(and(
          inArray(purchaseOrderItems.purchaseOrderId, draftOrders.map((order) => order.id)),
          or(
            isNull(purchaseOrderItems.requestItemId),
            ne(purchaseRequestItems.requestId, requestId),
          ),
        ))
      if (foreignLines.length > 0) {
        const shared = draftOrders.filter((order) => foreignLines.some((line) => line.orderId === order.id))
        throw new Error(
          `No se puede eliminar: ${shared.map((o) => o.code).join(", ")} (en borrador) incluye otras compras. ` +
          "Quita estas líneas de la OC desde Compras y vuelve a intentarlo.",
        )
      }
    }

    if (itemIds.length > 0) {
      const [delivered, integrityCase, serviceCase] = await Promise.all([
        tx.query.deliveryItems.findFirst({
          where: inArray(deliveryItems.requestItemId, itemIds),
          columns: { id: true },
        }),
        tx.query.traceabilityIntegrityCases.findFirst({
          where: inArray(traceabilityIntegrityCases.requestItemId, itemIds),
          columns: { id: true },
        }),
        tx.query.preventionEmergencyResourceServiceCases.findFirst({
          where: inArray(preventionEmergencyResourceServiceCases.requestItemId, itemIds),
          columns: { id: true },
        }),
      ])
      if (delivered) throw new Error("No se puede eliminar: la solicitud ya tiene entregas registradas")
      if (integrityCase) throw new Error("No se puede eliminar: la solicitud tiene un caso de trazabilidad abierto")
      if (serviceCase) throw new Error("No se puede eliminar: la solicitud tiene un caso de recarga de recurso de emergencia. Cancélala en su lugar.")
    }

    // 4. Copia de las decisiones de aprobación antes de borrarlas.
    const decisions = await tx
      .select({
        id: approvalDecisions.id,
        requestItemId: approvalDecisions.requestItemId,
        type: approvalDecisions.type,
        decidedBy: approvalDecisions.decidedBy,
        decidedAt: approvalDecisions.decidedAt,
        reason: approvalDecisions.reason,
        modifiedQty: approvalDecisions.modifiedQty,
        roleContext: approvalDecisions.roleContext,
      })
      .from(approvalDecisions)
      .where(itemIds.length > 0
        ? or(eq(approvalDecisions.requestId, requestId), inArray(approvalDecisions.requestItemId, itemIds))
        : eq(approvalDecisions.requestId, requestId))

    // 5. La OC en borrador se elimina como desde Compras: devuelve sus ítems,
    // revierte vínculos de repuestos y deja su propia auditoría.
    for (const order of draftOrders) {
      await deleteOrderTx(tx, order.id, userId, "all", opts)
    }

    // Las líneas de OC ya eliminadas (de antes o recién) conservan producto y
    // cantidad; sólo pierden el puntero al ítem que va a desaparecer.
    if (itemIds.length > 0) {
      const deletedOrderIds = orders
        .filter((order) => order.deletedAt !== null)
        .map((order) => order.id)
        .concat(draftOrders.map((order) => order.id))
      if (deletedOrderIds.length > 0) {
        await tx
          .update(purchaseOrderItems)
          .set({ requestItemId: null })
          .where(and(
            inArray(purchaseOrderItems.purchaseOrderId, deletedOrderIds),
            inArray(purchaseOrderItems.requestItemId, itemIds),
          ))
      }
    }

    if (decisions.length > 0) {
      await tx.delete(approvalDecisions).where(inArray(approvalDecisions.id, decisions.map((d) => d.id)))
    }

    // Libera la reserva de brechas EPP: sin esto la sugerencia de reposición
    // quedaría suprimida para siempre (mismo motivo que en cancelRequest).
    await resolveReplenishmentLinksTx(tx, itemIds)

    // 6. Borrado. El WHERE re-afirma el estado: deleteOrderTx pudo moverlo
    // (rollup a `approved`), pero nunca fuera de la lista.
    const deletedRows = await tx
      .delete(purchaseRequests)
      .where(and(
        eq(purchaseRequests.id, requestId),
        inArray(purchaseRequests.status, [...DELETABLE_REQUEST_STATUSES]),
      ))
      .returning({ id: purchaseRequests.id })
    if (deletedRows.length === 0) throw new Error("La solicitud fue modificada concurrentemente")

    // Las líneas de notas de pedido que la solicitud compraba vuelven a «pendiente»
    // si nadie más las compra (ADR mantención 0001). Después del DELETE: el
    // cascade ya borró los ítems y no cuentan como comprador.
    const noteItemIds = [...new Set(items.flatMap((item) => (item.partsNoteItemId ? [item.partsNoteItemId] : [])))]
    if (noteItemIds.length > 0) {
      await unlinkNoteItemsFromRequestTx(tx, { noteItemIds, actorUserId: userId })
    }

    // 7. Auditoría: la única copia que queda de la solicitud y de quién la aprobó.
    await recordAudit(
      {
        userId,
        userEmail:  opts?.userEmail,
        action:     "delete",
        entityType: "purchase_request",
        entityId:   requestId,
        entityCode: request.code,
        oldState:   {
          status: request.status,
          requestType: request.requestType,
          worksiteId: request.worksiteId,
          requesterId: request.requesterId,
          items: items.map(({ partsNoteItemId: _note, ...item }) => item),
          approvalDecisions: decisions,
          deletedOrders: draftOrders.map((order) => order.code),
        },
      },
      tx,
    )

    return draftOrders.map((order) => order.code)
  })

  const filePaths = [
    ...repuestoFiles.map((f) => resolveQuotationAttachmentFile(f.filePath)),
    ...servicioFiles.map((f) => resolveServiceQuotationFile(f.filePath)),
  ]
  await Promise.all(
    filePaths.map((p) => (p ? fs.unlink(p).catch(() => undefined) : Promise.resolve())),
  )

  return { deletedOrderCodes }
}
