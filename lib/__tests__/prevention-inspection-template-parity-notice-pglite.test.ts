/**
 * F33 (PL-1, D50): una plantilla oficial no se habilita sin la paridad de OTRA persona con permiso de aprobar plantillas.
 * Al incorporarla (con su planilla vinculada), o al vincular la planilla después, se avisa a quienes pueden declararla:
 * sin el autor, sin quien actúa y con `dedupeKey`. Una plantilla de plataforma no transcribe nada y no avisa.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { officialInspectionSourceFor } from "@/lib/sst/official-inspection-sources"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const mocks = vi.hoisted(() => ({ notifyManyUser: vi.fn(async (..._args: unknown[]) => {}) }))
vi.mock("@/lib/services/notification-create", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notification-create")>()),
  notifyManyUser: mocks.notifyManyUser,
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const service = await import("@/lib/services/prevention-inspections")

const AUTHOR_ID = "user-pn-author"
const APPROVER_A = "user-pn-approver-a"
const APPROVER_B = "user-pn-approver-b"
const NOT_ACTIVE = "user-pn-inactive"
const SST_CATEGORY = "fixture-aviso-paridad"
const scope = { mode: "all", ids: [] } as WorksiteScope
const AUTHOR = { userId: AUTHOR_ID, scope, permissions: ["prevention:inspections:view", "prevention:inspections:manage"] }
const sha = officialInspectionSourceFor("observacion_maquinaria")!.sha256
const PLATFORM_CODE = "inspeccion_condiciones_ambientales"

async function seedSource(id: string) {
  const now = new Date().toISOString()
  await testDb.insert(schema.sstDocuments).values({
    id: `doc-${id}`, categorySlug: SST_CATEGORY, title: `Respaldo ${id}`, status: "vigente", uploadedBy: AUTHOR_ID, createdAt: now, updatedAt: now,
  })
  await testDb.insert(schema.sstDocumentVersions).values({
    id: `docv-${id}`, documentId: `doc-${id}`, version: 1, status: "vigente", fileName: `${id}.xlsx`, storageName: `${id}.xlsx`,
    filePath: `storage/sst-documents/${id}.xlsx`, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    fileSize: 1024, checksum: sha, uploadedBy: AUTHOR_ID, createdAt: now, updatedAt: now,
  })
  return `docv-${id}`
}

const calls = () => mocks.notifyManyUser.mock.calls as unknown as Array<[string[], { title: string; body: string; entityType: string; entityId: string; entityHref: string; dedupeKey: string; type: string }]>

describe("aviso de «plantilla oficial por contrastar» (F33)", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    const now = new Date().toISOString()
    await testDb.insert(schema.users).values([AUTHOR_ID, APPROVER_A, APPROVER_B, NOT_ACTIVE].map((id) => ({
      id, name: id, email: `${id}@chome.cl`, hashedPassword: "hash", isActive: id !== NOT_ACTIVE, createdAt: now, updatedAt: now,
    })))
    await testDb.insert(schema.permissions).values({ id: "perm-pn-approve", name: "prevention:inspections:approve", module: "prevention" })
    await testDb.insert(schema.userPermissions).values([APPROVER_A, APPROVER_B, NOT_ACTIVE].map((userId) => ({ userId, permissionId: "perm-pn-approve" })))
    await testDb.insert(schema.sstDocumentCategories).values({ slug: SST_CATEGORY, name: "Respaldo de las pruebas", createdAt: now, updatedAt: now })
  })

  beforeEach(async () => {
    mocks.notifyManyUser.mockClear()
    await testDb.delete(schema.preventionInspectionTemplates)
  })

  it("al incorporar una plantilla oficial con su planilla, avisa a quienes pueden declarar la paridad, sin el autor", async () => {
    const sourceId = await seedSource("pn-1")
    const draft = await service.importInspectionTemplate({ definitionCode: "observacion_maquinaria", versionLabel: "pn-01", sourceDocumentVersionId: sourceId }, AUTHOR)
    expect(draft.provenanceKind).toBe("official_document")
    await vi.waitFor(() => expect(calls()).toHaveLength(1))
    const [recipients, notice] = calls()[0]!
    // El autor, aunque tuviera el permiso, y quien está inactivo no reciben el aviso.
    expect([...recipients].sort()).toEqual([APPROVER_A, APPROVER_B])
    expect(notice).toMatchObject({
      type: "system_alert", entityType: "inspection_template", entityId: draft.id, entityHref: "/prevencion/inspecciones/plantillas",
      dedupeKey: `inspection:template-parity:${draft.id}:${sourceId}`,
    })
    expect(notice.title).toContain("Plantilla oficial por contrastar")
    expect(notice.body).toContain("te toca a ti")
  })

  it("quien incorpora la plantilla no recibe el aviso aunque tenga el permiso de aprobar", async () => {
    await testDb.insert(schema.userPermissions).values({ userId: AUTHOR_ID, permissionId: "perm-pn-approve" })
    try {
      const sourceId = await seedSource("pn-2")
      await service.importInspectionTemplate({ definitionCode: "observacion_maquinaria", versionLabel: "pn-02", sourceDocumentVersionId: sourceId }, AUTHOR)
      await vi.waitFor(() => expect(calls()).toHaveLength(1))
      expect(calls()[0]![0]).not.toContain(AUTHOR_ID)
    } finally {
      await testDb.delete(schema.userPermissions).where(and(
        eq(schema.userPermissions.userId, AUTHOR_ID),
        eq(schema.userPermissions.permissionId, "perm-pn-approve"),
      ))
    }
  })

  it("sin la planilla vinculada no avisa todavía; el aviso sale cuando se vincula", async () => {
    const draft = await service.importInspectionTemplate({ definitionCode: "observacion_maquinaria", versionLabel: "pn-03" }, AUTHOR)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls()).toHaveLength(0)

    const sourceId = await seedSource("pn-3")
    await service.linkInspectionTemplateSource({ templateId: draft.id, expectedVersion: draft.version, sourceDocumentVersionId: sourceId }, AUTHOR)
    await vi.waitFor(() => expect(calls()).toHaveLength(1))
    expect(calls()[0]![1].dedupeKey).toBe(`inspection:template-parity:${draft.id}:${sourceId}`)
  })

  it("una plantilla de plataforma no transcribe un anexo: no hay paridad que contrastar ni aviso", async () => {
    const draft = await service.importInspectionTemplate({ definitionCode: PLATFORM_CODE, versionLabel: "pn-04" }, AUTHOR)
    expect(draft.provenanceKind).toBe("platform_definition")
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls()).toHaveLength(0)
  })

  it("si nadie más puede declarar la paridad no se manda un aviso vacío", async () => {
    await testDb.delete(schema.userPermissions)
    try {
      const sourceId = await seedSource("pn-5")
      await service.importInspectionTemplate({ definitionCode: "observacion_maquinaria", versionLabel: "pn-05", sourceDocumentVersionId: sourceId }, AUTHOR)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(calls()).toHaveLength(0)
    } finally {
      await testDb.insert(schema.userPermissions).values([APPROVER_A, APPROVER_B, NOT_ACTIVE].map((userId) => ({ userId, permissionId: "perm-pn-approve" })))
    }
  })
})
