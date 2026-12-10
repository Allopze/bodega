/**
 * PER-12: la «Carpeta de habilitación» lee aptitud y exámenes (tipo, vigencia, estado apto)
 * y los controles de vigilancia, con el permiso de salud y el alcance por faena; y
 * `listHealthRecordsExpiring` alimenta «Exámenes por vencer (30 días)».
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const health = await import("@/lib/services/prevention-health")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const TODAY = "2026-12-10"
const WS_A = "ws-he-a"
const WS_B = "ws-he-b"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const only = (...ids: string[]): WorksiteScope => ({ mode: "some", ids })
const VIEW = ["prevention:health:view_restrictions"]
const NOW = "2026-12-01T10:00:00.000Z"

function record(id: string, workerId: string, worksiteId: string, recordType: string, validUntil: string | null, extra: Partial<typeof schema.preventionHealthRecords.$inferInsert> = {}) {
  return {
    id, workerId, worksiteId, recordType, status: "vigente", fitnessStatus: "apto", validUntil,
    createdByUserId: "u-he", createdAt: NOW, updatedAt: NOW, ...extra,
  } satisfies typeof schema.preventionHealthRecords.$inferInsert
}

beforeAll(async () => {
  await testDb.insert(schema.users).values({ id: "u-he", name: "Prev", email: "he@p.cl", hashedPassword: "x", isActive: true })
  await testDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena A", code: "HEA", isActive: true },
    { id: WS_B, name: "Faena B", code: "HEB", isActive: true },
  ])
  await testDb.insert(schema.workers).values([
    { id: "wk-he-1", rut: "10000021-1", firstName: "Ana", lastName: "Sol", worksiteId: WS_A },
    { id: "wk-he-2", rut: "10000022-2", firstName: "Beto", lastName: "Luna", worksiteId: WS_A },
    { id: "wk-he-3", rut: "10000023-3", firstName: "Caro", lastName: "Mar", worksiteId: WS_B },
  ])
  await testDb.insert(schema.preventionHealthRecords).values([
    record("phr-1", "wk-he-1", WS_A, "examen_ocupacional", "2026-12-20"), // por vencer
    record("phr-2", "wk-he-2", WS_A, "aptitud", "2026-11-01"), // vencido
    record("phr-3", "wk-he-3", WS_B, "aptitud", "2027-06-30"), // vigente, lejos
    record("phr-4", "wk-he-1", WS_A, "vigilancia", "2026-12-15"), // otro tipo: no cuenta
    record("phr-5", "wk-he-1", WS_A, "aptitud", "2026-12-12", { status: "reemplazado" }), // reemplazado: no cuenta
  ])
})

describe("listHealthRecordsExpiring", () => {
  it("devuelve lo vencido y lo que vence en 30 días, sin lo vigente lejano ni otros tipos", async () => {
    const rows = await health.listHealthRecordsExpiring(30, { scope: ALL, permissions: VIEW }, { today: TODAY })
    expect(rows.map((row) => row.id)).toEqual(["phr-2", "phr-1"])
    expect(rows.map((row) => row.validity)).toEqual(["vencido", "por_vencer"])
    // Sin nombre de la persona ni datos clínicos.
    expect(Object.keys(rows[0]!)).not.toContain("restrictionsSummary")
    expect(Object.keys(rows[0]!)).not.toContain("workerName")
  })

  it("respeta el alcance y el permiso", async () => {
    expect(await health.listHealthRecordsExpiring(30, { scope: only(WS_B), permissions: VIEW }, { today: TODAY })).toEqual([])
    expect((await health.listHealthRecordsExpiring(30, { scope: only(WS_A), permissions: VIEW }, { today: TODAY }))).toHaveLength(2)
    expect(await health.listHealthRecordsExpiring(30, { scope: ALL, permissions: ["prevention:training:view"] }, { today: TODAY })).toEqual([])
    expect(await health.listHealthRecordsExpiring(30, { scope: { mode: "none", ids: [] }, permissions: VIEW }, { today: TODAY })).toEqual([])
  })

  it("arma un ítem por faena con sólo el conteo", async () => {
    const rows = await health.listHealthRecordsExpiring(30, { scope: ALL, permissions: VIEW }, { today: TODAY })
    const items = health.buildHealthExpiringAttentionItems(rows)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: "Exámenes por vencer (30 días)", worksiteName: "Faena A", tone: "danger", dueDate: "2026-11-01" })
    expect(items[0]!.detail).toContain("2 documentos")
  })
})

describe("getWorkerHealthHabilitation", () => {
  const ctx = { userId: "u-he" }

  it("lee tipo, vigencia y apto, y audita la lectura", async () => {
    const result = await health.getWorkerHealthHabilitation("wk-he-1", { ctx, scope: ALL, permissions: VIEW }, { today: TODAY })
    expect(result?.records).toEqual([
      expect.objectContaining({ id: "phr-1", recordType: "examen_ocupacional", fitnessStatus: "apto", validity: "por_vencer", validUntil: "2026-12-20" }),
    ])
    const audits = await testDb.select().from(schema.preventionSensitiveAccessAudit)
    expect(audits.some((row) => row.entityId === "phr-1" && row.purpose === "carpeta_habilitacion" && row.outcome === "granted")).toBe(true)
  })

  it("sin permiso de salud o fuera de alcance devuelve null", async () => {
    expect(await health.getWorkerHealthHabilitation("wk-he-1", { ctx, scope: ALL, permissions: [] }, { today: TODAY })).toBeNull()
    expect(await health.getWorkerHealthHabilitation("wk-he-1", { ctx, scope: only(WS_B), permissions: VIEW }, { today: TODAY })).toBeNull()
  })
})
