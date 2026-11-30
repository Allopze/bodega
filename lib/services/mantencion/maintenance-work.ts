/**
 * «Trabajos de mantención» del Panel (Trinorma, R5): lo que se hizo sobre cada equipo en un período,
 * venga de donde venga. Es la unión de tres fuentes que NO se solapan (corte de los formularios de Google,
 * `lib/mantencion/forms-cutover.ts`, 2026-12-01):
 *
 * - `historial`: `mant_historical_records` sin `is_test`, **sólo antes del corte** (fecha del trabajo < 01-12-2026).
 *   Una respuesta de Forms posterior al corte queda guardada como evidencia, pero no entra en las cifras;
 * - `ot`: `mant_work_orders` no anuladas **que ya entraron a taller** (`workshop_entry_at` no nulo): una OT
 *   «Por asignar» o «Asignada» todavía no es un trabajo hecho. Su fecha es el día de ingreso (hora de Chile);
 * - `registro`: `mant_records` vigentes, **sin OT que cuente** y **desde el corte** (`work_date` >= 01-12-2026).
 *   Mientras su OT cuenta (no anulada y con ingreso a taller) el trabajo es la OT y el registro no se repite; si la
 *   OT se anuló, o nunca entró a taller, el registro firmado es el único rastro del trabajo y cuenta por sí mismo
 *   (`recordCountsOnItsOwnSql`, el complemento exacto del predicado de las OT). Antes del corte lo cuenta el historial.
 *
 * Reglas:
 * - Fecha del trabajo: historial → ingreso a taller (`entry_date`) o, si falta, el día de envío del formulario;
 *   OT → día de ingreso a taller; registro → `work_date`.
 * - Tipo: OT → `workOrderActionType`; historial → su `action_type` y, si es null, `actionTypeFromText(kind_text)`;
 *   registro → `P` preventiva, `C` correctiva. Lo que no dice uno de los tres tipos es `sin_clasificar` y se
 *   cuenta aparte, nunca como correctiva.
 * - Días en taller: salida − ingreso (fechas civiles). Sin una de las dos fechas, o con la salida antes del
 *   ingreso (dato malo), no hay cifra: queda `null` y se informa cuántas filas no la traen. Una OT o una
 *   correctiva con ingreso y sin salida cuenta hasta hoy y va marcada «en taller». Una correctiva de registro
 *   se deriva con `workshopState` (la misma regla 11 de la ficha); sin taller, `null`.
 * - Horas: historial trae las suyas; una OT, sus `labor_hours` o, si no las trae, las del registro vigente que la
 *   sigue (la misma regla que la pestaña Correctivo, UI-PAN-7); una correctiva de registro,
 *   `mant_record_correctives.hours`; una preventiva de registro no las informa (`null`).
 * - Días en taller del período (UI-PAN-8): igual que los días en taller, pero sin pasar del último día del período;
 *   sólo los usa el resumen del Panel. `workshopDays` (el total del trabajo) no cambia.
 * - Alcance: `equipmentScope` (faena de imputación de la fila); las OT además respetan su propia visibilidad
 *   (`workOrderVisibility`) y los registros la de la lista de Registros (`recordVisibility`): quien no ve OT no
 *   recibe sus filas y el Panel lo dice.
 * - `loadWorkOfVehicles` (¿hubo trabajo después del hallazgo?) es un hecho del equipo: suma historial, OT y
 *   todos los registros vigentes, **sin** el corte y sin la restricción de «sin OT».
 */
// Índice: la lógica vive en `work-sources/` (UI-TRV-6). Los consumidores siguen importando desde aquí.
export type { EquipmentTimeline, MaintenanceHistoryResult, MaintenanceHistoryRow, MaintenanceWorkDetail, MaintenanceWorkQuery, MaintenanceWorkResult, MaintenanceWorkRow, WorkSource } from "./work-sources/common"
export type { CorrectiveEquipmentRow, MaintenanceWorkSummary, WorkTypeSeriesPoint, WorksiteWorkRow } from "./work-sources/summary"
export type { PanelEquipment } from "./work-sources/panel-equipment"
export type { ScheduleComplianceStats } from "./work-sources/schedule-compliance"
export type { FindingRow, FindingsWithoutWork, FindingWithoutWork } from "./work-sources/findings-without-work"
export { externalFromHistorical, externalNameFromHistorical, historicalReading } from "./work-sources/historical-rows"
export { workshopDaysBetween, workshopDaysWithinPeriod } from "./work-sources/workshop-days"
export { recordCountsOnItsOwnSql } from "./work-sources/record-rows"
export { loadEquipmentTimeline, loadMaintenanceHistory, loadMaintenanceWork } from "./work-sources/load"
export { SIN_FAENA_KEY, SIN_FAENA_LABEL, summarizeMaintenanceWork } from "./work-sources/summary"
export { loadPanelEquipment, resolvePanelEquipment, resolvePanelEquipmentInScope } from "./work-sources/panel-equipment"
export { loadScheduleCompliance } from "./work-sources/schedule-compliance"
export { classifyFindings, loadFindingsWithoutWork } from "./work-sources/findings-without-work"
