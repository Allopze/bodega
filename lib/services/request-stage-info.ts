/**
 * Desde cuándo está cada ítem de una solicitud en su estado actual y cuándo
 * llega lo que está en compra (F42).
 *
 * El seguimiento del pedido dice la etapa («Falta crear la orden de compra»),
 * pero quien pide no tiene `warehouse:view_traceability`: ese panel es su única
 * vista. Dos datos que ya existen en la base responden «¿hace cuánto?» y «¿para
 * cuándo llega?», sin consultas por solicitud:
 *
 * - `status_history` (entidad `request_item`): la última vez que el ítem entró
 *   en el estado en que está hoy. Un ítem sin ese rastro (anterior al historial)
 *   queda sin fecha: no se inventa una.
 * - La entrega estimada de la OC viva que lo cubre (`purchase_orders.estimated_delivery`),
 *   sólo mientras la mercadería aún no llega a faena.
 *
 * Ambas lecturas son por lote (`inArray`) y de sólo lectura.
 */
import { and, eq, inArray, isNull, ne } from "drizzle-orm"
import { db } from "@/db"
import { purchaseOrderItems, purchaseOrders, statusHistory } from "@/db/schema"
import { ARRIVAL_PENDING_ITEM_STATUSES } from "@/lib/work-queue-labels"
import { todayInChile } from "@/lib/utils"

export interface ItemStageInfo {
  /** Día civil (Chile) en que el ítem entró en su estado actual. */
  statusSince: string | null
  /** Día civil de entrega estimada de la OC viva que lo cubre. */
  estimatedArrival: string | null
}

type StageInfoDb = Pick<typeof db, "select">

const PLAIN_DAY = /^\d{4}-\d{2}-\d{2}/

/**
 * Para cada ítem, desde cuándo está en su estado y cuándo se espera lo que
 * compró. Devuelve una entrada por cada ítem recibido (con `null` si no hay dato).
 */
export async function loadItemStageInfo(
  items: ReadonlyArray<{ id: string; status: string }>,
  client: StageInfoDb = db,
): Promise<Map<string, ItemStageInfo>> {
  const result = new Map<string, ItemStageInfo>(
    items.map((item) => [item.id, { statusSince: null, estimatedArrival: null }]),
  )
  if (items.length === 0) return result

  const ids = items.map((item) => item.id)
  const awaitingArrivalIds = items
    .filter((item) => ARRIVAL_PENDING_ITEM_STATUSES.includes(item.status))
    .map((item) => item.id)

  const [historyRows, orderRows] = await Promise.all([
    client
      .select({
        itemId: statusHistory.entityId,
        toStatus: statusHistory.toStatus,
        changedAt: statusHistory.changedAt,
      })
      .from(statusHistory)
      .where(and(eq(statusHistory.entityType, "request_item"), inArray(statusHistory.entityId, ids))),

    awaitingArrivalIds.length === 0
      ? Promise.resolve([] as Array<{ itemId: string | null; estimatedDelivery: string | null }>)
      : client
        .select({
          itemId: purchaseOrderItems.requestItemId,
          estimatedDelivery: purchaseOrders.estimatedDelivery,
        })
        .from(purchaseOrderItems)
        .innerJoin(purchaseOrders, eq(purchaseOrderItems.purchaseOrderId, purchaseOrders.id))
        .where(and(
          inArray(purchaseOrderItems.requestItemId, awaitingArrivalIds),
          // OC viva: la línea no anulada, en una OC no anulada ni eliminada.
          ne(purchaseOrderItems.status, "cancelled"),
          ne(purchaseOrders.status, "cancelled"),
          isNull(purchaseOrders.deletedAt),
        )),
  ])

  // La última vez que el ítem ENTRÓ en el estado que tiene hoy: si pasó por él
  // más de una vez (p. ej. una recepción parcial que vuelve a parcial), vale la
  // más reciente.
  const statusById = new Map(items.map((item) => [item.id, item.status]))
  const latestEntry = new Map<string, string>()
  for (const row of historyRows) {
    if (statusById.get(row.itemId) !== row.toStatus) continue
    const current = latestEntry.get(row.itemId)
    if (!current || new Date(row.changedAt).getTime() > new Date(current).getTime()) latestEntry.set(row.itemId, row.changedAt)
  }
  for (const [itemId, changedAt] of latestEntry) {
    const entry = result.get(itemId)
    if (entry && !Number.isNaN(new Date(changedAt).getTime())) entry.statusSince = todayInChile(changedAt)
  }

  // Un ítem puede repartirse en varias OC: manda la entrega más tardía.
  for (const row of orderRows) {
    if (!row.itemId || !row.estimatedDelivery || !PLAIN_DAY.test(row.estimatedDelivery)) continue
    const entry = result.get(row.itemId)
    if (!entry) continue
    const day = row.estimatedDelivery.slice(0, 10)
    if (!entry.estimatedArrival || day > entry.estimatedArrival) entry.estimatedArrival = day
  }

  return result
}
