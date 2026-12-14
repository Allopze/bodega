/**
 * ¿Esta línea de una solicitud tiene que estar catalogada antes de que su OC se emita? Es la misma regla que aplica
 * `issueAndSendOrder` (ADR mantención 0001, D4): un repuesto pedido para una OT o para una línea de nota de pedido entra al
 * stock de la faena con su producto de catálogo. Se repite al armar la OC (formulario y `createOrderAction`) para que el
 * aviso llegue ahí y no al emitir, cuando ya hay un borrador que arreglar.
 */
export function requiresCatalog(line: {
  requestType: string | null | undefined
  productId: string | null | undefined
  workOrderId?: string | null
  partsNoteItemId?: string | null
}): boolean {
  return line.requestType === "repuestos" && !line.productId && !!(line.workOrderId || line.partsNoteItemId)
}
