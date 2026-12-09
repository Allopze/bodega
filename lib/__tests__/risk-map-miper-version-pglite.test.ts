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
const { saveMiperEntry } = await import("@/lib/services/miper/entries")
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
})
