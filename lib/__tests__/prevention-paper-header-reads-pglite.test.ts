/**
 * Lectura en segundo plano de lo manuscrito (encabezado 2026-12-10, detalle
 * 2026-12-16) a través del servicio real: la cola toma las páginas, guarda lo
 * leído en `extraction.header` y `extraction.detail`, reintenta lo que falla y no
 * gasta intentos con el lector caído; la revisión arma la propuesta con la flota,
 * los horómetros conocidos y los operadores de la faena. El recorte (sharp) y el
 * modelo van simulados: su paridad con la medición se comprobó aparte contra las
 * 56 páginas reales.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import sharp from "sharp"
import { eq, sql } from "drizzle-orm"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { REPORTE_EQUIPOS } from "@/lib/sst/definitions/reporte-equipos"
import type { PaperHeaderRead } from "@/lib/services/inspection-forms/header-read"
import { EMPTY_DETAIL_VALUES, type PaperDetailRead } from "@/lib/services/inspection-forms/detail-read"
import { PaperReaderError } from "@/lib/services/inspection-forms/paper-reader-client"

const storageDir = mkdtempSync(path.join(tmpdir(), "paper-header-"))
process.env.STORAGE_PATH = storageDir

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const reader = vi.hoisted(() => ({
  preparePage: vi.fn(),
  healthy: vi.fn(),
  transcribe: vi.fn(),
  transcribeDetail: vi.fn(),
  cronLock: vi.fn(),
}))

vi.mock("@/lib/services/inspection-forms/header-fields", () => ({
  FIELD_INK_THRESHOLD: 0.005,
}))
vi.mock("@/lib/services/inspection-forms/prepare-page", () => ({
  preparePageCrops: reader.preparePage,
}))
vi.mock("@/lib/services/inspection-forms/paper-reader-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/inspection-forms/paper-reader-client")>()),
  paperReaderHealthy: reader.healthy,
  transcribeHeaderMosaic: reader.transcribe,
  transcribeDetailMosaic: reader.transcribeDetail,
}))
// El disparo en segundo plano se observa, no se corre: la prueba llama a la cola a mano.
vi.mock("@/lib/services/cron-lock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/cron-lock")>()),
  withCronLock: reader.cronLock,
}))

import { createInspectionRun, getIntakePageForReview, ingestPaperUpload, listIntakePages, registerIntakePage } from "@/lib/services/prevention-inspections"
import { drainPaperHeaderReads, forgetPaperReaderAvailability } from "@/lib/services/prevention-inspections/paper-header-reads"
import { AUTO_REGISTER_REVIEW_COMMENT } from "@/lib/services/prevention-inspections/paper-intake"
import { REPORTE_EQUIPOS_FILAS } from "@/lib/sst/definitions/reporte-equipos-sections"
import type { PaperAutoRegister } from "@/lib/services/inspection-forms/paper-read"

const worksiteId = "ws-header"
const userId = "user-header"
const PERMISSIONS = ["prevention:inspections:view", "prevention:inspections:execute", "prevention:inspections:ingest"]
const access = { userId, scope: { mode: "some", ids: [worksiteId] } as WorksiteScope, permissions: PERMISSIONS }
const READER_URL = "http://lector.test:8080"

const INKED = { fecha: 0.03, equipo: 0.03, turno: 0.03, inicio: 0.03, termino: 0.03 }
const DETAIL_CROP = { mosaic: Buffer.from("detalle"), ink: { operador: true, area: true }, inkRatio: { operador: 0.05, area: 0.05 } }
const crops = (header: object | null = { mosaic: Buffer.from("mosaico"), ink: INKED }, detail: object | null = DETAIL_CROP) => ({ header, detail })
const NOTHING_READ = { values: { ...EMPTY_DETAIL_VALUES }, model: "m.gguf", ms: 1 }

async function upload(seed: number): Promise<string> {
  const buffer = await sharp({ create: { width: 300, height: 400, channels: 3, background: { r: (seed * 53) % 256, g: (seed * 97) % 256, b: (seed * 29) % 256 } } }).jpeg().toBuffer()
  const result = await ingestPaperUpload({ worksiteId, fileName: "Report De Equipos 02-12-2026.jpg", mimeType: "image/jpeg", buffer }, access)
  expect(result.created).toHaveLength(1)
  return result.created[0]!.id
}

async function stored(pageId: string): Promise<{ header?: PaperHeaderRead | null; detail?: PaperDetailRead | null } | null> {
  const [row] = await testDb.select({ extraction: schema.preventionInspectionIntakePages.extraction })
    .from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.id, pageId))
  return (row?.extraction as { header?: PaperHeaderRead | null; detail?: PaperDetailRead | null } | null) ?? null
}

async function storedHeader(pageId: string): Promise<PaperHeaderRead | null> {
  return (await stored(pageId))?.header ?? null
}

async function storedDetail(pageId: string): Promise<PaperDetailRead | null> {
  return (await stored(pageId))?.detail ?? null
}

/** Corre el reloj de una lectura de la página hacia atrás: el reintento espera unos minutos. */
async function ageHeader(pageId: string, minutes: number, part: "header" | "detail" = "header") {
  await testDb.execute(sql`
    update prevention_inspection_intake_pages
    set extraction = jsonb_set(extraction, ${`{${part},updatedAt}`}::text[], to_jsonb((now() - ${`${minutes} minutes`}::interval)::text))
    where id = ${pageId}`)
}

async function discardPending() {
  await testDb.update(schema.preventionInspectionIntakePages)
    .set({ status: "discarded", discardedReason: "prueba" })
    .where(eq(schema.preventionInspectionIntakePages.status, "pending"))
}

describe("lectura del encabezado manuscrito en segundo plano", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    const now = new Date().toISOString()
    await testDb.insert(schema.users).values({
      id: userId, name: "Supervisor", email: "header@chome.test", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now,
    })
    await testDb.insert(schema.worksites).values({ id: worksiteId, name: "Faena Letra", code: "LTRA", isActive: true, createdAt: now, updatedAt: now })
    await testDb.insert(schema.preventionInspectionTemplates).values({
      id: "tpl-header", code: "reporte_equipos", versionLabel: "03", name: "Reporte de Equipos", kind: "inspection",
      sourceDefinitionCode: "reporte_equipos", definitionSnapshot: JSON.parse(JSON.stringify(REPORTE_EQUIPOS)),
      contentHash: "h".repeat(64), status: "approved",
      authorUserId: userId, approvedByUserId: userId, approvedAt: now, createdAt: now, updatedAt: now,
    })
    await testDb.insert(schema.fuelVehicles).values([
      // Cargadores: se miden en horas, así que sus horómetros conocidos validan lo leído.
      { id: "veh-h13", plate: "H-13", code: "H-13", type: "cargador", equipmentTypeId: "fet-cargador", worksiteId },
      { id: "veh-h16", plate: "H-16", code: "H-16", type: "cargador", equipmentTypeId: "fet-cargador", worksiteId },
      { id: "veh-k01", plate: "KPL-01", code: "KPL-01", type: "camion", equipmentTypeId: "fet-camion", worksiteId },
    ])
    await testDb.insert(schema.fuelMeterReadings).values([
      { id: "fmr-1", vehicleId: "veh-h13", plate: "H-13", source: "visionlink_api", sourceRef: "vl-1", occurredAt: "2026-11-30T23:00:00Z", meterType: "hour_meter", value: 1200 },
      { id: "fmr-2", vehicleId: "veh-h16", plate: "H-16", source: "visionlink_api", sourceRef: "vl-2", occurredAt: "2026-11-30T23:00:00Z", meterType: "hour_meter", value: 5400 },
    ])
  })

  beforeEach(() => {
    forgetPaperReaderAvailability()
    vi.stubEnv("PAPER_READER_URL", READER_URL)
    reader.healthy.mockResolvedValue(true)
    reader.preparePage.mockResolvedValue(crops())
    reader.transcribeDetail.mockResolvedValue(NOTHING_READ)
    reader.cronLock.mockResolvedValue({ skipped: true, reason: "prueba" })
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
    await discardPending()
  })

  afterAll(async () => {
    await pg.close()
    rmSync(storageDir, { recursive: true, force: true })
  })

  it("lee la página, guarda lo leído y la revisión lo propone con la fecha del papel", async () => {
    const pageId = await upload(1)
    reader.transcribe.mockResolvedValueOnce({
      values: { fecha: "1-12-26", equipo: "h 13", turno: "N", inicio: "1205", termino: "1213" },
      model: "Qwen3VL-2B-Instruct-Q4_K_M.gguf", ms: 19_000,
    })

    expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
    expect(reader.transcribe).toHaveBeenCalledWith({ provider: "local", url: READER_URL }, Buffer.from("mosaico"))
    expect(await storedHeader(pageId)).toMatchObject({
      status: "done", attempts: 1, provider: "local", model: "Qwen3VL-2B-Instruct-Q4_K_M.gguf", ms: 19_000, error: null,
      raw: { fecha: "1-12-26", equipo: "h 13", turno: "N", inicio: "1205", termino: "1213" },
      ink: { fecha: true, equipo: true, turno: true, inicio: true, termino: true },
    })

    const review = await getIntakePageForReview(pageId, access)
    expect(review.header.view).toBe("done")
    expect(review.header.suggestion).toEqual({
      date: "2026-12-01", vehicleId: "veh-h13", turno: "noche", horometroInicio: "1205", horometroTermino: "1213",
    })
    // La fecha leída manda sobre la del nombre del archivo (02-12), salvo que la persona elija otra.
    expect(review.date).toBe("2026-12-01")
    expect((await getIntakePageForReview(pageId, access, { date: "2026-12-02" })).date).toBe("2026-12-02")
    // Leída: no hay nada que disparar.
    expect(reader.cronLock).not.toHaveBeenCalled()
  })

  it("un horómetro que no calza con la telemetría del equipo y un campo sin tinta no se proponen", async () => {
    const pageId = await upload(2)
    reader.preparePage.mockResolvedValueOnce(crops({ mosaic: Buffer.from("mosaico"), ink: { ...INKED, turno: 0.001 } }))
    reader.transcribe.mockResolvedValueOnce({
      values: { fecha: "1-12", equipo: "H-13", turno: "D", inicio: "7205", termino: null },
      model: "m.gguf", ms: 1,
    })
    await drainPaperHeaderReads()

    const review = await getIntakePageForReview(pageId, access)
    expect(review.header.suggestion).toMatchObject({ vehicleId: "veh-h13", turno: null, horometroInicio: null })
    // Lo leído queda a la vista para que la persona lo compare con la foto.
    expect(review.header.read).toMatchObject({ inicio: "7205", turno: null })
  })

  it("con el lector caído no toca las páginas, se ve como apagado y la revisión vuelve a disparar la lectura", async () => {
    const pageId = await upload(3)
    reader.healthy.mockResolvedValue(false)

    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 0, skipped: "unavailable" })
    expect(await storedHeader(pageId)).toBeNull()
    expect(reader.preparePage).not.toHaveBeenCalled()

    // No queda «Leyendo la letra» para siempre: se teclea, y si el lector vuelve, se lee.
    const review = await getIntakePageForReview(pageId, access)
    expect(review.header.view).toBe("off")
    await vi.waitFor(() => expect(reader.cronLock).toHaveBeenCalledWith("paper-header-reads", expect.any(Function), { ledger: false }))

    // Volvió: pasada la memoria de 30 s, la página aparece esperando lectura.
    reader.healthy.mockResolvedValue(true)
    forgetPaperReaderAvailability()
    expect((await getIntakePageForReview(pageId, access)).header.view).toBe("pending")
  })

  it("sin lector configurado o con `off` no hay nada pendiente ni se dispara nada", async () => {
    for (const [seed, value] of [[4, ""], [8, "off"]] as const) {
      vi.stubEnv("PAPER_READER_URL", value)
      const pageId = await upload(seed)
      expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 0, skipped: "disabled" })
      const review = await getIntakePageForReview(pageId, access)
      expect(review.header.view).toBe("off")
    }
    // El disparo consulta la configuración en segundo plano: se le da tiempo antes de afirmar que no pidió el candado.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(reader.cronLock).not.toHaveBeenCalled()
    expect(reader.healthy).not.toHaveBeenCalled()
  })

  it("una falla se reintenta pasados unos minutos, hasta tres intentos", async () => {
    const pageId = await upload(5)
    reader.transcribe.mockRejectedValue(new Error("El lector de letra manuscrita respondió 500."))

    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1, registered: 0 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "failed", attempts: 1, error: "El lector de letra manuscrita respondió 500." })
    // Recién fallada no se vuelve a tomar.
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 0 })
    expect((await getIntakePageForReview(pageId, access)).header.view).toBe("pending")

    await ageHeader(pageId, 6)
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1, registered: 0 })
    await ageHeader(pageId, 6)
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1, registered: 0 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "failed", attempts: 3 })

    await ageHeader(pageId, 60)
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 0 })
    expect((await getIntakePageForReview(pageId, access)).header.view).toBe("failed")
  })

  it("un proveedor externo que no atiende devuelve la página a la cola sin gastar intento, con tope", async () => {
    const pageId = await upload(9)
    reader.transcribe.mockRejectedValue(new PaperReaderError("La API de Anthropic limitó las consultas.", true))

    // Tres veces vuelve a la cola sin gastar intento, y la corrida se detiene en la primera.
    for (const deferred of [1, 2, 3]) {
      expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 0, skipped: "unavailable" })
      expect(await storedHeader(pageId)).toMatchObject({ status: "queued", attempts: 0, deferred })
      forgetPaperReaderAvailability()
    }
    // La cuarta cuenta como una falla común: una página no puede trabar la cola para siempre.
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1, registered: 0 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "failed", attempts: 1, deferred: 3 })
  })

  it("una lectura que quedó a medias (el proceso cayó) se vuelve a tomar pasados diez minutos", async () => {
    const pageId = await upload(6)
    const reading = JSON.stringify({ status: "reading", attempts: 1, updatedAt: new Date().toISOString(), readerVersion: "x" })
    await testDb.execute(sql`
      update prevention_inspection_intake_pages
      set extraction = jsonb_set(jsonb_set(extraction, '{header}', ${reading}::jsonb), '{detail}', ${reading}::jsonb)
      where id = ${pageId}`)
    reader.transcribe.mockResolvedValue({ values: { fecha: null, equipo: "H-16", turno: null, inicio: null, termino: null }, model: "m.gguf", ms: 1 })

    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 0 })
    await ageHeader(pageId, 11)
    await ageHeader(pageId, 11, "detail")
    expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "done", attempts: 2 })
    expect(await storedDetail(pageId)).toMatchObject({ status: "done", attempts: 2 })
  })

  it("una página sin tabla reconocible falla de una vez: reintentar no cambia nada", async () => {
    const pageId = await upload(7)
    reader.preparePage.mockResolvedValueOnce(null)
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1, registered: 0 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "failed", attempts: 3, error: "No se reconoció la tabla de la página." })
    expect(await storedDetail(pageId)).toMatchObject({ status: "failed", attempts: 3, error: "No se reconoció la tabla de la página." })
    expect(reader.transcribe).not.toHaveBeenCalled()
    expect(reader.transcribeDetail).not.toHaveBeenCalled()
    const review = await getIntakePageForReview(pageId, access)
    expect(review.header.view).toBe("failed")
    expect(review.detail.view).toBe("failed")
  })

  it("lee también el detalle y la revisión propone operador, área, control y observaciones", async () => {
    const pageId = await upload(10)
    reader.transcribe.mockResolvedValueOnce({ values: { fecha: "1-12-26", equipo: "H-13", turno: "D", inicio: "1205", termino: "1213" }, model: "m.gguf", ms: 1 })
    reader.transcribeDetail.mockResolvedValueOnce({
      values: { ...EMPTY_DETAIL_VALUES, operador: "javier garces c", area: "TRANSVERSAL", carga_combustible: "34 lts", observaciones: "Código de falla = #522736-4." },
      model: "claude-opus-5-5", ms: 3_000,
    })

    expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
    // Un solo análisis de la página para los dos recortes.
    expect(reader.preparePage).toHaveBeenCalledTimes(1)
    expect(reader.preparePage).toHaveBeenCalledWith(expect.any(Buffer), { header: true, detail: true })
    expect(reader.transcribeDetail).toHaveBeenCalledWith({ provider: "local", url: READER_URL }, Buffer.from("detalle"))
    expect(await storedDetail(pageId)).toMatchObject({
      status: "done", attempts: 1, provider: "local", model: "claude-opus-5-5", ms: 3_000, error: null,
      raw: { operador: "javier garces c", carga_combustible: "34 lts" },
      // La foto de prueba no trae tabla: la tinta de la subida no se midió y no se filtra nada.
      ink: { operador: true, area: true, control: null, observaciones: null, solucionado: null },
    })

    const review = await getIntakePageForReview(pageId, access)
    expect(review.page.detailRead).toBe("done")
    expect(review.detail).toEqual({
      view: "done",
      read: expect.objectContaining({ operador: "javier garces c", area: "TRANSVERSAL" }),
      suggestion: {
        operador: "Javier Garces C",
        area: "Transversal",
        controlMantencion: { carga_combustible: "34" },
        observaciones: "Código de falla = #522736-4.",
        solucionado: null,
      },
    })
  })

  it("lo que el detector dice que no tiene tinta no se propone aunque el modelo lo transcriba", async () => {
    const pageId = await upload(11)
    reader.preparePage.mockResolvedValueOnce(crops(undefined, { ...DETAIL_CROP, ink: { operador: true, area: false } }))
    reader.transcribe.mockResolvedValueOnce({ values: { fecha: null, equipo: null, turno: null, inicio: null, termino: null }, model: "m.gguf", ms: 1 })
    reader.transcribeDetail.mockResolvedValueOnce({ values: { ...EMPTY_DETAIL_VALUES, operador: "Ana Soto", area: "Patio" }, model: "m.gguf", ms: 1 })
    await drainPaperHeaderReads()
    const review = await getIntakePageForReview(pageId, access)
    expect(review.detail.suggestion).toMatchObject({ operador: "Ana Soto", area: null })
    expect(review.detail.read).toMatchObject({ area: null })
  })

  it("una página con el encabezado leído antes del detalle se lee sólo el detalle", async () => {
    const pageId = await upload(12)
    const done = { status: "done", attempts: 1, updatedAt: new Date().toISOString(), readerVersion: "encabezado/mosaico-2026-12-10", raw: { fecha: null, equipo: "H-16", turno: null, inicio: null, termino: null }, ink: null }
    await testDb.execute(sql`
      update prevention_inspection_intake_pages
      set extraction = jsonb_set(extraction, '{header}', ${JSON.stringify(done)}::jsonb)
      where id = ${pageId}`)

    expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
    expect(reader.preparePage).toHaveBeenCalledWith(expect.any(Buffer), { header: false, detail: true })
    expect(reader.transcribe).not.toHaveBeenCalled()
    expect(await storedHeader(pageId)).toMatchObject({ status: "done", attempts: 1, raw: { equipo: "H-16" } })
    expect(await storedDetail(pageId)).toMatchObject({ status: "done", attempts: 1 })
  })

  it("si el proveedor deja de atender en el encabezado, el detalle tomado vuelve a la cola sin gastar intento", async () => {
    const pageId = await upload(13)
    reader.transcribe.mockRejectedValueOnce(new PaperReaderError("La API de Anthropic limitó las consultas.", true))
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 0, skipped: "unavailable" })
    expect(reader.transcribeDetail).not.toHaveBeenCalled()
    expect(await storedDetail(pageId)).toMatchObject({ status: "queued", attempts: 0 })
    expect((await storedDetail(pageId))?.deferred ?? 0).toBe(0)
  })

  it("si deja de atender en el detalle, el encabezado queda leído y el detalle vuelve a la cola", async () => {
    const pageId = await upload(14)
    reader.transcribe.mockResolvedValueOnce({ values: { fecha: null, equipo: "H-16", turno: null, inicio: null, termino: null }, model: "m.gguf", ms: 1 })
    reader.transcribeDetail.mockRejectedValueOnce(new PaperReaderError("Command Code no está disponible.", true))
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 0, skipped: "unavailable" })
    expect(await storedHeader(pageId)).toMatchObject({ status: "done" })
    expect(await storedDetail(pageId)).toMatchObject({ status: "queued", attempts: 0, deferred: 1 })
    // La próxima corrida toma sólo el detalle.
    forgetPaperReaderAvailability()
    expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
    expect(await storedDetail(pageId)).toMatchObject({ status: "done", attempts: 1 })
  })

  describe("registro automático de las páginas limpias", () => {
    const OUTSIDER = "user-sin-registro"
    /** Una grúa por prueba, con su reporte programado: así ninguna depende de los horómetros de otra. */
    const GRUAS = ["G-01", "G-02", "G-03", "G-04", "G-05"]
    const vehicleOf = (code: string) => `veh-${code.toLowerCase()}`
    const ELEVATED = { ...access, permissions: [...PERMISSIONS, "prevention:inspections:manage"] }

    /** Lo que deja la subida con la tabla reconocida: las 19 filas comunes en Normal y las tres firmas. */
    function cvRead(over: { falla?: string; folio: string }) {
      return {
        readerVersion: "test", tableFound: true, folio: over.folio, regions: null, warning: null,
        rows: REPORTE_EQUIPOS_FILAS.map((item, rowIndex) => ({
          rowIndex, itemId: item.id,
          camion: { mark: item.id === over.falla ? "falla" : rowIndex < 19 ? "normal" : "blank", confidence: 1 },
          acoplado: { mark: "blank", confidence: 1 },
        })),
        ink: { observaciones: false, solucionado: false, controlMantencion: false, horometroTermino: true, firmas: { entrante: true, saliente: true, supervisor: true } },
      }
    }

    /**
     * Una página de la grúa `code` con su reporte programado del 02-12 y la tabla ya leída; el encabezado
     * y el detalle los lee la corrida (con el modelo simulado). Devuelve la página y el programado.
     */
    async function cleanPage(code: string, over: { falla?: string; uploader?: string; operador?: string } = {}): Promise<{ pageId: string; runId: string }> {
      const { run } = await createInspectionRun({ templateId: "tpl-header", worksiteId, subjectVehicleId: vehicleOf(code), scheduledFor: "2026-12-02" }, ELEVATED)
      // Cada grúa con su N° impreso y su horómetro: con el mismo, el aviso de duplicado y el desempate del
      // equipo por horómetro (`suggestFromHeader`) mezclarían una prueba con otra.
      const index = GRUAS.indexOf(code)
      const seed = 70 + index
      const meter = 1000 * (index + 1)
      const buffer = await sharp({ create: { width: 300, height: 400, channels: 3, background: { r: seed % 256, g: (seed * 7) % 256, b: (seed * 13) % 256 } } }).jpeg().toBuffer()
      const uploader = over.uploader ? { ...access, userId: over.uploader } : access
      const result = await ingestPaperUpload({ worksiteId, fileName: "Report De Equipos 02-12-2026.jpg", mimeType: "image/jpeg", buffer }, uploader)
      const pageId = result.created[0]!.id
      await testDb.update(schema.preventionInspectionIntakePages)
        .set({ extraction: cvRead({ ...over, folio: `0311${index + 1}` }) as unknown as typeof schema.preventionInspectionIntakePages.$inferInsert["extraction"] })
        .where(eq(schema.preventionInspectionIntakePages.id, pageId))
      reader.transcribe.mockResolvedValueOnce({
        values: { fecha: "2-12-26", equipo: code.replace("-", " "), turno: "D", inicio: String(meter + 8), termino: String(meter + 16) },
        model: "claude-opus-5-5", ms: 1,
      })
      reader.transcribeDetail.mockResolvedValueOnce({ values: { ...EMPTY_DETAIL_VALUES, operador: over.operador ?? "Ana Soto", area: "Patio madera" }, model: "claude-opus-5-5", ms: 1 })
      return { pageId, runId: run.id }
    }

    async function decision(pageId: string): Promise<PaperAutoRegister | null> {
      const [row] = await testDb.select({ extraction: schema.preventionInspectionIntakePages.extraction })
        .from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.id, pageId))
      return (row?.extraction as { autoRegister?: PaperAutoRegister | null } | undefined)?.autoRegister ?? null
    }

    beforeAll(async () => {
      const now = new Date().toISOString()
      // Quien sube tiene, en la BD, los permisos de registrar en la faena: el registro automático los relee.
      await testDb.insert(schema.permissions).values([
        { id: "p-insp-execute", name: "prevention:inspections:execute", module: "prevention" },
        { id: "p-insp-ingest", name: "prevention:inspections:ingest", module: "prevention" },
      ])
      await testDb.insert(schema.roles).values({ id: "rol-supervisor-letra", name: "supervisor_letra", label: "Supervisor", isGlobal: false })
      await testDb.insert(schema.rolePermissions).values([
        { roleId: "rol-supervisor-letra", permissionId: "p-insp-execute" },
        { roleId: "rol-supervisor-letra", permissionId: "p-insp-ingest" },
      ])
      await testDb.insert(schema.userRoles).values({ userId, roleId: "rol-supervisor-letra" })
      await testDb.insert(schema.worksiteUsers).values({ userId, worksiteId, isPrimary: true })
      // Alguien que puede subir (se le pasa el permiso a mano) pero no tiene, en la BD, cómo registrar.
      await testDb.insert(schema.users).values({ id: OUTSIDER, name: "Sólo sube", email: "sube@chome.test", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })
      await testDb.insert(schema.fuelVehicles).values(["G-00", ...GRUAS].map((code) => ({
        id: vehicleOf(code), plate: code, code, type: "grua", equipmentTypeId: "fet-grua", worksiteId,
      })))
      // La operadora está en el registro de trabajadores de la faena: «Ana Soto» del papel es ella.
      await testDb.insert(schema.workers).values({ id: "wk-ana-letra", firstName: "Ana", lastName: "Soto Vera", position: "Operador de maquinaria", worksiteId })

      // Un reporte ya registrado en la faena: así se conoce el área.
      const first = await upload(60)
      await registerIntakePage({
        pageId: first, vehicleId: vehicleOf("G-00"), date: "2026-12-01", folio: "03110", turno: "dia", area: "Patio madera",
        operadorEntrante: "w:wk-ana-letra", operadorSaliente: null, horometroInicio: "500", horometroTermino: "508",
        controlMantencion: {}, observaciones: null, solucionado: null,
        marks: REPORTE_EQUIPOS_FILAS.slice(0, 19).map((item) => ({ itemId: item.id, result: "conforming" as const, comment: null })),
        closing: { result: "operativo", restrictions: null, signatures: { entrante: true, saliente: false, supervisor: false }, supervisor: null },
      }, access)
    })

    beforeEach(() => {
      vi.stubEnv("PAPER_READER_PROVIDER", "anthropic")
      vi.stubEnv("PAPER_READER_ANTHROPIC_API_KEY", "sk-ant-prueba")
    })

    it("una página limpia leída con Claude se registra sola en el reporte programado, a nombre de quien la subió", async () => {
      const { pageId, runId } = await cleanPage("G-01")

      expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 1 })

      const [page] = await testDb.select().from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.id, pageId))
      expect(page).toMatchObject({ status: "registered", runId, registeredByUserId: userId })
      expect(await decision(pageId)).toMatchObject({ status: "registered", reasons: [] })

      const [run] = await testDb.select().from(schema.preventionInspectionRuns).where(eq(schema.preventionInspectionRuns.id, runId))
      // La plantilla se cierra al declararse ejecutada; la revisión dice que nadie la transcribió.
      expect(run).toMatchObject({ status: "reviewed", executedByUserId: userId, reviewComment: AUTO_REGISTER_REVIEW_COMMENT, nonConformingCount: 0 })
      const answers = await testDb.select().from(schema.preventionInspectionAnswers).where(eq(schema.preventionInspectionAnswers.runId, runId))
      const value = (itemId: string) => answers.find((answer) => answer.itemId === itemId)?.value
      expect([value("operador_entrante"), value("area_trabajo"), value("turno"), value("horometro_inicio"), value("horometro_termino"), value("folio_papel")])
        .toEqual(["Ana Soto Vera", "Patio madera", "dia", "1008", "1016", "03111"])
      expect(answers.filter((answer) => answer.result === "conforming")).toHaveLength(19)
      expect(answers.some((answer) => answer.itemId.startsWith("acoplado_"))).toBe(false)

      const history = (await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, runId)))
        .filter((row) => String(row.newState).includes('"changeType":"intake_registered"'))
      expect(history).toHaveLength(1)
      expect(history[0]).toMatchObject({ userId })
      expect(history[0]!.reason).toMatch(/registrado solo .*: lo leyó Claude y no traía fallas ni datos dudosos/)

      const summary = (await listIntakePages(access, { worksiteId, status: "registered" })).find((entry) => entry.id === pageId)
      expect(summary!.autoRegister).toEqual({ state: "registered" })
    })

    it("una página con una falla queda para revisar, con el motivo a la vista", async () => {
      const { pageId, runId } = await cleanPage("G-02", { falla: "bocina" })

      expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
      expect(await decision(pageId)).toMatchObject({ status: "skipped", reasons: ["El papel marca 1 fila en Falla."] })
      const review = await getIntakePageForReview(pageId, access)
      expect(review.page.status).toBe("pending")
      expect(review.page.autoRegister).toEqual({ state: "skipped", reasons: ["El papel marca 1 fila en Falla."] })
      // El programado sigue esperando a la persona.
      const [run] = await testDb.select().from(schema.preventionInspectionRuns).where(eq(schema.preventionInspectionRuns.id, runId))
      expect(run!.status).toBe("planned")
    })

    it("leerla otra vez borra la decisión y se vuelve a decidir con lo nuevo", async () => {
      const { pageId } = await cleanPage("G-03", { operador: "Pedro Rojas" })
      expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
      // Nadie de la lista se llama así: el operador lo elige una persona.
      expect((await decision(pageId))?.reasons).toEqual([
        "El operador leído («Pedro Rojas») no calza sin dudas con nadie de la faena en la lista de personas: lo elige una persona.",
      ])

      // El detalle vuelve a la cola (otra versión del lector, por ejemplo) y esta vez el nombre calza.
      await testDb.execute(sql`
        update prevention_inspection_intake_pages
        set extraction = jsonb_set(extraction, '{detail,status}', '"queued"')
        where id = ${pageId}`)
      reader.transcribeDetail.mockResolvedValueOnce({ values: { ...EMPTY_DETAIL_VALUES, operador: "Ana Soto", area: "Patio madera" }, model: "claude-opus-5-5", ms: 1 })
      expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 1 })
      expect(await decision(pageId)).toMatchObject({ status: "registered" })
    })

    it("quien subió la página sin poder registrar reportes la deja para revisar", async () => {
      const { pageId } = await cleanPage("G-04", { uploader: OUTSIDER })
      expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
      expect(await decision(pageId)).toMatchObject({ status: "skipped", reasons: ["Quien subió la página no puede registrar reportes en esta faena."] })
    })

    it("apagado no decide nada; al encenderlo, la página ya leída se registra en la corrida siguiente", async () => {
      vi.stubEnv("PAPER_READER_AUTO_REGISTER", "off")
      const { pageId } = await cleanPage("G-05")
      expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0, registered: 0 })
      expect(await decision(pageId)).toBeNull()
      expect((await getIntakePageForReview(pageId, access)).page.autoRegister).toEqual({ state: "off" })

      vi.stubEnv("PAPER_READER_AUTO_REGISTER", "")
      expect((await getIntakePageForReview(pageId, access)).page.autoRegister).toEqual({ state: "waiting" })
      expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, registered: 1 })
      expect(await decision(pageId)).toMatchObject({ status: "registered" })
    })
  })
})
