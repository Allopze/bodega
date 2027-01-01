import { and, desc, eq, isNull } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { fleetVehicleDocuments, fuelVehicleOperationalIntervals, fuelVehicles, users } from "@/db/schema"
import { getEquipmentFuelSummary } from "@/lib/combustibles/equipment/get-equipment-file"
import type { ResolvedFuelPeriod } from "@/lib/combustibles/period/types"
import { expiryState, type ExpiryStatus } from "@/lib/expiry"
import { routeLocation } from "@/lib/fleet/route-location"
import type { MantEquipmentStatus, MantUnit } from "@/lib/mantencion/types"
import { loadMergedGpsByVehicle } from "@/lib/services/fleet-gps-latest"
import { equipmentScope, viewerFromSession } from "@/lib/services/mantencion/access"
import { loadEquipmentOpenOrders, loadEquipmentSystemWorks, type EquipmentOpenOrder, type EquipmentSystemWork } from "@/lib/services/mantencion/equipment-open-orders"
import { loadEquipmentOpenNotes, type EquipmentNote } from "@/lib/services/mantencion/equipment-parts"
import { loadFleet } from "@/lib/services/mantencion/fleet"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { todayInChile } from "@/lib/utils"
import { expiringDocuments } from "@/lib/validation/fleet-documents"

/**
 * Datos del Resumen. Cada área se consulta por separado y sólo si está autorizada.
 */

export interface FichaStateSummary {
  responsibleName: string | null
  /** `inactivo` para un vehículo dado de baja, sea cual sea su último estado operativo. */
  status: string
  since: string | null
  reason: string | null
}

/** Flota. Incluso sin historial de estado, la ficha conserva el responsable. */
export async function loadFichaState(vehicle: { id: string; worksiteId: string; operationalStatus: string; isActive: boolean }): Promise<FichaStateSummary> {
  const [interval] = await db.select({
    responsibleName: users.name,
    status: fuelVehicleOperationalIntervals.status,
    startedAt: fuelVehicleOperationalIntervals.startedAt,
    reason: fuelVehicleOperationalIntervals.reason,
  })
    .from(fuelVehicles)
    .leftJoin(users, eq(users.id, fuelVehicles.responsibleUserId))
    .leftJoin(fuelVehicleOperationalIntervals, and(
      eq(fuelVehicleOperationalIntervals.vehicleId, fuelVehicles.id),
      isNull(fuelVehicleOperationalIntervals.endedAt),
    ))
    .where(and(eq(fuelVehicles.id, vehicle.id), eq(fuelVehicles.worksiteId, vehicle.worksiteId)))
    .orderBy(desc(fuelVehicleOperationalIntervals.startedAt))
    .limit(1)
  if (!interval) throw new Error("Vehículo no encontrado")
  const status = vehicle.isActive ? vehicle.operationalStatus : "inactivo"
  // El intervalo abierto describe el estado guardado; si no coincide (dato heredado), no se inventa un «desde».
  const matches = interval.status === vehicle.operationalStatus && vehicle.isActive
  return {
    responsibleName: interval.responsibleName,
    status, since: matches ? interval.startedAt : null, reason: matches ? interval.reason : null,
  }
}

export interface FichaDocumentsSummary {
  /** Todos los vencimientos registrados, del más urgente al más lejano (lo vencido más antiguo primero). Vacío sin ninguna fecha. */
  entries: Array<{ documentType: string; status: ExpiryStatus }>
  warningDays: number
}

/** Vencimientos con la misma precedencia que la pestaña Flota, la lista y los avisos (`expiringDocuments`). */
export async function loadFichaDocuments(vehicleId: string): Promise<FichaDocumentsSummary> {
  const [vehicle, documents, { warningDays }] = await Promise.all([
    db.query.fuelVehicles.findFirst({
      where: eq(fuelVehicles.id, vehicleId),
      columns: { soapExpiresAt: true, technicalReviewExpiresAt: true, circulationPermitExpiresAt: true, insuranceExpiresAt: true },
    }),
    db.select({ documentType: fleetVehicleDocuments.documentType, expiresAt: fleetVehicleDocuments.expiresAt })
      .from(fleetVehicleDocuments)
      .where(and(eq(fleetVehicleDocuments.vehicleId, vehicleId), eq(fleetVehicleDocuments.status, "current"))),
    getFleetAdminSettings(),
  ])
  const today = todayInChile()
  return {
    entries: expiringDocuments(vehicle ?? {}, documents).map((entry) => ({ documentType: entry.documentType, status: expiryState(entry.expiresAt, today, warningDays) })),
    warningDays,
  }
}

export interface FichaMaintenanceSummary {
  /** Sin perfil: el vehículo no está en el plan de mantención. */
  inPlan: boolean
  status: Pick<MantEquipmentStatus, "state" | "remaining" | "nextIntervalValue"> | null
  unit: MantUnit | null
  workshop: { daysStopped: number | null } | null
  /** Cuánto lleva entre la preventiva que ya cubrió y la que toca; `null` si falta la lectura o la próxima. */
  progress: { from: number; current: number; currentDate: string; next: number } | null
}

const OUT_OF_PLAN: FichaMaintenanceSummary = { inPlan: false, status: null, unit: null, workshop: null, progress: null }

export async function loadFichaMaintenance(session: Session, vehicleId: string, hasProfile: boolean): Promise<FichaMaintenanceSummary> {
  if (!hasProfile) return OUT_OF_PLAN
  const [row] = await loadFleet({ scope: equipmentScope(viewerFromSession(session)), includeRetired: true, vehicleIds: [vehicleId], readingsPerEquipment: 1 })
  if (!row) return OUT_OF_PLAN
  const { currentReading, nextReading, nextIntervalValue, milestone } = row.status
  // Parte en la última cubierta. Sin ella (equipo recién incorporado), un servicio antes de la que toca, pero nunca después de su lectura.
  const covered = milestone != null && nextReading !== null && milestone < nextReading ? milestone : Math.max(0, (nextReading ?? 0) - (nextIntervalValue ?? 0))
  const from = currentReading ? Math.min(covered, currentReading.value) : covered
  return {
    inPlan: true,
    status: { state: row.status.state, remaining: row.status.remaining, nextIntervalValue: row.status.nextIntervalValue },
    unit: row.unit,
    workshop: row.workshop ? { daysStopped: row.workshop.daysStopped ?? null } : null,
    progress: currentReading && nextReading !== null && from < nextReading
      ? { from, current: currentReading.value, currentDate: currentReading.date, next: nextReading }
      : null,
  }
}

export interface FichaWorkSummary {
  orders: EquipmentOpenOrder[]
  /** Trabajos cerrados que dicen en qué parte fueron. */
  works: EquipmentSystemWork[]
  /** Notas de pedido abiertas; `null` sin permiso para verlas. */
  notes: EquipmentNote[] | null
}

/** Órdenes abiertas, últimos trabajos y repuestos en camino. `null` sin permiso de OT: la ficha no habla de órdenes. */
export async function loadFichaWork(session: Session, vehicleId: string, unit: MantUnit): Promise<FichaWorkSummary | null> {
  const viewer = viewerFromSession(session)
  const [orders, works, notes] = await Promise.all([
    loadEquipmentOpenOrders(vehicleId, viewer),
    loadEquipmentSystemWorks(vehicleId, viewer, unit),
    loadEquipmentOpenNotes(vehicleId, viewer),
  ])
  return orders && { orders, works, notes: notes?.rows ?? null }
}

export interface FichaPositionSummary {
  /** «A 3 km al sur de Lota»; `null` sin una localidad cerca. */
  place: string | null
  reportedAt: string
  /** El equipo no informa hace más de 15 minutos. */
  stale: boolean
  /** `null` si el GPS no lo dice. */
  ignition: boolean | null
  speedKph: number
  latitude: number
  longitude: number
}

/** Última posición conocida, con el mismo alcance que Monitoreo GPS. `null` si el equipo no tiene GPS vinculado. */
export async function loadFichaPosition(session: Session, vehicleId: string): Promise<FichaPositionSummary | null> {
  const [position] = await loadMergedGpsByVehicle(session, { vehicleIds: [vehicleId] })
  if (!position) return null
  return {
    place: routeLocation(position),
    reportedAt: position.gpsReportedAt ?? position.observedAt,
    stale: position.gpsIsStale,
    ignition: position.ignitionKnown ? position.ignition : null,
    speedKph: position.speedKph,
    latitude: position.latitude,
    longitude: position.longitude,
  }
}

export type FichaFuelSummary = NonNullable<Awaited<ReturnType<typeof getEquipmentFuelSummary>>>

export async function loadFichaFuel(session: Session, vehicleId: string, period: ResolvedFuelPeriod): Promise<FichaFuelSummary | null> {
  return getEquipmentFuelSummary(session, vehicleId, period)
}
