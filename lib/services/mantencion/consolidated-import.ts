/**
 * Importador del consolidado de Chome (2026-11-21, Trinorma): MANTENCIONES →
 * `mant_historical_records`, INSPECCIONES → `mant_historical_inspections`,
 * HALLAZGOS_INSPECCION → `mant_historical_findings`, PAUTAS_PREVENTIVAS →
 * `mant_historical_schedule_checks`.
 *
 * Reglas que no se negocian (datos que no se pueden perder ni duplicar):
 * - Una sola transacción bajo `pg_advisory_xact_lock(hashtext('mant-historical-import'))`, el mismo
 *   lock del importador del formulario y de la conciliación manual.
 * - La identidad de cada fila es su `source_key` (ver `consolidated-workbook.ts`), no el ID que le puso
 *   el consolidado. Importar el mismo archivo dos veces no cambia nada.
 * - Una fila que ya existe (venga del archivo que venga) sólo se COMPLETA: columnas nuevas vacías y
 *   vínculos de equipo o faena vacíos. Nunca se tocan `fields`, `fingerprint`, el origen ni un vínculo
 *   hecho a mano; lo que no coincide se informa como diferencia y no aborta (es otra planilla, con
 *   otras columnas, de las mismas respuestas).
 * - Nada se descarta en silencio: cada fila rechazada, de prueba excluida o sin vincular queda en el informe.
 * - Sin `apply` la transacción se deshace: la simulación corre el mismo código y devuelve lo que
 *   `apply` haría.
 */

export type { ScheduleItemCounts, SheetCounts, NotImportedRow, ReportRow, CountedText, ConsolidatedReport, ConsolidatedImportOptions } from "./consolidated-import/types"
export { IMPORT_ENTITY_TYPE, importConsolidated } from "./consolidated-import/run"
export { formatConsolidatedReport } from "./consolidated-import/report"
