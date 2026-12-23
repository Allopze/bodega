import { and, between, eq, inArray, sql, type SQLWrapper } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles as vehicles, tollCharges as charges, worksites } from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { notPersonalUseOnDaySql } from "@/lib/fleet/personal-use-sql"
import { stayWorksiteOnDaySql } from "@/lib/fleet/stays-sql"
import { activeLots } from "./lots"
import { misreadPlates } from "./misread-plates"

/**
 * Cobros vigentes de un período, cada uno con su vehículo y la faena donde estaba ese día. Los de un
 * día de uso personal vienen marcados: no son costo de una faena y quien suma los deja fuera.
 */
export async function chargeRows(scope: "all" | string[], from: string, to: string, faena?: string) {
  const active = await activeLots(from.slice(0, 7), to.slice(0, 7))
  if (!active.size) return { active, rows: [] }
  const site = stayWorksiteOnDaySql(vehicles.id, sql`${charges.day}`)
  // Avoid attributing a charge twice if different spellings of the same plate coexist.
  const vehicleWith = (plate: SQLWrapper) =>
    sql`(select min(v.id) from fuel_vehicles v where regexp_replace(upper(v.plate),'[^A-Z0-9]','','g')=${plate} having count(*)=1)`
  const realPlate = sql`(${JSON.stringify(misreadPlates)}::jsonb ->> ${charges.plate})`
  const vehicle = sql`coalesce(${vehicleWith(charges.plate)}, ${vehicleWith(realPlate)})`
  const found = await db
    .select({
      charge: charges,
      site: worksites.name,
      siteId: worksites.id,
      vehicleId: vehicles.id,
      plate: vehicles.plate,
      code: vehicles.code,
      type: fuelEquipmentTypes.name,
      brand: vehicles.brand,
      model: vehicles.model,
      personal: sql<boolean>`not coalesce(${notPersonalUseOnDaySql(vehicles.id, sql`${charges.day}`)}, true)`,
    })
    .from(charges)
    .leftJoin(vehicles, eq(vehicles.id, vehicle))
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, vehicles.equipmentTypeId))
    .leftJoin(worksites, eq(worksites.id, site))
    .where(
      and(
        between(charges.day, from, to),
        inArray(charges.revision, [...new Set([...active.values()].map((l) => l.revision))]),
        worksiteScopeSqlFor(scope, worksites.id, faena || undefined),
      ),
    )
  const rows = found.flatMap((row) => {
    const lot = active.get(row.charge.day.slice(0, 7) + row.charge.account)
    return lot && lot.revision === row.charge.revision ? [{ ...row, official: lot.official }] : []
  })
  return { active, rows }
}
