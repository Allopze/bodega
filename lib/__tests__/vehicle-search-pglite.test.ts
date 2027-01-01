import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import type { Session } from "next-auth"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Búsqueda de equipos de «Ir a…» contra Postgres de verdad: cada persona recibe sólo
 * los equipos cuya ficha puede abrir (permiso del área, interruptor y faena).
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
const { listSearchableVehicles } = await import("@/lib/services/vehicle-search")

async function sessionOf(userId: string): Promise<Session> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

describe("listSearchableVehicles", () => {
  it("la jefatura ve los equipos de todas las faenas, con su ficha tal como se nombra", async () => {
    const vehicles = await listSearchableVehicles(await sessionOf(IDS.jefe))
    expect(vehicles.map((vehicle) => vehicle.id).sort()).toEqual(
      [IDS.truckBio, IDS.truckCho, IDS.truckAra, IDS.machineBio, IDS.retired].sort(),
    )
    expect(vehicles.find((vehicle) => vehicle.id === IDS.truckBio)).toEqual({
      id: IDS.truckBio,
      label: "KA-135",
      code: "KA-135",
      plate: "RBYD-98",
      description: "Camión · Scania R450",
      worksiteName: "Biodiversa",
      retired: false,
    })
  })

  it("un supervisor de una faena ve sólo los equipos de la suya", async () => {
    const vehicles = await listSearchableVehicles(await sessionOf(IDS.supBio))
    expect(vehicles.map((vehicle) => vehicle.id).sort()).toEqual(
      [IDS.truckBio, IDS.machineBio, IDS.retired].sort(),
    )
  })

  it("una sesión sin permisos de ficha recibe []", async () => {
    const base = await sessionOf(IDS.jefe)
    const sinPermisos = { ...base, user: { ...base.user, permissions: [] } } as Session
    expect(await listSearchableVehicles(sinPermisos)).toEqual([])
  })

  it("un equipo sin patente llega con plate null y uno dado de baja con retired true", async () => {
    const vehicles = await listSearchableVehicles(await sessionOf(IDS.jefe))
    expect(vehicles.find((vehicle) => vehicle.id === IDS.machineBio)).toMatchObject({
      label: "MQ-01", code: "MQ-01", plate: null, retired: false,
    })
    expect(vehicles.find((vehicle) => vehicle.id === IDS.retired)).toMatchObject({
      code: "KA-999", retired: true,
    })
  })
})
