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

export { NEW_WORKSITE, countEquipmentRecords, hasMaintenanceProfile } from "./equipment-resolve"
export type { EquipmentCurrent, EquipmentInput, EquipmentPlanInput, EquipmentResult, FieldErrors, ResolvedEquipment } from "./equipment-resolve"

export type { EquipmentActor } from "./equipment/shared"
export { INCORPORATION_TRANSFER_REASON, INCORPORATION_TRANSFERS_DISABLED, INCORPORATION_ARRIVED_TODAY, applyCreate, createEquipment } from "./equipment/create"
export { fleetCalceConflicts, FLEET_CALCE_OUTSIDE, lookupFleetCalce } from "./equipment/fleet-calce"
export type { FleetCalceFacts, FleetCalceMatch, FleetCalceLookup } from "./equipment/fleet-calce"
export { scheduleChangeSummary, applyUpdate, updateEquipmentPlan, updateEquipmentPlanTx } from "./equipment/update"
export { recordFleetActivation, retireEquipment, reactivateEquipment } from "./equipment/status"
export type { EquipmentStatusInput } from "./equipment/status"
export { resolveFleetIdentity, applyFleetIdentity } from "./equipment/fleet-identity"
export type { FleetIdentityInput, FleetIdentityResolution } from "./equipment/fleet-identity"
