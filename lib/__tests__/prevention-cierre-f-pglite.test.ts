/**
 * Cierre normativo, línea F contra una base real (PGlite): publicación del PTS
 * con contenido mínimo (GOB-26) y su equipo de la flota, catálogo base de
 * requisitos legales (GOB-13) y sustancias, residuos y transporte (RIE-17).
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
import { PTS_SECTIONS } from "@/lib/prevention/document-sections"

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

const tmpStorageDir = mkdtempSync(join(tmpdir(), "pts-cierre-"))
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
const ptsEquipment = await import("@/lib/services/prevention-documents/pts-equipment")
const legalBase = await import("@/lib/services/prevention-legal-base-requirements")
const substances = await import("@/lib/services/prevention-substances")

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
const TYPE_PTS = "sstdt-gestion_preventiva-pts"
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

async function upload(path_: string, userId: string, domain: "substances" | "signature", mime = "application/pdf") {
  await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
    path: path_, domain, uploadedByUserId: userId, worksiteId: null,
    sha256: "b".repeat(64), sizeBytes: 10, mimeType: mime, createdAt: "2026-12-20T15:00:00.000Z",
  })
}


const MANDATORY_PTS = PTS_SECTIONS.filter((section) => section.mandatory && !section.derived).map((section) => section.id)

async function createPts(extraMetadata: Record<string, unknown>) {
  const [type] = await inMemoryDb.select().from(schema.sstDocumentTypes).where(eq(schema.sstDocumentTypes.id, TYPE_PTS))
  return documents.createDocument({
    data: { categorySlug: type!.categorySlug, typeId: TYPE_PTS, title: "PTS izaje", worksiteId: WS_A, dataClass: "operational", tags: [], extraMetadata },
    ...ctx(),
  })
}

async function approveVersion(documentId: string) {
  const version = await documents.uploadDocumentVersion({ input: { documentId, file: pdf("pts") }, ...ctx() })
  await documents.submitDocumentVersionForReview({ versionId: version.id, ...ctx() })
  await documents.markDocumentVersionReviewed({ versionId: version.id, ...ctx(REVIEWER) })
  await documents.approveDocumentVersion({ versionId: version.id, ...ctx(APPROVER) })
  return version
}

async function seedVehicle(id: string, over: Partial<typeof schema.fuelVehicles.$inferInsert> = {}) {
  await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-camion", slug: "camion", name: "Camión" }).onConflictDoNothing()
  await inMemoryDb.insert(schema.fuelVehicles).values({
    id, plate: `PT${id.slice(-4).toUpperCase()}`, code: `KA-${id.slice(-2)}`, type: "Camión", equipmentTypeId: "fet-camion", worksiteId: WS_A, isActive: true, ...over,
  })
}

beforeEach(async () => {
  await pg.exec(`TRUNCATE TABLE users, worksites, sst_document_categories, fuel_vehicles, prevention_legal_requirements, prevention_waste_records, prevention_evidence_uploads RESTART IDENTITY CASCADE`)
  await inMemoryDb.insert(schema.users).values([UPLOADER, REVIEWER, APPROVER].map((id) => ({
    id, name: id, email: `${id}@example.test`, hashedPassword: "x",
  })))
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena Norte", code: "FN", isActive: true },
    { id: WS_B, name: "Faena Sur", code: "FS", isActive: true },
  ])
  await documents.seedDefaultCategories()
})

describe("GOB-26: publicación del PTS y equipo de la flota", () => {
  it("una versión nueva de PTS sin su contenido mínimo no se publica; una anterior al corte sí", async () => {
    const doc = await createPts({})
    const version = await approveVersion(doc.id)
    await expect(documents.publishDocumentVersion({ versionId: version.id, ...ctx() })).rejects.toThrow(/contenido mínimo/)

    // Declaradas todas las secciones a mano, sólo falta la derivada: los riesgos de la MIPER vinculados.
    await inMemoryDb.update(schema.sstDocuments).set({ extraMetadata: { ptsSections: MANDATORY_PTS, ptsSectionsNotApplicable: { sustancias: "No usa sustancias", manual_fabricante: "Sin manual del fabricante" } } }).where(eq(schema.sstDocuments.id, doc.id))
    await expect(documents.publishDocumentVersion({ versionId: version.id, ...ctx() })).rejects.toThrow(/Riesgos de la MIPER/)

    // Una versión creada antes del corte conserva el comportamiento anterior.
    await inMemoryDb.update(schema.sstDocumentVersions).set({ createdAt: "2026-06-01T12:00:00.000Z" }).where(eq(schema.sstDocumentVersions.id, version.id))
    await documents.publishDocumentVersion({ versionId: version.id, ...ctx() })
    const [published] = await inMemoryDb.select().from(schema.sstDocuments).where(eq(schema.sstDocuments.id, doc.id))
    expect(published?.status).toBe("vigente")
  })

  it("guarda el equipo de la flota sin tocar el vehículo y rechaza un PTS ajeno o un equipo fuera de alcance", async () => {
    await seedVehicle("veh-0001")
    await seedVehicle("veh-0002", { worksiteId: WS_B })
    const doc = await createPts({})
    await ptsEquipment.setPtsEquipment({ documentId: doc.id, vehicleId: "veh-0001", ...ctx() })
    const [after] = await inMemoryDb.select().from(schema.sstDocuments).where(eq(schema.sstDocuments.id, doc.id))
    expect(after?.equipmentVehicleId).toBe("veh-0001")
    const [vehicle] = await inMemoryDb.select().from(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, "veh-0001"))
    expect(vehicle?.worksiteId).toBe(WS_A)

    const scopeA: WorksiteScope = { mode: "some", ids: [WS_A] }
    await expect(ptsEquipment.setPtsEquipment({ documentId: doc.id, vehicleId: "veh-0002", ...ctx(UPLOADER, scopeA) })).rejects.toThrow(/faena a la que tengas acceso/)
    await expect(ptsEquipment.setPtsEquipment({ documentId: doc.id, vehicleId: "no-existe", ...ctx() })).rejects.toThrow(/no existe/)
    const options = await ptsEquipment.listPtsEquipmentOptions(scopeA)
    expect(options.map((option) => option.id)).toEqual(["veh-0001"])

    await ptsEquipment.setPtsEquipment({ documentId: doc.id, vehicleId: null, ...ctx() })
    const [cleared] = await inMemoryDb.select().from(schema.sstDocuments).where(eq(schema.sstDocuments.id, doc.id))
    expect(cleared?.equipmentVehicleId).toBeNull()
  })
})

describe("GOB-13: catálogo base de requisitos legales", () => {
  const access = { userId: UPLOADER, scope: ALL, permissions: ["prevention:legal:assess"] }

  it("carga borradores y repetirlo no duplica", async () => {
    const first = await legalBase.loadBaseLegalRequirements(access)
    expect(first.created).toBeGreaterThan(10)
    expect(first.skipped).toBe(0)
    const rows = await inMemoryDb.select().from(schema.preventionLegalRequirements)
    expect(rows).toHaveLength(first.created)
    expect(rows.every((row) => row.status === "draft")).toBe(true)
    expect(rows.map((row) => row.code)).toContain("DS44-ART-36")

    const second = await legalBase.loadBaseLegalRequirements(access)
    expect(second).toEqual({ created: 0, skipped: first.created })
    expect(await inMemoryDb.select().from(schema.preventionLegalRequirements)).toHaveLength(first.created)
  })
})

describe("RIE-17: residuos peligrosos, recordatorios y transporte", () => {
  const manage = { userId: UPLOADER, scope: "all" as const, permissions: [substances.SUBSTANCES_VIEW_PERMISSION, substances.SUBSTANCES_MANAGE_PERMISSION] }
  const waste = { worksiteId: WS_A, wasteName: "Aceite usado", hazardClass: "inflamabilidad", quantity: "200", unit: "l", removedOn: "2026-12-10", carrierName: "Transportes Verde", destinationName: "Planta autorizada", sidrepReference: "SIDREP-123" }

  it("registra un residuo con su retiro, lo lista y valida fechas y alcance", async () => {
    const created = await substances.saveWasteRecord(waste, manage)
    const [row] = await substances.listWasteRecords(manage)
    expect(row).toMatchObject({ id: created.id, wasteName: "Aceite usado", quantity: "200", worksiteName: "Faena Norte" })

    await expect(substances.saveWasteRecord({ ...waste, removedOn: "2999-01-01" }, manage)).rejects.toThrow(/futura/)
    await expect(substances.saveWasteRecord({ ...waste, generatedOn: "2026-12-11" }, manage)).rejects.toThrow(/anterior a la generación/)
    await expect(substances.saveWasteRecord({ ...waste, quantity: "cero" }, manage)).rejects.toThrow(/número mayor/)
    await expect(substances.saveWasteRecord(waste, { ...manage, scope: [WS_B] })).rejects.toThrow(/fuera de tu alcance/)
    await expect(substances.saveWasteRecord(waste, { ...manage, permissions: [substances.SUBSTANCES_VIEW_PERMISSION] })).rejects.toThrow(/permiso/)
    // Un comprobante que no pasó por la subida no vale.
    await expect(substances.saveWasteRecord({ ...waste, evidencePath: "storage/substances-evidence/inventado.pdf" }, manage)).rejects.toThrow(/subirse a la plataforma/)

    await upload("storage/substances-evidence/retiro.pdf", UPLOADER, "substances")
    await substances.saveWasteRecord({ id: created.id, ...waste, evidencePath: "storage/substances-evidence/retiro.pdf" }, manage)
    expect((await substances.listWasteRecords(manage))[0]?.evidencePath).toBe("storage/substances-evidence/retiro.pdf")
  })

  it("los recordatorios incluyen la autorización de lodos vencida y la sustancia sin HDS", async () => {
    await inMemoryDb.insert(schema.preventionSludgeGenerators).values({
      id: "slgen-1", name: "Planta Norte", worksiteId: WS_A, sludgeClass: "A", authorizationNumber: "RES-1", authorizationExpiresOn: "2026-11-01",
      createdByUserId: UPLOADER,
    })
    await inMemoryDb.insert(schema.preventionHazardousSubstances).values({ id: "hs-1", name: "Diésel", createdByUserId: UPLOADER })
    const reminders = await substances.listSubstanceReminders(manage, "2026-12-10")
    expect(reminders.map((item) => item.id).sort()).toEqual(["hds-missing:hs-1", "sludge-expired:slgen-1"])
    expect(reminders.find((item) => item.kind === "lodo_autorizacion")).toMatchObject({ tone: "danger", dueDate: "2026-11-01" })
    expect(await substances.listSubstanceReminders({ ...manage, permissions: [] })).toEqual([])
  })

  it("el control DS 298 lee la flota: antigüedad, sólo equipos de carretera y sin escribir flota", async () => {
    await seedVehicle("veh-0010", { year: 2020 })
    await seedVehicle("veh-0011", { year: 2005 })
    await seedVehicle("veh-0012", { type: "Retroexcavadora", year: 2020 })
    const rows = await substances.listTransportVehicles(manage, { currentYear: 2026 })
    expect(rows.map((row) => row.id).sort()).toEqual(["veh-0010", "veh-0011"])
    expect(rows.find((row) => row.id === "veh-0010")?.assessment).toMatchObject({ age: "ok", verdict: "pendiente" })
    expect(rows.find((row) => row.id === "veh-0011")?.assessment).toMatchObject({ age: "excede", verdict: "no_cumple" })
  })

  it("anotar el registrador cierra el control DS 298 y queda auditado, sin escribir flota", async () => {
    await seedVehicle("veh-0020", { year: 2021 })
    const [before] = await inMemoryDb.select().from(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, "veh-0020"))
    await substances.setTransportVehicleRecorder({ vehicleId: "veh-0020", hasSpeedRecorder: true }, manage)
    let rows = await substances.listTransportVehicles(manage, { currentYear: 2026 })
    expect(rows.find((row) => row.id === "veh-0020")?.assessment).toMatchObject({ recorder: "con_registrador", verdict: "cumple" })
    await substances.setTransportVehicleRecorder({ vehicleId: "veh-0020", hasSpeedRecorder: false }, manage)
    rows = await substances.listTransportVehicles(manage, { currentYear: 2026 })
    expect(rows.find((row) => row.id === "veh-0020")?.assessment).toMatchObject({ recorder: "sin_registrador", verdict: "no_cumple" })
    const audits = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, "veh-0020"))
    expect(audits.map((row) => row.action).sort()).toEqual(["create", "update"])
    const [after] = await inMemoryDb.select().from(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, "veh-0020"))
    expect(after).toEqual(before)
  })

  it("sin permiso de gestión no se anota el registrador", async () => {
    await seedVehicle("veh-0021", { year: 2021 })
    await expect(substances.setTransportVehicleRecorder({ vehicleId: "veh-0021", hasSpeedRecorder: true }, { ...manage, permissions: ["prevention:substances:view"] }))
      .rejects.toThrow(/permiso/)
  })
})
