/**
 * SRE-2 (F64): avisar cuando el stock de bodega cubre la línea de una solicitud.
 *
 * Antes, quien pidió el EPP y Compras se enteraban de que la bodega ya lo había entregado
 * mirando la solicitud: seguía diciendo «Falta crear la orden de compra» y la compra se hacía igual.
 *
 * - A quien pidió: «tu pedido se cubrió con stock» (`request_item_stock_covered`).
 * - A Compras (el dueño de `purchasing_create_order` en la faena), sólo si la línea ya estaba en
 *   su cola (`approved` o `pending_purchase`): ya no hay nada que comprar.
 *
 * FORMA. Igual que `requester-shortfall-notify.ts`: lo que se lee de la base (solicitante, nombres,
 * cantidades) se resuelve DENTRO de la transacción de la entrega y los destinatarios se resuelven
 * y se emiten DESPUÉS del commit, con `dedupeKey`: un rollback no avisa a nadie y reintentar el
 * mismo envío (o correr dos veces el mismo flush) no repite el aviso. Los dueños de Compras se
 * resuelven después del commit porque su lectura va por el cliente global de la base, no por la
 * transacción.
 */

import { eq, inArray } from "drizzle-orm"
import type { Tx } from "@/db"
import { products, purchaseRequestItems, purchaseRequests } from "@/db/schema"
import { formatVariantProductName } from "@/lib/products/variant-grouping"
import { formatQty } from "@/lib/utils"
import { notifyAfterCommit, notifyManyUser } from "./notifications"
import { resolveWorksiteOwners } from "./notification-owners"
import { getProductAttributesByIds } from "./product-sizes"
import type { StockCoverOutcome } from "./item-state-module/stock-cover"

export interface StockCoverNotice {
  requestItemId: string
  requestId: string
  requestCode: string
  requesterId: string | null
  worksiteId: string
  /** Dónde estaba la línea antes de cubrirse: si ya estaba en la cola de Compras, también se les avisa. */
  previousStatus: StockCoverOutcome["previousStatus"]
  deliveryId: string
  deliveryCode: string
  /** Quien registró la entrega: ya lo sabe, no se le avisa. */
  actorUserId: string
  productLabel: string
  quantityLabel: string
}

export async function collectStockCoverNoticesTx(
  tx: Tx,
  covers: ReadonlyArray<StockCoverOutcome & {
    deliveryId: string
    deliveryCode: string
    actorUserId: string
    quantity: number
  }>,
): Promise<StockCoverNotice[]> {
  if (covers.length === 0) return []

  const rows = await tx
    .select({
      itemId: purchaseRequestItems.id,
      productId: purchaseRequestItems.productId,
      unitOfMeasure: purchaseRequestItems.unitOfMeasure,
      productNameFree: purchaseRequestItems.productNameFree,
      productName: products.name,
      requestCode: purchaseRequests.code,
      requesterId: purchaseRequests.requesterId,
      worksiteId: purchaseRequests.worksiteId,
    })
    .from(purchaseRequestItems)
    .innerJoin(purchaseRequests, eq(purchaseRequestItems.requestId, purchaseRequests.id))
    .leftJoin(products, eq(purchaseRequestItems.productId, products.id))
    .where(inArray(purchaseRequestItems.id, covers.map((cover) => cover.itemId)))
  const byItemId = new Map(rows.map((row) => [row.itemId, row]))
  const attributesByProduct = await getProductAttributesByIds(
    rows.flatMap((row) => (row.productId ? [row.productId] : [])),
    tx,
  )

  return covers.flatMap((cover): StockCoverNotice[] => {
    const row = byItemId.get(cover.itemId)
    if (!row) return []
    const name = row.productName ?? row.productNameFree ?? "ítem solicitado"
    return [{
      requestItemId: cover.itemId,
      requestId: cover.requestId,
      requestCode: row.requestCode,
      requesterId: row.requesterId,
      worksiteId: row.worksiteId,
      previousStatus: cover.previousStatus,
      deliveryId: cover.deliveryId,
      deliveryCode: cover.deliveryCode,
      actorUserId: cover.actorUserId,
      productLabel: row.productId ? formatVariantProductName(name, attributesByProduct.get(row.productId)) : name,
      quantityLabel: formatQty(cover.quantity, row.unitOfMeasure),
    }]
  })
}

/**
 * Emite los avisos después del commit. Fire-and-forget: un aviso caído nunca tumba la entrega que
 * ya commiteó (`notifyManyUser` traga y loguea el error).
 */
export function flushStockCoverNotices(notices: StockCoverNotice[]): void {
  for (const notice of notices) {
    notifyAfterCommit(async () => {
      const href = `/solicitudes/${notice.requestId}`
      const detail = `${notice.quantityLabel} de «${notice.productLabel}» (entrega ${notice.deliveryCode})`
      const requesterId = notice.requesterId && notice.requesterId !== notice.actorUserId ? notice.requesterId : null

      if (requesterId) {
        await notifyManyUser([requesterId], {
          type: "request_item_stock_covered",
          title: `${notice.requestCode}: se entregó desde bodega`,
          body: `Bodega entregó ${detail} contra tu solicitud. Esa línea queda cubierta y ya no se compra.`,
          entityType: "purchase_request",
          entityId: notice.requestId,
          entityHref: href,
          dedupeKey: `stock-cover:${notice.requestItemId}:${notice.deliveryId}`,
        })
      }

      // Una línea que todavía esperaba aprobación no estaba en la cola de Compras.
      if (notice.previousStatus === "requested") return
      const buyers = await resolveWorksiteOwners("purchasing_create_order", notice.worksiteId, {
        exclude: [notice.actorUserId, ...(requesterId ? [requesterId] : [])],
      })
      await notifyManyUser(buyers, {
        type: "request_item_stock_covered",
        title: `${notice.requestCode}: ya no se compra, se entregó desde bodega`,
        body: `Bodega entregó ${detail} contra la solicitud. Sácala de tu lista de compra: la línea quedó cubierta con stock.`,
        entityType: "purchase_request",
        entityId: notice.requestId,
        entityHref: href,
        dedupeKey: `stock-cover-compras:${notice.requestItemId}:${notice.deliveryId}`,
      })
    })
  }
}
