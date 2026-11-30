/** Contratos del lector del consolidado: filas por hoja, rechazos y resultado del parser. */

import { type ActionTypeOrUnknown, type Specialty } from "@/lib/mantencion/action-type"
import { type HistoricalField } from "../historical-workbook"

export const CONSOLIDATED_MAX_BYTES = 30 * 1024 * 1024

export const CONSOLIDATED_SHEETS = {
  maintenance: "MANTENCIONES",
  inspections: "INSPECCIONES",
  findings: "HALLAZGOS_INSPECCION",
  scheduleChecks: "PAUTAS_PREVENTIVAS",
  equipment: "EQUIPOS",
  quality: "CALIDAD_DATOS",
} as const

export type ConsolidatedSheetKey = "maintenance" | "inspections" | "findings" | "scheduleChecks"

export interface ConsolidatedRejected { sheet: string; rowNumber: number; recordId: string | null; reason: string }

interface RowBase { sourceKey: string; fingerprint: string; sheet: string; rowNumber: number; fields: HistoricalField[]; warnings: string[] }

export interface ConsolidatedMaintenanceRow extends RowBase {
  sourceRecordId: string | null
  originSource: string | null
  /** `YYYY-MM-DD`, igual que las filas que ya cargó el importador del formulario. */
  submittedAt: string
  worksiteText: string
  equipmentText: string
  /** ID_EQUIPO, PATENTE y EQUIPO_ORIGINAL por separado: la identidad usa cada uno. */
  code: string
  plate: string
  originalEquipment: string
  orderText: string
  kindText: string
  readingText: string
  description: string
  entryDate: string | null
  exitDate: string | null
  hoursText: string
  actionType: ActionTypeOrUnknown
  laborHours: number | null
  downtimeDays: number | null
  specialties: Specialty[] | null
  contractText: string | null
  qualityNotes: string | null
  isTest: boolean
}

export interface ConsolidatedInspectionRow extends RowBase {
  sourceRecordId: string | null
  inspectionId: string
  /** Marca temporal al segundo, `YYYY-MM-DD HH:MM:SS`. */
  submittedAt: string
  inspectionDate: string
  formKind: string
  unitKind: string
  equipmentText: string
  code: string
  plate: string
  worksiteText: string
  reading: number | null
  goodCount: number
  regularCount: number
  badCount: number
  missingCount: number
  notApplicableCount: number
  /** Más de una fila con la misma clave derivada: se agregó un número de orden y se informa. */
  keyCollision: boolean
}

/** Un hallazgo no guarda la fila original: su inspección ya la guarda. */
export interface ConsolidatedFindingRow {
  /** sha256(clave de la inspección + «\n» + sección + «\n» + ítem); con número de orden si se repite. */
  sourceKey: string
  sheet: string
  rowNumber: number
  inspectionSourceKey: string
  foundOn: string
  section: string
  item: string
  condition: "regular" | "mal" | "no_tiene"
  keyCollision: boolean
}

export interface ConsolidatedScheduleRow extends RowBase {
  /** Marca temporal al segundo, `YYYY-MM-DD HH:MM:SS`. */
  submittedAt: string
  performedOn: string | null
  formKind: string
  scheduleLabel: string
  equipmentText: string
  code: string
  plate: string
  worksiteText: string
  reading: number | null
  doneCount: number
  notDoneCount: number
  notApplicableCount: number
  compliance: number | null
  /** Mecánico que ejecutó la pauta (columna MECANICO). */
  mechanic: string | null
  /** Observaciones de la pauta (columna OBSERVACIONES). */
  observations: string | null
  /** Ítems no realizados, separados por «;» en el consolidado. */
  itemsNotDone: string[]
  /** Enlaces de respaldo del formulario; no se descargan. */
  filtersPhotoUrl: string | null
  stickerPhotoUrl: string | null
  isTest: boolean
  keyCollision: boolean
}

/** Una fila del bloque «Detalle por ítem» de PAUTAS_PREVENTIVAS. */
export interface ConsolidatedScheduleItemRow {
  sourceKey: string
  sheet: string
  rowNumber: number
  checkSourceKey: string
  itemName: string
  result: "realizado" | "no_realizado" | "no_aplica"
  sortOrder: number
}

export interface ConsolidatedEquipmentRow { rowNumber: number; code: string; plate: string; category: string; type: string; notEquipment: boolean }

export interface ConsolidatedQualityRow { source: string; problem: string; count: number | null }

export interface ConsolidatedData {
  maintenance: ConsolidatedMaintenanceRow[]
  inspections: ConsolidatedInspectionRow[]
  findings: ConsolidatedFindingRow[]
  scheduleChecks: ConsolidatedScheduleRow[]
  /** Detalle por ítem de las pautas; vacío si el archivo no trae ese bloque. */
  scheduleItems: ConsolidatedScheduleItemRow[]
  equipment: ConsolidatedEquipmentRow[]
  quality: ConsolidatedQualityRow[]
  /** Filas que el lector descartó con su motivo (fecha ilegible, clave repetida, hallazgo sin inspección…). */
  rejected: ConsolidatedRejected[]
  /** Hojas que no se encontraron y avisos de lectura (hoja opcional ausente, tabla de detalle ignorada…). */
  notes: string[]
}

export type ConsolidatedParse = { ok: true; data: ConsolidatedData } | { ok: false; message: string }
