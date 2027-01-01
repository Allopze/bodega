import { eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles } from "@/db/schema"
import { isTrackedEquipment } from "@/lib/fleet/equipment-drawings"

/** De estos equipos, los que usan orugas: su parte «neumáticos» se llama «Orugas» en la orden, el impreso y el Excel, igual que en su ficha. */
export async function trackedVehicleIds(vehicleIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(vehicleIds)]
  if (ids.length === 0) return new Set()
  const rows = await db.select({ id: fuelVehicles.id, typeSlug: fuelEquipmentTypes.slug, model: fuelVehicles.model, features: mantEquipmentProfiles.features })
    .from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .where(inArray(fuelVehicles.id, ids))
  return new Set(rows.filter((row) => isTrackedEquipment({ typeSlug: row.typeSlug, model: row.model, features: row.features ?? [] })).map((row) => row.id))
}
