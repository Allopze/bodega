import { asc, eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantBrands, mantEquipmentProfiles, worksites } from "@/db/schema"
import type { VehicleSearchEntry } from "@/lib/fleet/vehicle-search"
import { brandAndModel } from "@/lib/mantencion/format"
import { getNavigationToggleState } from "@/lib/services/module-toggles"
import { areaCoversWorksite, permittedFichaAreas } from "@/lib/services/vehicle-ficha"

/** Los equipos cuya ficha puede abrir quien mira: las mismas áreas, interruptores y faenas que `loadVehicleFichaContext`. */
export async function listSearchableVehicles(session: Session): Promise<VehicleSearchEntry[]> {
  const areas = permittedFichaAreas(session, await getNavigationToggleState())
  if (areas.length === 0) return []

  const rows = await db.select({
    id: fuelVehicles.id,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    model: fuelVehicles.model,
    isActive: fuelVehicles.isActive,
    operationalStatus: fuelVehicles.operationalStatus,
    worksiteId: fuelVehicles.worksiteId,
    fleetBrand: fuelVehicles.brand,
    typeName: fuelEquipmentTypes.name,
    worksiteName: worksites.name,
    maintenanceBrand: mantBrands.name,
    noPlate: mantEquipmentProfiles.noPlate,
  })
    .from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .leftJoin(mantBrands, eq(mantBrands.id, mantEquipmentProfiles.brandId))
    .orderBy(asc(fuelVehicles.code), asc(fuelVehicles.plate))

  return rows
    .filter((row) => areas.some((area) => areaCoversWorksite(session, area, row.worksiteId)))
    .map((row) => {
      const code = row.code?.trim() || null
      const plate = row.noPlate ? null : row.plate.trim() || null
      const brand = row.maintenanceBrand ?? (row.fleetBrand?.trim() || null)
      return {
        id: row.id,
        label: code ?? row.plate,
        code,
        plate,
        description: [row.typeName, brandAndModel(brand, row.model)].filter(Boolean).join(" · "),
        worksiteName: row.worksiteName,
        retired: !row.isActive || row.operationalStatus === "baja",
      }
    })
}
