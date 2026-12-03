import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { nameKey } from "@/lib/mantencion/normalize"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { normalizarIdentidad } from "@/lib/services/fleet-brands-2026-12"

/** Normalización de marcas de la flota (2026-12): reglas y la carga contra Postgres real. */

const testGlobal = globalThis as typeof globalThis & { __db?: DB }
vi.mock("@/db", () => ({ get db() { return testGlobal.__db }, get Tx() { return undefined } }))
const { normalizarMarcas } = await import("@/lib/services/fleet-brands-2026-12")

const id = (brand: string | null, model: string | null, year: number | null = null) => ({ brand, model, year })

describe("normalizarIdentidad", () => {
  it.each([
    [id("M BENZ", "ATEGO"), id("Mercedes-Benz", "Atego")],
    [id("Mercedes", "1720 K 36"), id("Mercedes-Benz", "1720 K 36")],
    [id("MERCEDES BENZ", "GLE 400 D AUTOMATIC 4X4"), id("Mercedes-Benz", "GLE 400 D Automatic 4X4")],
    [id("CAT", "D6 H"), id("Caterpillar", "D6H")],
    [id("Caterpillar", "950 GC"), id("Caterpillar", "950GC")],
    [id("Caterpillar", "320 DL"), id("Caterpillar", "320 DL")],
    [id("FORD", "2628E"), id("Ford", "Cargo 2628E")],
    [id("Ford Cargo", "Ford Cargo 5032 E"), id("Ford", "Cargo 5032 E")],
    [id("Ford Cargo", "CARGO 2631"), id("Ford", "Cargo 2631")],
    [id("Ford Cargo", "Cargo 2628, Año 2008"), id("Ford", "Cargo 2628", 2008)],
    [id("SINOTRUCK", "Howo TX"), id("Sinotruk", "HOWO TX")],
    [id("SSANGYONG", "MUSSO DCAB 4X4 2.2"), id("SsangYong", "Musso DCAB 4X4 2.2")],
    [id("Toyota", "Hi-Lux"), id("Toyota", "Hilux")],
    [id("Rocongu", "PLANO DE 2 EJES GENÉRICO"), id("Rocongu", "Plano 2 ejes")],
    [id("RANDON", "Semiremolque Randon"), id("Randon", "Semirremolque")],
    [id("INCONEC", "INCONEC"), id("Inconec", null)],
    [id("MASEY", "MF 7618"), id("Massey Ferguson", "MF 7618")],
    [id("CASE", "PUMA 155"), id("Case", "Puma 155")],
  ])("%o → %o", (antes, despues) => {
    expect(normalizarIdentidad(antes)).toEqual(despues)
  })

  it("deja como están MAN, TCM, RAM, los códigos de modelo y lo que ya está bien", () => {
    for (const x of [id("MAN", "TGS 33.400 BL 6X4"), id("TCM", "TCM"), id("RAM", "Van 700 City 1,2"), id("Sinotruk", "T5G-340 MEC"), id("Volvo", "VM"), id(null, null)]) {
      expect(normalizarIdentidad(x)).toEqual(x)
    }
  })

  it("el año que ya tiene el vehículo manda sobre el del texto", () => {
    expect(normalizarIdentidad(id("Ford Cargo", "Cargo 2628, Año 2008", 2009))).toEqual(id("Ford", "Cargo 2628", 2009))
  })
})

let pg: PGlite
let db: DB
const ACTOR = { id: "u-admin", email: "admin@marcas.test" }

beforeEach(async () => {
  pg = new PGlite()
  db = drizzle(pg, { schema }) as unknown as DB
  testGlobal.__db = db
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await db.insert(schema.users).values({ id: ACTOR.id, name: "Admin", email: ACTOR.email, hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now })
  await db.insert(schema.worksites).values({ id: "ws", name: "Santa Fe", code: "FN-SF", isActive: true, createdAt: now, updatedAt: now })
  const [tipo] = await db.select({ id: schema.fuelEquipmentTypes.id }).from(schema.fuelEquipmentTypes).where(eq(schema.fuelEquipmentTypes.slug, "camion"))
  const marcas = ["Mercedes", "Mercedes-Benz", "Ford Cargo", "FOTON", "Caterpillar"]
  await db.insert(schema.mantBrands).values(marcas.map((name) => ({ id: "b-" + nameKey(name).replace(/\s/g, "-"), name, nameKey: nameKey(name) })))
  const vehiculos = [
    { code: "KA-1", brand: "M BENZ", model: "ATEGO", perfil: "b-mercedes" },
    { code: "KA-2", brand: "Mercedes-Benz", model: "2726", perfil: "b-mercedes-benz" },
    { code: "KA-3", brand: "Ford Cargo", model: "Cargo 2628, Año 2008", perfil: "b-ford-cargo" },
    { code: "KA-4", brand: "FORD", model: "2631", perfil: null },
    { code: "CR-1", brand: "CAT", model: "950 G", perfil: "b-caterpillar" },
    { code: "CA-1", brand: "Volvo", model: "VM", perfil: null },
  ]
  for (const [i, v] of vehiculos.entries()) {
    await db.insert(schema.fuelVehicles).values({ id: "v" + i, plate: "AB-10" + i, code: v.code, type: "camion", equipmentTypeId: tipo!.id, worksiteId: "ws", brand: v.brand, model: v.model })
    if (v.perfil) await db.insert(schema.mantEquipmentProfiles).values({ vehicleId: "v" + i, brandId: v.perfil } as typeof schema.mantEquipmentProfiles.$inferInsert)
  }
  await db.insert(schema.mantSchedules).values({ id: "sch", name: "Camiones", nameKey: "camiones", unit: "km", cyclic: true, version: 1 })
  await db.insert(schema.mantScheduleBrandRules).values([
    { id: "r1", scheduleId: "sch", sheetActivity: "Filtro caja", brandId: "b-mercedes", value: "A" },
    { id: "r2", scheduleId: "sch", sheetActivity: "Filtro caja", brandId: "b-ford-cargo", value: "X" },
  ])
}, 120_000)

afterEach(async () => { await pg.close(); testGlobal.__db = undefined })

const estado = async () => ({
  marcas: (await db.select({ id: schema.mantBrands.id, name: schema.mantBrands.name }).from(schema.mantBrands).orderBy(schema.mantBrands.name)),
  flota: (await db.select({ code: schema.fuelVehicles.code, brand: schema.fuelVehicles.brand, model: schema.fuelVehicles.model, year: schema.fuelVehicles.year }).from(schema.fuelVehicles).orderBy(schema.fuelVehicles.code)),
  perfiles: (await db.select({ v: schema.mantEquipmentProfiles.vehicleId, b: schema.mantEquipmentProfiles.brandId }).from(schema.mantEquipmentProfiles).orderBy(schema.mantEquipmentProfiles.vehicleId)),
  reglas: (await db.select({ id: schema.mantScheduleBrandRules.id, b: schema.mantScheduleBrandRules.brandId }).from(schema.mantScheduleBrandRules).orderBy(schema.mantScheduleBrandRules.id)),
})

describe("normalizarMarcas", () => {
  it("la simulación informa lo mismo que la aplicación y no escribe nada", async () => {
    const antes = await estado()
    const antesAudit = (await db.select().from(schema.auditLog)).length
    const sim = await normalizarMarcas(db, { actorEmail: ACTOR.email, dryRun: true })
    expect(await estado()).toEqual(antes)
    expect(await db.select().from(schema.auditLog)).toHaveLength(antesAudit)
    const app = await normalizarMarcas(db, { actorEmail: ACTOR.email, dryRun: false })
    expect({ ...app, modo: "simulacion" }).toEqual(sim)
  })

  it("funde Mercedes-Benz en Mercedes (que tiene las reglas), renombra el catálogo y alinea la flota", async () => {
    const previos = new Set((await db.select({ id: schema.auditLog.id }).from(schema.auditLog)).map((a) => a.id))
    const informe = await normalizarMarcas(db, { actorEmail: ACTOR.email, dryRun: false })
    const s = await estado()
    expect(s.marcas).toEqual([
      { id: "b-caterpillar", name: "Caterpillar" }, { id: "b-ford-cargo", name: "Ford" }, { id: "b-foton", name: "Foton" }, { id: "b-mercedes", name: "Mercedes-Benz" },
    ])
    expect(s.perfiles.map((p) => p.b)).toEqual(["b-mercedes", "b-mercedes", "b-ford-cargo", "b-caterpillar"])
    expect(s.reglas).toEqual([{ id: "r1", b: "b-mercedes" }, { id: "r2", b: "b-ford-cargo" }])
    expect(s.flota).toEqual([
      { code: "CA-1", brand: "Volvo", model: "VM", year: null },
      { code: "CR-1", brand: "Caterpillar", model: "950G", year: null },
      { code: "KA-1", brand: "Mercedes-Benz", model: "Atego", year: null },
      { code: "KA-2", brand: "Mercedes-Benz", model: "2726", year: null },
      { code: "KA-3", brand: "Ford", model: "Cargo 2628", year: 2008 },
      { code: "KA-4", brand: "Ford", model: "Cargo 2631", year: null },
    ])
    expect(informe.fusiones).toHaveLength(1)
    expect(informe.descalces).toEqual([])
    const audit = (await db.select({ id: schema.auditLog.id, t: schema.auditLog.entityType }).from(schema.auditLog)).filter((a) => !previos.has(a.id))
    // 1 fusión + 3 renombres (Mercedes, Ford Cargo, FOTON) + 4 vehículos + el resumen.
    expect(audit.map((a) => a.t).sort()).toEqual(["fleet_brand_normalization", ...Array(4).fill("fuel_vehicle"), ...Array(4).fill("mant_brand")])
  })

  it("una segunda corrida no cambia nada", async () => {
    await normalizarMarcas(db, { actorEmail: ACTOR.email, dryRun: false })
    const otra = await normalizarMarcas(db, { actorEmail: ACTOR.email, dryRun: true })
    expect([otra.vehiculos.length, otra.catalogo.length, otra.fusiones.length]).toEqual([0, 0, 0])
  })

  it("si las dos marcas a fundir tienen regla en el mismo punto, no escribe nada", async () => {
    await db.insert(schema.mantScheduleBrandRules).values({ id: "r3", scheduleId: "sch", sheetActivity: "Filtro caja", brandId: "b-mercedes-benz", value: "W" })
    const antes = await estado()
    await expect(normalizarMarcas(db, { actorEmail: ACTOR.email, dryRun: false })).rejects.toThrow(/No se puede fundir/)
    expect(await estado()).toEqual(antes)
  })

  it("exige un actor activo", async () => {
    await expect(normalizarMarcas(db, { actorEmail: "nadie@x.test", dryRun: true })).rejects.toThrow(/usuario activo/)
  })
})
