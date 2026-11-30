/** Tipos del informe de importación y de sus conteos. */

import { type DB, type Tx } from "@/db"
import { type ConsolidatedRejected } from "../consolidated-workbook"

export type Client = DB | Tx

/** Conteo del bloque «Detalle por ítem», separado de las hojas porque no es una hoja del consolidado. */
export interface ScheduleItemCounts {
  read: number
  /** Ítems insertados en pautas que no tenían detalle. */
  created: number
  /** Pautas con detalle previo que se reemplazó (incluye ítems quitados). */
  replaced: number
  /** Pautas cuyo detalle coincide con el archivo. */
  unchanged: number
  /** Ítems que existían y ya no vienen en el archivo. */
  removed: number
  /** Ítems de pautas que no se importaron (por ejemplo, pauta de prueba excluida). */
  skipped: number
}

export interface SheetCounts {
  /** Filas leídas de la hoja, incluidas las que se rechazaron. */
  total: number
  created: number
  /** Ya existían y se les completó una columna nueva o un vínculo vacío. */
  completed: number
  unchanged: number
  /** Filas con al menos un dato distinto de lo ya cargado. Sólo se informan: no se cambian. */
  withDifference: number
  rejected: number
  /** Filas marcadas como prueba en el archivo. */
  test: number
  /** De ellas, las que no se importaron porque el parámetro de exclusión está activo. */
  testExcluded: number
  linked: number
  unmatched: number
  conflicts: number
  withoutWorksite: number
}

export interface NotImportedRow extends ConsolidatedRejected { kind: "rejected" | "test" }

export interface ReportRow { sheet: string; rowNumber: number; recordId: string | null; detail: string }

export interface CountedText { sheet: string; text: string; count: number }

export interface ConsolidatedReport {
  fileName: string
  /** `false` = simulación (la transacción se deshizo). */
  applied: boolean
  excludeTestRows: boolean
  sheets: Record<"maintenance" | "inspections" | "findings" | "scheduleChecks", SheetCounts>
  /** Detalle por ítem de PAUTAS_PREVENTIVAS (no es una hoja propia). */
  scheduleItems: ScheduleItemCounts
  notImported: NotImportedRow[]
  differences: ReportRow[]
  conflicts: ReportRow[]
  /** Filas guardadas como conflicto de equipo que el consolidado resuelve a un solo equipo (se completó el vínculo vacío). */
  resolvedConflicts: ReportRow[]
  warnings: ReportRow[]
  withoutWorksite: CountedText[]
  unmatchedEquipment: CountedText[]
  /** Equipos del consolidado (hoja EQUIPOS) que no están en la flota. */
  fleetMissing: Array<{ code: string; plate: string; type: string }>
  plateDifferences: Array<{ code: string; filePlate: string; fleetPlate: string | null; detail: string }>
  quality: Array<{ source: string; problem: string; count: number | null }>
  notes: string[]
}

export interface ConsolidatedImportOptions {
  /** Sin `apply` la transacción se deshace y el informe dice lo que se habría hecho. */
  apply: boolean
  /** Fuerza el parámetro `mantencionExcludeTestRows`; por defecto se lee de la configuración. */
  excludeTestRows?: boolean
}
