/**
 * RIE-10/RIE-11: el mapa de riesgos queda fechado contra la versión sellada de la
 * MIPER vigente, y la revisión posterior lo vuelve a fechar.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import type { WorksiteScope } from "@/lib/auth/scope"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
vi.mock("@/db", () => ({ get db() { return g.__db } }))

const { createMiper } = await import("@/lib/services/miper/matrices")
const { saveMiperEntry, deleteMiperEntry } = await import("@/lib/services/miper/entries")
const map = await import("@/lib/services/prevention-risk-map")

const SCOPE: WorksiteScope = { mode: "some", ids: ["ws-m"] }
const access = { userId: "u-m", scope: SCOPE, permissions: ["prevention:risk:view", "prevention:risk:edit"] }

let matrixId = ""
let entryId = ""

async function sealVersion(id: string, number: number) {
  await testDb.insert(schema.preventionRiskReviewRounds).values({
    id: `round-${id}`, matrixId, roundNumber: number, stage: "technical", snapshot: { header: {}, entries: [] },
    snapshotSha256: "a".repeat(64), submittedByUserId: "u-m", decision: "approved", decidedByUserId: "u-m",
  })
  await testDb.insert(schema.preventionRiskMatrixVersions).values({
    id, matrixId, versionNumber: number, roundId: `round-${id}`, snapshot: { header: {}, entries: [] }, snapshotSha256: "b".repeat(64),
    changeSummary: "Versión.", elaboratedByUserId: "u-m", technicalReviewerUserId: "u-m", approverUserId: "u-m",
    elaboratedByName: "M", technicalReviewerName: "M", approverName: "M", approvedAt: `2026-0${number}-15T10:00:00.000Z`,
  })
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.worksites).values({ id: "ws-m", name: "Faena Mapa", code: "M" })
  await testDb.insert(schema.users).values({ id: "u-m", name: "Prevencionista", email: "m@m.cl", hashedPassword: "x", isActive: true })
  await testDb.insert(schema.worksiteUsers).values({ userId: "u-m", worksiteId: "ws-m" })
  matrixId = (await createMiper({ worksiteId: "ws-m", period: 2026, revisionReason: "Prueba del mapa." }, access)).id
  await saveMiperEntry({ matrixId, values: { hazard: "Volcamiento", probability: 4, consequence: 4 } }, access)
  const [entry] = await testDb.select({ id: schema.preventionRiskEntries.id }).from(schema.preventionRiskEntries).where(eq(schema.preventionRiskEntries.matrixId, matrixId))
  entryId = entry!.id
})

describe("mapa de riesgos y versión de la MIPER", () => {
  it("sin matriz publicada no hay MIPER vigente y el plano queda sin versión", async () => {
    expect(await map.getCurrentMiper(testDb, "ws-m")).toBeNull()
    const layout = await map.uploadRiskMapLayout({ worksiteId: "ws-m", title: "Plano sin MIPER", imagePath: "risk-map/a.png", imageMimeType: "image/png" }, access)
    expect(layout.miperVersionId).toBeNull()
    await expect(map.confirmRiskMapUpToDate({ layoutId: layout.id }, access)).rejects.toThrow(/No hay MIPER vigente/)
  })

  it("al subir el plano graba la versión sellada vigente y la revisión lo vuelve a fechar", async () => {
    await testDb.update(schema.preventionRiskMatrices)
      .set({ status: "published", reviewedByUserId: "u-m", approvedByUserId: "u-m" })
      .where(eq(schema.preventionRiskMatrices.id, matrixId))
    await sealVersion("mv-1", 1)

    const layout = await map.uploadRiskMapLayout({ worksiteId: "ws-m", title: "Plano con MIPER", imagePath: "risk-map/b.png", imageMimeType: "image/png" }, access)
    expect(layout.miperVersionId).toBe("mv-1")
    await map.addRiskMapMarker({ layoutId: layout.id, riskEntryId: entryId, xPct: 10, yPct: 20 }, access)

    await sealVersion("mv-2", 2)
    const views = await map.listRiskMapsForScope(["ws-m"], access)
    expect(views.get("ws-m")?.layoutMiper).toMatchObject({ id: "mv-1", number: 1 })
    const current = await map.listCurrentMipersForScope(["ws-m"], access)
    expect(current.get("ws-m")?.version).toMatchObject({ id: "mv-2", number: 2 })

    const confirmed = await map.confirmRiskMapUpToDate({ layoutId: layout.id }, access)
    expect(confirmed?.miperVersionId).toBe("mv-2")
    expect(confirmed?.version).toBe(2)
  })

  it("fuera del alcance no se puede confirmar", async () => {
    const [layout] = await testDb.select().from(schema.preventionRiskMapLayouts).where(eq(schema.preventionRiskMapLayouts.status, "active"))
    const stranger = { userId: "u-x", scope: { mode: "some", ids: ["otra"] } satisfies WorksiteScope, permissions: ["prevention:risk:edit"] }
    await expect(map.confirmRiskMapUpToDate({ layoutId: layout!.id }, stranger)).rejects.toThrow()
  })

  it("confirma «al día» con riesgos Importantes sin ubicar y deja constancia de la cobertura", async () => {
    await saveMiperEntry({ matrixId, values: { hazard: "Atrapamiento", probability: 4, consequence: 4 } }, access)
    const entries = await testDb.select({ id: schema.preventionRiskEntries.id, hazard: schema.preventionRiskEntries.hazard }).from(schema.preventionRiskEntries).where(eq(schema.preventionRiskEntries.matrixId, matrixId))
    const second = entries.find((row) => row.hazard === "Atrapamiento")!
    const [layout] = await testDb.select().from(schema.preventionRiskMapLayouts).where(eq(schema.preventionRiskMapLayouts.status, "active"))
    // Hay riesgos críticos sin lugar en el plano (ruta, psicosociales): fechar no se bloquea.
    const partial = await map.confirmRiskMapUpToDate({ layoutId: layout!.id }, access)
    expect(partial.coverage).toEqual({ placed: 1, total: 2, missing: 1 })
    await map.addRiskMapMarker({ layoutId: layout!.id, riskEntryId: second.id, xPct: 30, yPct: 40 }, access)
    const full = await map.confirmRiskMapUpToDate({ layoutId: layout!.id }, access)
    expect(full.coverage).toEqual({ placed: 2, total: 2, missing: 0 })
  })

  it("no se borra una fila citada en un permiso emitido; la de un borrador sí", async () => {
    await saveMiperEntry({ matrixId, values: { hazard: "Proyección de partículas", probability: 1, consequence: 1 } }, access)
    await saveMiperEntry({ matrixId, values: { hazard: "Ruido", probability: 1, consequence: 1 } }, access)
    const rows = await testDb.select({ id: schema.preventionRiskEntries.id, hazard: schema.preventionRiskEntries.hazard, version: schema.preventionRiskEntries.version }).from(schema.preventionRiskEntries).where(eq(schema.preventionRiskEntries.matrixId, matrixId))
    const issued = rows.find((row) => row.hazard === "Proyección de partículas")!
    const draft = rows.find((row) => row.hazard === "Ruido")!
    await testDb.insert(schema.preventionPermitTypes).values({ id: "ty-m", code: "TY-M", name: "Tipo M", legalBasis: "DS 44, arts. 9-10", category: "caliente", createdByUserId: "u-m" })
    const base = {
      permitTypeId: "ty-m", worksiteId: "ws-m", taskDescription: "Trabajo en caliente de prueba", location: "Patio",
      supervisorUserId: "u-m", requestedByUserId: "u-m",
      plannedStartAt: new Date(Date.now() + 3600_000).toISOString(), plannedEndAt: new Date(Date.now() + 9 * 3600_000).toISOString(),
    }
    await testDb.insert(schema.preventionWorkPermits).values([
      { ...base, id: "pt-m-emitido", code: "PT-M-1", status: "approved" },
      { ...base, id: "pt-m-borrador", code: "PT-M-2", status: "draft" },
    ])
    await testDb.insert(schema.preventionPermitRiskLinks).values([
      { permitId: "pt-m-emitido", riskEntryId: issued.id },
      { permitId: "pt-m-borrador", riskEntryId: draft.id },
    ])
    await expect(deleteMiperEntry({ matrixId, entryId: issued.id, expectedVersion: issued.version }, access)).rejects.toThrow(/citada en permisos emitidos: PT-M-1/)
    const [still] = await testDb.select({ id: schema.preventionRiskEntries.id }).from(schema.preventionRiskEntries).where(eq(schema.preventionRiskEntries.id, issued.id))
    expect(still).toBeTruthy()
    await expect(deleteMiperEntry({ matrixId, entryId: draft.id, expectedVersion: draft.version }, access)).resolves.toBeUndefined()
  })
})
