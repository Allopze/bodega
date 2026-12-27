import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { HrActor } from "@/lib/hr/types"
import { HR_OPEN_WORKSITE, hrActor, hrSession, hrUserId, hrWorkerId, seedHrFixture, type HrCastKey } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

const signedIn = vi.hoisted(() => ({ session: null as unknown }))
vi.mock("@/lib/auth/auth", () => ({ auth: async () => signedIn.session }))
vi.mock("@/lib/auth/can", () => ({ requireAnyPermission: async () => signedIn.session }))

const documents = () => import("./documents")

const CONTEXT = { ip: "203.0.113.9", userAgent: "vitest" }
const SECRET = "contenido reservado del documento"
const pdf = (text = SECRET) => ({ fileName: "respaldo.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.7\n${text}`) })

let storage: string
const storedFiles = () => readdir(path.join(storage, "prevention-sensitive"))
const withoutHealth = (): HrActor => {
  const paula = hrActor("paula")
  return { ...paula, permissions: paula.permissions.filter((permission) => permission !== "rrhh:health:view") }
}
const accesses = (documentId: string, outcome: "granted" | "denied") => testDb.select().from(schema.preventionSensitiveAccessAudit)
  .where(and(
    eq(schema.preventionSensitiveAccessAudit.entityId, documentId),
    eq(schema.preventionSensitiveAccessAudit.action, "read_hr_document"),
    eq(schema.preventionSensitiveAccessAudit.outcome, outcome),
  ))
const documentRow = async (id: string) => (await testDb.select().from(schema.hrDocuments).where(eq(schema.hrDocuments.id, id)))[0]!
/** Lo que quedó en la auditoría de un documento, en orden. */
const logged = async (id: string) => (await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, id)).orderBy(schema.auditLog.createdAt))
  .map((entry) => [entry.action, entry.userId, JSON.parse(entry.newState!)])

async function upload(worker: HrCastKey, extra: Record<string, unknown> = {}) {
  const { uploadHrDocument } = await documents()
  const { documentId } = await uploadHrDocument(hrActor("paula"), { workerId: hrWorkerId(worker), kind: "contrato", title: "Contrato", ...extra }, pdf(), CONTEXT)
  return documentId
}

function absence(id: string, worker: HrCastKey, extra: Partial<typeof schema.hrAbsences.$inferInsert>): typeof schema.hrAbsences.$inferInsert {
  return {
    id, workerId: hrWorkerId(worker), type: "permiso_con_goce", startsOn: "2026-12-14", endsOn: "2026-12-18",
    businessDays: 5, calendarDays: 5, status: "aprobada", source: "chome", ...extra,
  }
}

beforeAll(async () => {
  storage = await mkdtemp(path.join(tmpdir(), "hr-documents-"))
  vi.stubEnv("STORAGE_PATH", storage)
  vi.stubEnv("PREVENTION_DATA_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"))
  vi.stubEnv("PREVENTION_DATA_ENCRYPTION_KEY_VERSION", "hr-test")
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
  await testDb.insert(schema.hrAbsences).values([
    absence("a-nac", "ana", { legalKind: "nacimiento" }),
    absence("a-exam", "ana", { legalKind: "examenes_preventivos", startsOn: "2026-12-21", endsOn: "2026-12-21", businessDays: 1, calendarDays: 1 }),
    absence("a-lic", "ana", { type: "licencia_medica", startsOn: "2026-11-02", endsOn: "2026-11-06" }),
    absence("a-boda", "ana", { legalKind: "matrimonio", startsOn: "2027-02-01", endsOn: "2027-02-05" }),
    absence("a-anulada", "ana", { legalKind: "matrimonio", startsOn: "2027-03-01", endsOn: "2027-03-05", status: "anulada", cancelledAt: "2026-12-20T12:00:00Z" }),
    absence("a-tomas", "tomas", { legalKind: "matrimonio" }),
  ])
})
afterAll(async () => {
  delete testGlobal.__db
  vi.unstubAllEnvs()
  await pg.close()
  await rm(storage, { recursive: true, force: true })
})

describe("quién abre un documento laboral", () => {
  it("ni una compañera, ni la jefatura, ni quien aprueba en la faena abren uno ajeno, y cada intento queda", async () => {
    const id = await upload("ana")
    const { readHrDocument, listWorkerDocuments, voidHrDocument, uploadHrDocument } = await documents()
    for (const key of ["tomas", "luis", "marta", "bruno"] as const) {
      await expect(readHrDocument(hrActor(key), id, CONTEXT)).rejects.toMatchObject({ code: "not_found" })
      await expect(listWorkerDocuments(hrActor(key), hrWorkerId("ana"))).rejects.toMatchObject({ code: "not_found" })
      await expect(voidHrDocument(hrActor(key), { documentId: id, reason: "No corresponde" })).rejects.toMatchObject({ code: "not_found" })
    }
    await expect(uploadHrDocument(hrActor("luis"), { workerId: hrWorkerId("ana"), kind: "otro", title: "Nota" }, pdf(), CONTEXT))
      .rejects.toMatchObject({ code: "not_found" })
    const denied = await accesses(id, "denied")
    expect(denied.map((row) => row.actorUserId).sort()).toEqual(["bruno", "luis", "marta", "tomas"].map((key) => hrUserId(key as HrCastKey)).sort())
    expect(denied[0]).toMatchObject({ domain: "hr", subjectWorkerId: hrWorkerId("ana"), ip: CONTEXT.ip })
    expect(await accesses(id, "granted")).toHaveLength(0)
  })

  it("la dueña abre el suyo, y deja de abrirlo si se oculta o se anula", async () => {
    const id = await upload("ana")
    const hidden = await upload("ana", { visibleToWorker: false })
    const { readHrDocument, listMyDocuments, voidHrDocument } = await documents()
    expect((await readHrDocument(hrActor("ana"), id, CONTEXT)).buffer.toString()).toContain(SECRET)
    expect(await accesses(id, "granted")).toHaveLength(1)
    await expect(readHrDocument(hrActor("ana"), hidden, CONTEXT)).rejects.toMatchObject({ code: "not_found" })
    expect((await listMyDocuments(hrActor("ana"))).map((row) => row.id)).not.toContain(hidden)

    await expect(voidHrDocument(hrActor("paula"), { documentId: id, reason: " a " })).rejects.toThrow("Escribe el motivo")
    await expect(voidHrDocument(hrActor("paula"), { documentId: id, reason: "a".repeat(1001) })).rejects.toThrow("admite hasta")
    await voidHrDocument(hrActor("paula"), { documentId: id, reason: "Archivo equivocado" })
    expect(await logged(id)).toEqual([
      ["create", hrUserId("paula"), { workerId: hrWorkerId("ana"), kind: "contrato", source: "chome", absenceId: null }],
      ["cancel", hrUserId("paula"), { status: "anulado" }],
    ])
    // Sólo ése.
    expect(await documentRow(hidden)).toMatchObject({ status: "vigente", voidedAt: null })
    await expect(readHrDocument(hrActor("ana"), id, CONTEXT)).rejects.toMatchObject({ code: "not_found" })
    expect((await listMyDocuments(hrActor("ana"))).map((row) => row.id)).not.toContain(id)
    // Recursos Humanos sigue viendo lo oculto y lo anulado.
    await expect(readHrDocument(hrActor("paula"), id, CONTEXT)).resolves.toBeDefined()
    await expect(readHrDocument(hrActor("paula"), hidden, CONTEXT)).resolves.toBeDefined()
    await expect(voidHrDocument(hrActor("paula"), { documentId: id, reason: "Otra vez" })).rejects.toMatchObject({ code: "conflict" })
  })

  it("Recursos Humanos no anula un documento propio", async () => {
    const id = await upload("paula")
    const { listWorkerDocuments, voidHrDocument } = await documents()
    await expect(voidHrDocument(hrActor("paula"), { documentId: id, reason: "No corresponde" })).rejects.toMatchObject({ code: "forbidden" })
    expect((await listWorkerDocuments(hrActor("paula"), hrWorkerId("paula")))[0]).toMatchObject({ id, canVoid: false })
    expect((await listWorkerDocuments(hrActor("admin"), hrWorkerId("paula")))[0]).toMatchObject({ id, canVoid: true })
  })

  it("el certificado de una ausencia de salud pide además ver datos de salud", async () => {
    const { attachAbsenceCertificate, readHrDocument, listWorkerDocuments, voidHrDocument } = await documents()
    const { documentId } = await attachAbsenceCertificate(hrActor("ana"), "a-exam", pdf(), CONTEXT)
    expect((await documentRow(documentId)).title).toBe("Certificado")
    await expect(readHrDocument(withoutHealth(), documentId, CONTEXT)).rejects.toMatchObject({ code: "not_found" })
    expect(await accesses(documentId, "denied")).toHaveLength(1)
    expect((await listWorkerDocuments(withoutHealth(), hrWorkerId("ana"))).map((row) => row.id)).not.toContain(documentId)
    await expect(voidHrDocument(withoutHealth(), { documentId, reason: "No corresponde" })).rejects.toMatchObject({ code: "not_found" })
    await expect(readHrDocument(hrActor("paula"), documentId, CONTEXT)).resolves.toBeDefined()
    await expect(readHrDocument(hrActor("ana"), documentId, CONTEXT)).resolves.toBeDefined()
    // El registro de accesos y la auditoría no cuentan de qué es.
    const trail = JSON.stringify([
      await testDb.select().from(schema.preventionSensitiveAccessAudit), await testDb.select().from(schema.auditLog),
    ])
    expect(trail).not.toMatch(/examen|salud|licencia/i)
  })

  it("la ruta entrega el archivo sin caché y responde 404 a lo negado y a lo inexistente", async () => {
    const id = await upload("ana")
    const { GET } = await import("@/app/api/rrhh/documentos/[id]/route")
    const get = (key: HrCastKey, documentId: string) => {
      signedIn.session = hrSession(key)
      return GET(new Request(`http://localhost/api/rrhh/documentos/${documentId}`), { params: Promise.resolve({ id: documentId }) })
    }
    const ok = await get("ana", id)
    expect(ok.status).toBe(200)
    expect(ok.headers.get("cache-control")).toBe("private, no-store")
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff")
    expect(ok.headers.get("content-type")).toBe("application/pdf")
    expect(ok.headers.get("content-disposition")).toContain("filename*=UTF-8''respaldo.pdf")
    const denied = await get("luis", id)
    const missing = await get("luis", "hrd-no-existe")
    expect([denied.status, missing.status]).toEqual([404, 404])
    expect(await denied.text()).toBe(await missing.text())
    signedIn.session = null
    expect((await GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) })).status).toBe(401)
  })

  it("la ruta de archivos sensibles de Prevención no abre un documento laboral", async () => {
    const id = await upload("ana")
    const { readPreventionSensitiveFile } = await import("@/lib/services/prevention-sensitive-files")
    await expect(readPreventionSensitiveFile({
      fileId: (await documentRow(id)).fileId, purpose: "Revisión de prueba", ctx: { userId: hrUserId("paula") },
      scope: { mode: "all", ids: [] }, permissions: ["prevention:reserved_case:view"],
    })).rejects.toThrow(/fuera de alcance/)
  })
})

describe("qué queda guardado", () => {
  it("en disco va cifrado, y un archivo alterado no se entrega", async () => {
    const id = await upload("ana")
    const [file] = await testDb.select().from(schema.preventionSensitiveFiles).where(eq(schema.preventionSensitiveFiles.id, (await documentRow(id)).fileId))
    expect(file).toMatchObject({ domain: "hr", worksiteId: HR_OPEN_WORKSITE, subjectWorkerId: hrWorkerId("ana") })
    const stored = path.join(storage, "prevention-sensitive", `${file!.id}.bin`)
    const encrypted = await readFile(stored)
    expect(encrypted.includes(SECRET)).toBe(false)
    encrypted[0] = encrypted[0]! ^ 1
    await writeFile(stored, encrypted)
    const { readHrDocument } = await documents()
    await expect(readHrDocument(hrActor("paula"), id, CONTEXT)).rejects.toThrow(/integridad/)
    // Tampoco si lo alterado es la fila que dice dónde está o cuál es su huella.
    const other = await upload("ana")
    const tamper = (values: object) => testDb.update(schema.preventionSensitiveFiles).set(values).where(eq(schema.preventionSensitiveFiles.entityId, other))
    await tamper({ sourceChecksum: "f".repeat(64) })
    await expect(readHrDocument(hrActor("paula"), other, CONTEXT)).rejects.toThrow(/no coincide con el original/)
    await tamper({ encryptedFilePath: "../../afuera.bin" })
    await expect(readHrDocument(hrActor("paula"), other, CONTEXT)).rejects.toThrow(/Ruta de documento/)
    expect([await accesses(id, "denied"), await accesses(other, "denied")].map((rows) => rows.length)).toEqual([1, 2])
    expect([await accesses(id, "granted"), await accesses(other, "granted")].flat()).toEqual([])
  })

  it("rechaza lo que no es PDF ni imagen aunque diga serlo, y lo que pesa más de 10 MB", async () => {
    const { storeHrDocument } = await documents()
    const before = await storedFiles()
    const store = (buffer: Buffer) => storeHrDocument({
      workerId: hrWorkerId("ana"), kind: "otro", title: "Prueba", source: "chome", actorUserId: hrUserId("paula"),
      file: { fileName: "falso.pdf", mimeType: "application/pdf", buffer },
    })
    await expect(store(Buffer.alloc(0))).rejects.toThrow("está vacío")
    await expect(store(Buffer.from("<script>alert(1)</script>"))).rejects.toMatchObject({ code: "invalid" })
    await expect(store(Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(10 * 1024 * 1024)]))).rejects.toMatchObject({ code: "invalid" })
    expect(await storedFiles()).toEqual(before)
    const { documentId } = await store(Buffer.from("RIFF0000WEBPVP8 datos"))
    const [file] = await testDb.select().from(schema.preventionSensitiveFiles).where(eq(schema.preventionSensitiveFiles.entityId, documentId))
    expect(file).toMatchObject({ mimeType: "image/webp", fileName: "falso.pdf.webp" })
  })

  it("repetir un externalId no duplica la fila ni el archivo, tampoco a la vez", async () => {
    const { storeHrDocument } = await documents()
    const before = (await storedFiles()).length
    const store = () => storeHrDocument({
      workerId: hrWorkerId("ana"), kind: "comprobante_vacaciones", title: "Comprobante", source: "talana",
      externalId: "cvac:501", actorUserId: hrUserId("paula"), file: pdf(),
    })
    const results = await Promise.all([store(), store()])
    results.push(await store())
    expect(results.map((result) => result.created).sort()).toEqual([false, false, true])
    expect(new Set(results.map((result) => result.documentId)).size).toBe(1)
    expect((await storedFiles()).length).toBe(before + 1)
  })

  it("si la base falla no queda archivo en disco", async () => {
    const { storeHrDocument } = await documents()
    const before = await storedFiles()
    await expect(storeHrDocument({
      workerId: hrWorkerId("ana"), kind: "otro", title: "Prueba", period: "2026-13", source: "chome",
      actorUserId: hrUserId("paula"), file: pdf(),
    })).rejects.toThrow()
    expect(await storedFiles()).toEqual(before)
  })
})

describe("certificados", () => {
  it("el de un permiso de ley pide el mismo permiso que el de salud", async () => {
    const { attachAbsenceCertificate, listWorkerDocuments, readHrDocument, uploadHrDocument } = await documents()
    const { documentId } = await attachAbsenceCertificate(hrActor("ana"), "a-boda", pdf(), CONTEXT)
    await expect(readHrDocument(withoutHealth(), documentId, CONTEXT)).rejects.toMatchObject({ code: "not_found" })
    expect((await listWorkerDocuments(withoutHealth(), hrWorkerId("ana"))).map((row) => row.id)).not.toContain(documentId)
    // Ni un error distinto le dice que existe.
    await expect(attachAbsenceCertificate(withoutHealth(), "a-boda", pdf(), CONTEXT)).rejects.toMatchObject({ code: "not_found" })
    await expect(uploadHrDocument(withoutHealth(), { workerId: hrWorkerId("ana"), kind: "certificado", title: "Licencia", absenceId: "a-lic" }, pdf(), CONTEXT))
      .rejects.toMatchObject({ code: "not_found" })
  })

  it("con el permiso ya aprobado la persona no cambia el certificado que se revisó; Recursos Humanos sí", async () => {
    const { attachAbsenceCertificate, certificatesByAbsence } = await documents()
    const { documentId: reviewed } = await attachAbsenceCertificate(hrActor("paula"), "a-boda", pdf("revisado"), CONTEXT)
    await expect(attachAbsenceCertificate(hrActor("ana"), "a-boda", pdf("otro"), CONTEXT)).rejects.toThrow("ya se aprobó con su certificado")
    expect((await certificatesByAbsence(["a-boda"])).get("a-boda")).toBe(reviewed)
    await attachAbsenceCertificate(hrActor("paula"), "a-boda", pdf("otro"), CONTEXT)
    expect((await certificatesByAbsence(["a-boda"])).get("a-boda")).not.toBe(reviewed)
  })

  it("una ausencia anulada no admite certificado, por ningún camino", async () => {
    const { attachAbsenceCertificate, uploadHrDocument } = await documents()
    const before = await storedFiles()
    await expect(attachAbsenceCertificate(hrActor("ana"), "a-anulada", pdf(), CONTEXT)).rejects.toMatchObject({ code: "conflict" })
    await expect(uploadHrDocument(hrActor("paula"), { workerId: hrWorkerId("ana"), kind: "certificado", title: "Tarde", absenceId: "a-anulada" }, pdf(), CONTEXT))
      .rejects.toMatchObject({ code: "conflict" })
    expect(await storedFiles()).toEqual(before)
  })

  it("adjuntar otro anula el anterior, y nada más: ni el de otra ausencia ni otro documento de la misma", async () => {
    const { attachAbsenceCertificate, certificatesByAbsence } = await documents()
    const { documentId: wedding } = await attachAbsenceCertificate(hrActor("paula"), "a-boda", pdf(), CONTEXT)
    const letter = await upload("ana", { kind: "otro", title: "Carta", absenceId: "a-nac" })
    const { documentId: first } = await attachAbsenceCertificate(hrActor("ana"), "a-nac", pdf(), CONTEXT)
    expect((await documentRow(first)).title).toBe("Certificado de nacimiento o resolución de adopción")
    const { documentId: second } = await attachAbsenceCertificate(hrActor("paula"), "a-nac", pdf(), CONTEXT)
    const { documentId: third } = await attachAbsenceCertificate(hrActor("paula"), "a-nac", pdf(), CONTEXT)
    expect(await documentRow(first)).toMatchObject({ status: "anulado", voidReason: "Reemplazado" })
    expect((await logged(first)).slice(1)).toEqual([["cancel", hrUserId("paula"), { status: "anulado", replacedBy: second }]])
    for (const id of [wedding, letter]) expect((await documentRow(id)).status).toBe("vigente")
    expect(await certificatesByAbsence(["a-nac", "a-lic"])).toEqual(new Map([["a-nac", third]]))
    expect(await testDb.select().from(schema.preventionSensitiveAccessAudit).where(eq(schema.preventionSensitiveAccessAudit.entityId, first)))
      .toMatchObject([{ action: "create", outcome: "granted", actorUserId: hrUserId("ana"), subjectWorkerId: hrWorkerId("ana") }])
  })

  it("al cambiar las fechas pasa sólo el certificado vigente de esa ausencia", async () => {
    const { attachAbsenceCertificate, certificatesByAbsence, moveCertificate } = await documents()
    await testDb.insert(schema.hrAbsences).values([
      absence("p-nac", "pedro", { legalKind: "nacimiento" }),
      absence("p-nueva", "pedro", { legalKind: "nacimiento", startsOn: "2027-04-05", endsOn: "2027-04-09" }),
    ])
    const { documentId: old } = await attachAbsenceCertificate(hrActor("paula"), "p-nac", pdf(), CONTEXT)
    const { documentId: current } = await attachAbsenceCertificate(hrActor("paula"), "p-nac", pdf(), CONTEXT)
    const before = await certificatesByAbsence(["a-boda"])
    expect(before.size).toBe(1)
    await testDb.transaction((tx) => moveCertificate(tx as never, {
      fromAbsenceId: "p-nac", toAbsenceId: "p-nueva", actorUserId: hrUserId("paula"), worksiteId: HR_OPEN_WORKSITE,
    }))
    expect(await certificatesByAbsence(["a-boda", "p-nac", "p-nueva"])).toEqual(new Map([...before, ["p-nueva", current]]))
    expect((await documentRow(old)).absenceId).toBe("p-nac")
    expect((await logged(current)).at(-1)).toEqual(["update", hrUserId("paula"), { absenceId: "p-nueva" }])
  })

  it("de uno de salud no se guarda el nombre que se le puso ni sale a la auditoría por qué se anuló", async () => {
    const id = await upload("ana", { kind: "certificado", title: "Ecografía mamaria", absenceId: "a-exam" })
    expect((await documentRow(id)).title).toBe("Certificado")
    const { voidHrDocument } = await documents()
    await voidHrDocument(hrActor("paula"), { documentId: id, reason: "Era otra ecografía" })
    expect((await documentRow(id)).voidReason).toBe("Era otra ecografía")
    expect(JSON.stringify(await testDb.select().from(schema.auditLog))).not.toMatch(/ecograf/i)
    const { certificatesByAbsence } = await documents()
    expect((await certificatesByAbsence(["a-exam"])).size).toBe(0)
  })

  it("en una licencia no se adjunta nada, ni subiéndolo aparte", async () => {
    const { attachAbsenceCertificate, uploadHrDocument } = await documents()
    await expect(attachAbsenceCertificate(hrActor("ana"), "a-lic", pdf(), CONTEXT)).rejects.toThrow(/licencia/)
    await expect(uploadHrDocument(hrActor("paula"), { workerId: hrWorkerId("ana"), kind: "certificado", title: "Licencia", absenceId: "a-lic" }, pdf(), CONTEXT))
      .rejects.toThrow(/licencia/)
  })

  it("nadie adjunta a un permiso ajeno, ni a uno que no pide certificado, y en Talana no se adjunta", async () => {
    const { attachAbsenceCertificate, storeHrDocument, uploadHrDocument } = await documents()
    await testDb.insert(schema.hrAbsences).values(absence("p-tramite", "pedro", { legalKind: "otro" }))
    await expect(attachAbsenceCertificate(hrActor("paula"), "p-tramite", pdf(), CONTEXT)).rejects.toThrow("no pide certificado")
    await expect(storeHrDocument({
      workerId: hrWorkerId("ana"), kind: "otro", title: "Ajeno", absenceId: "a-tomas", source: "chome", actorUserId: hrUserId("paula"), file: pdf(),
    })).rejects.toMatchObject({ code: "not_found" })
    await expect(attachAbsenceCertificate(hrActor("luis"), "a-nac", pdf(), CONTEXT)).rejects.toMatchObject({ code: "not_found" })
    await expect(attachAbsenceCertificate(hrActor("tomas"), "a-tomas", pdf(), CONTEXT)).rejects.toMatchObject({ code: "conflict" })
    await expect(uploadHrDocument(hrActor("paula"), { workerId: hrWorkerId("ana"), kind: "certificado", title: "Ajeno", absenceId: "a-tomas" }, pdf(), CONTEXT))
      .rejects.toMatchObject({ code: "not_found" })
  })
})

describe("exportación de datos de una persona", () => {
  it("trae lo suyo y nada de otra; de qué es una ausencia reservada, sólo si quien exporta puede saberlo", async () => {
    await upload("ana", { title: "Contrato de Ana" })
    await upload("tomas", { title: "Contrato de Tomás" })
    const NOW = "2026-12-27T12:00:00.000Z"
    await testDb.insert(schema.preventionPrivacyRequests).values({
      id: "ppr-hr", subjectWorkerId: hrWorkerId("ana"), rightType: "access", status: "en_proceso", requestScope: "Todo",
      receivedAt: NOW, identityVerifiedAt: NOW, identityVerifiedByUserId: hrUserId("paula"), createdAt: NOW, updatedAt: NOW,
    })
    const { getPreventionPrivacyExportDataset } = await import("@/lib/services/prevention-privacy")
    const exportWith = (permissions: string[]) => getPreventionPrivacyExportDataset({
      requestId: "ppr-hr", includeClinical: false, purpose: "Derecho de acceso", ctx: { userId: hrUserId("paula") },
      scope: { mode: "all", ids: [] }, permissions: ["prevention:privacy:export_subject", ...permissions],
    })

    const masked = await exportWith([])
    expect(masked.includesHrReserved).toBe(false)
    expect(masked.hr.absences).toHaveLength(5)
    expect(masked.hr.absences.every((row) => row.type === null && row.legalKind === null)).toBe(true)
    expect(JSON.stringify(masked.hr)).not.toMatch(/licencia|examenes|matrimonio|nacimiento|"Certificado/)

    const { hr, includesHrReserved } = await exportWith(["rrhh:health:view"])
    expect(includesHrReserved).toBe(true)
    expect(hr.person?.personalEmail).toBe("ana@correo.test")
    expect(hr.absences.map((row) => row.type).sort()).toEqual(["licencia_medica", ...Array(4).fill("permiso_con_goce")])
    expect(hr.vacationEntries).toHaveLength(2)
    expect(hr.documents.map((row) => row.title)).toContain("Contrato de Ana")
    const all = JSON.stringify(hr)
    expect(all).not.toMatch(/Tomás|tomas@|a-tomas/)
    expect(all).not.toContain(SECRET)
  })
})

describe("comprobantes de vacaciones", () => {
  it("dice de qué vacaciones aprobadas falta, y la lista es sólo de quien ve documentos", async () => {
    const { listVacationsWithoutReceipt } = await documents()
    const vacation = (id: string, startsOn: string, extra: Partial<typeof schema.hrAbsences.$inferInsert> = {}) =>
      absence(id, "ana", { type: "vacaciones", vacationBucket: "normal", startsOn, endsOn: startsOn, businessDays: 1, calendarDays: 1, ...extra })
    await testDb.insert(schema.hrAbsences).values([
      vacation("v-junio", "2026-06-15"), vacation("v-julio", "2026-07-15"), vacation("v-anulada", "2026-08-14", { status: "anulada" }),
      vacation("v-pedro", "2026-06-15", { workerId: hrWorkerId("pedro") }),
    ])
    // Otro documento de esas vacaciones no es su comprobante.
    await upload("ana", { kind: "otro", title: "Carta", absenceId: "v-junio" })
    const missing = () => listVacationsWithoutReceipt(hrActor("paula"), hrWorkerId("ana"))
    expect(await missing()).toEqual([{ absenceId: "v-julio", period: "15-07-2026" }, { absenceId: "v-junio", period: "15-06-2026" }])
    for (const key of ["ana", "luis", "marta"] as const) {
      await expect(listVacationsWithoutReceipt(hrActor(key), hrWorkerId("ana"))).rejects.toMatchObject({ code: "not_found" })
    }
    const documentId = await upload("ana", { kind: "comprobante_vacaciones", title: "Comprobante", absenceId: "v-julio" })
    expect((await missing()).map((row) => row.absenceId)).toEqual(["v-junio"])
    const { voidHrDocument } = await documents()
    await voidHrDocument(hrActor("paula"), { documentId, reason: "Era el de otra persona" })
    expect(await missing()).toHaveLength(2)
  })
})
