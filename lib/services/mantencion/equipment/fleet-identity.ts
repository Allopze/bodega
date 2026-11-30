/** Identidad de un equipo editada desde el padrón de Vehículos (resolveFleetIdentity, applyFleetIdentity). */

import { eq } from "drizzle-orm"
import { type Tx } from "@/db"
import { mantEquipmentProfiles } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { diffEquipmentFields, summarizeChanges, writeEquipmentHistory, type MantActor } from "../equipment-history"
import { NEW_WORKSITE, loadEquipmentCurrent, resolveEquipment, type EquipmentCurrent, type EquipmentInput, type FieldErrors, type ResolvedEquipment } from "../equipment-resolve"
import { unitName } from "@/lib/mantencion/format"
import { NEW_WORKSITE_NOT_ALLOWED, auditState } from "./shared"

/** Lo que el padrón dice de la identidad de un vehículo (Vehículos › Editar vehículo). */
export interface FleetIdentityInput {
  code: string
  /** Tal como se escribió: la regla 16 la normaliza («bcdf 12» → `BCDF-12`). */
  plate: string
  /** `undefined` = el formulario no lo trae: se conserva el del perfil. */
  noPlate?: boolean
  equipmentTypeId: string
  /** Marca de la lista cerrada; `undefined` = se conserva la del perfil. */
  brandId?: string
  model: string
  year: number | null
  worksiteId: string
}

export type FleetIdentityResolution =
  | { ok: true; current: EquipmentCurrent; resolved: ResolvedEquipment }
  | { ok: false; fieldErrors: FieldErrors }

/**
 * La identidad de un equipo de Mantención, editada desde el padrón (crítica 2026-11-15, paso
 * 4b). Antes había dos formularios para lo mismo: el padrón guardaba la marca en texto libre,
 * sin historial y sin mirar los registros, y Mantención la tomaba de su lista cerrada. Ahora,
 * para un vehículo con perfil, el padrón resuelve aquí con las MISMAS reglas que el alta
 * (`resolveEquipment`): código único, patente de la regla 16 o «Sin patente», tipo medido en
 * km u horas que no cambia de unidad con registros, marca de la lista y faena activa (o la que
 * ya tenía). La pauta y la lectura inicial no se tocan.
 *
 * La marca y «Sin patente» son del perfil de Mantención: sin `canChangeProfile`
 * (`mant:equipment:manage` en la faena del equipo) se conservan las actuales, digan lo que
 * digan los campos. El padrón no amplía quién decide la marca, de la que dependen las reglas
 * de las pautas.
 *
 * `null` si el vehículo no está en Mantención: el padrón sigue con sus propias reglas.
 */
export async function resolveFleetIdentity(
  tx: Pick<Tx, "select">,
  vehicleId: string,
  identity: FleetIdentityInput,
  options: { canChangeProfile: boolean },
): Promise<FleetIdentityResolution | null> {
  const current = await loadEquipmentCurrent(tx, vehicleId)
  if (!current) return null
  const keepProfile = !options.canChangeProfile
  const input: EquipmentInput = {
    code: identity.code,
    plate: identity.plate,
    noPlate: keepProfile || identity.noPlate === undefined ? current.fields.noPlate : identity.noPlate,
    equipmentTypeId: identity.equipmentTypeId,
    brandId: keepProfile || identity.brandId === undefined ? current.brandId : identity.brandId,
    model: identity.model,
    year: identity.year,
    worksiteId: identity.worksiteId,
    newWorksiteName: "",
    scheduleId: current.scheduleId,
    initialReading: current.fields.initialReading,
    initialReadingDate: current.fields.initialReadingDate,
  }
  if (input.worksiteId === NEW_WORKSITE) return { ok: false, fieldErrors: { worksiteId: NEW_WORKSITE_NOT_ALLOWED } }
  const result = await resolveEquipment(tx, input, {
    current,
    keepWorksiteId: current.worksiteId,
    keepEquipmentTypeId: current.equipmentTypeId,
    keepBrandId: current.brandId,
  })
  if (!result.ok) return { ok: false, fieldErrors: fleetIdentityErrors(result.fieldErrors, current) }
  return { ok: true, current, resolved: result.value }
}

/**
 * Los errores, dichos para el formulario del padrón. La pauta y la lectura inicial no están en
 * él: si el tipo nuevo choca con la pauta, el error va en el tipo y dice dónde se arregla.
 */
function fleetIdentityErrors(errors: FieldErrors, current: EquipmentCurrent): FieldErrors {
  const { scheduleId, initialReading, initialReadingDate, ...rest } = errors
  const mapped: FieldErrors = { ...rest }
  if (scheduleId && !mapped.equipmentTypeId) {
    mapped.equipmentTypeId = `Tiene la pauta «${current.fields.schedule ?? ""}», que se mide en ${unitName(current.unit)}: quítala o cámbiala en la pestaña Mantención antes de cambiar a un tipo de otra unidad.`
  }
  const other = initialReading ?? initialReadingDate
  if (other && Object.keys(mapped).length === 0) mapped.code = other
  return mapped
}

/**
 * Aplica en el perfil lo que el padrón cambió de un equipo de Mantención (marca, «Sin patente»)
 * y deja el rastro: una fila de historial —el que se ve en la pestaña Mantención— y una de
 * auditoría, en la transacción del padrón. Las columnas del vehículo las escribe el padrón con
 * los valores ya resueltos. Devuelve si hubo cambios.
 */
export async function applyFleetIdentity(
  tx: Tx,
  actor: MantActor,
  current: EquipmentCurrent,
  resolved: ResolvedEquipment,
  origin: "padron" | "padron_import",
): Promise<boolean> {
  const changes = diffEquipmentFields(current.fields, resolved.fields)
  if (Object.keys(changes).length === 0) return false
  // La unidad de Mantención también es del perfil: cambia sólo si el equipo no está fijado a la suya y cambia el tipo.
  const unitChanged = resolved.unit !== current.unit
  if (resolved.brand.id !== current.brandId || resolved.noPlate !== current.fields.noPlate || unitChanged) {
    await tx.update(mantEquipmentProfiles).set({
      brandId: resolved.brand.id,
      noPlate: resolved.noPlate,
      // Al cambiar de unidad, la lectura inicial de la unidad vieja se borra con ella (EQ-8): `resolved` ya la trae en null,
      // y así el perfil y el historial dicen lo mismo.
      ...(unitChanged ? { unit: resolved.unit, initialReading: resolved.initialReading, initialReadingDate: resolved.initialReadingDate } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: actor.userId,
    }).where(eq(mantEquipmentProfiles.vehicleId, current.vehicleId))
  }
  await writeEquipmentHistory(tx, {
    vehicleId: current.vehicleId,
    action: "update",
    summary: `${origin === "padron_import" ? "Actualizado por la importación de Vehículos" : "Editado en Vehículos"} · ${summarizeChanges(changes)}`,
    changes,
    userId: actor.userId,
  })
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.email ?? undefined,
    action: "update",
    entityType: "mant_equipment",
    entityId: current.vehicleId,
    entityCode: resolved.code,
    oldState: auditState(current.fields),
    newState: { ...auditState(resolved.fields), origin },
    worksiteId: resolved.worksite.id,
  }, tx)
  return true
}
