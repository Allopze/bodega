// Índice de las transiciones de la OT. Cada etapa vive en `transitions/` (un archivo por etapa; lo común, en `common.ts`).
// Este archivo sólo reexporta lo que ya exportaba, para que los consumidores no cambien.

export type { Base } from "./transitions/common"
export type { AssignBatchResult } from "./transitions/asignacion"
export { assignWorkOrder, assignWorkOrders, unassignWorkOrder } from "./transitions/asignacion"
export { instantOrClamp, startWorkOrder, updateWorkOrderEntry, changeWorkOrderEstimate } from "./transitions/ingreso"
export type { MarkItemsInput } from "./transitions/items"
export { markWorkOrderItems } from "./transitions/items"
export { finishWorkOrder } from "./transitions/salida"
export { receiveWorkOrder, rejectWorkOrder, conformWorkOrder } from "./transitions/recepcion"
export { voidWorkOrder, reopenWorkOrder } from "./transitions/anulacion"
export { editWorkOrderRequest } from "./transitions/solicitud"
export { reclassifyWorkOrder } from "./transitions/clasificacion"
