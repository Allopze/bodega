import type { MantGpsReadingSource } from "@/lib/mantencion/gps-estimate"
import { nameKey } from "@/lib/mantencion/normalize"
import { stateRank } from "@/lib/mantencion/status"
import { MANT_EQUIPMENT_STATES, type MantEquipmentState, type MantUnit } from "@/lib/mantencion/types"
import type { FleetRow } from "./fleet"

/**
 * Lista de equipos (§10): filtros de la URL, orden por defecto y la fila liviana
 * que viaja al cliente. Módulo PURO (sólo tipos de `fleet.ts`): lo importan la
 * página de servidor, la tabla del cliente y la exportación a Excel, así los tres
 * hablan de «los equipos que se ven» con la misma definición.
 */

/** Valor del filtro de pauta que significa «equipos sin pauta». */
export const NO_SCHEDULE = "sin"

export interface EquipmentListFilters {
  /** Id de la faena. */
  worksiteId?: string
  /** Id del tipo de equipo. */
  typeId?: string
  /** Id de la pauta, o `NO_SCHEDULE`. */
  scheduleId?: string
  state?: MantEquipmentState
  /**
   * Sólo los equipos detenidos en taller (`?taller=1`): los que tienen una OT en ejecución o una
   * correctiva abierta. Es una dimensión distinta del estado de la pauta, y es la misma cuenta del
   * tile «Equipos en taller» del panel (`FleetRow.workshop`), así que el tile lleva a sus equipos.
   */
  inWorkshop?: boolean
  /**
   * Estimación GPS de la próxima mantención (`?estimacionGps=vencida|proxima`).
   * Es distinta del estado oficial: no lee `mant_records`, sólo la última
   * lectura GPS cuando es más nueva.
   */
  gpsEstimate?: Extract<MantEquipmentState, "vencida" | "proxima">
  /**
   * Sólo los vencidos o con la próxima preventiva estimada para dentro de N días (`?vence=7`), en km y en horas a la
   * vez. Es el destino de la cifra «Vencen en 7 días» del Panel: el conjunto lo calcula `loadDueVehicleIds` (la
   * misma `dueWithin` de la cifra) y llega a `filterFleet` como `dueVehicleIds`.
   */
  dueWithinDays?: number
  /**
   * Sólo los equipos Cat que piden atención (`?telemetria=alerta`): con una falla Alta o repetida en 7 días, o sin reportar.
   * Es el destino de la celda «Equipos Cat» del Panel: el conjunto lo calcula `loadTelematicsAlertVehicleIds` (la misma
   * regla que las dos cifras de la celda) y llega a `filterFleet` como `telematicsAlertVehicleIds`.
   */
  telematicsAlert?: boolean
  /** «Mostrar dados de baja»: los incluye junto a los activos. */
  includeRetired: boolean
  /**
   * Sólo los equipos que requieren atención (`?atencion=1`): vencidos o próximos, la misma condición que ofrece la OT
   * en la fila (`offersWorkOrderAction`). Es el primer control de la barra de Equipos (TB5).
   */
  attention?: boolean
  /** Búsqueda de texto de la lista (`?q=`): código, patente, tipo, marca, modelo, faena y pauta. Se aplica en el servidor. */
  q?: string
}

export type RawSearchParams = Record<string, string | string[] | undefined>

function first(raw: RawSearchParams, key: string): string | undefined {
  const value = raw[key]
  const text = Array.isArray(value) ? value[0] : value
  return text?.trim() ? text.trim() : undefined
}

/** Lee los parámetros de la URL; un valor que no es de la lista se ignora en vez de romper la página. */
export function parseEquipmentListFilters(raw: RawSearchParams): EquipmentListFilters {
  const state = first(raw, "estado")
  const knownState = (MANT_EQUIPMENT_STATES as readonly string[]).includes(state ?? "") ? (state as MantEquipmentState) : undefined
  const gpsEstimate = first(raw, "estimacionGps")
  return {
    worksiteId: first(raw, "faena"),
    typeId: first(raw, "tipo"),
    scheduleId: first(raw, "pauta"),
    state: knownState,
    inWorkshop: first(raw, "taller") === "1" ? true : undefined,
    gpsEstimate: gpsEstimate === "vencida" || gpsEstimate === "proxima" ? gpsEstimate : undefined,
    dueWithinDays: parseDueWithinDays(first(raw, "vence")),
    telematicsAlert: first(raw, "telemetria") === "alerta" ? true : undefined,
    // Pedir «Dado de baja» sin marcar la casilla igual tiene que mostrar las bajas.
    includeRetired: first(raw, "bajas") === "1" || knownState === "baja",
    attention: first(raw, "atencion") === "1" ? true : undefined,
    q: first(raw, "q"),
  }
}

/** Días de la cifra «Vencen en 7 días» del Panel, que enlaza aquí con `?vence=7`. */
export const DUE_SOON_DAYS = 7

/** Tope de días del filtro `?vence=`: más allá la estimación por uso diario deja de ser útil. */
const MAX_DUE_WITHIN_DAYS = 90

/** `?vence=7` → 7. Un valor que no es un entero entre 0 y 90 se ignora (como los demás filtros). */
function parseDueWithinDays(text: string | undefined): number | undefined {
  if (!text || !/^\d{1,3}$/.test(text)) return undefined
  const days = Number(text)
  return days <= MAX_DUE_WITHIN_DAYS ? days : undefined
}

/** El texto del filtro `?vence=` en su chip y en el Excel: «Vencidos o en 7 días». */
export function dueWithinLabel(days: number): string {
  if (days === 0) return "Vencidos o hoy"
  return days === 1 ? "Vencidos o en 1 día" : `Vencidos o en ${days} días`
}

export function hasEquipmentListFilters(filters: EquipmentListFilters): boolean {
  return !!(filters.worksiteId || filters.typeId || filters.scheduleId || filters.state || filters.inWorkshop || filters.gpsEstimate || filters.includeRetired || filters.dueWithinDays !== undefined || filters.telematicsAlert || filters.attention || filters.q)
}

/**
 * `dueVehicleIds` y `telematicsAlertVehicleIds`: los conjuntos de `?vence=` y `?telemetria=alerta` ya calculados en el
 * servidor (`loadDueVehicleIds`, `loadTelematicsAlertVehicleIds`). Si el filtro está puesto y su conjunto no llega, la
 * lista queda vacía: nunca se muestra la flota entera bajo un chip que dice otra cosa.
 */
export function filterFleet(
  rows: readonly FleetRow[],
  filters: EquipmentListFilters,
  context: { dueVehicleIds?: ReadonlySet<string>; telematicsAlertVehicleIds?: ReadonlySet<string> } = {},
): FleetRow[] {
  return rows.filter((row) => {
    if (filters.dueWithinDays !== undefined && !context.dueVehicleIds?.has(row.vehicleId)) return false
    if (filters.telematicsAlert && !context.telematicsAlertVehicleIds?.has(row.vehicleId)) return false
    if (row.retired && !filters.includeRetired) return false
    if (filters.worksiteId && row.worksiteId !== filters.worksiteId) return false
    if (filters.typeId && row.typeId !== filters.typeId) return false
    if (filters.scheduleId === NO_SCHEDULE ? row.scheduleId !== null : filters.scheduleId && row.scheduleId !== filters.scheduleId) return false
    if (filters.state && row.status.state !== filters.state) return false
    if (filters.gpsEstimate && row.gpsStatus?.state !== filters.gpsEstimate) return false
    if (filters.inWorkshop && row.workshop === null) return false
    if (filters.attention && !WORK_ORDER_ACTION_STATES.has(row.status.state)) return false
    return true
  })
}

/** Fracción del intervalo base que falta: ordena dentro de un mismo estado a los más urgentes primero. */
function urgency(row: FleetRow): number {
  const base = row.intervals[0]
  return row.status.remaining == null || !base ? Number.POSITIVE_INFINITY : row.status.remaining / base
}

const byCode = (a: FleetRow, b: FleetRow) => a.code.localeCompare(b.code, "es", { numeric: true })

/** Orden por defecto (§10): vencida → próxima → al día → sin lecturas → sin pauta → baja; luego el más urgente. */
export function sortFleetByState(rows: readonly FleetRow[]): FleetRow[] {
  return [...rows].sort((a, b) => stateRank(a.status.state) - stateRank(b.status.state) || urgency(a) - urgency(b) || byCode(a, b))
}

/** La fila que viaja al cliente: sólo lo que la tabla muestra, ordena o busca. */
export interface EquipmentListRow extends Record<string, unknown> {
  id: string
  code: string
  plate: string
  /** La patente se muestra aparte sólo si es distinta del código (regla 16). */
  showPlate: boolean
  noPlate: boolean
  typeName: string
  brandName: string
  model: string
  year: number | null
  worksiteName: string
  scheduleName: string
  hasSchedule: boolean
  unit: MantUnit
  state: MantEquipmentState
  /** Posición en el orden por defecto de estados; la columna «Estado» ordena por esto. */
  stateOrder: number
  reading: number | null
  readingDate: string | null
  nextReading: number | null
  remaining: number | null
  /** Lo que falta como fracción del intervalo base: ordena «Próxima mantención» sin mezclar km con h. */
  urgency: number | null
  nextIntervalValue: number | null
  inWorkshop: boolean
  /** Días corridos detenido (`null` si la correctiva no trae fecha de ingreso). Sólo con `inWorkshop`. */
  workshopDays: number | null
  /** En taller y sin novedades hace más de 2 días (C4: se muestra como «Sin actualizar»). */
  workshopStale: boolean
  /** Estimación GPS, separada del estado oficial; `null` si no hay lectura más nueva. */
  gpsState: MantEquipmentState | null
  /** Fuente de la estimación (`gps` o `visionlink`); ausente = GPS. */
  gpsSource?: MantGpsReadingSource | null
  gpsReading: number | null
  gpsReadingDate: string | null
  gpsNextReading: number | null
  gpsRemaining: number | null
}

export function toEquipmentListRow(row: FleetRow): EquipmentListRow {
  const { status } = row
  return {
    id: row.vehicleId,
    code: row.code,
    plate: row.plate,
    showPlate: !row.noPlate && row.plate !== row.code,
    noPlate: row.noPlate,
    typeName: row.typeName,
    brandName: row.brandName,
    model: row.model ?? "",
    year: row.year,
    worksiteName: row.worksiteName,
    scheduleName: row.scheduleName ?? "",
    hasSchedule: row.scheduleId !== null,
    unit: row.unit,
    state: status.state,
    stateOrder: stateRank(status.state),
    reading: status.currentReading?.value ?? null,
    readingDate: status.currentReading?.date ?? null,
    nextReading: status.nextReading,
    remaining: status.remaining,
    urgency: Number.isFinite(urgency(row)) ? urgency(row) : null,
    nextIntervalValue: status.nextIntervalValue,
    inWorkshop: row.workshop !== null,
    workshopDays: row.workshop?.daysStopped ?? null,
    workshopStale: row.workshop?.stale ?? false,
    gpsState: row.gpsStatus?.state ?? null,
    gpsSource: row.gpsReadingSource,
    gpsReading: row.gpsStatus?.currentReading?.value ?? null,
    gpsReadingDate: row.gpsStatus?.currentReading?.date ?? null,
    gpsNextReading: row.gpsStatus?.nextReading ?? null,
    gpsRemaining: row.gpsStatus?.remaining ?? null,
  }
}

/**
 * Estados de pauta en que la fila de Equipos ofrece la OT («Crear OT» o «Ver OT-XXX»): los que deciden quién
 * entra a taller. Al día, sin lecturas, sin pauta o de baja no llevan acción (crítica de UI 2026-12-01, P1).
 */
const WORK_ORDER_ACTION_STATES: ReadonlySet<MantEquipmentState> = new Set(["vencida", "proxima"])

export function offersWorkOrderAction(row: Pick<EquipmentListRow, "state">): boolean {
  return WORK_ORDER_ACTION_STATES.has(row.state)
}

/** Búsqueda de la lista sobre la fila: código, patente, tipo, marca, modelo, faena y pauta, sin tildes ni mayúsculas. */
export function matchesEquipmentSearch(row: EquipmentListRow, query: string): boolean {
  const needle = nameKey(query)
  if (!needle) return true
  const haystack = nameKey([row.code, row.plate, row.typeName, row.brandName, row.model, row.worksiteName, row.scheduleName].join(" "))
  return needle.split(" ").every((part) => haystack.includes(part))
}
