import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { FuelProviderQualityExportRow } from "@/lib/combustibles/fuel-provider-quality-export"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/** «Exportar calidad» de Copec: quien no es global recibe sólo los pendientes y rechazos de sus faenas. */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
const { session, exported } = vi.hoisted(() => ({
  session: { user: { id: "u-t", email: "ana@example.com", isGlobal: false, worksiteIds: ["ws-a"], roles: [], permissions: ["combustibles:export"] } },
  exported: { rows: [] as unknown[] },
}))
vi.mock("@/db", () => ({ get db() { return g.__db } }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth/can", () => ({ requirePermission: async () => session }))
vi.mock("@/lib/reports/export-metadata", () => ({ addExportMetadataSheet: async () => {} }))
vi.mock("@/lib/combustibles/fuel-provider-quality-export", () => ({
  buildFuelProviderQualityWorkbook: async (rows: unknown[]) => {
    exported.rows = rows
    return { xlsx: { writeBuffer: async () => Buffer.from("x") } }
  },
}))

const { exportFuelProviderQualityAction } = await import("@/app/(app)/combustibles/importar/fuel-provider-quality-export-action")

async function platesFor(user: { isGlobal: boolean; worksiteIds: string[] }) {
  Object.assign(session.user, user)
  expect((await exportFuelProviderQualityAction()).ok).toBe(true)
  return (exported.rows as FuelProviderQualityExportRow[]).map((row) => row.patente).sort()
}

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({ id: "u-t", name: "Ana", email: "ana@example.com", hashedPassword: "x" })
  await testDb.insert(schema.worksites).values(["a", "b"].map((key) => ({ id: `ws-${key}`, name: `Faena ${key}`, code: `FN-${key}`, isActive: true, createdAt: now, updatedAt: now })))
  await testDb.insert(schema.fuelProviderSyncRuns).values({ id: "run-1", provider: "copec", status: "success", requestedFrom: "2026-12-01", requestedTo: "2026-12-02", correlationId: "c-1" })
  const sites = [["A", "ws-a"], ["B", "ws-b"], ["SIN", null]] as const
  await testDb.insert(schema.fuelProviderTransactions).values(sites.map(([plate, worksiteId]) => ({
    id: `t-${plate}`, syncRunId: "run-1", provider: "copec", sourceAccount: "c1", identityKey: plate, fingerprint: plate, sourceRowKey: plate,
    worksiteId, sourcePlate: `T-${plate}`, status: "pending", payloadHash: plate,
  })))
  await testDb.insert(schema.fuelProviderRejections).values(sites.map(([plate, worksiteId]) => ({
    id: `r-${plate}`, syncRunId: "run-1", provider: "copec", sourceAccount: "c1", sourceRowKey: plate, code: "x", message: "x", worksiteId, sourcePlate: `R-${plate}`,
  })))
})

describe("exportFuelProviderQualityAction", () => {
  it("acota por faena a quien no es global; las filas sin faena son de quien administra la integración", async () => {
    expect(await platesFor({ isGlobal: false, worksiteIds: ["ws-a"] })).toEqual(["R-A", "T-A"])
    expect(await platesFor({ isGlobal: false, worksiteIds: [] })).toEqual([])
    expect(await platesFor({ isGlobal: true, worksiteIds: [] })).toHaveLength(6)
  })
})
