/**
 * Validación y resolución de un equipo (§10, reglas 16 y 17). Es lo mismo para
 * el formulario de la ficha y para cada fila de la importación: una sola
 * definición de «equipo válido». `equipment.ts` escribe lo que esto resuelve.
 */

export { NEW_WORKSITE, equipmentFailure } from "./equipment-resolve/types"
export type { EquipmentInput, FieldErrors, EquipmentResult, VehicleIdentity, ResolvedEquipment, EquipmentCurrent, EquipmentCatalogs } from "./equipment-resolve/types"
export { loadScheduleCatalog, loadEquipmentCatalogs, plateKey, identityLabel, findIdentityByCode, countEquipmentRecords, hasMaintenanceProfile } from "./equipment-resolve/loaders"
export { loadEquipmentCurrents, loadEquipmentCurrent } from "./equipment-resolve/current"
export { isRealDate, isEvidenceReference, EVIDENCE_REFERENCE_MESSAGE, resolvePriorPreventive } from "./equipment-resolve/prior-preventive"
export type { PriorPreventiveInput, ResolvedPriorPreventive } from "./equipment-resolve/prior-preventive"
export { resolveEquipmentPlan } from "./equipment-resolve/plan"
export type { EquipmentPlanInput, ResolvedEquipmentPlan } from "./equipment-resolve/plan"
export { resolveEquipment } from "./equipment-resolve/resolve"
export type { ResolveOptions } from "./equipment-resolve/resolve"
