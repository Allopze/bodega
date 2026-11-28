/**
 * CMB-7 contra Postgres real (PGlite): revertir un lote de tarjeta descarta, en
 * la misma transacción, los casos de anomalía abiertos de los registros que
 * borra, sin pisar los que un humano ya cerró ni los de otro lote.
 */

import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error — PGlite is structurally compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
const mockAuth = vi.hoisted(() => vi.fn())
vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/services/notifications", () => ({ notifyAfterCommit: vi.fn(), notifySafe: vi.fn(), notifyManyUser: vi.fn() }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

import { revertBatchAction } from "@/app/(app)/combustibles/actions-consumos"

function session(): Session {
  return {
    user: {
      id: "u-1", name: "Importador", email: "imp@example.com", roles: ["admin"], permissions: ["combustibles:revert"],
      worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: true,
    },
    expires: "2099-01-01T00:00:00.000Z",
  } as Session
}

const record = (id: string, batchId: string) => ({
  id, batchId, worksiteId: "ws-a", vehicleId: "veh-1", patente: "AAAA11", cantidadUnidad: 100, monto: 50000,
  numeroTransacciones: 2, numeroTarjetas: 1, periodoDesde: "2026-06-01", periodoHasta: "2026-06-30", fuente: "Copec TCT Diesel",
})

const caseRow = (id: string, referenceEntityId: string, status = "open") => ({
  id, ruleId: "rule-1", ruleCode: "variacion_brusca_consumo", worksiteId: "ws-a", vehicleId: "veh-1",
  referenceEntityType: "fuel_consumption_record", referenceEntityId, description: "Variación brusca", status,
})

describe("revertir un lote de tarjeta descarta sus casos de anomalía abiertos (CMB-7)", () => {
  beforeEach(async () => {
    mockAuth.mockResolvedValue(session())
    await inMemoryDb.delete(schema.fuelAnomalyCases)
    await inMemoryDb.delete(schema.fuelConsumptionRecords)
    await inMemoryDb.delete(schema.fuelImportBatches)
    await inMemoryDb.delete(schema.fuelVehicles)
    await inMemoryDb.delete(schema.auditLog)
    await inMemoryDb.delete(schema.fuelAnomalyRules)
    await inMemoryDb.delete(schema.users)
    await inMemoryDb.delete(schema.worksites)
    await inMemoryDb.insert(schema.worksites).values({ id: "ws-a", name: "Faena A", code: "FN-A" })
    await inMemoryDb.insert(schema.users).values({ id: "u-1", name: "Importador", email: "imp@example.com", hashedPassword: "x" })
    await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-test", slug: "camion-test", name: "Camión prueba" }).onConflictDoNothing()
    await inMemoryDb.insert(schema.fuelVehicles).values({ id: "veh-1", plate: "AAAA11", type: "camion", equipmentTypeId: "fet-test", worksiteId: "ws-a" })
    await inMemoryDb.insert(schema.fuelAnomalyRules).values({ id: "rule-1", code: "variacion_brusca_consumo", name: "Variación brusca" })
    for (const id of ["batch-1", "batch-2"]) {
      await inMemoryDb.insert(schema.fuelImportBatches).values({
        id, worksiteId: "ws-a", fuente: "Copec", archivoNombre: `${id}.xlsx`, hashArchivo: `h-${id}`,
        periodoDesde: "2026-06-01", periodoHasta: "2026-06-30", importadoPor: "u-1",
      })
    }
  })

  afterAll(async () => {
    delete testGlobal.__db
    await pg.close()
  })

  it("marca descartados los casos abiertos del lote, respeta los ya cerrados y los de otro lote", async () => {
    await inMemoryDb.insert(schema.fuelConsumptionRecords).values([record("rec-1", "batch-1"), { ...record("rec-2", "batch-1"), periodoDesde: "2026-05-01", periodoHasta: "2026-05-31" }, record("rec-3", "batch-2"), { ...record("rec-4", "batch-1"), periodoDesde: "2026-04-01", periodoHasta: "2026-04-30" }])
    await inMemoryDb.insert(schema.fuelAnomalyCases).values([
      caseRow("case-open", "rec-1"),
      caseRow("case-reopened", "rec-4", "reopened"),
      caseRow("case-resolved", "rec-2", "resolved"),
      caseRow("case-other-batch", "rec-3"),
    ])

    const fd = new FormData()
    fd.set("batchId", "batch-1")
    const result = await revertBatchAction({ ok: true }, fd)
    expect(result.ok).toBe(true)

    const status = Object.fromEntries((await inMemoryDb.select().from(schema.fuelAnomalyCases)).map((c) => [c.id, c.status]))
    expect(status).toEqual({
      "case-open": "dismissed",
      "case-reopened": "dismissed",
      "case-resolved": "resolved",
      "case-other-batch": "open",
    })
    const [dismissed] = await inMemoryDb.select().from(schema.fuelAnomalyCases).where(eq(schema.fuelAnomalyCases.id, "case-open"))
    expect(dismissed).toMatchObject({ resolvedById: "u-1" })
    expect(dismissed!.resolution).toContain("batch-1")
    expect(await inMemoryDb.select().from(schema.fuelConsumptionRecords)).toHaveLength(1)
  })
})
