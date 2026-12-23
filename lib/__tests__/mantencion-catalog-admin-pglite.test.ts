import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/*
 * Administración de los catálogos de mantención contra Postgres de verdad: alta sin duplicar por
 * name_key, reactivación de una entrada inactiva, renombre con choque, baja que no toca al equipo que
 * ya la usa, conteo de usos, auditoría y la huella (ETag) del catálogo de la app. Los talleres (2026-12-17) llevan tipo
 * (propio o externo) y faena: alta con validaciones, reactivación sólo del mismo tipo, edición en una transacción y tipo fijo con uso.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))

const { createCatalogEntry, renameCatalogEntry, setCatalogEntryActive, listCatalogAdminRows, updateWorkshopEntry, workshopScopeError } = await import("@/lib/services/mantencion/catalog-admin")
const { listMantCatalogs, listOwnWorkshops, MANT_CATALOG_KEYS } = await import("@/lib/services/mantencion/catalogs")
const { catalogVersion } = await import("@/lib/services/mantencion/sync-catalog-version")

const actor = { userId: "u-jefe-cat", email: "jefe.catalogos@example.test" }
const viewer = { userId: actor.userId, email: actor.email, permissions: [] as string[], worksiteIds: [] as string[], isGlobal: true }

async function brandRow(name: string) {
  const rows = await testDb.select().from(schema.mantBrands).where(eq(schema.mantBrands.name, name))
  return rows[0]
}
async function audits(entityType: string, entityId: string) {
  const rows = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, entityType), eq(schema.auditLog.entityId, entityId)))
  // Los estados de la bitácora son jsonb; PGlite los devuelve como texto.
  return rows.map((row) => ({
    ...row,
    oldState: typeof row.oldState === "string" ? JSON.parse(row.oldState) : row.oldState,
    newState: typeof row.newState === "string" ? JSON.parse(row.newState) : row.newState,
  }))
}
/** Los talleres se dan de alta con su tipo; los demás catálogos, sólo con el nombre. */
const withKind = (catalog: string) => (catalog === "workshops" ? { kind: "externo" as const } : {})
async function idOf(result: Awaited<ReturnType<typeof createCatalogEntry>>): Promise<string> {
  if (!result.ok) throw new Error(`Alta fallida: ${result.message}`)
  return result.data.id
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({ id: actor.userId, name: "Jefatura Catálogos", email: actor.email, hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.worksites).values([
    { id: "ws-cat", name: "Faena catálogos", code: "FN-CAT", isActive: true },
    { id: "ws-cat-2", name: "Segunda faena", code: "FN-CA2", isActive: true },
    { id: "ws-cat-cerrada", name: "Faena cerrada", code: "FN-CCE", isActive: false },
  ])
  await testDb.insert(schema.fuelEquipmentTypes).values({ id: "t-cat", slug: "test-cat", name: "Camión (prueba)", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter" })
  await testDb.insert(schema.mantBrands).values({ id: "b-scania", name: "Scania", nameKey: "scania" })
  await testDb.insert(schema.fuelVehicles).values({ id: "veh-cat", plate: "GHJK34", code: "KA-900", type: "test-cat", equipmentTypeId: "t-cat", worksiteId: "ws-cat", isActive: true })
  await testDb.insert(schema.mantEquipmentProfiles).values({ vehicleId: "veh-cat", brandId: "b-scania" })
})

describe("alta", () => {
  it("crea la entrada con el nombre limpio, al final del orden, y la audita", async () => {
    const result = await createCatalogEntry({ catalog: "brands", name: "  Kia   Motors ", actor })
    expect(result).toMatchObject({ ok: true, data: { name: "Kia Motors", reactivated: false } })
    const id = await idOf(result)
    const row = await brandRow("Kia Motors")
    expect(row).toMatchObject({ id, nameKey: "kia motors", isActive: true, updatedBy: actor.userId })
    const [scania] = await testDb.select().from(schema.mantBrands).where(eq(schema.mantBrands.id, "b-scania"))
    expect(row!.sortOrder).toBeGreaterThan(scania!.sortOrder)
    const trail = await audits("mant_brand", id)
    expect(trail).toHaveLength(1)
    expect(trail[0]).toMatchObject({ action: "create", userId: actor.userId, entityCode: "Kia Motors" })
  })

  it("no duplica una entrada activa aunque cambien tildes, mayúsculas y espacios", async () => {
    const result = await createCatalogEntry({ catalog: "brands", name: "KIA motors", actor })
    expect(result).toMatchObject({ ok: false, field: "name" })
    expect(!result.ok && result.message).toContain("Ya existe una marca llamada «Kia Motors»")
    const all = await testDb.select().from(schema.mantBrands).where(eq(schema.mantBrands.nameKey, "kia motors"))
    expect(all).toHaveLength(1)
  })

  it("reactiva una inactiva con el mismo nombre en vez de duplicarla, y lo dice", async () => {
    const id = await idOf(await createCatalogEntry({ catalog: "workshops", name: "Taller Los Aromos", kind: "externo", actor }))
    await setCatalogEntryActive({ catalog: "workshops", id, active: false, actor })
    const again = await createCatalogEntry({ catalog: "workshops", name: "taller los aromos", kind: "externo", actor })
    expect(again).toMatchObject({ ok: true, data: { id, name: "Taller Los Aromos", reactivated: true } })
    expect(again.ok && again.message).toMatch(/ya existía desactivado|ya existía desactivada/)
    const rows = await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.nameKey, "taller los aromos"))
    expect(rows).toHaveLength(1)
    expect(rows[0]!.isActive).toBe(true)
    const trail = (await audits("mant_workshop", id)).map((row) => row.action).sort()
    expect(trail).toEqual(["create", "status_change", "status_change"])
  })

  it("valida el largo del nombre", async () => {
    expect(await createCatalogEntry({ catalog: "oils", name: " a ", actor })).toMatchObject({ ok: false, field: "name" })
    expect(await createCatalogEntry({ catalog: "oils", name: "x".repeat(81), actor })).toMatchObject({ ok: false, field: "name" })
    expect(await testDb.select().from(schema.mantOils)).toHaveLength(0)
  })

  it("funciona en los cinco catálogos", async () => {
    for (const catalog of MANT_CATALOG_KEYS) {
      expect(await createCatalogEntry({ catalog, name: `QA_${catalog}`, actor, ...withKind(catalog) })).toMatchObject({ ok: true })
    }
    const all = await listMantCatalogs({ includeInactive: true })
    for (const catalog of MANT_CATALOG_KEYS) expect(all[catalog].some((entry) => entry.name === `QA_${catalog}`)).toBe(true)
  })
})

describe("renombre", () => {
  it("cambia el nombre y su clave, y audita el antes y el después", async () => {
    const id = await idOf(await createCatalogEntry({ catalog: "brands", name: "Hyundai Motor", actor }))
    const renamed = await renameCatalogEntry({ catalog: "brands", id, name: " Hyundai ", actor })
    expect(renamed).toMatchObject({ ok: true, data: { id, name: "Hyundai" } })
    expect(await brandRow("Hyundai")).toMatchObject({ id, nameKey: "hyundai" })
    const trail = (await audits("mant_brand", id)).find((row) => row.action === "update")
    expect(trail).toMatchObject({ oldState: { name: "Hyundai Motor" }, newState: { name: "Hyundai" } })
  })

  it("rechaza un nombre que ya tiene otra entrada (también inactiva) y no cambia nada", async () => {
    const toyota = await idOf(await createCatalogEntry({ catalog: "brands", name: "Toyota", actor }))
    const other = await idOf(await createCatalogEntry({ catalog: "brands", name: "Maxus", actor }))
    await setCatalogEntryActive({ catalog: "brands", id: other, active: false, actor })
    const clash = await renameCatalogEntry({ catalog: "brands", id: toyota, name: "MAXUS", actor })
    expect(clash).toMatchObject({ ok: false, field: "name" })
    expect(!clash.ok && clash.message).toContain("«Maxus»")
    expect(await brandRow("Toyota")).toMatchObject({ id: toyota, nameKey: "toyota" })
  })

  it("permite cambiar sólo la grafía del mismo nombre (tildes, mayúsculas)", async () => {
    const id = await idOf(await createCatalogEntry({ catalog: "workshops", name: "taller cholguan", kind: "externo", actor }))
    expect(await renameCatalogEntry({ catalog: "workshops", id, name: "Taller Cholguán", actor })).toMatchObject({ ok: true, data: { name: "Taller Cholguán" } })
    const [row] = await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.id, id))
    expect(row).toMatchObject({ name: "Taller Cholguán", nameKey: "taller cholguan" })
  })

  it("avisa si la entrada ya no existe", async () => {
    expect(await renameCatalogEntry({ catalog: "brands", id: "no-existe", name: "Algo", actor })).toMatchObject({ ok: false })
  })
})

describe("baja y alta", () => {
  it("desactivar no toca al equipo que usa la marca; sigue ligado y la lista ya no la ofrece", async () => {
    const result = await setCatalogEntryActive({ catalog: "brands", id: "b-scania", active: false, actor })
    expect(result).toMatchObject({ ok: true, data: { isActive: false } })
    const [profile] = await testDb.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, "veh-cat"))
    expect(profile!.brandId).toBe("b-scania")
    expect((await listMantCatalogs()).brands.some((brand) => brand.id === "b-scania")).toBe(false)
    expect((await listMantCatalogs({ includeInactive: true })).brands.some((brand) => brand.id === "b-scania")).toBe(true)
    const trail = (await audits("mant_brand", "b-scania")).find((row) => row.action === "status_change")
    expect(trail).toMatchObject({ oldState: { isActive: true }, newState: { isActive: false } })

    expect(await setCatalogEntryActive({ catalog: "brands", id: "b-scania", active: true, actor })).toMatchObject({ ok: true, data: { isActive: true } })
    expect((await listMantCatalogs()).brands.some((brand) => brand.id === "b-scania")).toBe(true)
  })

  it("repetir el mismo estado es inocuo y no escribe otra fila de auditoría", async () => {
    const before = (await audits("mant_brand", "b-scania")).length
    expect(await setCatalogEntryActive({ catalog: "brands", id: "b-scania", active: true, actor })).toMatchObject({ ok: true })
    expect((await audits("mant_brand", "b-scania")).length).toBe(before)
  })

  it("una entrada inexistente se informa, no se inventa", async () => {
    expect(await setCatalogEntryActive({ catalog: "oils", id: "no-existe", active: false, actor })).toMatchObject({ ok: false })
  })
})

describe("usos", () => {
  it("cuenta los equipos de una marca y deja los aceites sin conteo", async () => {
    const brands = await listCatalogAdminRows("brands")
    expect(brands.find((brand) => brand.id === "b-scania")).toMatchObject({ usage: 1, usageText: "1 equipo" })
    expect(brands.find((brand) => brand.name === "Kia Motors")).toMatchObject({ usage: 0, usageText: "" })
    const oils = await listCatalogAdminRows("oils")
    expect(oils.length).toBeGreaterThan(0)
    expect(oils.every((oil) => oil.usage === null)).toBe(true)
  })

  it("incluye inactivas y los otros catálogos devuelven cero usos", async () => {
    const workshops = await listCatalogAdminRows("workshops")
    expect(workshops.length).toBeGreaterThan(0)
    expect(workshops.every((entry) => entry.usage === 0)).toBe(true)
    for (const key of ["drivers", "workTypes"] as const) {
      expect((await listCatalogAdminRows(key)).every((entry) => entry.usage === 0)).toBe(true)
    }
  })
})

describe("huella (ETag) del catálogo de la app", () => {
  it("cambia con un alta, un renombre y una baja en cada una de las cinco tablas", async () => {
    for (const catalog of MANT_CATALOG_KEYS) {
      const v0 = await catalogVersion(viewer, "todos")
      await new Promise((resolve) => setTimeout(resolve, 5))
      const id = await idOf(await createCatalogEntry({ catalog, name: `Huella ${catalog}`, actor, ...withKind(catalog) }))
      const v1 = await catalogVersion(viewer, "todos")
      expect(v1, `alta en ${catalog}`).not.toBe(v0)
      await new Promise((resolve) => setTimeout(resolve, 5))
      await renameCatalogEntry({ catalog, id, name: `Huella ${catalog} 2`, actor })
      const v2 = await catalogVersion(viewer, "todos")
      expect(v2, `renombre en ${catalog}`).not.toBe(v1)
      await new Promise((resolve) => setTimeout(resolve, 5))
      await setCatalogEntryActive({ catalog, id, active: false, actor })
      const v3 = await catalogVersion(viewer, "todos")
      expect(v3, `baja en ${catalog}`).not.toBe(v2)
    }
  })
})

describe("renombre de una marca y la flota (UI-CAT-2)", () => {
  it("cambia la marca de la flota de los equipos enlazados que llevan el nombre viejo, y en la misma transacción lo audita", async () => {
    const id = await idOf(await createCatalogEntry({ catalog: "brands", name: "Marca Flota Vieja", actor }))
    const fleet = [
      { id: "fv-cat-1", code: "KA-CAT-1", plate: "CAT-0001", brand: "Marca Flota Vieja", linked: true },
      { id: "fv-cat-2", code: "KA-CAT-2", plate: "CAT-0002", brand: "marca flota vieja", linked: true },
      { id: "fv-cat-3", code: "KA-CAT-3", plate: "CAT-0003", brand: "Alias de la flota", linked: true },
      { id: "fv-cat-4", code: "KA-CAT-4", plate: "CAT-0004", brand: "Marca Flota Vieja", linked: false },
    ]
    await testDb.insert(schema.fuelVehicles).values(fleet.map((row) => ({
      id: row.id, code: row.code, plate: row.plate, type: "test-cat", equipmentTypeId: "t-cat", worksiteId: "ws-cat", isActive: true, brand: row.brand,
    })))
    await testDb.insert(schema.mantEquipmentProfiles).values(fleet.filter((row) => row.linked).map((row) => ({ vehicleId: row.id, brandId: id })))

    const renamed = await renameCatalogEntry({ catalog: "brands", id, name: "Marca Flota Nueva", actor })
    expect(renamed).toMatchObject({ ok: true, data: { name: "Marca Flota Nueva" } })
    expect(renamed.ok && renamed.message).toContain("La marca cambió en 2 equipos de la flota.")

    const brands = Object.fromEntries(
      (await testDb.select().from(schema.fuelVehicles)).filter((row) => row.id.startsWith("fv-cat-")).map((row) => [row.id, row.brand]),
    )
    // Los enlazados con el nombre viejo cambian; el alias de la flota y el equipo sin enlace no se pisan.
    expect(brands).toEqual({
      "fv-cat-1": "Marca Flota Nueva", "fv-cat-2": "Marca Flota Nueva", "fv-cat-3": "Alias de la flota", "fv-cat-4": "Marca Flota Vieja",
    })
    const trail = (await audits("mant_brand", id)).find((row) => row.action === "update")
    expect(trail).toMatchObject({ oldState: { name: "Marca Flota Vieja" }, newState: { name: "Marca Flota Nueva", fleetVehicles: ["KA-CAT-1", "KA-CAT-2"] } })
  })

  it("si ningún equipo lleva ese nombre, no toca la flota y el mensaje no lo menciona", async () => {
    const id = await idOf(await createCatalogEntry({ catalog: "brands", name: "Marca Sin Flota", actor }))
    const renamed = await renameCatalogEntry({ catalog: "brands", id, name: "Marca Sin Flota Dos", actor })
    expect(renamed).toMatchObject({ ok: true, message: "Renombrada a «Marca Sin Flota Dos»." })
    const trail = (await audits("mant_brand", id)).find((row) => row.action === "update")
    expect(trail?.newState).toEqual({ name: "Marca Sin Flota Dos" })
  })
})

// ── Talleres: tipo y faena (2026-12-17) ──────────────────────────────────────────────────────────────────────────────

const SNAPSHOT = { code: "KA-900", plate: "GHJK34", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Faena catálogos", unit: "km" as const }

async function workshopRow(id: string) {
  const [row] = await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.id, id))
  return row
}
async function workshopRows(id: string) {
  return (await listCatalogAdminRows("workshops")).find((row) => row.id === id)
}
async function createWorkshop(name: string, kind: "interno" | "externo", worksiteId: string | null = null) {
  return idOf(await createCatalogEntry({ catalog: "workshops", name, kind, worksiteId, actor }))
}

describe("talleres · alta con tipo y faena", () => {
  it("un taller propio con faena queda ligado a ella, se audita con su tipo y su faena, y sale en la lista de propios", async () => {
    const result = await createCatalogEntry({ catalog: "workshops", name: " Taller   Biodiversa ", kind: "interno", worksiteId: "ws-cat", actor })
    expect(result).toMatchObject({ ok: true, message: "Agregado «Taller Biodiversa».", data: { name: "Taller Biodiversa", reactivated: false } })
    const id = await idOf(result)
    expect(await workshopRow(id)).toMatchObject({ kind: "interno", worksiteId: "ws-cat", nameKey: "taller biodiversa", isActive: true, updatedBy: actor.userId })
    const [trail] = await audits("mant_workshop", id)
    expect(trail).toMatchObject({ action: "create", entityCode: "Taller Biodiversa", newState: { kind: "interno", worksiteId: "ws-cat", name: "Taller Biodiversa" } })
    expect((await listOwnWorkshops()).find((entry) => entry.id === id)).toMatchObject({ worksiteId: "ws-cat", worksiteName: "Faena catálogos" })
    // `workshops` del catálogo trae sólo externos: el propio no se mezcla con ellos.
    expect((await listMantCatalogs({ includeInactive: true })).workshops.some((entry) => entry.id === id)).toBe(false)
  })

  it("un taller propio puede quedar suelto (sin faena)", async () => {
    const id = await idOf(await createCatalogEntry({ catalog: "workshops", name: "Taller Suelto A", kind: "interno", worksiteId: null, actor }))
    expect(await workshopRow(id)).toMatchObject({ kind: "interno", worksiteId: null })
    // La faena también puede venir omitida.
    const other = await idOf(await createCatalogEntry({ catalog: "workshops", name: "Taller Suelto B", kind: "interno", actor }))
    expect(await workshopRow(other)).toMatchObject({ kind: "interno", worksiteId: null })
  })

  it("un taller externo no lleva faena y sale en la lista de externos", async () => {
    const id = await idOf(await createCatalogEntry({ catalog: "workshops", name: "Maestranza Ejemplo", kind: "externo", worksiteId: null, actor }))
    expect(await workshopRow(id)).toMatchObject({ kind: "externo", worksiteId: null })
    expect((await listMantCatalogs()).workshops.some((entry) => entry.id === id)).toBe(true)
    expect((await listOwnWorkshops({ includeInactive: true })).some((entry) => entry.id === id)).toBe(false)
  })

  it("rechaza un externo con faena y no crea nada", async () => {
    const result = await createCatalogEntry({ catalog: "workshops", name: "Externo Con Faena", kind: "externo", worksiteId: "ws-cat", actor })
    expect(result).toEqual({ ok: false, field: "worksiteId", message: "Un taller externo no lleva faena." })
    expect(await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.nameKey, "externo con faena"))).toHaveLength(0)
  })

  it("rechaza una faena inactiva o que no existe", async () => {
    const closed = await createCatalogEntry({ catalog: "workshops", name: "Taller En Faena Cerrada", kind: "interno", worksiteId: "ws-cat-cerrada", actor })
    expect(closed).toMatchObject({ ok: false, field: "worksiteId" })
    expect(!closed.ok && closed.message).toContain("«Faena cerrada» está inactiva")
    const missing = await createCatalogEntry({ catalog: "workshops", name: "Taller En Faena Fantasma", kind: "interno", worksiteId: "ws-no-existe", actor })
    expect(missing).toMatchObject({ ok: false, field: "worksiteId" })
    expect(await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.nameKey, "taller en faena cerrada"))).toHaveLength(0)
    expect(await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.nameKey, "taller en faena fantasma"))).toHaveLength(0)
  })

  it("el tipo es obligatorio: sin él, o con uno desconocido, rechaza en el campo «kind»", async () => {
    expect(await createCatalogEntry({ catalog: "workshops", name: "Taller Sin Tipo", actor })).toEqual({ ok: false, field: "kind", message: "Elige si el taller es propio o externo." })
    expect(await createCatalogEntry({ catalog: "workshops", name: "Taller Tipo Raro", kind: "propio" as never, actor })).toMatchObject({ ok: false, field: "kind" })
    expect(await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.nameKey, "taller sin tipo"))).toHaveLength(0)
  })

  it("el nombre se valida igual que en los demás catálogos (largo y choque por name_key)", async () => {
    expect(await createCatalogEntry({ catalog: "workshops", name: " a ", kind: "externo", actor })).toMatchObject({ ok: false, field: "name" })
    const clash = await createCatalogEntry({ catalog: "workshops", name: "TALLER BIODIVERSA", kind: "interno", worksiteId: "ws-cat", actor })
    expect(clash).toMatchObject({ ok: false, field: "name" })
    expect(!clash.ok && clash.message).toContain("Ya existe un taller llamado «Taller Biodiversa». Ya está disponible.")
    // Un nombre activo de otro tipo lo dice, en vez de prometer que «ya está disponible».
    const otherKind = await createCatalogEntry({ catalog: "workshops", name: "maestranza ejemplo", kind: "interno", actor })
    expect(otherKind).toEqual({ ok: false, field: "name", message: "Ya existe un taller externo llamado «Maestranza Ejemplo». Usa otro nombre." })
  })

  it("«Taller interno» está reservado (es como se ve un ingreso propio sin taller): no se crea, edita ni renombra hacia él", async () => {
    const reserved = "«Taller interno» está reservado: así se muestran los ingresos propios sin taller asignado. Elige otro nombre."
    expect(await createCatalogEntry({ catalog: "workshops", name: "taller  INTERNO", kind: "interno", actor })).toEqual({ ok: false, field: "name", message: reserved })
    expect(await createCatalogEntry({ catalog: "workshops", name: "Taller Interno", kind: "externo", actor })).toEqual({ ok: false, field: "name", message: reserved })
    const id = await createWorkshop("Taller Casi Interno", "interno", "ws-cat")
    expect(await updateWorkshopEntry({ id, name: "Taller interno", actor })).toEqual({ ok: false, field: "name", message: reserved })
    expect(await renameCatalogEntry({ catalog: "workshops", id, name: "Taller Interno", actor })).toEqual({ ok: false, field: "name", message: reserved })
    expect(await testDb.select().from(schema.mantWorkshops).where(eq(schema.mantWorkshops.nameKey, "taller interno"))).toHaveLength(0)
    // En otro catálogo el nombre no está reservado.
    expect(await createCatalogEntry({ catalog: "workTypes", name: "Taller interno", actor })).toMatchObject({ ok: true })
  })

  it("reactivar por nombre un taller desactivado del mismo tipo lo reactiva y toma la faena pedida, con su antes y después", async () => {
    const id = await createWorkshop("Taller Reactivable", "interno", "ws-cat")
    await setCatalogEntryActive({ catalog: "workshops", id, active: false, actor })
    const again = await createCatalogEntry({ catalog: "workshops", name: "taller reactivable", kind: "interno", worksiteId: "ws-cat-2", actor })
    expect(again).toMatchObject({ ok: true, data: { id, name: "Taller Reactivable", reactivated: true } })
    expect(again.ok && again.message).toContain("ya existía desactivado")
    expect(await workshopRow(id)).toMatchObject({ isActive: true, kind: "interno", worksiteId: "ws-cat-2" })
    const reactivation = (await audits("mant_workshop", id)).filter((row) => row.action === "status_change").at(-1)
    expect(reactivation).toMatchObject({
      oldState: { isActive: false, kind: "interno", worksiteId: "ws-cat" },
      newState: { isActive: true, kind: "interno", worksiteId: "ws-cat-2" },
    })
    // Pidiéndolo suelto, queda suelto.
    await setCatalogEntryActive({ catalog: "workshops", id, active: false, actor })
    await createCatalogEntry({ catalog: "workshops", name: "Taller Reactivable", kind: "interno", worksiteId: null, actor })
    expect(await workshopRow(id)).toMatchObject({ isActive: true, worksiteId: null })
  })

  it("reactivar por nombre uno desactivado de OTRO tipo se rechaza con el aviso y no cambia nada", async () => {
    const externo = await createWorkshop("Maestranza Dormida", "externo")
    await setCatalogEntryActive({ catalog: "workshops", id: externo, active: false, actor })
    const asOwn = await createCatalogEntry({ catalog: "workshops", name: "Maestranza Dormida", kind: "interno", worksiteId: "ws-cat", actor })
    expect(asOwn).toEqual({
      ok: false,
      field: "name",
      message: "Ya existe un taller externo desactivado llamado «Maestranza Dormida». Reactívalo desde la lista o usa otro nombre.",
    })
    expect(await workshopRow(externo)).toMatchObject({ isActive: false, kind: "externo", worksiteId: null })

    const propio = await createWorkshop("Taller Propio Dormido", "interno", "ws-cat")
    await setCatalogEntryActive({ catalog: "workshops", id: propio, active: false, actor })
    const asExternal = await createCatalogEntry({ catalog: "workshops", name: "Taller Propio Dormido", kind: "externo", actor })
    expect(asExternal).toEqual({
      ok: false,
      field: "name",
      message: "Ya existe un taller propio desactivado llamado «Taller Propio Dormido». Reactívalo desde la lista o usa otro nombre.",
    })
    expect(await workshopRow(propio)).toMatchObject({ isActive: false, kind: "interno", worksiteId: "ws-cat" })
  })

  it("una faena inactiva se rechaza antes de reactivar (el taller no cambia)", async () => {
    const id = await createWorkshop("Taller Reactivable Cerrada", "interno", "ws-cat")
    await setCatalogEntryActive({ catalog: "workshops", id, active: false, actor })
    expect(await createCatalogEntry({ catalog: "workshops", name: "Taller Reactivable Cerrada", kind: "interno", worksiteId: "ws-cat-cerrada", actor })).toMatchObject({ ok: false, field: "worksiteId" })
    expect(await workshopRow(id)).toMatchObject({ isActive: false, worksiteId: "ws-cat" })
  })

  it("las marcas, conductores, tipos de trabajo y aceites ignoran el tipo y la faena", async () => {
    const id = await idOf(await createCatalogEntry({ catalog: "oils", name: "Aceite Ignora Tipo", kind: "interno", worksiteId: "ws-cat", actor }))
    expect(id).toBeTruthy()
    const rows = await listCatalogAdminRows("oils")
    expect(rows.every((row) => row.kind === undefined && row.worksiteId === undefined && row.worksiteName === undefined)).toBe(true)
  })
})

describe("talleres · filas de la administración", () => {
  it("cada taller trae su tipo y su faena (el propio suelto y el externo, sin faena)", async () => {
    const own = await createWorkshop("Taller Fila Propio", "interno", "ws-cat-2")
    const loose = await createWorkshop("Taller Fila Suelto", "interno")
    const external = await createWorkshop("Maestranza Fila", "externo")
    expect(await workshopRows(own)).toMatchObject({ name: "Taller Fila Propio", isActive: true, kind: "interno", worksiteId: "ws-cat-2", worksiteName: "Segunda faena", usage: 0 })
    expect(await workshopRows(loose)).toMatchObject({ kind: "interno", worksiteId: null, worksiteName: null })
    expect(await workshopRows(external)).toMatchObject({ kind: "externo", worksiteId: null, worksiteName: null })
  })

  it("incluye los talleres desactivados, propios y externos", async () => {
    const id = await createWorkshop("Taller Fila Inactivo", "interno", "ws-cat")
    await setCatalogEntryActive({ catalog: "workshops", id, active: false, actor })
    expect(await workshopRows(id)).toMatchObject({ isActive: false, kind: "interno" })
  })

  it("los demás catálogos conservan su forma: sin tipo ni faena", async () => {
    for (const key of ["brands", "drivers", "workTypes"] as const) {
      for (const row of await listCatalogAdminRows(key)) {
        expect(Object.keys(row)).not.toContain("kind")
        expect(Object.keys(row)).not.toContain("worksiteId")
      }
    }
  })
})

describe("talleres · faena cerrada", () => {
  it("un taller propio cuya faena cerró deja de ofrecerse aunque siga activo; la administración lo marca; suelto, vuelve", async () => {
    // Una faena cerrada no recibe talleres nuevos: el taller se crea con la faena abierta y la faena cierra después.
    await testDb.insert(schema.worksites).values({ id: "ws-cat-cierra", name: "Faena que cierra", code: "FN-CCI", isActive: true })
    const own = await createWorkshop("Taller De Faena Que Cierra", "interno", "ws-cat-cierra")
    const loose = await createWorkshop("Taller Suelto Ofrecido", "interno")
    expect((await listOwnWorkshops()).map((entry) => entry.id)).toEqual(expect.arrayContaining([own, loose]))

    await testDb.update(schema.worksites).set({ isActive: false }).where(eq(schema.worksites.id, "ws-cat-cierra"))
    const offered = (await listOwnWorkshops()).map((entry) => entry.id)
    expect(offered).not.toContain(own)
    expect(offered).toContain(loose)
    // Para filtrar lo ya registrado sigue estando, con la faena marcada como cerrada.
    expect((await listOwnWorkshops({ includeInactive: true })).find((entry) => entry.id === own))
      .toMatchObject({ isActive: true, worksiteId: "ws-cat-cierra", worksiteName: "Faena que cierra", worksiteIsActive: false })
    expect(await workshopRows(own)).toMatchObject({ isActive: true, worksiteName: "Faena que cierra", worksiteIsActive: false })
    expect(await workshopRows(loose)).toMatchObject({ worksiteId: null, worksiteIsActive: null })

    // La jefatura lo deja suelto (la faena sin cambios no se le exige activa): se vuelve a ofrecer.
    expect(await updateWorkshopEntry({ id: own, name: "Taller De Faena Que Cierra", worksiteId: null, actor })).toMatchObject({ ok: true })
    expect((await listOwnWorkshops()).map((entry) => entry.id)).toContain(own)
  })
})

describe("talleres · edición (nombre, faena y tipo en una transacción)", () => {
  it("cambia nombre y faena a la vez y audita el antes y el después", async () => {
    const id = await createWorkshop("Taller Edit Uno", "interno", "ws-cat")
    const before = (await workshopRow(id))!
    await new Promise((resolve) => setTimeout(resolve, 5))
    const result = await updateWorkshopEntry({ id, name: " Taller  Edit Dos ", kind: "interno", worksiteId: "ws-cat-2", actor })
    expect(result).toMatchObject({ ok: true, message: "«Taller Edit Dos» actualizado.", data: { id, name: "Taller Edit Dos", kind: "interno", worksiteId: "ws-cat-2" } })
    const after = (await workshopRow(id))!
    expect(after).toMatchObject({ name: "Taller Edit Dos", nameKey: "taller edit dos", kind: "interno", worksiteId: "ws-cat-2", updatedBy: actor.userId })
    expect(after.updatedAt > before.updatedAt).toBe(true)
    const trail = (await audits("mant_workshop", id)).find((row) => row.action === "update")
    expect(trail).toMatchObject({
      entityCode: "Taller Edit Dos",
      oldState: { name: "Taller Edit Uno", kind: "interno", worksiteId: "ws-cat" },
      newState: { name: "Taller Edit Dos", kind: "interno", worksiteId: "ws-cat-2" },
    })
  })

  it("una faena puede quedar en «ninguna» (taller suelto) y volver a una faena", async () => {
    const id = await createWorkshop("Taller Edit Suelto", "interno", "ws-cat")
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Suelto", kind: "interno", worksiteId: null, actor })).toMatchObject({ ok: true, data: { worksiteId: null } })
    expect(await workshopRow(id)).toMatchObject({ worksiteId: null })
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Suelto", worksiteId: "ws-cat-2", actor })).toMatchObject({ ok: true, data: { worksiteId: "ws-cat-2" } })
    expect(await workshopRow(id)).toMatchObject({ kind: "interno", worksiteId: "ws-cat-2" })
  })

  it("sin cambios no escribe ni audita", async () => {
    const id = await createWorkshop("Taller Edit Igual", "interno", "ws-cat")
    const trailBefore = (await audits("mant_workshop", id)).length
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Igual", kind: "interno", worksiteId: "ws-cat", actor })).toMatchObject({ ok: true, message: "No hubo cambios." })
    expect((await audits("mant_workshop", id)).length).toBe(trailBefore)
  })

  it("permite cambiar sólo la grafía del nombre y rechaza el de otro taller (también desactivado)", async () => {
    const id = await createWorkshop("taller edit grafia", "interno", "ws-cat")
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Grafía", actor })).toMatchObject({ ok: true, data: { name: "Taller Edit Grafía" } })
    const other = await createWorkshop("Taller Edit Ocupado", "externo")
    await setCatalogEntryActive({ catalog: "workshops", id: other, active: false, actor })
    const clash = await updateWorkshopEntry({ id, name: "TALLER EDIT OCUPADO", actor })
    expect(clash).toMatchObject({ ok: false, field: "name" })
    expect(!clash.ok && clash.message).toContain("Ya existe un taller llamado «Taller Edit Ocupado».")
    expect(await workshopRow(id)).toMatchObject({ name: "Taller Edit Grafía", nameKey: "taller edit grafia" })
  })

  it("exige una faena activa al cambiarla, pero no vuelve a exigirla si no cambia (la faena pudo cerrar después)", async () => {
    const id = await createWorkshop("Taller Edit Faena Cierra", "interno", "ws-cat")
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Faena Cierra", worksiteId: "ws-cat-cerrada", actor })).toMatchObject({ ok: false, field: "worksiteId" })
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Faena Cierra", worksiteId: "ws-no-existe", actor })).toMatchObject({ ok: false, field: "worksiteId" })
    expect(await workshopRow(id)).toMatchObject({ worksiteId: "ws-cat" })

    // La faena cierra DESPUÉS de asignarla: renombrar el taller (con la misma faena) sigue siendo posible.
    const stuck = await createWorkshop("Taller Edit Faena Cerró", "interno", "ws-cat-2")
    await testDb.update(schema.worksites).set({ isActive: false }).where(eq(schema.worksites.id, "ws-cat-2"))
    try {
      expect(await updateWorkshopEntry({ id: stuck, name: "Taller Edit Faena Cerró Renombrado", worksiteId: "ws-cat-2", actor })).toMatchObject({ ok: true, data: { worksiteId: "ws-cat-2" } })
    } finally {
      await testDb.update(schema.worksites).set({ isActive: true }).where(eq(schema.worksites.id, "ws-cat-2"))
    }
  })

  it("un taller externo no acepta faena; al pasar a externo la faena queda en null", async () => {
    const external = await createWorkshop("Maestranza Edit", "externo")
    expect(await updateWorkshopEntry({ id: external, name: "Maestranza Edit", worksiteId: "ws-cat", actor })).toEqual({ ok: false, field: "worksiteId", message: "Un taller externo no lleva faena." })
    const own = await createWorkshop("Taller Edit A Externo", "interno", "ws-cat")
    expect(await updateWorkshopEntry({ id: own, name: "Taller Edit A Externo", kind: "externo", worksiteId: "ws-cat", actor })).toMatchObject({ ok: false, field: "worksiteId" })
    // Sin faena en la petición (o en null), pasa a externo y la faena que tenía queda en null.
    expect(await updateWorkshopEntry({ id: own, name: "Taller Edit A Externo", kind: "externo", actor })).toMatchObject({ ok: true, data: { kind: "externo", worksiteId: null } })
    expect(await workshopRow(own)).toMatchObject({ kind: "externo", worksiteId: null })
  })

  it("sin uso el tipo cambia en las dos direcciones, y la lista de propios y la de externos lo siguen", async () => {
    const id = await createWorkshop("Taller Edit Tipo Libre", "externo")
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Tipo Libre", kind: "interno", worksiteId: "ws-cat", actor })).toMatchObject({ ok: true, data: { kind: "interno", worksiteId: "ws-cat" } })
    expect((await listOwnWorkshops()).some((entry) => entry.id === id)).toBe(true)
    expect((await listMantCatalogs()).workshops.some((entry) => entry.id === id)).toBe(false)
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Tipo Libre", kind: "externo", worksiteId: null, actor })).toMatchObject({ ok: true, data: { kind: "externo", worksiteId: null } })
    expect((await listMantCatalogs()).workshops.some((entry) => entry.id === id)).toBe(true)
    const trail = (await audits("mant_workshop", id)).filter((row) => row.action === "update")
    expect(trail).toHaveLength(2)
    expect(trail[0]).toMatchObject({ oldState: { kind: "externo" }, newState: { kind: "interno" } })
  })

  it("con uso el tipo no cambia y no se guarda nada del resto (una OT propia lo usa)", async () => {
    const id = await createWorkshop("Taller Edit Con OT", "interno", "ws-cat")
    await testDb.insert(schema.mantWorkOrders).values({
      id: "ot-cat-usa-propio", folio: "OT-CAT-USA-1", vehicleId: "veh-cat", worksiteId: "ws-cat", equipmentSnapshot: SNAPSHOT,
      repair: true, maintenance: false, requestDate: "2026-12-17", requestedByUserId: actor.userId, requesterName: "Solicitante",
      repairDescription: "Prueba de uso", workshopKind: "interno", workshopId: id, workshopName: "Taller Edit Con OT",
    })
    expect(await workshopRows(id)).toMatchObject({ usage: 1, usageText: "1 OT" })
    const trailBefore = (await audits("mant_workshop", id)).length
    const result = await updateWorkshopEntry({ id, name: "Taller Edit Con OT Otro Nombre", kind: "externo", worksiteId: null, actor })
    expect(result).toEqual({ ok: false, field: "kind", message: "El tipo no cambia: el taller ya tiene uso." })
    // Una sola transacción: ni el nombre ni la faena cambiaron, y no hay auditoría de más.
    expect(await workshopRow(id)).toMatchObject({ name: "Taller Edit Con OT", kind: "interno", worksiteId: "ws-cat" })
    expect((await audits("mant_workshop", id)).length).toBe(trailBefore)
    // Con el tipo igual, sí se edita (nombre y faena).
    expect(await updateWorkshopEntry({ id, name: "Taller Edit Con OT Renombrado", kind: "interno", worksiteId: "ws-cat-2", actor })).toMatchObject({ ok: true })
    expect(await workshopRow(id)).toMatchObject({ name: "Taller Edit Con OT Renombrado", worksiteId: "ws-cat-2" })
  })

  it("con uso el tipo no cambia (una correctiva de un taller externo lo usa)", async () => {
    const id = await createWorkshop("Maestranza Edit Con Registro", "externo")
    await testDb.insert(schema.mantRecords).values({
      id: "rec-cat-usa-externo", folio: "MR-CAT-USA-1", kind: "C", vehicleId: "veh-cat", equipmentSnapshot: SNAPSHOT, worksiteId: "ws-cat",
      reading: 10_000, unit: "km", workDate: "2026-12-17", registeredBy: actor.userId,
      executorKind: "externo", executorWorkshopId: id, executorName: "Maestranza Edit Con Registro",
      signedAt: "2026-12-17T15:00:00Z", receivedAt: "2026-12-17T15:00:00Z",
    })
    expect(await workshopRows(id)).toMatchObject({ usage: 1, usageText: "1 registro" })
    expect(await updateWorkshopEntry({ id, name: "Maestranza Edit Con Registro", kind: "interno", actor })).toMatchObject({ ok: false, field: "kind", message: "El tipo no cambia: el taller ya tiene uso." })
    expect(await workshopRow(id)).toMatchObject({ kind: "externo" })
  })

  it("una entrada inexistente se informa", async () => {
    expect(await updateWorkshopEntry({ id: "no-existe", name: "Algo Nuevo", actor })).toEqual({ ok: false, message: "Ese taller ya no existe. Recarga la página." })
  })

  it("cada cambio sube la huella (ETag) del catálogo de la app", async () => {
    const id = await createWorkshop("Taller Edit Huella", "interno", "ws-cat")
    const v0 = await catalogVersion(viewer, "todos")
    await new Promise((resolve) => setTimeout(resolve, 5))
    await updateWorkshopEntry({ id, name: "Taller Edit Huella", worksiteId: "ws-cat-2", actor })
    expect(await catalogVersion(viewer, "todos")).not.toBe(v0)
  })
})

describe("alcance de los talleres propios", () => {
  it("cierra el taller de otra faena, por id o por nombre, y el destino ajeno; sueltos y externos son comunes", async () => {
    const own = await createWorkshop("Taller Alcance Propio", "interno", "ws-cat")
    const foreign = await createWorkshop("Taller Alcance Ajeno", "interno", "ws-cat-2")
    const external = await createWorkshop("Maestranza Alcance", "externo")
    const scope = ["ws-cat"]
    expect(await workshopScopeError(scope, { id: own })).toBeNull()
    expect(await workshopScopeError(scope, { id: external })).toBeNull()
    expect(await workshopScopeError(scope, { id: foreign })).toMatchObject({ ok: false })
    expect(await workshopScopeError(scope, { name: "taller  alcance ajeno", worksiteId: "ws-cat" })).toMatchObject({ ok: false })
    expect(await workshopScopeError(scope, { id: own, worksiteId: "ws-cat-2" })).toMatchObject({ ok: false, field: "worksiteId" })
    expect(await workshopScopeError("all", { id: foreign, worksiteId: "ws-cat-2" })).toBeNull()
  })
})
