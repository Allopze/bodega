import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { count, eq } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles } from "@/db/schema"
import { requirePermission } from "@/lib/auth/can"
import { PageContainer } from "@/components/ui/page-container"
import { EquipmentTypeCatalog } from "./equipment-type-catalog"

export const metadata: Metadata = { title: "Tipos de equipo" }

export default async function EquipmentTypesPage() {
  try { await requirePermission("admin:fleet_catalog") }
  catch { redirect("/forbidden") }

  const rows = await db.select({
    id: fuelEquipmentTypes.id,
    slug: fuelEquipmentTypes.slug,
    name: fuelEquipmentTypes.name,
    category: fuelEquipmentTypes.category,
    defaultMeterType: fuelEquipmentTypes.defaultMeterType,
    defaultPerformanceUnit: fuelEquipmentTypes.defaultPerformanceUnit,
    description: fuelEquipmentTypes.description,
    sortOrder: fuelEquipmentTypes.sortOrder,
    isActive: fuelEquipmentTypes.isActive,
    vehicleCount: count(fuelVehicles.id),
  }).from(fuelEquipmentTypes)
    .leftJoin(fuelVehicles, eq(fuelVehicles.equipmentTypeId, fuelEquipmentTypes.id))
    .groupBy(fuelEquipmentTypes.id)
    .orderBy(fuelEquipmentTypes.sortOrder, fuelEquipmentTypes.name)

  return <PageContainer>
    <EquipmentTypeCatalog rows={rows.map((row) => ({ ...row, vehicleCount: Number(row.vehicleCount) }))} />
  </PageContainer>
}
