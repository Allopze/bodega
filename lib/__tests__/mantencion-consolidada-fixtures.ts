/**
 * Fixtures de la actualización a las pautas consolidadas (2026-12). Sin datos de flota reales: la planilla de prueba sale de las
 * matrices generadas (`data.generated.ts`), con las mismas reglas que la planilla (E2 en el texto de «Aplica», sin 15.3 ni 15.6), y
 * la base se arma con las pautas que carga `applyMatrices`, igual que producción el 2026-12-02.
 */
import { and, eq } from "drizzle-orm"
import type { DB } from "@/db"
import * as schema from "@/db/schema"
import { nameKey } from "@/lib/mantencion/normalize"
import { marcaId } from "./mantencion-consolidada-planilla"
import type { MantEquipmentFeature } from "@/lib/mantencion/features"
import { applyMatrices } from "@/lib/services/mantencion/matrices-2026/apply"
import { seedMantFixtures } from "./mantencion-sync-fixtures"

/** Marcas que carga `applyMatrices`: el mismo catálogo que producción. Scania y Volvo ya las siembra `seedMantFixtures`. */
export const MARCAS_MATRIZ = ["Ford Cargo", "Freightliner", "Mercedes", "Volkswagen", "Volvo", "Scania", "MAN", "Sinotruk"]

/** Tipos con su slug estable (el que decide la pauta). Los que siembra la migración se usan tal cual. */
const TIPOS = [
  { slug: "camion", name: "Camión", meter: "odometer", category: "truck" },
  { slug: "tracto", name: "Tractocamión", meter: "odometer", category: "truck" },
  { slug: "cargador", name: "Cargador", meter: "hour_meter", category: "heavy" },
  { slug: "minicargador", name: "Minicargador", meter: "hour_meter", category: "heavy" },
  { slug: "excavadora", name: "Excavadora", meter: "hour_meter", category: "heavy" },
  { slug: "bulldozer", name: "Bulldozer", meter: "hour_meter", category: "heavy" },
  { slug: "retroexcavadora", name: "Retroexcavadora", meter: "hour_meter", category: "heavy" },
  { slug: "tractor", name: "Tractor", meter: "hour_meter", category: "heavy" },
  { slug: "grua_horquilla", name: "Grúa horquilla", meter: "hour_meter", category: "heavy" },
] as const

/**
 * Flota de la prueba (códigos ficticios). Cada uno tiene ficha; la unidad decide su pauta (camiones h o km, pluma para KPL, grúa
 * horquilla para H-*). Las características iniciales son las que la prueba necesita para ver cada punto.
 */
export const FLOTA_PRUEBA: ReadonlyArray<{ code: string; type: string; unit: "h" | "km"; brand: string; features: MantEquipmentFeature[] }> = [
  { code: "KA-90", type: "Camión", unit: "h", brand: "Scania", features: ["aljibe"] },
  { code: "KA-91", type: "Camión", unit: "h", brand: "Scania", features: ["ampliroll"] },
  { code: "KA-92", type: "Camión", unit: "km", brand: "Volvo", features: [] },
  { code: "KPL-133", type: "Camión", unit: "h", brand: "Scania", features: ["pluma"] },
  { code: "H-4", type: "Grúa horquilla", unit: "h", brand: "Scania", features: ["ruedas"] },
  { code: "H-17", type: "Grúa horquilla", unit: "h", brand: "Volvo", features: [] },
  { code: "H-1", type: "Grúa horquilla", unit: "h", brand: "Volvo", features: ["gas"] },
]

/**
 * Base de prueba: usuarios, faenas y el seed de Mantención (roles y permisos), las marcas y tipos de la carga, la flota de arriba y
 * las 10 pautas cargadas por `applyMatrices` (versión 1, con los equipos asignados por su tipo y unidad).
 */
export async function prepararBase(db: DB, actorEmail = "jefe.consolidada@chome.test"): Promise<{ actorEmail: string }> {
  await seedMantFixtures(db)
  const now = new Date().toISOString()
  await db.insert(schema.users).values({
    id: "u-consolidada-actor", name: "Jefe de pautas (prueba)", email: actorEmail, hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now,
  })
  const marcasExistentes = new Set((await db.select({ nameKey: schema.mantBrands.nameKey }).from(schema.mantBrands)).map((row) => row.nameKey))
  const marcas = MARCAS_MATRIZ.filter((name) => !marcasExistentes.has(nameKey(name)))
    .map((name) => ({ id: marcaId(name), name, nameKey: nameKey(name) }))
  if (marcas.length > 0) await db.insert(schema.mantBrands).values(marcas)

  const tipos = new Map((await db.select({ id: schema.fuelEquipmentTypes.id, slug: schema.fuelEquipmentTypes.slug }).from(schema.fuelEquipmentTypes))
    .map((row) => [row.slug, row.id]))
  for (const tipo of TIPOS) {
    if (tipos.has(tipo.slug)) continue
    const id = `fet-consolidada-${tipo.slug.replace(/_/g, "-")}`
    await db.insert(schema.fuelEquipmentTypes).values({ id, slug: tipo.slug, name: tipo.name, category: tipo.category, defaultMeterType: tipo.meter })
    tipos.set(tipo.slug, id)
  }
  const slugPorNombre = new Map<string, string>(TIPOS.map((tipo) => [tipo.name, tipo.slug]))
  let placa = 0
  for (const eq of FLOTA_PRUEBA) {
    placa += 1
    const vehicleId = `v-consolidada-${eq.code.replace(/[^A-Za-z0-9]/g, "").toLowerCase()}`
    await db.insert(schema.fuelVehicles).values({
      id: vehicleId, plate: `CS${String(placa).padStart(4, "0")}`, code: eq.code, type: eq.type,
      equipmentTypeId: tipos.get(slugPorNombre.get(eq.type) ?? "camion")!, worksiteId: "ws-bio", isActive: true, brand: eq.brand,
    })
    await db.insert(schema.mantEquipmentProfiles).values({
      vehicleId, brandId: marcaId(eq.brand), scheduleId: null, unit: eq.unit, features: eq.features,
      initialReading: 0, initialReadingDate: "2026-01-01",
    })
  }
  await applyMatrices(db, { actorEmail, dryRun: false })
  return { actorEmail }
}

/** Un punto de una pauta de la base, por su clave de producción. */
export async function puntoDe(db: DB, scheduleId: string, itemKey: string) {
  const [row] = await db.select().from(schema.mantScheduleItems)
    .where(and(eq(schema.mantScheduleItems.scheduleId, scheduleId), eq(schema.mantScheduleItems.itemKey, itemKey))).limit(1)
  return row
}
