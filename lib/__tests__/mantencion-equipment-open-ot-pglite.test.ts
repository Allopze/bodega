import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import type { Session } from "next-auth"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { daysAgo, IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * «Ver OT-XXX» en la fila de Equipos (crítica de UI 2026-12-01, P1): `loadOpenWorkOrdersByVehicle` trae la OT
 * abierta más reciente de cada equipo, con el alcance de la lista de OT. Contra Postgres de verdad: una anulada o
 * cerrada no cuenta, otra faena no se ve y sin permiso de OT no se consulta.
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
const { viewerFromSession } = await import("@/lib/services/mantencion/access")
const { loadOpenWorkOrdersByVehicle } = await import("@/lib/services/mantencion/equipment")

async function viewerOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return viewerFromSession({
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session)
}

const snapshot = { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" }
const order = (id: string, vehicleId: string, worksiteId: string, status: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  id, folio: `OT-${id}`, vehicleId, worksiteId, equipmentSnapshot: snapshot,
  repair: true, repairDescription: "Falla de frenos", requestDate: daysAgo(10), requestedByUserId: IDS.jefe, requesterName: "Jefatura",
  status, createdAt, ...extra,
})

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  await seedMantFixtures(testDb)
  await testDb.insert(schema.mantWorkOrders).values([
    // Biodiversa: dos abiertas y una anulada más reciente que no debe ganar.
    order("BIO-1", IDS.truckBio, IDS.wsBio, "solicitada", "2026-10-10T12:00:00.000Z"),
    order("BIO-2", IDS.truckBio, IDS.wsBio, "asignada", "2026-10-20T12:00:00.000Z", { assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe, assignedAt: "2026-10-20T13:00:00.000Z" }),
    order("BIO-3", IDS.truckBio, IDS.wsBio, "anulada", "2026-10-25T12:00:00.000Z", { voidedAt: "2026-10-26T12:00:00.000Z", voidedByUserId: IDS.jefe, voidReason: "Pedida por error" }),
    // Cholguán: una abierta.
    order("CHO-1", IDS.truckCho, IDS.wsCho, "solicitada", "2026-10-15T12:00:00.000Z"),
  ] as never)
})

describe("loadOpenWorkOrdersByVehicle", () => {
  const vehicles = [IDS.truckBio, IDS.truckCho, IDS.truckAra]

  it("nombra la abierta más reciente de cada equipo y cuántas tiene; la anulada no cuenta y sin OT no hay entrada", async () => {
    const open = await loadOpenWorkOrdersByVehicle(await viewerOf(IDS.jefe), vehicles)
    expect(open).toEqual({
      [IDS.truckBio]: { id: "BIO-2", folio: "OT-BIO-2", count: 2 },
      [IDS.truckCho]: { id: "CHO-1", folio: "OT-CHO-1", count: 1 },
    })
  })

  it("respeta el alcance de la lista de OT: la administración de contrato sólo ve las de su faena", async () => {
    const open = await loadOpenWorkOrdersByVehicle(await viewerOf(IDS.adminCho), vehicles)
    expect(Object.keys(open)).toEqual([IDS.truckCho])
  })

  it("sin permiso de OT o sin equipos no consulta y devuelve vacío", async () => {
    expect(await loadOpenWorkOrdersByVehicle(await viewerOf(IDS.plain), vehicles)).toEqual({})
    expect(await loadOpenWorkOrdersByVehicle(await viewerOf(IDS.jefe), [])).toEqual({})
  })
})
