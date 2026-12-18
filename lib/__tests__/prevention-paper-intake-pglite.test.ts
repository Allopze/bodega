/**
 * Carga masiva del Reporte de Equipos en papel a través del servicio real:
 * subida (con duplicados), registro contra la ejecución programada o una nueva,
 * idempotencia, rechazo de la plantilla y descarte.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import sharp from "sharp"
import { eq } from "drizzle-orm"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { REPORTE_EQUIPOS } from "@/lib/sst/definitions/reporte-equipos"
import { REPORTE_EQUIPOS_FILAS } from "@/lib/sst/definitions/reporte-equipos-sections"
import { isVitalItem } from "@/lib/prevention/inspection-no-operar"
import { todayInChile } from "@/lib/utils"

const storageDir = mkdtempSync(path.join(tmpdir(), "paper-intake-"))
process.env.STORAGE_PATH = storageDir

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

import {
  createInspectionRun,
  discardIntakePage,
  getIntakePageForReview,
  ingestPaperUpload,
  listIntakePages,
  registerIntakePage,
} from "@/lib/services/prevention-inspections"
import type { RegisterIntakePageInput } from "@/lib/services/prevention-inspections/paper-intake-types"

const worksiteId = "ws-intake"
const otherWorksiteId = "ws-intake-otra"
const userId = "user-intake"
const TEMPLATE = "tpl-intake"
const PERMISSIONS = ["prevention:inspections:view", "prevention:inspections:execute", "prevention:inspections:ingest", "prevention:inspections:manage"]
const access = { userId, scope: { mode: "some", ids: [worksiteId] } as WorksiteScope, permissions: PERMISSIONS }

/* Cada subida procesa la imagen (cerca de 26 s en el servidor ARM de desarrollo):
 * con dos subidas el límite de 60 s quedaba al borde y cedía bajo carga. */
const UPLOAD_TWICE_TIMEOUT_MS = 180_000

const COMMON_ROWS = REPORTE_EQUIPOS.sections.find((section) => section.id === "estado_camion")!.items.map((item) => item.id)

/** Una foto distinta por `seed`: el checksum es lo que decide el duplicado. */
async function photo(seed: number): Promise<Buffer> {
  return sharp({ create: { width: 300, height: 400, channels: 3, background: { r: (seed * 53) % 256, g: (seed * 97) % 256, b: (seed * 29) % 256 } } }).jpeg().toBuffer()
}

async function upload(seed: number, fileName = "Report De Equipos 02-12-2026.jpg", extra: { paperDate?: string } = {}) {
  return ingestPaperUpload({ worksiteId, fileName, mimeType: "image/jpeg", buffer: await photo(seed), ...extra }, access)
}

const input = (pageId: string, vehicleId: string, overrides: Partial<RegisterIntakePageInput> = {}): RegisterIntakePageInput => ({
  pageId, vehicleId, date: "2026-12-02", folio: "03101", turno: "dia", area: "Patio madera",
  operadorEntrante: "w:wk-ana", operadorSaliente: "w:wk-luis", horometroInicio: "1000", horometroTermino: "1008",
  controlMantencion: { carga_combustible: "120" },
  marks: COMMON_ROWS.map((itemId) => ({ itemId, result: "conforming" as const, comment: null })),
  observaciones: null, solucionado: null,
  closing: { result: "operativo", restrictions: null, signatures: { entrante: true, saliente: true, supervisor: true }, supervisor: "u:user-marta" },
  ...overrides,
})

describe("carga masiva del Reporte de Equipos en papel", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    const now = new Date().toISOString()
    await testDb.insert(schema.users).values({
      id: userId, name: "Jefe de faena", email: "intake@chome.cl", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now,
    })
    await testDb.insert(schema.worksites).values([
      { id: worksiteId, name: "Faena Papel", code: "INTK", isActive: true, createdAt: now, updatedAt: now },
      { id: otherWorksiteId, name: "Otra Faena", code: "INT2", isActive: true, createdAt: now, updatedAt: now },
    ])
    await testDb.insert(schema.preventionInspectionTemplates).values({
      id: TEMPLATE, code: "reporte_equipos", versionLabel: "03", name: "Reporte de Equipos", kind: "inspection",
      sourceDefinitionCode: "reporte_equipos", definitionSnapshot: JSON.parse(JSON.stringify(REPORTE_EQUIPOS)),
      contentHash: "i".repeat(64), status: "approved",
      authorUserId: userId, approvedByUserId: userId, approvedAt: now, createdAt: now, updatedAt: now,
    })
    // La lista de personas: trabajadores de la faena (los operadores no tienen cuenta), uno de otra faena
    // fuera del alcance de quien revisa y una cuenta asignada a la faena (la supervisora).
    await testDb.insert(schema.workers).values([
      { id: "wk-ana", firstName: "Ana", lastName: "Soto Vera", position: "Operador de maquinaria", worksiteId },
      { id: "wk-luis", firstName: "Luis", lastName: "Rojas Paz", position: "Operador de maquinaria", worksiteId },
      { id: "wk-pedro", firstName: "Pedro", lastName: "Muñoz Lagos", position: "Operador de maquinaria", worksiteId: otherWorksiteId },
    ])
    await testDb.insert(schema.users).values({
      id: "user-marta", name: "Marta Díaz Ulloa", email: "marta@chome.cl", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now,
    })
    await testDb.insert(schema.worksiteUsers).values({ userId: "user-marta", worksiteId })
    await testDb.insert(schema.fuelVehicles).values([
      { id: "veh-i1", plate: "KPL-01", code: "KPL-01", type: "camion", equipmentTypeId: "fet-camion", worksiteId },
      { id: "veh-i2", plate: "KPL-02", code: "KPL-02", type: "camion", equipmentTypeId: "fet-camion", worksiteId },
      { id: "veh-i3", plate: "KPL-03", code: "KPL-03", type: "camion", equipmentTypeId: "fet-camion", worksiteId },
      { id: "veh-i4", plate: "KPL-04", code: "KPL-04", type: "camion", equipmentTypeId: "fet-camion", worksiteId },
      { id: "veh-otra", plate: "OTR-01", code: "OTR-01", type: "camion", equipmentTypeId: "fet-camion", worksiteId: otherWorksiteId },
    ])
  })

  afterAll(async () => {
    await pg.close()
    rmSync(storageDir, { recursive: true, force: true })
  })

  it("la subida deja la página pendiente con la fecha del nombre; repetirla es un duplicado", async () => {
    const first = await upload(10)
    expect(first.failed).toEqual([])
    expect(first.created).toHaveLength(1)
    expect(first.created[0]).toMatchObject({
      status: "pending", worksiteName: "Faena Papel", suggestedDate: "2026-12-02", pageNumber: 1,
      uploadedByName: "Jefe de faena", tableFound: false, undecidedRows: 25, run: null,
    })

    const again = await upload(10)
    expect(again.created).toEqual([])
    expect(again.duplicates).toEqual([{ pageNumber: 1, existingPageId: first.created[0]!.id }])
    expect(await listIntakePages(access, { worksiteId, status: "pending" })).toHaveLength(1)
  })

  it("una fecha indicada al subir manda sobre la del nombre y un archivo ilegible se informa", async () => {
    const dated = await upload(11, "scan.jpg", { paperDate: "2026-12-05" })
    expect(dated.created[0]!.suggestedDate).toBe("2026-12-05")
    const broken = await ingestPaperUpload({ worksiteId, fileName: "roto.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no es una imagen") }, access)
    expect(broken.created).toEqual([])
    expect(broken.failed).toEqual([{ pageNumber: null, reason: "No se pudo leer la imagen." }])
    await expect(upload(12, "x.jpg", { paperDate: "2026-02-31" })).rejects.toThrow(/fecha del papel/)
  })

  it("no sube a una faena fuera de alcance ni sin el permiso", async () => {
    const buffer = await photo(99)
    await expect(ingestPaperUpload({ worksiteId: otherWorksiteId, fileName: "a.jpg", mimeType: "image/jpeg", buffer }, access)).rejects.toThrow(/fuera de alcance/)
    await expect(ingestPaperUpload({ worksiteId, fileName: "a.jpg", mimeType: "image/jpeg", buffer }, { ...access, permissions: ["prevention:inspections:view"] })).rejects.toThrow(/fuera de alcance/)
  })

  it("la revisión lista los equipos con su programada primero, los requisitos y la siguiente pendiente", async () => {
    const { run } = await createInspectionRun({ templateId: TEMPLATE, worksiteId, subjectVehicleId: "veh-i2", scheduledFor: "2026-12-02" }, access)
    const [page] = (await listIntakePages(access, { worksiteId, status: "pending" }))
    const review = await getIntakePageForReview(page!.id, access)
    expect(review.imageUrl).toBe(`/api/prevencion/inspecciones/intake/${page!.id}/imagen`)
    expect(review.vehicles.map((vehicle) => vehicle.code)).toEqual(["KPL-02", "KPL-01", "KPL-03", "KPL-04"])
    expect(review.vehicles[0]).toMatchObject({ plannedRunId: run.id, type: "camion" })
    expect(review.requirements).toMatchObject({
      versionLabel: "03", requiredItemIds: ["operador_entrante"], allowMissingSignatures: true,
      turnoOptions: [{ value: "dia", label: "Día" }, { value: "tarde", label: "Tarde" }, { value: "noche", label: "Noche" }],
    })
    expect(review.requirements!.sectionVehicleTypes.exclusivo_carga).toContain("cargador")
    expect(review.requirements!.sectionVehicleTypes.estado_camion).toBeNull()
    expect(review.nextPendingPageId).not.toBeNull()
    expect(review.nextPendingPageId).not.toBe(page!.id)
    // Las personas: los trabajadores de la faena y la cuenta asignada; el de la otra faena no se ve.
    expect(review.people).toEqual([
      { key: "w:wk-ana", name: "Ana Soto Vera", hint: "Operador de maquinaria", inWorksite: true, hasAccount: false, operatesEquipment: true },
      { key: "w:wk-luis", name: "Luis Rojas Paz", hint: "Operador de maquinaria", inWorksite: true, hasAccount: false, operatesEquipment: true },
      { key: "u:user-marta", name: "Marta Díaz Ulloa", hint: "Cuenta de la plataforma", inWorksite: true, hasAccount: true, operatesEquipment: false },
    ])
    expect(review.recentSupervisors).toEqual([])
    // Otra fecha: ya no hay programada ese día.
    expect((await getIntakePageForReview(page!.id, access, { date: "2026-12-03" })).vehicles.every((vehicle) => vehicle.plannedRunId === null)).toBe(true)
    // Otra faena no ve la página.
    await expect(getIntakePageForReview(page!.id, { ...access, scope: { mode: "some", ids: [otherWorksiteId] } as WorksiteScope })).rejects.toThrow(/fuera de alcance/)
  })

  it("registra contra la ejecución programada: la completa, adjunta la página y marca el registro", async () => {
    const [page] = await listIntakePages(access, { worksiteId, status: "pending" })
    const [planned] = await testDb.select().from(schema.preventionInspectionRuns).where(eq(schema.preventionInspectionRuns.subjectVehicleId, "veh-i2"))
    const result = await registerIntakePage(input(page!.id, "veh-i2", {
      marks: COMMON_ROWS.map((itemId) => ({ itemId, result: itemId === "bocina" ? "non_conforming" as const : "conforming" as const, comment: itemId === "bocina" ? "no suena" : null })),
    }), access)

    expect(result.runId).toBe(planned!.id)
    expect(result.findings).toBe(1)
    expect(result.nextPendingPageId).not.toBeNull()

    const [run] = await testDb.select().from(schema.preventionInspectionRuns).where(eq(schema.preventionInspectionRuns.id, result.runId))
    expect(["completed", "reviewed"]).toContain(run!.status)
    const documents = await testDb.select().from(schema.preventionInspectionRunDocuments).where(eq(schema.preventionInspectionRunDocuments.runId, run!.id))
    expect(documents).toHaveLength(1)
    expect(documents[0]).toMatchObject({ kind: "source_form", mimeType: "image/jpeg", checksumSha256: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(documents[0]!.path).toMatch(/^storage\/inspection-evidence\//)
    expect(documents[0]!.caption).toBe("Reporte en papel N° 03101 del 02-12-2026 (página 1 de «Report De Equipos 02-12-2026.jpg»).")
    const answers = await testDb.select().from(schema.preventionInspectionAnswers).where(eq(schema.preventionInspectionAnswers.runId, run!.id))
    const byItem = new Map(answers.map((answer) => [answer.itemId, answer]))
    // Los nombres salen de la lista de personas, no del formulario.
    expect(byItem.get("operador_entrante")?.value).toBe("Ana Soto Vera")
    expect(byItem.get("operador_saliente")?.value).toBe("Luis Rojas Paz")
    expect(byItem.get("folio_papel")?.value).toBe("03101")
    expect(byItem.get("bocina")?.result).toBe("non_conforming")
    expect(run!.closingSignatures?.map((signature) => [signature.role, signature.name])).toEqual([
      ["operador_entrante", "Ana Soto Vera"], ["operador_saliente", "Luis Rojas Paz"], ["supervisor_turno", "Marta Díaz Ulloa"],
    ])
    // La próxima revisión de la faena pone primero a quien firmó como supervisora.
    const [next] = await listIntakePages(access, { worksiteId, status: "pending" })
    expect((await getIntakePageForReview(next!.id, access)).recentSupervisors).toEqual(["Marta Díaz Ulloa"])

    const [registered] = await testDb.select().from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.id, page!.id))
    expect(registered).toMatchObject({ status: "registered", runId: run!.id, registeredByUserId: userId })
    expect(registered!.registeredAt).not.toBeNull()
    expect((await listIntakePages(access, { worksiteId, status: "registered" }))[0]!.run).toMatchObject({ id: run!.id, code: run!.code })
  })

  it("registrar otra vez la misma página es idempotente: misma ejecución, un solo documento", async () => {
    const [page] = await listIntakePages(access, { worksiteId, status: "registered" })
    const again = await registerIntakePage(input(page!.id, "veh-i2"), access)
    expect(again.runId).toBe(page!.run!.id)
    const documents = await testDb.select().from(schema.preventionInspectionRunDocuments).where(eq(schema.preventionInspectionRunDocuments.runId, page!.run!.id))
    expect(documents).toHaveLength(1)
  })

  it("sin ejecución programada crea una (idempotente por página) y avisa si el folio ya se registró", async () => {
    const [page] = await listIntakePages(access, { worksiteId, status: "pending" })
    const result = await registerIntakePage(input(page!.id, "veh-i3", { date: "2026-12-04" }), access)
    const [run] = await testDb.select().from(schema.preventionInspectionRuns).where(eq(schema.preventionInspectionRuns.id, result.runId))
    expect(run).toMatchObject({ clientSubmissionId: `intake-${page!.id}`, subjectVehicleId: "veh-i3", scheduledFor: "2026-12-04" })
    expect(["completed", "reviewed"]).toContain(run!.status)
  })

  it("una persona que no está en la lista (otra faena, fuera de alcance) no se registra", async () => {
    const pageId = (await upload(77, "Report De Equipos 06-12-2026.jpg")).created[0]!.id
    await expect(registerIntakePage(input(pageId, "veh-i4", { date: "2026-12-06", operadorEntrante: "w:wk-pedro" }), access))
      .rejects.toThrow(/operador entrante elegido ya no figura en la lista/)
    const [still] = await testDb.select().from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.id, pageId))
    expect(still).toMatchObject({ status: "pending", runId: null })
  })

  it("si la plantilla rechaza el reporte, devuelve el motivo, deja la página pendiente y no deja el documento colgando", async () => {
    const uploaded = await upload(20, "Report De Equipos 03-12-2026.jpg")
    const pageId = uploaded.created[0]!.id
    await expect(registerIntakePage(input(pageId, "veh-i4", { operadorEntrante: null }), access)).rejects.toThrow(/Operador entrante/)

    const [page] = await testDb.select().from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.id, pageId))
    expect(page).toMatchObject({ status: "pending", runId: null })
    const [stale] = await testDb.select().from(schema.preventionInspectionRuns).where(eq(schema.preventionInspectionRuns.clientSubmissionId, `intake-${pageId}`))
    expect(stale!.status).not.toBe("completed")
    expect(await testDb.select().from(schema.preventionInspectionRunDocuments).where(eq(schema.preventionInspectionRunDocuments.runId, stale!.id))).toEqual([])

    // Corregir con OTRO equipo reutiliza la ejecución del intento anterior en vez de dejar dos.
    const fixed = await registerIntakePage(input(pageId, "veh-i1", { date: "2026-12-03" }), access)
    expect(fixed.runId).toBe(stale!.id)
    const [moved] = await testDb.select().from(schema.preventionInspectionRuns).where(eq(schema.preventionInspectionRuns.id, stale!.id))
    expect(moved).toMatchObject({ subjectVehicleId: "veh-i1", scheduledFor: "2026-12-03" })
    expect(["completed", "reviewed"]).toContain(moved!.status)
  })

  it("un equipo de otra faena o sin permiso de ejecutar no registra", async () => {
    const uploaded = await upload(30, "Report De Equipos 04-12-2026.jpg")
    const pageId = uploaded.created[0]!.id
    await expect(registerIntakePage(input(pageId, "veh-otra"), access)).rejects.toThrow(/otra faena/)
    await expect(registerIntakePage(input(pageId, "veh-i4"), { ...access, permissions: ["prevention:inspections:ingest"] })).rejects.toThrow(/fuera de alcance/)
  })

  it("descartar exige motivo, sólo vale para pendientes y permite volver a subir la misma imagen", async () => {
    const uploaded = await upload(40, "Report De Equipos 05-12-2026.jpg")
    const pageId = uploaded.created[0]!.id
    await expect(discardIntakePage({ pageId, reason: " " }, access)).rejects.toThrow(/por qué/)
    const discarded = await discardIntakePage({ pageId, reason: "Hoja en blanco" }, access)
    expect(discarded.pageId).toBe(pageId)
    expect((await listIntakePages(access, { worksiteId, status: "discarded" }))[0]).toMatchObject({ id: pageId, discardedReason: "Hoja en blanco" })
    await expect(discardIntakePage({ pageId, reason: "otra vez" }, access)).rejects.toThrow(/pendientes/)
    await expect(registerIntakePage(input(pageId, "veh-i4"), access)).rejects.toThrow(/descartada/)

    const reuploaded = await upload(40, "Report De Equipos 05-12-2026.jpg")
    expect(reuploaded.created).toHaveLength(1)
    expect(reuploaded.duplicates).toEqual([])
  }, UPLOAD_TWICE_TIMEOUT_MS)

  it("el mismo N° impreso ya registrado en la faena se marca como posible duplicado", async () => {
    // Se simula un lector que reconoció el folio: la extracción de la página registrada lo trae.
    const [registered] = await testDb.select().from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.status, "registered"))
    await testDb.update(schema.preventionInspectionIntakePages)
      .set({ extraction: { ...(registered!.extraction as object), folio: "03101" } })
      .where(eq(schema.preventionInspectionIntakePages.id, registered!.id))
    const uploaded = await upload(50, "Report De Equipos 06-12-2026.jpg")
    const pageId = uploaded.created[0]!.id
    await testDb.update(schema.preventionInspectionIntakePages)
      .set({ extraction: { ...(registered!.extraction as object), folio: "03101" } })
      .where(eq(schema.preventionInspectionIntakePages.id, pageId))
    const review = await getIntakePageForReview(pageId, access)
    expect(review.duplicateOf).toEqual({ pageId: registered!.id, runCode: expect.stringMatching(/^INSP-/) })
  })

  it("la cola no cuenta como «por revisar» las filas exclusivas que el papel trae en blanco", async () => {
    const uploaded = await upload(55, "Report De Equipos 06-12-2026.jpg")
    const pageId = uploaded.created[0]!.id
    // Papel de una grúa: las 19 comunes marcadas salvo una, los bloques de cargador y ampliroll en blanco
    // y un rayón dudoso en «Estado de balde».
    const rows = REPORTE_EQUIPOS_FILAS.map((item, rowIndex) => ({
      rowIndex,
      itemId: item.id,
      camion: rowIndex === 2 ? { mark: "blank", confidence: 1 } : rowIndex === 23 ? { mark: "both", confidence: 1 } : rowIndex < 19 ? { mark: "normal", confidence: 1 } : { mark: "blank", confidence: 1 },
      acoplado: { mark: "blank", confidence: 1 },
    }))
    const [stored] = await testDb.select().from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.id, pageId))
    await testDb.update(schema.preventionInspectionIntakePages)
      .set({ extraction: { ...(stored!.extraction as object), tableFound: true, rows, warning: null } })
      .where(eq(schema.preventionInspectionIntakePages.id, pageId))
    const page = (await listIntakePages(access, { worksiteId, status: "pending" })).find((entry) => entry.id === pageId)
    // La común en blanco y el rayón del balde; no las otras 5 exclusivas en blanco.
    expect(page?.undecidedRows).toBe(2)
    await discardIntakePage({ pageId, reason: "prueba de la cola" }, access)
  })

  it("la ejecución que dejó un intento rechazado se cancela si la página va a la programada o se descarta", async () => {
    const statusOf = async (pageId: string) => (await testDb.select().from(schema.preventionInspectionRuns)
      .where(eq(schema.preventionInspectionRuns.clientSubmissionId, `intake-${pageId}`)))[0]!

    // Intento rechazado con un equipo sin programada; el reintento va a la programada de otro.
    const { run: planned } = await createInspectionRun({ templateId: TEMPLATE, worksiteId, subjectVehicleId: "veh-i3", scheduledFor: "2026-12-08" }, access)
    const toPlanned = (await upload(70, "Report De Equipos 08-12-2026.jpg")).created[0]!.id
    await expect(registerIntakePage(input(toPlanned, "veh-i4", { date: "2026-12-08", operadorEntrante: null }), access)).rejects.toThrow(/Operador entrante/)
    expect((await statusOf(toPlanned)).status).toBe("planned")
    const result = await registerIntakePage(input(toPlanned, "veh-i3", { date: "2026-12-08" }), access)
    expect(result.runId).toBe(planned.id)
    const leftover = await statusOf(toPlanned)
    expect(leftover).toMatchObject({ status: "cancelled", cancelledByUserId: userId })
    expect(leftover.cancellationReason).toContain(planned.code)

    // Intento rechazado y luego la página se descarta.
    const toDiscard = (await upload(71, "Report De Equipos 09-12-2026.jpg")).created[0]!.id
    await expect(registerIntakePage(input(toDiscard, "veh-i4", { date: "2026-12-09", operadorEntrante: null }), access)).rejects.toThrow(/Operador entrante/)
    await discardIntakePage({ pageId: toDiscard, reason: "Era de otra faena" }, access)
    expect(await statusOf(toDiscard)).toMatchObject({ status: "cancelled", cancellationReason: "Página en papel descartada: Era de otra faena" })
  })

  it("si la ejecución ya quedó ejecutada, registrar sólo marca la página", async () => {
    // Un intento previo ejecutó el run pero no alcanzó a marcar la página.
    const uploaded = await upload(60, "Report De Equipos 07-12-2026.jpg")
    const pageId = uploaded.created[0]!.id
    const first = await registerIntakePage(input(pageId, "veh-i4", { date: "2026-12-07" }), access)
    await testDb.update(schema.preventionInspectionIntakePages).set({ status: "pending", runId: null, registeredAt: null, registeredByUserId: null })
      .where(eq(schema.preventionInspectionIntakePages.id, pageId))
    const retry = await registerIntakePage(input(pageId, "veh-i4", { date: "2026-12-07" }), access)
    expect(retry.runId).toBe(first.runId)
  })

  /* T3-10: un papel cargado tarde deja el hallazgo de la falla vital, pero no
   * detiene el equipo: pudo repararse hace semanas. El de hoy sí lo detiene. */
  it("una falla vital en un papel antiguo queda como hallazgo sin paro; la de hoy abre el paro", async () => {
    const section = REPORTE_EQUIPOS.sections.find((entry) => entry.id === "estado_camion")!
    const vital = section.items.find((item) => isVitalItem(item))!
    expect(vital).toBeDefined()
    const marks = COMMON_ROWS.map((itemId) => ({ itemId, result: itemId === vital.id ? "non_conforming" as const : "conforming" as const, comment: itemId === vital.id ? "falla" : null }))
    await testDb.insert(schema.fuelVehicles).values([
      { id: "veh-i5", plate: "KPL-05", code: "KPL-05", type: "camion", equipmentTypeId: "fet-camion", worksiteId },
      { id: "veh-i6", plate: "KPL-06", code: "KPL-06", type: "camion", equipmentTypeId: "fet-camion", worksiteId },
    ])
    const holdsOf = (vehicleId: string) => testDb.select().from(schema.preventionEquipmentHolds).where(eq(schema.preventionEquipmentHolds.vehicleId, vehicleId))

    const oldPage = (await upload(501, "Report De Equipos antiguo.jpg", { paperDate: "2026-11-20" })).created[0]!.id
    const old = await registerIntakePage(input(oldPage, "veh-i5", { date: "2026-11-20", folio: "05001", marks }), access)
    expect(old.findings).toBeGreaterThan(0)
    expect(await holdsOf("veh-i5")).toHaveLength(0)

    const today = todayInChile()
    const newPage = (await upload(502, "Report De Equipos hoy.jpg", { paperDate: today })).created[0]!.id
    await registerIntakePage(input(newPage, "veh-i6", { date: today, folio: "05002", marks }), access)
    expect(await holdsOf("veh-i6")).toHaveLength(1)
  }, UPLOAD_TWICE_TIMEOUT_MS)
})
