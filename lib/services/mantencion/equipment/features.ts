/**
 * Características de un equipo de Mantención (matrices de pautas, 2026-12): ampliroll, pluma, gas… Son lo que decide qué puntos de su
 * pauta le tocan (`checklistFor`). Lo usa la carga de las pautas nuevas; la ficha («Editar») las guarda por `updateEquipmentPlanTx`.
 *
 * Toca sólo el perfil de Mantención (`mant_equipment_profiles.features`): no escribe `fuel_vehicles`, no borra ni anula registros y
 * no cambia la pauta. Deja fila en el historial del equipo y auditoría, dentro de la transacción de quien llama. Respeta el alcance
 * de faenas de quien escribe (`MantActor.scope`), como el resto de las escrituras de equipos.
 */

import { eq } from "drizzle-orm"
import type { Tx } from "@/db"
import { mantEquipmentProfiles } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { mantEquipmentFeatureLabels, parseMantEquipmentFeatures, type MantEquipmentFeature } from "@/lib/mantencion/features"
import { EQUIPMENT_OUT_OF_SCOPE, actorEquipmentScope, isWorksiteInScope } from "../access"
import { diffEquipmentFields, summarizeChanges, writeEquipmentHistory, type EquipmentFields, type MantActor } from "../equipment-history"
import { equipmentFailure, loadEquipmentCurrent, type EquipmentResult } from "../equipment-resolve"
import { auditState } from "./shared"

export interface SetEquipmentFeaturesInput {
  vehicleId: string
  /** Lista completa de características (reemplaza la guardada). Vacía = el equipo no tiene ninguna. */
  features: readonly string[]
  /** Motivo opcional: queda en el historial del equipo y en la auditoría. */
  reason?: string | null
}

/**
 * Reemplaza las características de un equipo. Sin cambios no escribe nada (`changed: false`). Una lista con valores fuera del
 * catálogo se rechaza antes de tocar la base.
 */
export async function setEquipmentFeaturesTx(
  tx: Tx,
  actor: MantActor,
  input: SetEquipmentFeaturesInput,
): Promise<EquipmentResult<{ changed: boolean; features: MantEquipmentFeature[] }>> {
  const parsed = parseMantEquipmentFeatures(input.features)
  if (!parsed.ok) return equipmentFailure({ features: parsed.message })
  // Bloquea la fila del perfil antes de leer (mismo criterio que `setEquipmentUnit`): dos cambios a la vez no deciden sobre el mismo estado.
  await tx.select({ vehicleId: mantEquipmentProfiles.vehicleId }).from(mantEquipmentProfiles)
    .where(eq(mantEquipmentProfiles.vehicleId, input.vehicleId)).for("update")
  const current = await loadEquipmentCurrent(tx, input.vehicleId)
  if (!current) return equipmentFailure({}, "Ese equipo no está en Mantención.")
  if (!isWorksiteInScope(actorEquipmentScope(actor), current.worksiteId)) return equipmentFailure({}, EQUIPMENT_OUT_OF_SCOPE)

  const fields: EquipmentFields = { ...current.fields, features: mantEquipmentFeatureLabels(parsed.features) || null }
  const changes = diffEquipmentFields(current.fields, fields)
  if (Object.keys(changes).length === 0) {
    return { ok: true as const, data: { changed: false, features: parsed.features }, message: `${current.fields.code} ya tiene esas características.` }
  }
  const reason = input.reason?.trim() || null
  // `updated_at` sube con el cambio: el catálogo de la app depende de él para saber que los puntos de la pauta cambiaron.
  await tx.update(mantEquipmentProfiles).set({
    features: parsed.features,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.userId,
  }).where(eq(mantEquipmentProfiles.vehicleId, current.vehicleId))
  await writeEquipmentHistory(tx, {
    vehicleId: current.vehicleId,
    action: "update",
    // `summarizeChanges` ya nombra el campo («Características: — → Ampliroll»): no se repite el rótulo delante.
    summary: `${summarizeChanges(changes)}${reason ? ` · Motivo: ${reason}` : ""}`,
    changes,
    userId: actor.userId,
  })
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.email ?? undefined,
    action: "update",
    entityType: "mant_equipment",
    entityId: current.vehicleId,
    entityCode: current.fields.code,
    oldState: auditState(current.fields),
    newState: auditState(fields),
    reason: reason ?? undefined,
    worksiteId: current.worksiteId,
  }, tx)
  return { ok: true as const, data: { changed: true, features: parsed.features }, message: `Características de ${current.fields.code} guardadas.` }
}
