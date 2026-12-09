/**
 * Tramitación del RIOHS (GOB-02) y constancia de entrega (GOB-03), contra una
 * base real (PGlite): fechas calculadas, rechazos del servidor, alcance por
 * faena, exenciones con constancia y acuse con firma.
 */
import { promises as fs, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path, { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { RIOHS_SECTION_IDS } from "@/lib/prevention/riohs"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite es compatible en ejecución
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const tmpStorageDir = mkdtempSync(join(tmpdir(), "riohs-filings-"))
vi.mock("@/lib/storage/config", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/storage/config")>()
  return {
    ...original,
    resolveSstDocumentsDir: () => tmpStorageDir,
    createSstDocumentPath: (name: string, segments?: readonly string[]) =>
      `storage/sst-documents/${[...(segments ?? []), name].join("/")}`,
    resolveSstDocumentFile: (filePath: string) => join(tmpStorageDir, filePath.replace(/^storage\/sst-documents\//, "")),
  }
})
vi.mock("@/lib/storage/helpers", () => ({
  mkdirp: async (dir: string) => fs.mkdir(dir, { recursive: true }),
  writeBuffer: async (filePath: string, buffer: Buffer) => {
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, buffer)
  },
  readBuffer: async (filePath: string) => fs.readFile(filePath),
  removeFile: async (filePath: string) => fs.unlink(filePath).catch(() => undefined),
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

// Sólo `Date`: PGlite y el driver se hablan por temporizadores reales. 20-dic-2026, 12:00 en Chile.
vi.useFakeTimers({ toFake: ["Date"] })
vi.setSystemTime(new Date("2026-12-20T15:00:00.000Z"))

const documents = await import("@/lib/services/prevention-documents-library")
const filings = await import("@/lib/services/prevention-riohs-filings")

afterAll(async () => {
  vi.useRealTimers()
  delete testGlobal.__db
  await pg.close()
  await fs.rm(tmpStorageDir, { recursive: true, force: true })
})

const WS_A = "ws-rf-a"
const WS_B = "ws-rf-b"
const UPLOADER = "user-rf-uploader"
const REVIEWER = "user-rf-reviewer"
const APPROVER = "user-rf-approver"
const W1 = "wk-rf-1"
const W2 = "wk-rf-2"
const TYPE_RIOHS = "sstdt-legal_normativa-riohs"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const PERMISSIONS = ["prevention:docs:manage", "prevention:docs:publish", "prevention:docs:distribute", "prevention:docs:ack"]

function ctx(userId = UPLOADER, scope: WorksiteScope = ALL) {
  return { ctx: { userId }, scope, permissions: PERMISSIONS }
}

let fileSeq = 0
function pdf(name: string) {
  fileSeq += 1
  const buffer = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, ...new TextEncoder().encode(`${name}-${fileSeq}`)])
  return { name: `${name}.pdf`, type: "application/pdf", size: buffer.byteLength, buffer }
}

async function upload(path_: string, userId: string, domain: "riohs" | "signature", mime = "application/pdf") {
  await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
    path: path_, domain, uploadedByUserId: userId, worksiteId: null,
    sha256: "b".repeat(64), sizeBytes: 10, mimeType: mime, createdAt: "2026-12-20T15:00:00.000Z",
  })
}

async function createRiohs(worksiteId: string | null) {
  const [type] = await inMemoryDb.select().from(schema.sstDocumentTypes).where(eq(schema.sstDocumentTypes.id, TYPE_RIOHS))
  return documents.createDocument({
    data: {
      categorySlug: type!.categorySlug, typeId: TYPE_RIOHS, title: "RIOHS", worksiteId: worksiteId ?? "",
      dataClass: "operational", tags: [], extraMetadata: { riohsSections: [...RIOHS_SECTION_IDS] },
    },
    ...ctx(),
  })
}

async function publish(documentId: string) {
  const version = await documents.uploadDocumentVersion({ input: { documentId, file: pdf("riohs") }, ...ctx() })
  await documents.submitDocumentVersionForReview({ versionId: version.id, ...ctx() })
  await documents.markDocumentVersionReviewed({ versionId: version.id, ...ctx(REVIEWER) })
  await documents.approveDocumentVersion({ versionId: version.id, ...ctx(APPROVER) })
  await documents.publishDocumentVersion({ versionId: version.id, ...ctx() })
  return version
}

beforeEach(async () => {
  await pg.exec(`TRUNCATE TABLE users, worksites, sst_document_categories RESTART IDENTITY CASCADE`)
  const now = "2026-12-20T15:00:00.000Z"
  await inMemoryDb.insert(schema.users).values([UPLOADER, REVIEWER, APPROVER].map((id) => ({
    id, name: id, email: `${id}@example.test`, hashedPassword: "x",
  })))
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena Norte", code: "FN", isActive: true },
    { id: WS_B, name: "Faena Sur", code: "FS", isActive: true },
  ])
  await inMemoryDb.insert(schema.workers).values([
    { id: W1, rut: "11111111-1", firstName: "Uno", lastName: "Sin Cuenta", worksiteId: WS_A, isActive: true, createdAt: now },
    { id: W2, rut: "22222222-2", firstName: "Dos", lastName: "Sin Cuenta", worksiteId: WS_A, isActive: true, createdAt: now },
  ])
  await documents.seedDefaultCategories()
})

describe("GOB-02 · tramitación del RIOHS", () => {
  const consultation = { consultationSentOn: "2026-12-01", recipients: ["cphs_delegado", "sindicatos"], medium: "correo_electronico", effectiveFrom: "2026-12-15" }

  it("da de alta la remisión con las fechas calculadas y advierte si rige antes de los 30 días", async () => {
    const doc = await createRiohs(WS_A)
    const version = await documents.uploadDocumentVersion({ input: { documentId: doc.id, file: pdf("riohs") }, ...ctx() })

    const { filing, warnings } = await filings.saveRiohsConsultation({ documentId: doc.id, input: consultation, ...ctx() })
    expect(filing).toMatchObject({
      versionId: version.id,
      consultationSentOn: "2026-12-01",
      observationsDueOn: "2026-12-11",
      consultationMedium: "correo_electronico",
      effectiveFrom: "2026-12-15",
      nextReviewDueOn: "2027-12-15",
    })
    expect(filing.consultationRecipients).toEqual(["cphs_delegado", "sindicatos"])
    expect(warnings).toEqual(["Rige antes de los 30 días de remisión (art. 57 DS 44)"])

    // Con 30 días completos no hay advertencia.
    const ok = await filings.saveRiohsConsultation({ documentId: doc.id, input: { ...consultation, effectiveFrom: "2026-12-31" }, ...ctx() })
    expect(ok.warnings).toEqual([])
    const [audit] = await inMemoryDb.select().from(schema.sstDocumentAudit).where(eq(schema.sstDocumentAudit.action, "edit"))
    expect(audit?.metadata).toMatchObject({ riohsFiling: "remision" })
  })

  it("las observaciones exigen la remisión primero; «sin observaciones» es un resultado válido", async () => {
    const doc = await createRiohs(WS_A)
    await documents.uploadDocumentVersion({ input: { documentId: doc.id, file: pdf("riohs") }, ...ctx() })
    await expect(filings.saveRiohsObservations({ documentId: doc.id, input: { resolution: "sin_observaciones" }, ...ctx() }))
      .rejects.toThrow(/remisión/)
    await filings.saveRiohsConsultation({ documentId: doc.id, input: consultation, ...ctx() })
    const { filing } = await filings.saveRiohsObservations({ documentId: doc.id, input: { resolution: "sin_observaciones" }, ...ctx() })
    expect(filing.observationsResolution).toBe("sin_observaciones")
    await expect(filings.saveRiohsObservations({ documentId: doc.id, input: { resolution: "rechazadas", summary: "corto" }, ...ctx() }))
      .rejects.toThrow(/Resume las observaciones/)
  })

  it("el ingreso a la DT sin folio o sin comprobante se rechaza; con ambos queda ligado a la faena", async () => {
    const doc = await createRiohs(WS_A)
    await documents.uploadDocumentVersion({ input: { documentId: doc.id, file: pdf("riohs") }, ...ctx() })
    const evidence = "storage/riohs-evidence/ingreso-dt.pdf"
    await upload(evidence, UPLOADER, "riohs")

    await expect(filings.saveRiohsDtFiling({ documentId: doc.id, input: { dtFiledOn: "2026-12-12", dtFilingReference: "", evidencePath: evidence }, ...ctx() }))
      .rejects.toThrow(/folio/)
    await expect(filings.saveRiohsDtFiling({ documentId: doc.id, input: { dtFiledOn: "2026-12-12", dtFilingReference: "DT-123" }, ...ctx() }))
      .rejects.toThrow(/comprobante/)
    // Ni una fecha futura ni el archivo de otra persona.
    await expect(filings.saveRiohsDtFiling({ documentId: doc.id, input: { dtFiledOn: "2026-12-21", dtFilingReference: "DT-123", evidencePath: evidence }, ...ctx() }))
      .rejects.toThrow(/futura/)
    await expect(filings.saveRiohsDtFiling({ documentId: doc.id, input: { dtFiledOn: "2026-12-12", dtFilingReference: "DT-123", evidencePath: evidence }, ...ctx(REVIEWER) }))
      .rejects.toThrow(/subió/)

    const { filing } = await filings.saveRiohsDtFiling({ documentId: doc.id, input: { dtFiledOn: "2026-12-12", dtFilingReference: "DT-123", evidencePath: evidence }, ...ctx() })
    expect(filing).toMatchObject({ dtFiledOn: "2026-12-12", dtFilingReference: "DT-123", dtEvidencePath: evidence })
    const [upload_] = await inMemoryDb.select().from(schema.preventionEvidenceUploads).where(eq(schema.preventionEvidenceUploads.path, evidence))
    expect(upload_?.worksiteId).toBe(WS_A)
  })

  it("alguien de otra faena no edita, ni el RIOHS de toda la empresa sin alcance total", async () => {
    const doc = await createRiohs(WS_A)
    await documents.uploadDocumentVersion({ input: { documentId: doc.id, file: pdf("riohs") }, ...ctx() })
    const outsider: WorksiteScope = { mode: "some", ids: [WS_B] }
    await expect(filings.saveRiohsConsultation({ documentId: doc.id, input: consultation, ...ctx(UPLOADER, outsider) })).rejects.toThrow()
    await expect(filings.getRiohsFilingView({ documentId: doc.id, scope: outsider, permissions: PERMISSIONS })).rejects.toThrow()

    const corporate = await createRiohs(null)
    await documents.uploadDocumentVersion({ input: { documentId: corporate.id, file: pdf("riohs-corp") }, ...ctx() })
    await expect(filings.saveRiohsConsultation({ documentId: corporate.id, input: consultation, ...ctx(UPLOADER, { mode: "some", ids: [WS_A] }) }))
      .rejects.toThrow(/todas las faenas/)
    // Con alcance total sí, y puede leerlo quien opera una faena.
    await filings.saveRiohsConsultation({ documentId: corporate.id, input: consultation, ...ctx() })
    const view = await filings.getRiohsFilingView({ documentId: corporate.id, scope: { mode: "some", ids: [WS_A] }, permissions: PERMISSIONS })
    expect(view.filing?.consultationSentOn).toBe("2026-12-01")
  })

  it("no tramita un documento que no es el RIOHS", async () => {
    const [type] = await inMemoryDb.select().from(schema.sstDocumentTypes).where(eq(schema.sstDocumentTypes.id, "sstdt-gestion_preventiva-pts"))
    const doc = await documents.createDocument({
      data: { categorySlug: type!.categorySlug, typeId: type!.id, title: "PTS", worksiteId: WS_A, dataClass: "operational", tags: [], extraMetadata: {} },
      ...ctx(),
    })
    await expect(filings.saveRiohsConsultation({ documentId: doc.id, input: consultation, ...ctx() })).rejects.toThrow(/Reglamento Interno/)
  })
})

describe("GOB-03 · constancia de entrega del RIOHS", () => {
  async function publishedWithTargets() {
    const doc = await createRiohs(WS_A)
    const version = await publish(doc.id)
    await documents.assignDocumentVersionToWorkforce({ versionId: version.id, assignmentReason: "Entrega del reglamento", worksiteId: WS_A, ...ctx() })
    const targets = await inMemoryDb.select().from(schema.sstDocumentDistributionTargets)
      .where(eq(schema.sstDocumentDistributionTargets.versionId, version.id))
    const byWorker = new Map(targets.map((target) => [target.workerId, target]))
    return { doc, version, t1: byWorker.get(W1)!, t2: byWorker.get(W2)! }
  }

  it("la exención individual sin archivo o sin medio se rechaza en el RIOHS", async () => {
    const { t1 } = await publishedWithTargets()
    await expect(documents.exemptDocumentDistributionTarget({ targetId: t1.id, reason: "Entregado por Talana", ...ctx() }))
      .rejects.toThrow(/cómo se entregó/)
    await expect(documents.exemptDocumentDistributionTarget({ targetId: t1.id, reason: "Entregado por Talana", medium: "otro", evidencePath: "", ...ctx() }))
      .rejects.toThrow(/constancia/)
    await expect(documents.exemptDocumentDistributionTarget({ targetId: t1.id, reason: "Entregado por Talana", evidencePath: "storage/riohs-evidence/x.pdf", ...ctx() }))
      .rejects.toThrow(/cómo se entregó/)
    // Un archivo que no se subió por la plataforma tampoco vale.
    await expect(documents.exemptDocumentDistributionTarget({ targetId: t1.id, reason: "Entregado por Talana", medium: "otro", evidencePath: "storage/riohs-evidence/inventado.pdf", ...ctx() }))
      .rejects.toThrow(/subido a la plataforma/)
    const [after] = await inMemoryDb.select().from(schema.sstDocumentDistributionTargets).where(eq(schema.sstDocumentDistributionTargets.id, t1.id))
    expect(after?.status).toBe("pendiente")
  })

  it("la exención con constancia se acepta y se cuenta aparte; sin constancia no prueba la entrega", async () => {
    const { version, t1, t2 } = await publishedWithTargets()
    const evidence = "storage/riohs-evidence/constancia-1.pdf"
    await upload(evidence, UPLOADER, "riohs")
    const exempted = await documents.exemptDocumentDistributionTarget({
      targetId: t1.id, reason: "Recibió el reglamento impreso", medium: "entrega_personal", evidencePath: evidence, ...ctx(),
    })
    expect(exempted).toMatchObject({ status: "exento", exemptionMedium: "entrega_personal", exemptionEvidencePath: evidence })

    // Una exención antigua, sin constancia, para la otra persona.
    await inMemoryDb.update(schema.sstDocumentDistributionTargets).set({
      status: "exento", exemptedByUserId: UPLOADER, exemptedAt: "2026-12-20T15:00:00.000Z", exemptionReason: "Entregado por Talana",
    }).where(eq(schema.sstDocumentDistributionTargets.id, t2.id))

    const rollout = await documents.assessDocumentWorkforceRollout(version.id, WS_A)
    expect(rollout).toMatchObject({ active: 2, acknowledged: 0, exempt: 2, exemptWithConstancy: 1, exemptWithoutConstancy: 1, pending: 0, unassigned: 0 })
    // Todo cerrado, pero con una exención sin constancia: no evidenciado, no completo.
    expect(rollout.complete).toBe(false)
    expect(rollout.notEvidenced).toBe(true)
  })

  it("cubierta con acuses y exenciones con constancia, la dotación queda completa", async () => {
    const { version, t1, t2 } = await publishedWithTargets()
    const evidence = "storage/riohs-evidence/constancia-2.pdf"
    await upload(evidence, UPLOADER, "riohs")
    await documents.exemptDocumentDistributionTarget({ targetId: t1.id, reason: "Recibió impreso", medium: "correo_certificado", evidencePath: evidence, ...ctx() })
    await inMemoryDb.update(schema.sstDocumentDistributionTargets).set({ status: "acusado" }).where(eq(schema.sstDocumentDistributionTargets.id, t2.id))
    const rollout = await documents.assessDocumentWorkforceRollout(version.id, WS_A)
    expect(rollout).toMatchObject({ acknowledged: 1, exemptWithConstancy: 1, complete: true, notEvidenced: false })
  })

  it("la exención en lote se rechaza en el RIOHS", async () => {
    const { version, t1, t2 } = await publishedWithTargets()
    await expect(documents.exemptDocumentDistributionTargets({
      versionId: version.id, targetIds: [t1.id, t2.id], reason: "Entregado por Talana", ...ctx(),
    })).rejects.toThrow(/no se exime en lote/)
    const targets = await inMemoryDb.select().from(schema.sstDocumentDistributionTargets).where(eq(schema.sstDocumentDistributionTargets.versionId, version.id))
    expect(targets.every((target) => target.status === "pendiente")).toBe(true)
  })

  it("el acuse con firma en papel crea la firma y cierra la asignación", async () => {
    const { version, t1 } = await publishedWithTargets()
    const paper = "storage/signature-evidence/papel-1.pdf"
    await upload(paper, UPLOADER, "signature")
    await documents.acknowledgeDocumentVersion({
      versionId: version.id, targetId: t1.id, method: "terreno",
      signature: { method: "papel", signerName: "Uno Sin Cuenta", paperEvidencePath: paper },
      ...ctx(),
    })
    const [target] = await inMemoryDb.select().from(schema.sstDocumentDistributionTargets).where(eq(schema.sstDocumentDistributionTargets.id, t1.id))
    expect(target?.status).toBe("acusado")
    const signatures = await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, t1.id))
    expect(signatures).toHaveLength(1)
    expect(signatures[0]).toMatchObject({
      subjectType: "riohs_receipt", role: "receptor", method: "papel", signerWorkerId: W1,
      paperEvidencePath: paper, worksiteId: WS_A, capturedByUserId: UPLOADER,
    })
    // Una asignación ya cerrada no se vuelve a firmar.
    await expect(documents.acknowledgeDocumentVersion({
      versionId: version.id, targetId: t1.id,
      signature: { method: "papel", signerName: "Uno Sin Cuenta", paperEvidencePath: paper },
      ...ctx(),
    })).rejects.toThrow(/pendiente/)
  })

  it("«no pudo firmar» deja el intento registrado y la entrega pendiente; sin firma no se registra", async () => {
    const { version, t2 } = await publishedWithTargets()
    await expect(documents.acknowledgeDocumentVersion({ versionId: version.id, targetId: t2.id, ...ctx() })).rejects.toThrow(/firma/)
    const result = await documents.acknowledgeDocumentVersion({
      versionId: version.id, targetId: t2.id,
      signature: { method: "no_pudo_firmar", signerName: "Dos Sin Cuenta", unableReason: "Estaba en turno de noche" },
      ...ctx(),
    })
    expect(result).toMatchObject({ status: "pendiente" })
    const [target] = await inMemoryDb.select().from(schema.sstDocumentDistributionTargets).where(eq(schema.sstDocumentDistributionTargets.id, t2.id))
    expect(target?.status).toBe("pendiente")
    const signatures = await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, t2.id))
    expect(signatures.map((row) => row.method)).toEqual(["no_pudo_firmar"])
  })

  it("quien opera otra faena no registra entregas en ésta", async () => {
    const { version, t1 } = await publishedWithTargets()
    const paper = "storage/signature-evidence/papel-2.pdf"
    await upload(paper, UPLOADER, "signature")
    await expect(documents.acknowledgeDocumentVersion({
      versionId: version.id, targetId: t1.id,
      signature: { method: "papel", signerName: "Uno Sin Cuenta", paperEvidencePath: paper },
      ...ctx(UPLOADER, { mode: "some", ids: [WS_B] }),
    })).rejects.toThrow()
  })
})
