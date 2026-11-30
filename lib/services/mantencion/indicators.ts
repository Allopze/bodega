/**
 * Datos de los gráficos del Panel de mantención (`/mantencion/panel`): «cómo nos fue y hacia
 * dónde va». Lo pendiente de hoy va en la franja «Hoy» de arriba del mismo Panel.
 *
 * Reglas (las mismas del resto del módulo):
 * - Las OT se acotan con `workOrderVisibilitySql`, igual que la lista de OT: la cifra del tile
 *   y la lista a la que enlaza cuentan lo mismo. Una OT anulada no es trabajo hecho ni pedido,
 *   así que no entra en «creadas», «cerradas» ni en el ranking; sí entra en el backlog histórico
 *   hasta el día en que se anuló (si no, una OT anulada mañana desaparecería de la cola de ayer).
 * - Los registros respetan `recordWorksiteVisibilitySql` (la faena del registro, no la actual del equipo) (vía `loadRecordSeries`, la consulta del panel).
 * - Los equipos, `equipmentScope`; el filtro de faena sólo achica, nunca agranda.
 * - Cada loader es independiente: la página envuelve cada uno y un fallo degrada sólo su bloque.
 *
 * Fechas: los baldes y los rangos son días civiles chilenos (`YYYY-MM-DD`). Los instantes
 * (`closed_at`, intervalos operacionales) se llevan a fecha civil de Chile en SQL o con
 * `chileDayStartInstant`, nunca con `new Date().toISOString().slice(0, 10)`.
 *
 * No hay MTBF: el módulo no registra fallas como eventos con duración de operación entre ellas.
 */
// Índice: la lógica vive en `indicators/` (UI-TRV-6). Los consumidores siguen importando desde aquí.
export type { MantIndicatorQuery } from "./indicators/shared"
export { bucketFirstDay, bucketLastDay, bucketWindow, percentChange } from "./indicators/shared"
export type { RepairRankingRow, WorkOrderPeriodStats, WorkOrderSeriesPoint, WorkOrderSeriesRow } from "./indicators/work-orders"
export { buildWorkOrderSeries, loadOpenWorkOrdersByStatus, loadTopRepairEquipment, loadWorkOrderPeriodStats, loadWorkOrderSeries } from "./indicators/work-orders"
export type { OperationalInterval, OperationalIntervalInStay, OutOfServiceIndicators, OutOfServicePoint } from "./indicators/out-of-service"
export { clipToStays, loadOutOfService, outOfServiceDaysInWindows } from "./indicators/out-of-service"
export type { DeclaredPreventiveRow, PautaCompliance, PautaState } from "./indicators/pautas"
export { loadPautaState, pautaCompliance } from "./indicators/pautas"
export type { RecordIndicators, RecordSeriesPoint } from "./indicators/records"
export { loadRecordIndicators } from "./indicators/records"
