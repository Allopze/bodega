/**
 * Lectura de las órdenes de trabajo para la lista, el detalle, los filtros y los
 * selectores del alta. SIEMPRE con el alcance del usuario (`access.ts`): un
 * filtro de la URL nunca amplía lo que se ve.
 */

export { WORK_ORDER_TABS, workOrdersWhere, listWorkOrders, countUnassignedWorkOrders } from "./query/list"
export type { WorkOrderTab, WorkOrderListFilters, WorkOrderListResult } from "./query/list"
export { daysStoppedOf, daysStopped, specialtiesOf, loadWorkOrderDetail } from "./query/detail"
export type { WorkOrderFilterOptions, WorkOrderEquipmentOption } from "./query/options"
export {
  loadWorkOrderFilterOptions, listExecutionWorksiteOptions, listWorkOrderEquipmentOptions, listAssignableMechanics,
  listWorksiteMechanics, loadWorkOrderEntryCatalogs,
} from "./query/options"
export type { OtStatus } from "@/lib/mantencion/work-order-states"
