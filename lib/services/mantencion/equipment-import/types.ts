/** Tipos de la vista previa y de la confirmación de la importación. */

import type { MantUnit } from "@/lib/mantencion/types"
import type { MantWorksiteScope } from "../fleet"
import { type EquipmentCatalogs, type EquipmentCurrent, type ResolvedEquipment, type VehicleIdentity } from "../equipment-resolve"

/** `skipped` = «No aplica»: la fila es válida pero no corresponde a Mantención (tipo sin medidor). No bloquea. */
export type ImportRowKind = "create" | "incorporate" | "update" | "unchanged" | "skipped" | "error"

export interface ImportRowResult {
  row: number
  code: string
  kind: ImportRowKind
  /** Resumen del equipo («Camión · Scania · Arauco») para reconocer la fila. */
  label: string
  /** Motivos de error, o los cambios sobre un equipo existente. */
  messages: string[]
  /** Avisos que no impiden importar la fila (p. ej. una lectura inicial que se conserva). */
  notices?: string[]
  /** Unidad con que quedará el equipo (km u horas) cuando la fila es válida; vacío en las filas que no se importan. */
  unit?: MantUnit | null
}

export interface ImportSummary {
  /** Filas con error al confirmar (la confirmación revalida: pueden diferir de la vista previa). */
  errorRows?: ImportRowResult[]
  total: number
  created: number
  incorporated: number
  updated: number
  unchanged: number
  skipped: number
  errors: number
  newWorksites: string[]
  /** Marcas que no están en la lista: en la vista previa, las que se crearían; al confirmar, las creadas. */
  newBrands: string[]
  /** Marca nueva → la existente que se le parece («Mercedes Benz» → «Mercedes»): probable error de escritura. */
  newBrandHints?: Record<string, string>
}

export interface ImportPreview { rows: ImportRowResult[]; summary: ImportSummary }

export type PlanItem =
  | { kind: "error"; result: ImportRowResult }
  | { kind: "skipped"; result: ImportRowResult }
  | { kind: "unchanged"; result: ImportRowResult }
  | { kind: "create" | "incorporate"; result: ImportRowResult; resolved: ResolvedEquipment; incorporate: VehicleIdentity | null }
  | { kind: "update"; result: ImportRowResult; resolved: ResolvedEquipment; current: EquipmentCurrent }

/**
 * Qué hacer con una faena o una marca que no existe:
 * - `preview`: se anuncia (vista previa) y la fila cuenta como válida;
 * - `create`: se crea (confirmación con la casilla marcada, sólo alcance total);
 * - `forbid`: la fila queda con error (sin la casilla, o sin alcance total).
 * Antes la importación creaba faenas en silencio: con la planilla real habría
 * creado «Sin ubicación», «Servimar» o «Calymag» (2026-11-11).
 */
export type NewEntryMode = "preview" | "create" | "forbid"

export interface PlanContext {
  catalogs: EquipmentCatalogs
  currents: Map<string, EquipmentCurrent>
  createWorksite?: (name: string) => Promise<{ id: string; name: string }>
  createBrand?: (name: string) => Promise<{ id: string; name: string }>
  newWorksites: NewEntryMode
  newBrands: NewEntryMode
  /** Faenas que puede administrar quien importa: una fila sobre otra se rechaza en vez de escribirse. */
  scope: MantWorksiteScope
}
