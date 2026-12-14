import type { StockCoverableItemStatus } from "./item-state-module/stock-cover"

/**
 * Una línea de solicitud de EPP u otro que el stock de la bodega de su faena cubre entera. Vive
 * aparte del servicio para que la pantalla de Entregas (cliente) lo importe sin traer la base.
 */
export interface StockCoverableRequestItem {
  requestItemId: string
  requestId: string
  requestCode: string
  worksiteId: string
  /** Por aprobar, aprobada o por comprar: dónde está hoy la línea. */
  status: StockCoverableItemStatus
  productId: string
  productName: string
  productSku: string | null
  /** Lo pedido: la entrega que cierra la línea tiene que ser exactamente esta cantidad. */
  quantity: number
  unitOfMeasure: string
  /** Si la línea se pidió para un trabajador concreto, sólo a él se le entrega contra ella. */
  workerId: string | null
  workerName: string | null
  requesterName: string | null
  urgency: string
  /** Lo que la bodega tiene del producto hoy (siempre ≥ `quantity`). */
  stockQuantity: number
}
