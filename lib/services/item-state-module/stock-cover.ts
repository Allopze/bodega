import { and, desc, eq } from "drizzle-orm"
import { type Tx } from "@/db"
import { purchaseRequestItems, purchaseRequests, statusHistory } from "@/db/schema"
import { recordAudit, recordStatusChange } from "@/lib/audit"
import { toCents } from "@/lib/stock/quantity"
import { lockRequestsForRollupTx, rollupRequestStatus } from "./rollup"

/**
 * SRE-2 (D37, F64/M23): entregar desde bodega cierra la solicitud.
 *
 * Una solicitud de EPP u «otro» puede quedar atendida por lo que ya hay en la bodega de su faena: la
 * entrega se hace contra su línea y la línea pasa directo a `delivered`, sin orden de compra ni
 * recepción. Es la ÚNICA transición que salta `ALLOWED_TRANSITIONS`, y sólo aquí:
 *
 *  - desde `requested`, `approved` o `pending_purchase` (una línea que ya está en una OC o más
 *    adelante la atiende la recepción, no el stock),
 *  - de una solicitud de EPP u «otro» (repuestos y servicios tienen su propio flujo),
 *  - cubriendo el TOTAL de lo pedido (una entrega parcial no cierra nada).
 *
 * Todo lo demás lo sigue gobernando la máquina. La anulación de esa entrega devuelve la línea al
 * estado en que estaba (`restoreStockCoveredItemTx`): no hay recepción desde la cual recalcularlo.
 */
export const STOCK_COVERABLE_ITEM_STATUSES = ["requested", "approved", "pending_purchase"] as const
export type StockCoverableItemStatus = (typeof STOCK_COVERABLE_ITEM_STATUSES)[number]

export const STOCK_COVERABLE_REQUEST_TYPES = ["epp", "otro"] as const

export function isStockCoverableItemStatus(status: string): status is StockCoverableItemStatus {
  return (STOCK_COVERABLE_ITEM_STATUSES as readonly string[]).includes(status)
}

export function isStockCoverableRequestType(requestType: string): boolean {
  return (STOCK_COVERABLE_REQUEST_TYPES as readonly string[]).includes(requestType)
}

/**
 * Prefijo del motivo con que el historial del ítem dice «lo cubrió el stock de bodega». Es la marca
 * que leen el detector de integridad de trazabilidad (esa entrega no se apoya en una recepción en
 * faena, así que no es un exceso) y la anulación de la entrega (a qué estado volver). El código de
 * la entrega va detrás: la marca nombra la entrega que cerró la línea, no cualquiera del ítem.
 */
export const STOCK_COVER_REASON_PREFIX = "Cubierta con stock de bodega · entrega "

export function stockCoverReason(deliveryCode: string): string {
  return `${STOCK_COVER_REASON_PREFIX}${deliveryCode}`
}

/** El código de entrega que nombra un motivo de cobertura, o `null` si el motivo es otro. */
export function parseStockCoverDeliveryCode(reason: string | null | undefined): string | null {
  if (!reason?.startsWith(STOCK_COVER_REASON_PREFIX)) return null
  const code = reason.slice(STOCK_COVER_REASON_PREFIX.length).trim()
  return code.length > 0 ? code : null
}

export interface StockCoverOutcome {
  itemId: string
  requestId: string
  /** Dónde estaba la línea antes de cubrirse: decide a quién más hay que avisar. */
  previousStatus: StockCoverableItemStatus
}

/**
 * Cierra una línea de solicitud con la entrega que la cubre. Corre dentro de la transacción de la
 * entrega, con el mismo orden de bloqueo que el resto de la máquina: ítem y después solicitud padre,
 * antes de mutar (DAT-1). Cualquier condición que no calza aborta la entrega completa con el motivo.
 */
export async function deliverItemFromStockTx(
  tx: Tx,
  itemId: string,
  userId: string,
  opts: {
    /** El producto de la línea de entrega: tiene que ser el que se pidió. */
    productId: string
    deliveryCode: string
    /** Lo que sale en la línea de entrega; tiene que ser exactamente lo pedido. */
    deliveredQuantity: number
    userEmail?: string
  },
): Promise<StockCoverOutcome> {
  const [item] = await tx
    .select()
    .from(purchaseRequestItems)
    .where(eq(purchaseRequestItems.id, itemId))
    .for("update")
  if (!item) throw new Error(`Item ${itemId} not found`)
  await lockRequestsForRollupTx(tx, [item.requestId])

  if (!isStockCoverableItemStatus(item.status)) {
    throw new Error(`El ítem ya no se puede cubrir con stock (estado: ${item.status}): posible concurrencia`)
  }
  if (!item.productId || item.productId !== opts.productId) {
    throw new Error("La entrega no coincide con el producto de la solicitud")
  }
  const [request] = await tx
    .select({ code: purchaseRequests.code, requestType: purchaseRequests.requestType })
    .from(purchaseRequests)
    .where(eq(purchaseRequests.id, item.requestId))
  if (!request || !isStockCoverableRequestType(request.requestType)) {
    throw new Error("Sólo una solicitud de EPP u otro puede cubrirse con el stock de bodega")
  }
  // Cobertura TOTAL, en centésimas: lo entregado ni sobra ni falta respecto de lo pedido.
  if (toCents(opts.deliveredQuantity) !== toCents(item.quantity)) {
    throw new Error(
      `Para cerrar ${request.code} con esta entrega, la cantidad debe ser exactamente la pedida (${item.quantity}). `
      + "Si entregas otra cantidad, no la asocies a la solicitud.",
    )
  }

  const now = new Date().toISOString()
  const [updated] = await tx
    .update(purchaseRequestItems)
    .set({ status: "delivered", updatedAt: now })
    .where(and(eq(purchaseRequestItems.id, itemId), eq(purchaseRequestItems.status, item.status)))
    .returning({ id: purchaseRequestItems.id })
  if (!updated) throw new Error("El ítem ya no está disponible: posible concurrencia")

  const reason = stockCoverReason(opts.deliveryCode)
  await recordStatusChange({
    entityType: "request_item",
    entityId:   itemId,
    fromStatus: item.status,
    toStatus:   "delivered",
    changedBy:  userId,
    reason,
  }, tx)
  await recordAudit({
    userId,
    userEmail:  opts.userEmail,
    action:     "status_change",
    entityType: "request_item",
    entityId:   itemId,
    oldState:   { status: item.status },
    newState:   {
      status: "delivered",
      cobertura: "stock_de_bodega",
      entrega: opts.deliveryCode,
      deliveredQuantity: opts.deliveredQuantity,
    },
    reason,
  }, tx)
  await rollupRequestStatus(item.requestId, tx, userId)

  return { itemId, requestId: item.requestId, previousStatus: item.status }
}

/**
 * El estado en que estaba la línea cuando esa entrega la cubrió, o `null` si la entrega no cerró
 * esta línea con stock (una entrega normal, contra una línea recibida).
 */
export async function stockCoverOriginStatusTx(
  tx: Tx,
  itemId: string,
  deliveryCode: string,
): Promise<StockCoverableItemStatus | null> {
  const [marker] = await tx
    .select({ fromStatus: statusHistory.fromStatus })
    .from(statusHistory)
    .where(and(
      eq(statusHistory.entityType, "request_item"),
      eq(statusHistory.entityId, itemId),
      eq(statusHistory.toStatus, "delivered"),
      eq(statusHistory.reason, stockCoverReason(deliveryCode)),
    ))
    .orderBy(desc(statusHistory.changedAt))
    .limit(1)
  if (!marker) return null
  if (!marker.fromStatus || !isStockCoverableItemStatus(marker.fromStatus)) {
    throw new Error(`La cobertura con stock de la entrega ${deliveryCode} no registra un estado de origen válido`)
  }
  return marker.fromStatus
}

/**
 * Anular la entrega que cubrió una línea reabre la necesidad: la línea vuelve al estado en que
 * estaba (por aprobar, por comprar…) y el padre se recalcula. El stock lo repone la propia
 * anulación; aquí sólo se corrige el estado. Idempotente: si ya volvió, no hace nada.
 *
 * Caller: `revertDeliveredItemTx`, que ya tiene el ítem y su solicitud bloqueados. Se vuelven a tomar
 * aquí (en la misma transacción es un no-op) para que la función sea correcta sola: el contrato del
 * rollup (DAT-1) exige que quien lo recalcula lo bloquee antes, ítem y después padre.
 */
export async function restoreStockCoveredItemTx(
  tx: Tx,
  itemId: string,
  origin: StockCoverableItemStatus,
  userId: string,
  opts: { userEmail?: string; deliveryCode: string; reason: string },
): Promise<void> {
  const [item] = await tx
    .select({ id: purchaseRequestItems.id, requestId: purchaseRequestItems.requestId, status: purchaseRequestItems.status })
    .from(purchaseRequestItems)
    .where(eq(purchaseRequestItems.id, itemId))
    .for("update")
  if (!item) throw new Error(`Item ${itemId} not found`)
  await lockRequestsForRollupTx(tx, [item.requestId])

  if (item.status === origin) return
  if (item.status !== "delivered") {
    throw new Error(
      `No se puede reabrir la línea: la entrega ${opts.deliveryCode} la cubrió con stock y hoy está en estado `
      + `'${item.status}', no en 'delivered'`,
    )
  }

  const now = new Date().toISOString()
  const [updated] = await tx
    .update(purchaseRequestItems)
    .set({ status: origin, updatedAt: now })
    .where(and(eq(purchaseRequestItems.id, item.id), eq(purchaseRequestItems.status, "delivered")))
    .returning({ id: purchaseRequestItems.id })
  if (!updated) throw new Error("El ítem ya no está disponible: posible concurrencia")

  await recordStatusChange({
    entityType: "request_item",
    entityId:   item.id,
    fromStatus: "delivered",
    toStatus:   origin,
    changedBy:  userId,
    reason:     opts.reason,
  }, tx)
  await recordAudit({
    userId,
    userEmail:  opts.userEmail,
    action:     "status_change",
    entityType: "request_item",
    entityId:   item.id,
    oldState:   { status: "delivered" },
    newState:   { status: origin, cobertura: "stock_de_bodega_anulada", entrega: opts.deliveryCode },
    reason:     opts.reason,
  }, tx)
  await rollupRequestStatus(item.requestId, tx, userId)
}
