import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { nameKey } from "@/lib/mantencion/normalize"
import { todayInChile } from "@/lib/utils"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * El dibujo de cada equipo en la lista de Flota (`getFleetOverviewPage`, 2026-12-31): la clave que elige el dibujo de su modelo sale
 * de la marca y características de Mantención —cuando el equipo tiene perfil— y, si no, de la marca y el modelo de la flota.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { getUserRbacById } = await import("@/lib/auth/rbac")
const { getFleetOverviewPage } = await import("@/lib/services/fleet")

async function sessionOf(userId: string): Promise<Session> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session
}

/** «Mercedes» no viene en los fixtures de Mantención: esta prueba lo da de alta. */
const BRAND_MERCEDES = "b-mercedes"
const today = todayInChile()
const dates = { today, warningWindowEnd: today }

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  await testDb.insert(schema.mantBrands).values({ id: BRAND_MERCEDES, name: "Mercedes", nameKey: nameKey("Mercedes") })

  // Perfil de la misma marca que el padrón, con la carrocería entre sus características.
  await testDb.update(schema.fuelVehicles).set({ brand: "Mercedes", model: "2726", year: 2012 }).where(eq(schema.fuelVehicles.id, IDS.truckBio))
  await testDb.update(schema.mantEquipmentProfiles).set({ brandId: BRAND_MERCEDES, features: ["ampliroll"] }).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))
  // Perfil con otra marca de la lista de Mantención: manda la del perfil (Scania), no la del padrón (Mercedes).
  await testDb.update(schema.fuelVehicles).set({ brand: "Mercedes", model: "P 410 B", year: 2023 }).where(eq(schema.fuelVehicles.id, IDS.truckCho))
  await testDb.update(schema.mantEquipmentProfiles).set({ brandId: IDS.brandScania, features: ["ampliroll"] }).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckCho))
  // Equipo sin perfil en Mantención: con la marca y el modelo de la flota alcanza para su dibujo.
  await testDb.delete(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckAra))
  await testDb.update(schema.fuelVehicles).set({ brand: "Mercedes", model: "2428 K", year: 2006 }).where(eq(schema.fuelVehicles.id, IDS.truckAra))
})

type Rows = Awaited<ReturnType<typeof getFleetOverviewPage>>["rows"]
const rowOf = (rows: Rows, id: string) => rows.find((row) => row.id === id)!

describe("getFleetOverviewPage · dibujo de cada equipo", () => {
  it("la clave del dibujo sale del perfil de Mantención: su marca y sus características", async () => {
    const page = await getFleetOverviewPage(await sessionOf(IDS.jefe), {}, dates, { offset: 0, limit: 50 })

    expect(rowOf(page.rows, IDS.truckBio)).toMatchObject({ typeSlug: "t-camion", drawingKey: "mercedes-k-ampliroll" })
    // El perfil dice Scania y el padrón Mercedes: gana el perfil, como en la ficha.
    expect(rowOf(page.rows, IDS.truckCho)).toMatchObject({ drawingKey: "scania-p-ampliroll" })
  })

  it("un equipo sin perfil usa la marca y el modelo de la flota", async () => {
    const page = await getFleetOverviewPage(await sessionOf(IDS.jefe), {}, dates, { offset: 0, limit: 50 })

    expect(rowOf(page.rows, IDS.truckAra)).toMatchObject({ typeSlug: "t-camion", drawingKey: "mercedes-k-chasis" })
  })

  it("un equipo sin dibujo de su modelo trae null, no el de uno parecido", async () => {
    const page = await getFleetOverviewPage(await sessionOf(IDS.jefe), {}, dates, { offset: 0, limit: 50 })

    expect(rowOf(page.rows, IDS.machineBio)).toMatchObject({ typeSlug: "t-maquina", drawingKey: null })
  })

  it("en una excavadora, el código dice si lleva garra", async () => {
    await testDb.update(schema.fuelVehicles).set({ code: "GR-07", brand: "Caterpillar", model: "320 D", year: 2011 }).where(eq(schema.fuelVehicles.id, IDS.machineBio))
    await testDb.delete(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.machineBio))
    const page = await getFleetOverviewPage(await sessionOf(IDS.jefe), {}, dates, { offset: 0, limit: 50 })

    expect(rowOf(page.rows, IDS.machineBio)).toMatchObject({ drawingKey: "cat-320d-garra" })
  })
})
