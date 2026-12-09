/**
 * Corrección C7: datos de salud ocupacional sólo para quien los gestiona (M2),
 * evidencia reclamada por faena (B2) y traslado ligado a una solicitud de la
 * misma persona (T3-14). Con Postgres real (PGlite).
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

const heat = await import("@/lib/services/prevention-heat")
const oh = await import("@/lib/services/prevention-occupational-health")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const WS = "ws-hp-a"
const WS_B = "ws-hp-b"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const MANAGER = { userId: "u-hp", scope: ALL, permissions: ["prevention:heat:manage", "prevention:hygiene:view", "prevention:hygiene:assess"] }
const BROAD = { userId: "u-hp", scope: ALL, permissions: ["prevention:hygiene:view", "prevention:incidents:view"] }
const OBL = {
  a: { done: false, evidencePath: null, note: null }, b: { done: false, evidencePath: null, note: null },
  c: { done: false, evidencePath: null, note: null }, d: { done: false, evidencePath: null, note: null },
}

async function upload(file: string, domain: "heat" | "occupational_health", dir: string, userId = "u-hp") {
  const p = `storage/${dir}/${file}`
  await testDb.insert(schema.preventionEvidenceUploads).values({
    path: p, domain, uploadedByUserId: userId, sha256: "a".repeat(64), sizeBytes: 100, mimeType: "application/pdf", createdAt: new Date().toISOString(),
  })
  return p
}

beforeAll(async () => {
  await testDb.insert(schema.users).values([
    { id: "u-hp", name: "Prevencionista", email: "hp@p.cl", hashedPassword: "x", isActive: true },
    { id: "u-other", name: "Otro", email: "other@p.cl", hashedPassword: "x", isActive: true },
  ])
  await testDb.insert(schema.worksites).values([
    { id: WS, name: "Faena A", code: "HPA", isActive: true },
    { id: WS_B, name: "Faena B", code: "HPB", isActive: true },
  ])
  await testDb.insert(schema.workerPositions).values([
    { id: "wp-hp-1", code: "HP-1", name: "Operador", normalizedKey: "operador" },
    { id: "wp-hp-2", code: "HP-2", name: "Administrativo", normalizedKey: "administrativo" },
  ])
  await testDb.insert(schema.workers).values([
    { id: "wk-hp-1", rut: "10000011-1", firstName: "Ana", lastName: "Sol", positionId: "wp-hp-1", worksiteId: WS },
    { id: "wk-hp-2", rut: "10000012-2", firstName: "Beto", lastName: "Luna", positionId: "wp-hp-1", worksiteId: WS },
    { id: "wk-hp-3", rut: "10000013-3", firstName: "Caro", lastName: "Mar", positionId: "wp-hp-1", worksiteId: WS_B },
  ])
}, 90_000)

describe("M2: datos nominativos de salud", () => {
  it("quien sólo ve higiene o incidentes ve el trámite sin persona, folio, respuesta ni motivo", async () => {
    const req = await oh.createAdminOrgRequest({
      kind: "calificacion_enfermedad", workerId: "wk-hp-1", requestedOn: "2026-06-02", folio: "F-9",
    }, MANAGER)
    await oh.respondAdminOrgRequest({ requestId: req.id, status: "respondida", respondedOn: "2026-06-10", response: "Prescribe reubicación sin ruido." }, MANAGER)
    await oh.recordPositionTransfer({
      workerId: "wk-hp-1", toPositionId: "wp-hp-2", transferredOn: "2026-06-12", reason: "Reubicación prescrita por el organismo.", adminOrgRequestId: req.id,
    }, MANAGER)

    const own = await oh.listAdminOrgRequests(MANAGER)
    expect(own[0]).toMatchObject({ workerName: "Sol, Ana", folio: "F-9", response: "Prescribe reubicación sin ruido." })
    const broad = await oh.listAdminOrgRequests(BROAD)
    expect(broad).toHaveLength(1)
    expect(broad[0]).toMatchObject({ status: "respondida", workerName: null, folio: null, response: null, evidencePath: null })

    const transfers = await oh.listPositionTransfers(BROAD)
    expect(transfers[0]).toMatchObject({ workerName: null, reason: null, toPositionLabel: "Administrativo" })
    expect((await oh.listPositionTransfers(MANAGER))[0]).toMatchObject({ workerName: "Sol, Ana", reason: "Reubicación prescrita por el organismo." })
  })

  it("la evidencia de una solicitud sólo se sirve a quien gestiona la salud", async () => {
    const file = await upload("oh-vis.pdf", "occupational_health", "occupational-health-evidence")
    await oh.createAdminOrgRequest({ kind: "ingreso_vigilancia", workerId: "wk-hp-2", requestedOn: "2026-06-03", evidencePath: file }, MANAGER)
    expect(await oh.isAdminOrgEvidenceVisible(file, MANAGER)).toBe(true)
    expect(await oh.isAdminOrgEvidenceVisible(file, BROAD)).toBe(false)
  })
})

describe("B2: la evidencia se reclama para la faena", () => {
  it("calor: rechaza una ruta no subida y una ya ligada a otra faena", async () => {
    const ghost = "storage/heat-evidence/inventado.pdf"
    await expect(heat.saveHeatPlan({
      worksiteId: WS, season: 2026, status: "borrador", obligations: { ...OBL, a: { done: true, evidencePath: ghost, note: null } },
    }, MANAGER)).rejects.toThrow(/subido a la plataforma/)

    const file = await upload("heat-ok.pdf", "heat", "heat-evidence")
    await heat.saveHeatPlan({ worksiteId: WS, season: 2026, status: "borrador", obligations: { ...OBL, a: { done: true, evidencePath: file, note: null } } }, MANAGER)
    await expect(heat.saveHeatPlan({
      worksiteId: WS_B, season: 2026, status: "borrador", obligations: { ...OBL, a: { done: true, evidencePath: file, note: null } },
    }, MANAGER)).rejects.toThrow(/otra faena/)
  })

  it("salud: rechaza una ruta no subida o subida por otra persona", async () => {
    await expect(oh.createAdminOrgRequest({
      kind: "ingreso_vigilancia", workerId: "wk-hp-1", requestedOn: "2026-06-03", evidencePath: "storage/occupational-health-evidence/fantasma.pdf",
    }, MANAGER)).rejects.toThrow(/subido a la plataforma/)
    const foreign = await upload("oh-foreign.pdf", "occupational_health", "occupational-health-evidence", "u-other")
    await expect(oh.createAdminOrgRequest({
      kind: "ingreso_vigilancia", workerId: "wk-hp-1", requestedOn: "2026-06-03", evidencePath: foreign,
    }, MANAGER)).rejects.toThrow(/Sólo quien subió/)
  })
})

describe("T3-14: traslado ligado a la solicitud correcta", () => {
  it("rechaza una solicitud de otra persona o de otra faena con el mismo mensaje", async () => {
    const otherPerson = await oh.createAdminOrgRequest({ kind: "ingreso_vigilancia", workerId: "wk-hp-2", requestedOn: "2026-06-03" }, MANAGER)
    const otherSite = await oh.createAdminOrgRequest({ kind: "ingreso_vigilancia", workerId: "wk-hp-3", requestedOn: "2026-06-03" }, MANAGER)
    const base = { workerId: "wk-hp-1", toPositionId: "wp-hp-2", transferredOn: "2026-06-20", reason: "Reubicación por enfermedad profesional." }
    await expect(oh.recordPositionTransfer({ ...base, adminOrgRequestId: otherPerson.id }, MANAGER)).rejects.toThrow(/no corresponde a esta persona/)
    await expect(oh.recordPositionTransfer({ ...base, adminOrgRequestId: otherSite.id }, MANAGER)).rejects.toThrow(/no corresponde a esta persona/)
    await expect(oh.recordPositionTransfer({ ...base, adminOrgRequestId: "aoreq-inexistente" }, MANAGER)).rejects.toThrow(/no corresponde a esta persona/)
  })
})
