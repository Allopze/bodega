/** Baja, reactivación y estado del equipo, también cuando lo cambia el padrón de Vehículos. */

import { eq } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { fuelVehicles, mantEquipmentProfiles } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"
import { EQUIPMENT_OUT_OF_SCOPE, actorEquipmentScope, isWorksiteInScope } from "../access"
import { writeEquipmentHistory, type MantActor } from "../equipment-history"
import { equipmentFailure, loadEquipmentCurrent, type EquipmentResult } from "../equipment-resolve"
import { currentWorksiteId } from "./shared"

export interface EquipmentStatusInput {
  active: boolean
  /** Motivo de la baja; obligatorio al desactivar. */
  retiredReason: string
}

export async function applyRetire(tx: Tx, actor: MantActor, vehicleId: string, code: string, reason: string) {
  const now = new Date().toISOString()
  await tx.update(fuelVehicles).set({ isActive: false, updatedAt: now }).where(eq(fuelVehicles.id, vehicleId))
  await tx.update(mantEquipmentProfiles).set({ retiredReason: reason, updatedAt: now, updatedBy: actor.userId })
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
  await writeEquipmentHistory(tx, { vehicleId, action: "retire", summary: `Dado de baja: ${reason}`, changes: { Estado: { from: "Activo", to: "Dado de baja" } }, userId: actor.userId })
  await recordAudit({
    userId: actor.userId, userEmail: actor.email ?? undefined, action: "status_change",
    entityType: "mant_equipment", entityId: vehicleId, entityCode: code,
    oldState: { active: true }, newState: { active: false }, reason,
  }, tx)
}

export async function applyReactivate(tx: Tx, actor: MantActor, vehicleId: string, code: string) {
  const now = new Date().toISOString()
  await tx.update(fuelVehicles).set({ isActive: true, updatedAt: now }).where(eq(fuelVehicles.id, vehicleId))
  await tx.update(mantEquipmentProfiles).set({ retiredReason: null, updatedAt: now, updatedBy: actor.userId })
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
  await writeEquipmentHistory(tx, { vehicleId, action: "reactivate", summary: "Reactivado", changes: { Estado: { from: "Dado de baja", to: "Activo" } }, userId: actor.userId })
  await recordAudit({
    userId: actor.userId, userEmail: actor.email ?? undefined, action: "status_change",
    entityType: "mant_equipment", entityId: vehicleId, entityCode: code,
    oldState: { active: false }, newState: { active: true },
  }, tx)
}

/**
 * El padrón activa o desactiva un vehículo (Vehículos › Activar/Desactivar, también en lote). Si
 * está en Mantención eso es su reactivación o su baja: queda el motivo en el perfil y una fila en
 * su historial, como cuando se hace desde «Editar mantención» (crítica 2026-11-15, paso 6). Antes
 * el equipo salía de la app del mecánico sin rastro en su ficha. El padrón escribe la columna del
 * vehículo y su auditoría; esto, el lado de Mantención. Devuelve si el vehículo tenía perfil.
 */
export async function recordFleetActivation(
  tx: Tx,
  actor: { userId: string },
  vehicleId: string,
  active: boolean,
  reason: string,
): Promise<boolean> {
  const [profile] = await tx.select({ vehicleId: mantEquipmentProfiles.vehicleId }).from(mantEquipmentProfiles)
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId)).limit(1)
  if (!profile) return false
  await tx.update(mantEquipmentProfiles)
    .set({ retiredReason: active ? null : reason, updatedAt: new Date().toISOString(), updatedBy: actor.userId })
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
  await writeEquipmentHistory(tx, {
    vehicleId,
    action: active ? "reactivate" : "retire",
    summary: active ? `Reactivado en Vehículos: ${reason}` : `Dado de baja en Vehículos: ${reason}`,
    changes: { Estado: active ? { from: "Dado de baja", to: "Activo" } : { from: "Activo", to: "Dado de baja" } },
    userId: actor.userId,
  })
  return true
}

/** Da de baja un equipo con su motivo (sus registros se conservan). */
export async function retireEquipment(actor: MantActor, vehicleId: string, reason: string): Promise<EquipmentResult<undefined>> {
  if (!isValidReason(reason)) return equipmentFailure({ retiredReason: reasonRequiredMessage("el motivo de la baja") })
  const scope = actorEquipmentScope(actor)
  return db.transaction(async (tx) => {
    const current = await loadEquipmentCurrent(tx, vehicleId)
    if (!current) return equipmentFailure({}, "Ese equipo no existe en la mantención.")
    if (!isWorksiteInScope(scope, await currentWorksiteId(tx, vehicleId))) return equipmentFailure({}, EQUIPMENT_OUT_OF_SCOPE)
    if (!current.active) return equipmentFailure({}, "El equipo ya estaba dado de baja.")
    await applyRetire(tx, actor, vehicleId, current.fields.code, reason.trim())
    return { ok: true as const, data: undefined, message: `${current.fields.code} quedó dado de baja.` }
  })
}

/** Vuelve a activar un equipo dado de baja. */
export async function reactivateEquipment(actor: MantActor, vehicleId: string): Promise<EquipmentResult<undefined>> {
  const scope = actorEquipmentScope(actor)
  return db.transaction(async (tx) => {
    const current = await loadEquipmentCurrent(tx, vehicleId)
    if (!current) return equipmentFailure({}, "Ese equipo no existe en la mantención.")
    if (!isWorksiteInScope(scope, await currentWorksiteId(tx, vehicleId))) return equipmentFailure({}, EQUIPMENT_OUT_OF_SCOPE)
    if (current.active) return equipmentFailure({}, "El equipo ya estaba activo.")
    await applyReactivate(tx, actor, vehicleId, current.fields.code)
    return { ok: true as const, data: undefined, message: `${current.fields.code} volvió a estar activo.` }
  })
}
