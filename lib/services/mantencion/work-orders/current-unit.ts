import { eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles } from "@/db/schema"
import type { MantUnit } from "@/lib/mantencion/types"
import { unitFromMeter } from "../fleet"
import { effectiveMeterSql } from "../unit-sql"

/**
 * Unidad VIGENTE de cada equipo (la del perfil o, sin ella, la del tipo): la que la lectura de la OT debe pedir.
 * La OT guarda la unidad que tenía al crearse (`equipment_snapshot.unit`); tras un cambio de unidad, la OT abierta
 * seguía pidiendo la vieja y el diálogo prometía un cambio que el servidor rechazaba (OT-15). Los equipos sin fila
 * de unidad no aparecen en el mapa: quien llama usa la del snapshot.
 */
export async function currentUnitsOf(vehicleIds: readonly string[]): Promise<Map<string, MantUnit>> {
  const units = new Map<string, MantUnit>()
  if (vehicleIds.length === 0) return units
  const rows = await db
    .select({ id: fuelVehicles.id, meterType: effectiveMeterSql })
    .from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .where(inArray(fuelVehicles.id, [...vehicleIds]))
  for (const row of rows) {
    const unit = unitFromMeter(row.meterType)
    if (unit) units.set(row.id, unit)
  }
  return units
}
