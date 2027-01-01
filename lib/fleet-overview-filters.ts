import type { FUEL_VEHICLE_STATUSES } from "@/lib/combustibles/validation"

/**
 * Valor de `estado` (URL) y de `operationalStatus` (filtro) que agrupa los
 * vehículos que hoy no están produciendo: en mantención o en reparación.
 * El Panel operacional enlaza aquí (`/flota?estado=detenidos`) para que la
 * cifra «detenidos» y la lista que abre digan lo mismo.
 */
export const FLEET_STOPPED_FILTER = "detenidos"
export const FLEET_STOPPED_FILTER_LABEL = "Detenidos (en mantención o en reparación)"
/**
 * Detenido = no disponible por una OT abierta (preventiva o correctiva). Un equipo dado de baja no está
 * detenido: está fuera de la flota (2026-12-02).
 */
export const FLEET_STOPPED_STATUSES = ["mantencion", "reparacion"] as const satisfies readonly (typeof FUEL_VEHICLE_STATUSES)[number][]

export interface FleetOverviewFilters {
  /** Un estado operativo concreto, o `FLEET_STOPPED_FILTER`. Un valor desconocido no coincide con nada. */
  operationalStatus?: string
  responsibleName?: string
  expiry?: "vencidos" | "proximos" | "al-dia"
  /** `estado`: equipos cuya ficha y último intervalo operacional no coinciden. */
  revision?: "estado"
  /** `confirmar`: sólo los equipos con la marca «Ubicación por confirmar». */
  ubicacion?: "confirmar"
  /** Id de la faena del equipo: sólo los equipos de esa faena (la faena actual, no la de imputación de sus OT). */
  worksiteId?: string
  q?: string
}

/** Columnas por las que se ordena la lista completa (`?orden=` y `?dir=`), no sólo la página. */
const FLEET_SORT_KEYS = ["plate", "worksiteName", "operationalStatus", "ownerName", "responsibleName", "nextExpiryDate", "totalFuelAmount", "openWorkOrders"] as const
export type FleetSortKey = (typeof FLEET_SORT_KEYS)[number]
export interface FleetSort { key: FleetSortKey; dir: "asc" | "desc" }

/** El orden pedido en la dirección; una columna desconocida se ignora. */
export function parseFleetSort(orden: unknown, dir: unknown): FleetSort | undefined {
  const key = FLEET_SORT_KEYS.find((item) => item === orden)
  return key ? { key, dir: dir === "desc" ? "desc" : "asc" } : undefined
}

export function filterFleetOverviewRows<T extends {
  plate: string
  /** Opcional: quien conoce al equipo por su código interno (KA-63) lo busca así. */
  code?: string | null
  brand: string | null
  model: string | null
  type: string
  worksiteName: string
  /** Faena actual del equipo; se filtra por ella. */
  worksiteId?: string | null
  operationalStatus: string
  responsibleName: string | null
  /** Empresa propietaria; se busca por ella. */
  ownerName?: string | null
  /** Marca «ubicación por confirmar» (Trinorma). */
  locationPendingConfirmation?: boolean
  nextExpiryDate: string | null
  /** Presente en la lista de Flota; ausente en los conteos que no distinguen bajas. */
  isActive?: boolean
  /** La ficha y el último intervalo operacional abierto no coinciden. */
  stateMismatch?: boolean
}>(
  rows: T[],
  filters: FleetOverviewFilters,
  dates: { today: string; warningWindowEnd: string },
): T[] {
  const query = filters.q?.trim().toLocaleLowerCase("es-CL")
  // El alias se expande a sus estados; cualquier otro valor se compara literal
  // contra el estado del vehículo (uno desconocido deja la lista vacía, nunca
  // rompe la consulta: el filtro corre en memoria, sin SQL).
  const acceptedStatuses: readonly string[] | null = !filters.operationalStatus
    ? null
    : filters.operationalStatus === FLEET_STOPPED_FILTER
      ? FLEET_STOPPED_STATUSES
      : [filters.operationalStatus]
  return rows.filter((row) => {
    if (acceptedStatuses && !acceptedStatuses.includes(row.operationalStatus)) return false
    if (filters.worksiteId && row.worksiteId !== filters.worksiteId) return false
    if (filters.responsibleName && row.responsibleName !== filters.responsibleName) return false
    // Los filtros de vencimiento son operativos: un equipo dado de baja no
    // bloquea la operación aunque conserve documentos vencidos (FLO-001).
    if (filters.expiry && row.isActive === false) return false
    if (filters.ubicacion === "confirmar" && row.locationPendingConfirmation !== true) return false
    if (filters.revision === "estado" && row.stateMismatch !== true) return false
    if (filters.expiry === "vencidos" && !(row.nextExpiryDate && row.nextExpiryDate < dates.today)) return false
    if (filters.expiry === "proximos" && !(row.nextExpiryDate && row.nextExpiryDate >= dates.today && row.nextExpiryDate <= dates.warningWindowEnd)) return false
    // «Al día» exige una fecha: un equipo sin ninguna fecha registrada no está
    // al día, está sin documentar (la tabla lo rotula así). Antes pasaba el
    // filtro y el deep link del panel lo contaba como vigente.
    if (filters.expiry === "al-dia" && (!row.nextExpiryDate || row.nextExpiryDate <= dates.warningWindowEnd)) return false
    if (query) {
      const haystack = [row.plate, row.code, row.brand, row.model, row.type, row.worksiteName, row.responsibleName, row.ownerName]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("es-CL")
      if (!haystack.includes(query)) return false
    }
    return true
  })
}
