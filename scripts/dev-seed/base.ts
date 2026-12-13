/**
 * Base sintética para una base de desarrollo vacía.
 *
 * El bootstrap de la app (`db/seed.ts`) carga trabajadores y catálogo reales, y
 * los fixtures de e2e cargan la flota real. Este script crea sólo maestros
 * inventados (faenas, trabajadores, productos, proveedores, centros de costo y
 * parque de combustible) para que `seed:dev` y `seed-demo` tengan sobre qué
 * escribir sin poner datos de producción en dev.
 *
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/base.ts
 *
 * Idempotente: usa ids con prefijo `dev-` y `onConflictDoNothing`.
 */
import postgres from "postgres"
import { sql as dsql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/postgres-js"
import * as schema from "../../db/schema"
import { assertDevSeedTarget, formatDevSeedTarget } from "./guard"
import { int, mulberry32, pick } from "./shared"
import { computeRutDv } from "../../lib/rut"

const FIRST_NAMES = [
  "Ana", "Bruno", "Carla", "Diego", "Elena", "Felipe", "Gabriela", "Hugo",
  "Ignacia", "Javier", "Karen", "Luis", "María", "Nicolás", "Olga", "Pablo",
  "Quintín", "Rocío", "Sergio", "Tamara", "Úrsula", "Víctor", "Wanda", "Ximena",
] as const

const LAST_NAMES = [
  "Araya", "Bravo", "Contreras", "Díaz", "Espinoza", "Fuentes", "Gómez", "Herrera",
  "Ibáñez", "Jiménez", "Klein", "Lagos", "Muñoz", "Navarro", "Orellana", "Paredes",
] as const

const POSITIONS = [
  "Operador de maquinaria", "Conductor", "Mecánico", "Bodeguero", "Supervisor",
  "Prevencionista", "Administrativo", "Soldador",
] as const

const WORKSITES = [
  { id: "dev-ws-01", code: "DEMO-01", name: "Faena Demo Norte", kind: "operacion" },
  { id: "dev-ws-02", code: "DEMO-02", name: "Faena Demo Sur", kind: "operacion" },
  { id: "dev-ws-03", code: "DEMO-03", name: "Faena Demo Cordillera", kind: "operacion" },
  { id: "dev-ws-04", code: "DEMO-04", name: "Faena Demo Puerto", kind: "operacion" },
  { id: "dev-ws-05", code: "DEMO-05", name: "Faena Demo Valle", kind: "operacion" },
  { id: "dev-ws-06", code: "DEMO-06", name: "Depósito Demo Central", kind: "deposito" },
  { id: "dev-ws-07", code: "DEMO-07", name: "Faena Demo Bosque", kind: "operacion" },
  { id: "dev-ws-08", code: "DEMO-08", name: "Oficina Demo Central", kind: "administracion" },
] as const

const EPP_PRODUCTS = [
  "Casco de seguridad demo", "Guante anticorte demo", "Lente de seguridad demo",
  "Chaleco reflectante demo", "Botín de seguridad demo", "Arnés de seguridad demo",
  "Protector auditivo demo", "Respirador media cara demo", "Careta facial demo",
  "Pantalón de trabajo demo", "Polera de trabajo demo", "Chaqueta impermeable demo",
  "Rodillera demo", "Faja lumbar demo", "Mascarilla desechable demo",
  "Overol desechable demo", "Guante dieléctrico demo", "Casco dieléctrico demo",
  "Arnés con línea de vida demo", "Eslinga de anclaje demo",
] as const

const SPARE_PARTS = [
  "Filtro de aceite demo", "Filtro de combustible demo", "Filtro de aire demo",
  "Pastillas de freno demo", "Aceite hidráulico demo", "Correa de distribución demo",
  "Batería demo", "Neumático demo", "Amortiguador demo", "Bomba de agua demo",
] as const

const SUPPLIERS = [
  "Proveedor Demo Andes", "Proveedor Demo Pacífico", "Proveedor Demo Seguridad",
  "Proveedor Demo Repuestos", "Proveedor Demo Servicios", "Proveedor Demo Equipos",
  "Proveedor Demo Logística", "Proveedor Demo Insumos",
] as const

const FUEL_SUPPLIERS = [
  "Combustible Demo Uno", "Combustible Demo Dos", "Combustible Demo Tres", "Combustible Demo Cuatro",
] as const

const VEHICLE_BRANDS = ["Volvo", "Scania", "Caterpillar", "Toyota", "Komatsu", "Mercedes-Benz"] as const

function rut(index: number): string {
  const body = String(10_000_000 + index * 7)
  const formatted = body.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return `${formatted}-${computeRutDv(body)}`
}

async function main() {
  const target = assertDevSeedTarget(process.env.DATABASE_URL, { apply: true })
  const client = postgres(process.env.DATABASE_URL!, { max: 1 })
  const db = drizzle(client, { schema })
  const rng = mulberry32(20261212)
  const today = new Date().toISOString()

  console.log(`Base sintética en ${formatDevSeedTarget(target)}`)

  await db.insert(schema.worksites).values(
    WORKSITES.map((worksite) => ({
      ...worksite,
      address: `Camino Demo ${worksite.code}`,
      region: "Región Demo",
      commune: "Comuna Demo",
      isActive: worksite.kind !== "deposito",
      createdAt: today,
      updatedAt: today,
    })),
  ).onConflictDoNothing()

  const workers = Array.from({ length: 120 }, (_, index) => {
    const worksite = WORKSITES[index % WORKSITES.length]!
    return {
      id: `dev-worker-${String(index + 1).padStart(3, "0")}`,
      rut: rut(index + 1),
      firstName: pick(rng, FIRST_NAMES),
      lastName: `${pick(rng, LAST_NAMES)} ${pick(rng, LAST_NAMES)}`,
      position: pick(rng, POSITIONS),
      worksiteId: worksite.id,
      isActive: true,
      createdAt: today,
    }
  })
  await db.insert(schema.workers).values(workers).onConflictDoNothing()

  await db.insert(schema.productCategories).values([
    { id: "dev-cat-epp", name: "EPP demo", slug: "epp-demo", isEpp: true, requiresPrevencion: true, sortOrder: 900 },
    { id: "dev-cat-repuestos", name: "Repuestos demo", slug: "repuestos-demo", isEpp: false, requiresPrevencion: false, sortOrder: 910 },
    { id: "dev-cat-servicios", name: "Servicios demo", slug: "servicios-demo", isEpp: false, requiresPrevencion: false, sortOrder: 920 },
  ]).onConflictDoNothing()

  const eppProducts = EPP_PRODUCTS.flatMap((name, index) => [1, 2].map((variant) => ({
    id: `dev-prod-epp-${String(index + 1).padStart(2, "0")}-${variant}`,
    sku: `DEV-EPP-${String(index + 1).padStart(3, "0")}-${variant}`,
    name: `${name} ${variant}`,
    description: "Ítem de demostración generado por scripts/dev-seed/base.ts.",
    categoryId: "dev-cat-epp",
    unitOfMeasure: "unidad",
    isEpp: true,
    requiresPrevencion: true,
    referencePrice: int(rng, 2_000, 90_000),
    isActive: true,
    createdAt: today,
    updatedAt: today,
  })))

  const spareParts = SPARE_PARTS.map((name, index) => ({
    id: `dev-prod-rep-${String(index + 1).padStart(2, "0")}`,
    sku: `DEV-REP-${String(index + 1).padStart(3, "0")}`,
    name,
    description: "Repuesto de demostración.",
    categoryId: "dev-cat-repuestos",
    unitOfMeasure: "unidad",
    isSparePart: true,
    partNumber: `DEV-PN-${String(index + 1).padStart(3, "0")}`,
    partBrand: "Demo Parts",
    referencePrice: int(rng, 5_000, 250_000),
    isActive: true,
    createdAt: today,
    updatedAt: today,
  }))

  const services = ["Mantención de monogás demo", "Calibración de alcotest demo", "Vacunación demo"].map((name, index) => ({
    id: `dev-prod-srv-${index + 1}`,
    sku: `DEV-SRV-${String(index + 1).padStart(3, "0")}`,
    name,
    description: "Servicio de demostración.",
    categoryId: "dev-cat-servicios",
    unitOfMeasure: "unidad",
    isService: true,
    isActive: true,
    createdAt: today,
    updatedAt: today,
  }))

  await db.insert(schema.products).values([...eppProducts, ...spareParts, ...services]).onConflictDoNothing()

  await db.insert(schema.suppliers).values(
    SUPPLIERS.map((name, index) => ({
      id: `dev-sup-${String(index + 1).padStart(2, "0")}`,
      name,
      rut: rut(500 + index),
      businessActivity: "Comercio y servicios",
      contactName: pick(rng, FIRST_NAMES),
      email: `contacto${index + 1}@proveedor-demo.cl`,
      phone: `+56 9 6000 ${String(index).padStart(4, "0")}`,
      paymentTerms: "30 días",
      isActive: true,
      createdAt: today,
      updatedAt: today,
    })),
  ).onConflictDoNothing()

  await db.insert(schema.costCenters).values(
    WORKSITES.map((worksite, index) => ({
      id: `dev-cc-${String(index + 1).padStart(2, "0")}`,
      code: `CC-DEMO-${String(index + 1).padStart(3, "0")}`,
      name: `Centro de costos ${worksite.name}`,
      worksiteId: worksite.id,
      isActive: true,
      createdAt: today,
      updatedAt: today,
    })),
  ).onConflictDoNothing()

  await db.insert(schema.fuelSuppliers).values(
    FUEL_SUPPLIERS.map((name, index) => ({
      id: `dev-fuel-sup-${index + 1}`,
      name,
      rut: rut(700 + index),
      contactName: pick(rng, FIRST_NAMES),
      contactEmail: `combustible${index + 1}@proveedor-demo.cl`,
      isActive: true,
      createdAt: today,
      updatedAt: today,
    })),
  ).onConflictDoNothing()

  const equipmentTypes = await db
    .select()
    .from(schema.fuelEquipmentTypes)
    .where(dsql`${schema.fuelEquipmentTypes.defaultMeterType} <> 'none'`)
  const fuelProducts = await db.select({ id: schema.fuelProducts.id }).from(schema.fuelProducts).limit(5)
  const diesel = fuelProducts.find((product) => product.id === "fuel-diesel") ?? fuelProducts[0]

  if (equipmentTypes.length === 0 || !diesel) {
    throw new Error("Faltan catálogos de combustible que siembran las migraciones (equipment types / products).")
  }

  const vehicles = Array.from({ length: 24 }, (_, index) => {
    const type = equipmentTypes[index % equipmentTypes.length]!
    const worksite = WORKSITES[index % WORKSITES.length]!
    return {
      id: `dev-veh-${String(index + 1).padStart(2, "0")}`,
      plate: `BCDF-${String(index + 10).padStart(2, "0")}`,
      code: `EQ-DEMO-${String(index + 1).padStart(3, "0")}`,
      type: type.name,
      equipmentTypeId: type.id,
      meterType: type.defaultMeterType,
      performanceUnit: type.defaultPerformanceUnit,
      brand: pick(rng, VEHICLE_BRANDS),
      model: `Modelo demo ${int(rng, 100, 900)}`,
      year: int(rng, 2014, 2026),
      worksiteId: worksite.id,
      operationalStatus: "operativo",
      isActive: true,
      createdAt: today,
      updatedAt: today,
    }
  })
  await db.insert(schema.fuelVehicles).values(vehicles).onConflictDoNothing()
  await db.insert(schema.fuelVehicleProducts).values(
    vehicles.map((vehicle) => ({ vehicleId: vehicle.id, productId: diesel.id })),
  ).onConflictDoNothing()

  console.log(`  faenas: ${WORKSITES.length} · trabajadores: ${workers.length} · productos: ${eppProducts.length + spareParts.length + services.length}`)
  console.log(`  proveedores: ${SUPPLIERS.length} · centros de costo: ${WORKSITES.length} · vehículos: ${vehicles.length}`)

  await client.end({ timeout: 5 })
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
