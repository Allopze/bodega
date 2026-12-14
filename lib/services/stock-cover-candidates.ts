import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  products,
  purchaseRequestItems,
  purchaseRequests,
  users,
  workers,
  worksiteStock,
} from "@/db/schema"
import { toCents } from "@/lib/stock/quantity"
import {
  isStockCoverableRequestType,
  STOCK_COVERABLE_ITEM_STATUSES,
  type StockCoverableItemStatus,
} from "@/lib/services/item-state-module/stock-cover"
import type { StockCoverableRequestItem } from "./stock-cover-candidates.types"

export type { StockCoverableRequestItem } from "./stock-cover-candidates.types"

/** Alcance de faenas: lista explícita de ids, o "all" sin restricción (igual que `getDeliverableEppItems`). */
export type StockCoverScope = { worksiteIds: string[] | "all" }

/** Tope de filas que viajan a la pantalla de Entregas: la lista ofrece, no es un reporte. */
const MAX_CANDIDATES = 200

const URGENCY_RANK = sql`CASE ${purchaseRequests.urgency} WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END`

/**
 * SRE-3 (F64/M23): las solicitudes de EPP u otro que el stock de la faena cubre ENTERAS.
 *
 * Es la mitad de Entregas del cierre por stock (`deliverItemFromStockTx`): el bodeguero ve qué
 * pedidos abiertos puede cerrar con lo que tiene en la bodega y entrega contra ellos, en vez de
 * entregar sin vincular y dejar que Compras compre lo mismo. Una línea entra si:
 *
 *  - es de una solicitud de EPP u «otro» y está por aprobar, aprobada o por comprar (la que ya
 *    está en una OC la atiende la recepción);
 *  - tiene producto de catálogo físico (no servicio ni repuesto: el repuesto sólo sale en una OT);
 *  - la bodega de su faena tiene al menos lo pedido (cobertura TOTAL: lo parcial no cierra nada).
 *
 * Sólo ofrece. El servidor vuelve a validar todo al registrar la entrega (`getTraceableItemState`),
 * bajo bloqueo: lo que dice esta lista puede haber cambiado entre que se leyó y que se entrega.
 */
export async function listStockCoverableRequestItems(
  scope: StockCoverScope,
  options: { requestId?: string } = {},
): Promise<StockCoverableRequestItem[]> {
  if (scope.worksiteIds !== "all" && scope.worksiteIds.length === 0) return []

  const rows = await db
    .select({
      requestItemId: purchaseRequestItems.id,
      requestId: purchaseRequests.id,
      requestCode: purchaseRequests.code,
      requestType: purchaseRequests.requestType,
      worksiteId: purchaseRequests.worksiteId,
      urgency: purchaseRequests.urgency,
      status: purchaseRequestItems.status,
      productId: purchaseRequestItems.productId,
      productName: products.name,
      productSku: products.sku,
      quantity: purchaseRequestItems.quantity,
      unitOfMeasure: purchaseRequestItems.unitOfMeasure,
      workerId: purchaseRequestItems.workerId,
      workerFirstName: workers.firstName,
      workerLastName: workers.lastName,
      requesterName: users.name,
      stockQuantity: worksiteStock.quantity,
    })
    .from(purchaseRequestItems)
    .innerJoin(purchaseRequests, eq(purchaseRequestItems.requestId, purchaseRequests.id))
    .innerJoin(products, eq(purchaseRequestItems.productId, products.id))
    // Sin fila de stock no hay cobertura: el join interno ya descarta lo que la bodega no tiene.
    .innerJoin(worksiteStock, and(
      eq(worksiteStock.worksiteId, purchaseRequests.worksiteId),
      eq(worksiteStock.productId, purchaseRequestItems.productId),
    ))
    .leftJoin(workers, eq(purchaseRequestItems.workerId, workers.id))
    .leftJoin(users, eq(purchaseRequests.requesterId, users.id))
    .where(and(
      inArray(purchaseRequestItems.status, [...STOCK_COVERABLE_ITEM_STATUSES]),
      inArray(purchaseRequests.requestType, ["epp", "otro"]),
      notInArray(purchaseRequests.status, ["draft", "rejected", "cancelled", "closed"]),
      eq(products.isActive, true),
      eq(products.isService, false),
      eq(products.isSparePart, false),
      sql`${worksiteStock.quantity} > 0`,
      scope.worksiteIds === "all" ? undefined : inArray(purchaseRequests.worksiteId, scope.worksiteIds),
      options.requestId ? eq(purchaseRequests.id, options.requestId) : undefined,
    ))
    .orderBy(asc(URGENCY_RANK), asc(purchaseRequests.createdAt), asc(purchaseRequests.code), asc(purchaseRequestItems.sortOrder))
    .limit(MAX_CANDIDATES)

  return rows.flatMap((row): StockCoverableRequestItem[] => {
    if (!row.productId || !isStockCoverableRequestType(row.requestType)) return []
    // Cobertura total en centésimas: el saldo es numeric(12,2) y lo pedido, un real.
    if (toCents(row.stockQuantity) < toCents(row.quantity)) return []
    return [{
      requestItemId: row.requestItemId,
      requestId: row.requestId,
      requestCode: row.requestCode,
      worksiteId: row.worksiteId,
      status: row.status as StockCoverableItemStatus,
      productId: row.productId,
      productName: row.productName,
      productSku: row.productSku,
      quantity: row.quantity,
      unitOfMeasure: row.unitOfMeasure,
      workerId: row.workerId,
      workerName: row.workerId ? `${row.workerFirstName ?? ""} ${row.workerLastName ?? ""}`.trim() || null : null,
      requesterName: row.requesterName,
      urgency: row.urgency,
      stockQuantity: row.stockQuantity,
    }]
  })
}
