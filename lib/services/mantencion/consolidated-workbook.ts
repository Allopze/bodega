/**
 * Lector del consolidado de Chome (combustible, mantención e inspección), 2026-11-21, Trinorma.
 *
 * Lee las hojas MANTENCIONES, INSPECCIONES, HALLAZGOS_INSPECCION y PAUTAS_PREVENTIVAS, más
 * EQUIPOS y CALIDAD_DATOS que sólo sirven para clasificar e informar. COMBUSTIBLE y
 * CONTROL_SELLOS no se leen en la Fase 1.
 *
 * Las columnas se buscan por su nombre (no por posición), así que reordenarlas no rompe la carga.
 * Lo que falta o no se entiende no se adivina: una columna obligatoria ausente aborta toda la
 * lectura; una fila ilegible se rechaza con su motivo y queda en el informe.
 */

export { CONSOLIDATED_MAX_BYTES, CONSOLIDATED_SHEETS } from "./consolidated-workbook/types"
export type { ConsolidatedSheetKey, ConsolidatedRejected, ConsolidatedMaintenanceRow, ConsolidatedInspectionRow, ConsolidatedFindingRow, ConsolidatedScheduleRow, ConsolidatedScheduleItemRow, ConsolidatedEquipmentRow, ConsolidatedQualityRow, ConsolidatedData, ConsolidatedParse } from "./consolidated-workbook/types"
export { stripDrawings } from "./consolidated-workbook/drawings"
export { parseConsolidatedWorkbook } from "./consolidated-workbook/parse"
