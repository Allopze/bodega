/**
 * lib/__tests__/miper-diffusion-pglite.test.ts
 *
 * RIE-08: la difusión de la MIPER atada a su versión sellada. Con Postgres real
 * (PGlite): qué documentos de difusión cuentan como de la versión vigente (por
 * marca o, sin marca, por fecha), la entrega al CPHS con la versión como
 * referencia y su idempotencia.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { getMiperDiffusion, linkDiffusionDocumentToMiperVersion, listMiperSealedWithoutDiffusion, recordMiperCommitteeDelivery } = await import("@/lib/services/miper/diffusion")
const { seedPublishedMiper } = await import("@/lib/testing/pdtp-miper-fixture")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

let WS = ""
let OTHER_WS = ""
let run = 0
const USER = "u-miper-dif"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const access = { userId: USER, scope: ALL, permissions: ["prevention:risk:view", "prevention:risk:edit"] }
const SEALED_AT = "2026-06-10T12:00:00.000Z"
const TYPE_DIF = "sstdt-gestion_preventiva-miper-dif"

let matrixId = ""
const d = (id: string) => `${id}-${run}`
let versionId = ""

async function insertDiffusionDoc(rawId: string, createdAt: string, extraMetadata: Record<string, unknown> = {}, worksiteId = WS) {
  const id = rawId
  await inMemoryDb.insert(schema.sstDocuments).values({
    id, categorySlug: "gestion_preventiva", typeId: TYPE_DIF, title: `Difusión ${id}`, worksiteId, status: "vigente",
    uploadedBy: USER, extraMetadata, createdAt, updatedAt: createdAt,
  })
}

beforeEach(async () => {
  // Ids propios por prueba: un TRUNCATE ... CASCADE sobre el esquema completo es lentísimo en PGlite.
  run += 1
  WS = `ws-miper-dif-${run}`
  OTHER_WS = `ws-miper-dif-otra-${run}`
  await inMemoryDb.insert(schema.users).values({ id: USER, name: "Prevencionista", email: "prev-dif@example.test", hashedPassword: "x" }).onConflictDoNothing()
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS, name: "Faena Norte", code: `FN${run}`, isActive: true },
    { id: OTHER_WS, name: "Faena Sur", code: `FS${run}`, isActive: true },
  ])
  const seeded = await seedPublishedMiper(inMemoryDb, WS, { risks: [{ key: "A", probability: 4, consequence: 4 }] })
  matrixId = seeded.matrixId
  await inMemoryDb.insert(schema.preventionRiskReviewRounds).values({
    id: `round-dif-${run}`, matrixId, roundNumber: 1, stage: "legal_rrhh", snapshot: {}, snapshotSha256: "d".repeat(64),
    submittedByUserId: USER, decision: "approved", decidedByUserId: USER, decidedAt: SEALED_AT,
  })
  versionId = `mver-dif-${run}`
  await inMemoryDb.insert(schema.preventionRiskMatrixVersions).values({
    id: versionId, matrixId, versionNumber: 1, roundId: `round-dif-${run}`, snapshot: {}, snapshotSha256: "e".repeat(64),
    changeSummary: "Versión inicial", elaboratedByUserId: USER, technicalReviewerUserId: USER, approverUserId: USER,
    elaboratedByName: "A", technicalReviewerName: "B", approverName: "C", approvedAt: SEALED_AT,
  })
  const [category] = await inMemoryDb.select().from(schema.sstDocumentCategories).limit(1)
  if (!category) {
    await inMemoryDb.insert(schema.sstDocumentCategories).values({ slug: "gestion_preventiva", name: "Gestión preventiva", description: "", sortOrder: 1, isActive: true, createdAt: SEALED_AT, updatedAt: SEALED_AT } as never)
  }
  const [existing] = await inMemoryDb.select().from(schema.sstDocumentTypes).where(eq(schema.sstDocumentTypes.id, TYPE_DIF)).limit(1)
  if (!existing) {
    await inMemoryDb.insert(schema.sstDocumentTypes).values({
      id: TYPE_DIF, categorySlug: "gestion_preventiva", code: "MIPER-DIF", name: "Difusión de la matriz de riesgos MIPER",
      requiresAcknowledgment: true, createdAt: SEALED_AT, updatedAt: SEALED_AT,
    } as never)
  }
})

describe("difusión de la MIPER atada a la versión sellada (RIE-08)", () => {
  it("sin versión sellada no hay nada a lo que atar la difusión", async () => {
    // Las versiones selladas son inmutables (trigger): se usa otra matriz, nunca sellada.
    const unsealed = await seedPublishedMiper(inMemoryDb, OTHER_WS, { risks: [{ key: "B", probability: 2, consequence: 2 }] })
    const view = await getMiperDiffusion(unsealed.matrixId, access)
    expect(view.sealed).toBeNull()
    expect(view.documents).toEqual([])
  })

  it("sin marca, un documento cargado antes de sellar es de una versión anterior y uno posterior es de ésta", async () => {
    await insertDiffusionDoc(d("doc-antes"), "2026-05-01T12:00:00.000Z")
    await insertDiffusionDoc(d("doc-despues"), "2026-06-20T12:00:00.000Z")
    // De otra faena: no entra.
    await insertDiffusionDoc(d("doc-otra-faena"), "2026-06-20T12:00:00.000Z", {}, OTHER_WS)

    const view = await getMiperDiffusion(matrixId, access)
    expect(view.sealed).toMatchObject({ versionId, versionNumber: 1 })
    const byId = new Map(view.documents.map((doc) => [doc.documentId, doc]))
    expect([...byId.keys()].sort()).toEqual([d("doc-antes"), d("doc-despues")])
    expect(byId.get(d("doc-antes"))).toMatchObject({ relation: "anterior", linkedBy: "fecha" })
    expect(byId.get(d("doc-despues"))).toMatchObject({ relation: "esta", linkedBy: "fecha" })
  })

  it("la marca manda sobre la fecha, y atar un documento lo deja como de esta versión", async () => {
    await insertDiffusionDoc(d("doc-marcado-otra"), "2026-06-20T12:00:00.000Z", { miperVersionId: "mver-vieja" })
    await insertDiffusionDoc(d("doc-antes"), "2026-05-01T12:00:00.000Z")
    let view = await getMiperDiffusion(matrixId, access)
    expect(view.documents.find((doc) => doc.documentId === d("doc-marcado-otra"))).toMatchObject({ relation: "anterior", linkedBy: "marca" })

    await linkDiffusionDocumentToMiperVersion({ matrixId, documentId: d("doc-antes") }, access)
    view = await getMiperDiffusion(matrixId, access)
    expect(view.documents.find((doc) => doc.documentId === d("doc-antes"))).toMatchObject({ relation: "esta", linkedBy: "marca" })
    const audits = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, d("doc-antes")))
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ userId: USER, action: "update", entityType: "sst_document" })
  })

  it("la alerta del Inicio lista la MIPER sellada sin difusión y se apaga con un documento de ésta", async () => {
    const mine = async () => (await listMiperSealedWithoutDiffusion(access, { now: new Date("2026-07-01T00:00:00.000Z") })).filter((row) => row.matrixId === matrixId)
    expect(await mine()).toEqual([expect.objectContaining({ matrixId, worksiteName: "Faena Norte", versionNumber: 1 })])
    // Dentro de la gracia (3 días) todavía no avisa.
    expect((await listMiperSealedWithoutDiffusion(access, { now: new Date("2026-06-11T00:00:00.000Z") })).filter((row) => row.matrixId === matrixId)).toEqual([])
    // Un documento anterior a sellar no cuenta.
    await insertDiffusionDoc(d("doc-antes"), "2026-05-01T12:00:00.000Z")
    expect(await mine()).toHaveLength(1)
    await insertDiffusionDoc(d("doc-despues"), "2026-06-20T12:00:00.000Z")
    expect(await mine()).toEqual([])
    await expect(listMiperSealedWithoutDiffusion({ ...access, permissions: [] })).rejects.toThrow()
  })

  it("no ata un documento de otra faena ni uno que no es de difusión", async () => {
    await insertDiffusionDoc(d("doc-otra-faena"), "2026-06-20T12:00:00.000Z", {}, OTHER_WS)
    await expect(linkDiffusionDocumentToMiperVersion({ matrixId, documentId: d("doc-otra-faena") }, access)).rejects.toThrow(/no es una difusión/)
  })

  it("la entrega al CPHS usa la versión sellada como referencia y no se duplica", async () => {
    await inMemoryDb.insert(schema.preventionCommittees).values({
      id: `c-miper-dif-${run}`, worksiteId: WS, name: "CPHS Faena Norte", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: USER,
    })
    expect(await recordMiperCommitteeDelivery({ matrixId, deliveredOn: "2026-06-15", receivedByName: "Presidente" }, access)).toEqual({ inserted: 1 })
    await expect(recordMiperCommitteeDelivery({ matrixId, deliveredOn: "2026-06-16" }, access)).rejects.toThrow(/ya estaba registrada/)
    await expect(recordMiperCommitteeDelivery({ matrixId, deliveredOn: "2999-01-01" }, access)).rejects.toThrow(/posterior a hoy/)

    const deliveryAudits = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "miper_committee_delivery"))
    expect(deliveryAudits.filter((audit) => audit.entityId === matrixId)).toHaveLength(1)
    const [row] = await inMemoryDb.select().from(schema.preventionCommitteeDocumentDeliveries)
    expect(row).toMatchObject({ kind: "miper", refType: "miper_version", refId: versionId, receivedByName: "Presidente" })
    const view = await getMiperDiffusion(matrixId, access)
    expect(view.deliveries).toHaveLength(1)
    expect(view.committee?.id).toBe(`c-miper-dif-${run}`)
  })

  it("sin comité activo no hay a quién registrar la entrega", async () => {
    await expect(recordMiperCommitteeDelivery({ matrixId, deliveredOn: "2026-06-15" }, access)).rejects.toThrow(/no tiene un comité paritario activo/)
  })

  it("exige el permiso de editar la MIPER para registrar", async () => {
    await expect(recordMiperCommitteeDelivery({ matrixId, deliveredOn: "2026-06-15" }, { ...access, permissions: ["prevention:risk:view"] })).rejects.toThrow()
  })
})
