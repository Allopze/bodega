/**
 * PAN-2 contra Postgres real (PGlite): en un equipo trasladado a mitad del
 * período, el costo facturado se atribuye por estadía, igual que los litros.
 * Quien sólo ve una de las dos faenas recibe el costo de SU tramo, no el de todo
 * el período contra los litros de un tramo.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import type { Session } from "next-auth"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { setVehicleWorksiteForTest } from "@/lib/testing/fleet-stays"
import { IDS, seedControlFixtures } from "@/lib/combustibles/control/queries/test-fixtures"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
vi.mock("@/db", () => ({ get db() { return g.__db } }))
vi.mock("server-only", () => ({}))

const { getAssetFuelSummary, getFuelBilledByVehicleDay } = await import("@/lib/combustibles/control/queries/asset-fuel-summary")

const COSTS = ["combustibles:view", "combustibles:view_costs"]
const scoped = (worksiteIds: string[]): Session => ({
  user: { id: IDS.user, isGlobal: false, roles: [], worksiteIds, permissions: COSTS },
  expires: "2099-01-01",
}) as unknown as Session
const global = (): Session => ({
  user: { id: IDS.user, isGlobal: true, roles: [], worksiteIds: [], permissions: COSTS },
  expires: "2099-01-01",
}) as unknown as Session

const PERIOD = { from: "2026-10-01", to: "2026-10-31" }
let seq = 0
async function addTx(occurredAt: string, amount: number) {
  seq += 1
  await testDb.insert(schema.fuelProviderTransactions).values({
    id: `pan2-tx-${seq}`, syncRunId: "pan2-run", provider: "copec", sourceAccount: "tct:diesel",
    identityKey: `pan2-idk-${seq}`, fingerprint: `pan2-fp-${seq}`, sourceRowKey: `pan2-row-${seq}`, payloadHash: `pan2-ph-${seq}`,
    // La faena guardada en la transacción es irrelevante para el alcance: manda la estadía del día.
    worksiteId: IDS.wsA, vehicleId: IDS.vA, sourcePlate: "AA-0001", occurredAt,
    quantity: amount / 1000, amount, status: "accepted", granularity: "transaction",
  })
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedControlFixtures(testDb)
  await testDb.insert(schema.fuelProviderSyncRuns).values({
    id: "pan2-run", provider: "copec", requestedFrom: "2026-09-01", requestedTo: "2026-10-31", correlationId: "corr-pan2",
  })
  // vA estuvo en la faena A hasta el 14-10 y está en la B desde el 15-10.
  await setVehicleWorksiteForTest(testDb, IDS.vA, IDS.wsB, "2026-10-15")
  await addTx("2026-10-05T14:00:00.000Z", 100_000) // tramo de A
  await addTx("2026-10-10T14:00:00.000Z", 20_000) // tramo de A
  await addTx("2026-10-20T14:00:00.000Z", 300_000) // tramo de B
}, 60_000)

describe("costo facturado de un equipo trasladado a mitad del período (PAN-2)", () => {
  it("quien sólo ve la faena de destino recibe el costo de su tramo, no el del período entero", async () => {
    const summary = await getAssetFuelSummary(scoped([IDS.wsB]), PERIOD, [IDS.vA])
    expect(summary.get(IDS.vA)!.billedAmount).toBe(300_000)
  })

  it("quien sólo ve la faena de origen recibe el costo del tramo en que el equipo estaba allí", async () => {
    const summary = await getAssetFuelSummary(scoped([IDS.wsA]), PERIOD, [IDS.vA])
    expect(summary.get(IDS.vA)!.billedAmount).toBe(120_000)
  })

  it("el alcance global conserva el costo completo", async () => {
    const summary = await getAssetFuelSummary(global(), PERIOD, [IDS.vA])
    expect(summary.get(IDS.vA)!.billedAmount).toBe(420_000)
  })

  it("el detalle por día suma exactamente lo mismo que el resumen, también con alcance parcial", async () => {
    for (const session of [scoped([IDS.wsA]), scoped([IDS.wsB]), global()]) {
      const summary = (await getAssetFuelSummary(session, PERIOD, [IDS.vA])).get(IDS.vA)!.billedAmount ?? 0
      const days = await getFuelBilledByVehicleDay(session, PERIOD, [IDS.vA])
      expect(days.reduce((total, row) => total + row.amount, 0)).toBe(summary)
    }
  })

  it("una faena sin relación con el equipo no ve costo", async () => {
    const summary = await getAssetFuelSummary(scoped([IDS.wsC]), PERIOD, [IDS.vA])
    expect(summary.get(IDS.vA)!.billedAmount).toBeNull()
  })
})
