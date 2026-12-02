/**
 * Escritura de equipos (§10): alta (o incorporación de un vehículo que ya
 * estaba en la flota), edición, baja y reactivación, con historial y auditoría
 * en la MISMA transacción. Es la ÚNICA puerta de escritura; la validación vive
 * en `equipment-resolve.ts`. El permiso `mant:equipment:manage` lo exige la
 * acción que llama, y el alcance de faenas llega en `MantActor.scope`: un
 * encargado no global no puede tocar equipos de otra faena por id.
 *
 * Desde la crítica del 2026-11-15 (paso 4b) la identidad de un equipo que ya existe —código,
 * patente, tipo, marca, modelo, año y faena— se edita en un solo lugar, el padrón de Vehículos,
 * que pasa por `resolveFleetIdentity` y `applyFleetIdentity` con estas mismas reglas. Mantención
 * edita lo suyo: pauta, lectura inicial y baja (`updateEquipmentPlan`).
 */

import { and, desc, inArray } from "drizzle-orm"
import { db } from "@/db"
import { mantWorkOrders } from "@/db/schema"
import { OT_OPEN_STATUSES, OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"
import type { MantViewer } from "./access"
import { workOrderVisibility, workOrderVisibilitySql } from "./work-orders/access"

export { NEW_WORKSITE, countEquipmentRecords, hasMaintenanceProfile } from "./equipment-resolve"
export type { EquipmentCurrent, EquipmentInput, EquipmentPlanInput, EquipmentResult, FieldErrors, ResolvedEquipment } from "./equipment-resolve"

export type { EquipmentActor } from "./equipment/shared"
export { INCORPORATION_TRANSFER_REASON, INCORPORATION_TRANSFERS_DISABLED, INCORPORATION_ARRIVED_TODAY, applyCreate, createEquipment } from "./equipment/create"
export { fleetCalceConflicts, FLEET_CALCE_OUTSIDE, lookupFleetCalce } from "./equipment/fleet-calce"
export type { FleetCalceFacts, FleetCalceMatch, FleetCalceLookup } from "./equipment/fleet-calce"
export { scheduleChangeSummary, applyUpdate, updateEquipmentPlan, updateEquipmentPlanTx } from "./equipment/update"
export { setEquipmentFeaturesTx } from "./equipment/features"
export type { SetEquipmentFeaturesInput } from "./equipment/features"
export { recordFleetActivation, retireEquipment, reactivateEquipment } from "./equipment/status"
export type { EquipmentStatusInput } from "./equipment/status"
export { resolveFleetIdentity, applyFleetIdentity } from "./equipment/fleet-identity"
export type { FleetIdentityInput, FleetIdentityResolution } from "./equipment/fleet-identity"

// ─── Lectura: la OT abierta de cada equipo (lista de Equipos) ────────────────────────────────────────────────────
// No es escritura, pero es del equipo y la usa sólo su lista: «Crear OT» en la fila de un equipo vencido o próximo
// se cambia por «Ver OT-XXX» si ya tiene una abierta, para no duplicarla (crítica de UI 2026-12-01, P1).


export interface EquipmentOpenWorkOrder {
  id: string
  folio: string
  /** Cuántas OT abiertas tiene el equipo (la fila enlaza a la más reciente). */
  count: number
}

/**
 * La OT abierta más reciente de cada equipo pedido, con el mismo alcance que la lista de OT
 * (`workOrderVisibilitySql`): un enlace a una OT que el usuario no puede abrir no se ofrece. Sin ningún
 * permiso de OT devuelve un objeto vacío sin consultar. Una sola consulta para toda la página.
 */
export async function loadOpenWorkOrdersByVehicle(viewer: MantViewer, vehicleIds: readonly string[]): Promise<Record<string, EquipmentOpenWorkOrder>> {
  const otPermissions = Object.values(OT_PERMISSIONS) as string[]
  if (vehicleIds.length === 0 || !viewer.permissions.some((permission) => otPermissions.includes(permission))) return {}
  const rows = await db
    .select({ id: mantWorkOrders.id, folio: mantWorkOrders.folio, vehicleId: mantWorkOrders.vehicleId })
    .from(mantWorkOrders)
    .where(and(
      inArray(mantWorkOrders.vehicleId, [...vehicleIds]),
      inArray(mantWorkOrders.status, [...OT_OPEN_STATUSES]),
      workOrderVisibilitySql(workOrderVisibility(viewer)),
    ))
    .orderBy(desc(mantWorkOrders.createdAt), desc(mantWorkOrders.id))
  const byVehicle: Record<string, EquipmentOpenWorkOrder> = {}
  for (const row of rows) {
    const current = byVehicle[row.vehicleId]
    if (current) current.count += 1
    else byVehicle[row.vehicleId] = { id: row.id, folio: row.folio, count: 1 }
  }
  return byVehicle
}
