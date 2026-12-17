/**
 * Lo común de las fuentes de «trabajos de mantención» (`maintenance-work.ts`): los tipos del contrato de datos y el
 * alcance de cada consulta (`workScope`) y dos helpers de texto. No lee la base: la leen los cargadores de `work-sources/`.
 */
import { or, type AnyColumn, type SQL } from "drizzle-orm"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import type { ActionTypeOrUnknown } from "@/lib/mantencion/action-type"
import type { MantWorksiteScope } from "../fleet"

export type WorkSource = "historial" | "ot" | "registro"

export interface MaintenanceWorkRow {
  /** `h:<source_key>`, `ot:<id>` o `r:<id>`: único entre las tres fuentes. */
  id: string
  source: WorkSource
  /** Folio de la OT o del registro, o ID del consolidado (`MT-00001`); vacío si no lo trae. */
  reference: string
  /** `YYYY-MM-DD`. */
  date: string
  vehicleId: string | null
  /** «KA-1 · BCDF12», o el texto original cuando el equipo no está vinculado. */
  equipmentLabel: string
  worksiteId: string | null
  worksiteName: string | null
  actionType: ActionTypeOrUnknown
  /** Horas hombre; `null` = no informadas. */
  laborHours: number | null
  /** Días en taller; `null` = no calculables. */
  workshopDays: number | null
  /** OT con ingreso a taller y sin salida: el equipo sigue ahí. */
  inWorkshop: boolean
  /** `true` taller externo; `null` = el trabajo no lo informa. */
  external: boolean | null
  /**
   * Días en taller que caen dentro del período (UI-PAN-8): del ingreso a la salida, o a hoy si sigue en taller, sin pasar
   * del último día del período. `null` = no calculable. Lo suma `summarizeMaintenanceWork`.
   */
  workshopDaysInPeriod?: number | null
  /** Código del equipo (`fuel_vehicles.code`); `null` si no está vinculado o no tiene código. Para `VehicleIdentity` (UI-TRV-2). */
  vehicleCode?: string | null
  /** Patente del equipo; `null` si no está vinculado. */
  vehiclePlate?: string | null
  /** Tipo del equipo (`fuel_equipment_types.name`); `null` si no está vinculado. */
  vehicleType?: string | null
  /**
   * Sólo OT con `detail` (el Panel no filtra por taller): el taller propio del catálogo donde se hizo el trabajo
   * (`workshop_kind = 'interno'` con `workshop_id`). `null` = la OT no pasó por un taller propio del catálogo (externa,
   * propia sin taller asignado, sin tipo); los formularios anteriores y los registros no lo traen. Filtra «Hecho por».
   */
  ownWorkshopId?: string | null
  /** Sólo con `detail` (el Historial de mantenciones y la línea de tiempo): el Panel no carga textos largos. */
  detail?: MaintenanceWorkDetail
}

/** Lo que el Historial de mantenciones muestra de un trabajo además de lo que suma el Panel. */
export interface MaintenanceWorkDetail {
  /** El trabajo en palabras de quien lo hizo; vacío si no lo informa. */
  description: string
  /** Fechas civiles del paso por taller, si existen. */
  entryDate: string | null
  exitDate: string | null
  /**
   * Lectura del equipo con su unidad: «40.312 km» / «1.234 h». En el historial, el número del formulario sale con la unidad
   * del equipo (UI-HIS-1); «0» o vacío es «—» (`null`); un texto que no es un número va tal cual.
   */
  reading: string | null
  /** Sólo historial: la lectura no trae unidad y el equipo no permite darla (no vinculado o sin medidor). */
  readingWithoutUnit?: boolean
  /** Nº de orden que escribieron en el formulario (el folio de la OT ya va en `reference`). */
  orderText: string | null
  /**
   * Nombre del taller o ejecutor, si el trabajo lo informa: el externo, o el taller propio del catálogo de una OT
   * (2026-12-17). Un ingreso propio sin taller, un formulario anterior propio y un registro propio no traen nombre.
   */
  responsible: string | null
  /** Claves de `SPECIALTIES`. */
  specialties: string[]
  /** Contrato del consolidado (sólo el historial). */
  contract: string | null
  /** Ficha de origen del trabajo. */
  href: string
  /** Sólo historial: a la fila le falta vincular el equipo o la faena (se resuelve en «Respuestas de formularios»). */
  unlinkedEquipment: boolean
  unlinkedWorksite: boolean
  qualityNotes: string | null
}

/** Un trabajo con su detalle (`loadMaintenanceHistory`, `loadEquipmentTimeline`). */
export type MaintenanceHistoryRow = MaintenanceWorkRow & { detail: MaintenanceWorkDetail }

export interface MaintenanceWorkQuery {
  from: string
  to: string
  /** Faena elegida; `undefined` = todas las visibles. */
  worksiteId?: string
  /** Equipo elegido (ya validado contra el alcance). */
  vehicleId?: string
  today?: string
}

export function equipmentText(code: string | null, plate: string | null, fallback: string): string {
  if (code && plate) return code === plate ? code : `${code} · ${plate}`
  return code ?? plate ?? (fallback.trim() || "Equipo sin identificar")
}

export interface RowFilter {
  from: string
  to: string
  scope: MantWorksiteScope
  worksiteId?: string
  vehicleIds?: readonly string[]
  /** Predicado de visibilidad de las OT; `null` = no se leen OT. */
  orderVisibility: SQL | null
  /** Predicado de visibilidad de los registros firmados; `null` = no se leen. */
  recordVisibility: SQL | null
  /**
   * `panel` aplica el corte de los formularios (historial < corte, registros >= corte y sin OT que cuente);
   * `fact` es «¿hubo trabajo en el equipo?»: sin corte y con todos los registros vigentes;
   * `timeline` es la hoja de vida de un equipo: sin corte, y los registros cuya OT cuenta no se repiten (ya los cuenta la OT).
   */
  mode: "panel" | "fact" | "timeline"
  /** Agrega `detail` a cada fila. Sin esto, las columnas de texto largo ni se leen. */
  detail?: boolean
  /**
   * «La hoja de vida sigue al equipo»: además de la faena del trabajo, entra lo hecho a un equipo que HOY está en el
   * alcance. Sin esto, las cifras cuentan sólo donde se hizo el trabajo (igual que el Panel).
   */
  followEquipment?: boolean
  today: string
}

/**
 * Alcance de una fila por la faena del trabajo; con `followEquipment`, también por la faena ACTUAL del equipo.
 * Una faena elegida explícitamente (`?faena=`) manda: no se amplía.
 */
export function workScope(filter: RowFilter, worksiteColumn: AnyColumn, follow: (worksiteIds: readonly string[]) => SQL): SQL | undefined {
  const byWork = worksiteScopeSqlFor(filter.scope, worksiteColumn, filter.worksiteId)
  if (!filter.followEquipment || filter.worksiteId || filter.scope === "all" || filter.scope.length === 0) return byWork
  return or(byWork, follow(filter.scope))
}

export const textOrNull = (value: string | null | undefined) => value?.trim() || null

export interface MaintenanceWorkResult {
  rows: MaintenanceWorkRow[]
  /** `false` = quien mira no ve órdenes de trabajo: el resultado no trae OT y el Panel lo dice. */
  includesOrders: boolean
}

export interface MaintenanceHistoryResult {
  rows: MaintenanceHistoryRow[]
  includesOrders: boolean
}

export interface EquipmentTimeline {
  /** Los más recientes primero, hasta `limit`. */
  rows: MaintenanceHistoryRow[]
  /** Trabajos del equipo en total (incluye los que no caben en `rows`). */
  total: number
  includesOrders: boolean
}
