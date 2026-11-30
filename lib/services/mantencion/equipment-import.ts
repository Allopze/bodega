/**
 * Importación de equipos y lecturas iniciales (§10): plantilla `.xlsx`,
 * vista previa fila por fila y confirmación. La confirmación vuelve a leer y a
 * validar el archivo en el servidor —no confía en la vista previa— y escribe
 * sólo las filas válidas, todas en una transacción, con su historial
 * (acción `import`) y una fila de auditoría. Valida con `resolveEquipment`, la
 * misma definición de «equipo válido» que usa el formulario.
 */

export { IMPORT_MAX_ROWS, IMPORT_MAX_BYTES, parseEquipmentWorkbook } from "./equipment-import/parse"
export type { RawImportRow } from "./equipment-import/parse"
export type { ImportRowKind, ImportRowResult, ImportSummary, ImportPreview, NewEntryMode } from "./equipment-import/types"
export { similarName } from "./equipment-import/similar"
export { previewEquipmentImport } from "./equipment-import/preview"
export { commitEquipmentImport } from "./equipment-import/commit"
export type { CommitImportOptions } from "./equipment-import/commit"
export { buildEquipmentTemplate } from "./equipment-import/template"
