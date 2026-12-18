import { and, asc, desc, eq, isNull, ne, sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { db } from "@/db"
import { mantPartsNoteItems, mantPartsNotes, products, purchaseOrderItems, purchaseOrders, purchaseRequestItems, purchaseRequests } from "@/db/schema"
import { PARTS_WAIT_RANK, type PartsWait, type PartsWaitStage } from "@/lib/mantencion/parts-wait"
import { OT_OPEN_STATUSES, type OtStatus } from "@/lib/mantencion/work-order-states"
import { todayInChile } from "@/lib/utils"
import { itemStatusLabel } from "@/lib/work-queue-labels"
import type { WorkOrderPartsRequest } from "./types"

/**
 * «Solicitudes de compra» de una OT: las solicitudes de compra cuyos ítems apuntan a
 * ella (`purchase_request_items.work_order_id`), con su OC activa y lo que ya
 * llegó a faena. La OT NO lleva repuestos en su documento (decisión 8 del plan
 * «Repuestos vinculados al equipo y a la OT»): esto sólo lee lo que las
 * solicitudes y las compras ya guardaron, para mostrarlo como información y para
 * decir si la OT está esperando un repuesto.
 *
 * Sin alcance de permisos de solicitudes, a propósito. Lo llama
 * `loadWorkOrderDetail` DESPUÉS de `canSeeWorkOrder`: ver la OT incluye ver lo que
 * se pidió para ella, la misma regla de `linked-work.ts` con el trabajo enlazado.
 * Quien consulte esta lectura por otro camino tiene que haber comprobado antes
 * que el usuario ve ESA OT. El enlace a la solicitud sí lo decide la pantalla con
 * `repuestos:view_all`.
 */

/**
 * Estados de ítem en que el repuesto ya se pidió y todavía no llegó a faena: del
 * envío a aprobación a la recepción parcial. `received` en adelante ya está (o se
 * entregó), y `rejected` nunca va a llegar. `partially_received` espera el resto.
 *
 * El borrador (`draft`) NO cuenta (decisión 2026-11-07): todavía no es un pedido,
 * y un borrador olvidado dejaba la OT «esperando repuesto» para siempre. La
 * sección de la OT lo sigue listando como «Borrador».
 */
export const PARTS_PENDING_ITEM_STATUSES = [
  "requested", "approved", "pending_purchase", "in_purchase_order", "purchased",
  "partially_office_received", "office_received", "partially_received",
] as const

/**
 * Solicitudes que ya no van a traer nada. Cancelar deja los ítems `rejected`, así
 * que el estado del ítem ya las excluye; esto cubre una solicitud rechazada o
 * cancelada cuyo ítem quedara en otro estado, para que nunca sostengan una espera.
 */
const DEAD_REQUEST_STATUSES = ["cancelled", "rejected"] as const

const list = (values: readonly string[]) => sql.join(values.map((value) => sql`${value}`), sql`, `)

/**
 * La etapa de cada estado de línea pendiente (M4): aprobada o por comprar es «pedido»; con orden de compra emitida o ya en la
 * oficina, «en compra»; recibida en parte, «llegó una parte». `Record` sobre `PARTS_PENDING_ITEM_STATUSES`: un estado pendiente
 * nuevo no compila hasta que se le da su etapa.
 */
const WAIT_STAGE_OF_ITEM_STATUS: Record<(typeof PARTS_PENDING_ITEM_STATUSES)[number], PartsWaitStage> = {
  requested: "pedido",
  approved: "pedido",
  pending_purchase: "pedido",
  in_purchase_order: "en_compra",
  purchased: "en_compra",
  partially_office_received: "en_compra",
  office_received: "en_compra",
  partially_received: "llego_parte",
}

/**
 * `FROM … WHERE …` de las líneas de solicitud de esa OT que siguen pendientes. UNA sola definición de «pendiente»: la usan el
 * `EXISTS` de `partsPendingExistsSql` y las dos cifras que dicen QUÉ espera la OT (`partsPendingRankSql`,
 * `partsPendingSinceSql`), así que ninguna puede discrepar de la otra.
 */
function pendingLinesFrom(workOrderId: AnyPgColumn | SQL): SQL {
  return sql`FROM ${purchaseRequestItems}
    INNER JOIN ${purchaseRequests} ON ${purchaseRequests.id} = ${purchaseRequestItems.requestId}
    WHERE ${purchaseRequestItems.workOrderId} = ${workOrderId}
      AND ${purchaseRequestItems.status} IN (${list(PARTS_PENDING_ITEM_STATUSES)})
      AND ${purchaseRequests.status} NOT IN (${list(DEAD_REQUEST_STATUSES)})`
}

/**
 * `EXISTS` sobre los ítems de solicitud de esa OT que siguen pendientes. Única
 * fuente de «esperando repuesto» para la lista, el panel y el tile de Control
 * operacional. NO mira el estado de la OT: quien lo usa lo combina con «abierta»
 * (una OT cerrada ya soltó el equipo y no espera nada).
 *
 * `workOrderId` es la columna (o expresión) de la consulta que lo rodea: la lista
 * y las cifras pasan `mantWorkOrders.id`.
 */
export function partsPendingExistsSql(workOrderId: AnyPgColumn | SQL): SQL {
  return sql`EXISTS (SELECT 1 ${pendingLinesFrom(workOrderId)})`
}

/**
 * Etapa de la espera (`PARTS_WAIT_RANK`: 1 pedido, 2 en compra, 3 llegó una parte) de la línea MENOS avanzada de las pendientes;
 * `NULL` si no hay ninguna. Sobre las mismas líneas que `partsPendingExistsSql`. Quien lo usa lo combina con «abierta».
 */
export function partsPendingRankSql(workOrderId: AnyPgColumn | SQL): SQL<number | null> {
  const cases = sql.join(
    PARTS_PENDING_ITEM_STATUSES.map((status) => sql`WHEN ${status} THEN ${PARTS_WAIT_RANK[WAIT_STAGE_OF_ITEM_STATUS[status]]}`),
    sql` `,
  )
  // Las columnas van envueltas en su propio `sql`: una columna suelta en la lista de un `select` de una sola tabla se imprime sin su
  // tabla («status» a secas) y, dentro de esta subconsulta, es ambigua.
  const itemStatus = sql`${purchaseRequestItems.status}`
  return sql<number | null>`(SELECT MIN(CASE ${itemStatus} ${cases} END) ${pendingLinesFrom(workOrderId)})`
}

/** Día civil de Chile (`YYYY-MM-DD`) de la solicitud más antigua que sigue pendiente; `NULL` si no hay ninguna. */
export function partsPendingSinceSql(workOrderId: AnyPgColumn | SQL): SQL<string | null> {
  const requestedAt = sql`${purchaseRequests.createdAt}`
  return sql<string | null>`(SELECT (MIN(${requestedAt}) AT TIME ZONE 'America/Santiago')::date::text ${pendingLinesFrom(workOrderId)})`
}

/** Une los dos números del SQL en lo que espera la OT; `null` si no hay etapa o fecha. */
export function partsWaitFromSql(rank: number | null | undefined, since: string | null | undefined): PartsWait | null {
  const stage = (Object.keys(PARTS_WAIT_RANK) as PartsWaitStage[]).find((key) => PARTS_WAIT_RANK[key] === Number(rank))
  return stage && since ? { stage, since } : null
}

/**
 * La misma regla que `partsPendingExistsSql`, sobre las filas ya leídas: la OT
 * está abierta y alguna línea pedida sigue sin llegar. Una OT cerrada o anulada
 * no espera repuesto aunque tenga líneas sin recibir (el equipo ya salió).
 */
export function isWaitingParts(
  status: OtStatus,
  rows: ReadonlyArray<Pick<WorkOrderPartsRequest, "itemStatus" | "requestStatus">>,
): boolean {
  if (!(OT_OPEN_STATUSES as readonly string[]).includes(status)) return false
  return rows.some((row) =>
    (PARTS_PENDING_ITEM_STATUSES as readonly string[]).includes(row.itemStatus)
    && !(DEAD_REQUEST_STATUSES as readonly string[]).includes(row.requestStatus))
}

/**
 * Qué espera la OT, sobre las filas ya leídas: lo mismo que `partsPendingRankSql` y `partsPendingSinceSql`. `null` si no está
 * esperando (`isWaitingParts`). La etapa es la de la línea menos avanzada de las pendientes; la fecha, la de la solicitud más antigua.
 */
export function partsWaitOf(
  status: OtStatus,
  rows: ReadonlyArray<Pick<WorkOrderPartsRequest, "itemStatus" | "requestStatus" | "requestedAt">>,
): PartsWait | null {
  if (!isWaitingParts(status, rows)) return null
  let rank = Number.POSITIVE_INFINITY
  let oldest = Number.POSITIVE_INFINITY
  for (const row of rows) {
    if (!(PARTS_PENDING_ITEM_STATUSES as readonly string[]).includes(row.itemStatus)) continue
    if ((DEAD_REQUEST_STATUSES as readonly string[]).includes(row.requestStatus)) continue
    rank = Math.min(rank, PARTS_WAIT_RANK[WAIT_STAGE_OF_ITEM_STATUS[row.itemStatus as (typeof PARTS_PENDING_ITEM_STATUSES)[number]]])
    oldest = Math.min(oldest, new Date(row.requestedAt).getTime())
  }
  return partsWaitFromSql(rank, todayInChile(new Date(oldest)))
}

const iso = (value: string) => new Date(value).toISOString()

/**
 * Las líneas pedidas para la OT, la solicitud más reciente primero. La OC es la
 * activa de la línea: una línea de OC anulada, o una OC anulada o eliminada
 * (`deleted_at`), deja la línea sin OC y con 0 recibido, porque lo recibido de una
 * compra que ya no existe no es un repuesto que haya llegado.
 */
export async function loadWorkOrderPartsRequests(workOrderId: string): Promise<WorkOrderPartsRequest[]> {
  const rows = await db
    .select({
      requestId: purchaseRequests.id,
      requestCode: purchaseRequests.code,
      requestStatus: purchaseRequests.status,
      requestedAt: purchaseRequests.createdAt,
      itemId: purchaseRequestItems.id,
      partsNoteItemId: purchaseRequestItems.partsNoteItemId,
      partsNoteCode: mantPartsNotes.code,
      freeName: purchaseRequestItems.productNameFree,
      productId: products.id,
      productSku: products.sku,
      productPartNumber: products.partNumber,
      productIsSparePart: products.isSparePart,
      productName: products.name,
      quantity: purchaseRequestItems.quantity,
      unitOfMeasure: purchaseRequestItems.unitOfMeasure,
      itemStatus: purchaseRequestItems.status,
      orderId: purchaseOrders.id,
      orderCode: purchaseOrders.code,
      orderStatus: purchaseOrders.status,
      estimatedDelivery: purchaseOrders.estimatedDelivery,
      quantityReceived: sql<number>`CASE WHEN ${purchaseOrders.id} IS NULL THEN 0 ELSE COALESCE(${purchaseOrderItems.quantityReceived}, 0) END`,
    })
    .from(purchaseRequestItems)
    .innerJoin(purchaseRequests, eq(purchaseRequests.id, purchaseRequestItems.requestId))
    // SIM-OT-6: la compra que nació de una línea de nota de pedido (`send-to-purchase.ts`) dice de cuál; sin vínculo es una compra directa.
    .leftJoin(mantPartsNoteItems, eq(mantPartsNoteItems.id, purchaseRequestItems.partsNoteItemId))
    .leftJoin(mantPartsNotes, eq(mantPartsNotes.id, mantPartsNoteItems.noteId))
    .leftJoin(purchaseOrderItems, and(eq(purchaseOrderItems.requestItemId, purchaseRequestItems.id), ne(purchaseOrderItems.status, "cancelled")))
    .leftJoin(purchaseOrders, and(eq(purchaseOrders.id, purchaseOrderItems.purchaseOrderId), ne(purchaseOrders.status, "cancelled"), isNull(purchaseOrders.deletedAt)))
    // El producto es el del ítem de solicitud —también cuando Compras lo catalogó
    // al armar la OC, que lo escribe ahí y lo deshace si esa OC se elimina o se
    // anula— o, en su defecto, el de la línea de OC (siempre que esa OC cuente).
    .leftJoin(products, eq(products.id, sql`coalesce(
      ${purchaseRequestItems.productId},
      case when ${purchaseOrders.id} is not null then ${purchaseOrderItems.productId} end
    )`))
    .where(eq(purchaseRequestItems.workOrderId, workOrderId))
    .orderBy(desc(purchaseRequests.createdAt), asc(purchaseRequestItems.sortOrder), asc(purchaseRequestItems.id))

  // Un ítem tiene a lo sumo una línea de OC viva; si un dato raro trae dos, la fila no se duplica.
  const seen = new Set<string>()
  const lines: WorkOrderPartsRequest[] = []
  for (const row of rows) {
    if (seen.has(row.itemId)) continue
    seen.add(row.itemId)
    lines.push({
      requestId: row.requestId,
      requestCode: row.requestCode,
      requestStatus: row.requestStatus,
      itemId: row.itemId,
      partsNoteItemId: row.partsNoteItemId,
      partsNoteCode: row.partsNoteCode,
      description: row.freeName?.trim() || row.productName || "Sin descripción",
      productId: row.productId,
      sku: row.productSku,
      partNumber: row.productPartNumber,
      isSparePart: row.productIsSparePart === true,
      quantity: row.quantity,
      unitOfMeasure: row.unitOfMeasure,
      itemStatus: row.itemStatus,
      itemStatusLabel: itemStatusLabel(row.itemStatus),
      orderId: row.orderId,
      orderCode: row.orderCode,
      orderStatus: row.orderStatus,
      estimatedDelivery: row.orderId ? row.estimatedDelivery : null,
      quantityReceived: Number(row.quantityReceived),
      requestedAt: iso(row.requestedAt),
    })
  }
  return lines
}
