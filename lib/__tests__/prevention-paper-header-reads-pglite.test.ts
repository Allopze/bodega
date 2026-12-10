/**
 * Lectura en segundo plano de lo manuscrito del encabezado (2026-12-10) a
 * través del servicio real: la cola toma las páginas, guarda lo leído en
 * `extraction.header`, reintenta lo que falla y no gasta intentos con el lector
 * caído; la revisión arma la propuesta con la flota y los horómetros conocidos.
 * El recorte (sharp) y el modelo van simulados: su paridad con la medición se
 * comprobó aparte contra las 56 páginas reales.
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
  prepareHeader: vi.fn(),
  healthy: vi.fn(),
  transcribe: vi.fn(),
  cronLock: vi.fn(),
}))

vi.mock("@/lib/services/inspection-forms/header-fields", () => ({
  FIELD_INK_THRESHOLD: 0.005,
  prepareHeader: reader.prepareHeader,
}))
vi.mock("@/lib/services/inspection-forms/paper-reader-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/inspection-forms/paper-reader-client")>()),
  paperReaderHealthy: reader.healthy,
  transcribeHeaderMosaic: reader.transcribe,
}))
// El disparo en segundo plano se observa, no se corre: la prueba llama a la cola a mano.
vi.mock("@/lib/services/cron-lock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/cron-lock")>()),
  withCronLock: reader.cronLock,
}))

import { getIntakePageForReview, ingestPaperUpload } from "@/lib/services/prevention-inspections"
import { drainPaperHeaderReads, forgetPaperReaderAvailability } from "@/lib/services/prevention-inspections/paper-header-reads"

const worksiteId = "ws-header"
const userId = "user-header"
const PERMISSIONS = ["prevention:inspections:view", "prevention:inspections:execute", "prevention:inspections:ingest"]
const access = { userId, scope: { mode: "some", ids: [worksiteId] } as WorksiteScope, permissions: PERMISSIONS }
const READER_URL = "http://lector.test:8080"

const INKED = { fecha: 0.03, equipo: 0.03, turno: 0.03, inicio: 0.03, termino: 0.03 }

async function upload(seed: number): Promise<string> {
  const buffer = await sharp({ create: { width: 300, height: 400, channels: 3, background: { r: (seed * 53) % 256, g: (seed * 97) % 256, b: (seed * 29) % 256 } } }).jpeg().toBuffer()
  const result = await ingestPaperUpload({ worksiteId, fileName: "Report De Equipos 02-12-2026.jpg", mimeType: "image/jpeg", buffer }, access)
  expect(result.created).toHaveLength(1)
  return result.created[0]!.id
}

async function storedHeader(pageId: string): Promise<PaperHeaderRead | null> {
  const [row] = await testDb.select({ extraction: schema.preventionInspectionIntakePages.extraction })
    .from(schema.preventionInspectionIntakePages).where(eq(schema.preventionInspectionIntakePages.id, pageId))
  return ((row?.extraction as { header?: PaperHeaderRead | null } | null)?.header) ?? null
}

/** Corre el reloj de la página hacia atrás: el reintento espera unos minutos. */
async function ageHeader(pageId: string, minutes: number) {
  await testDb.execute(sql`
    update prevention_inspection_intake_pages
    set extraction = jsonb_set(extraction, '{header,updatedAt}', to_jsonb((now() - ${`${minutes} minutes`}::interval)::text))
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
    reader.prepareHeader.mockResolvedValue({ mosaic: Buffer.from("mosaico"), ink: INKED })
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

    expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0 })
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
    reader.prepareHeader.mockResolvedValueOnce({ mosaic: Buffer.from("mosaico"), ink: { ...INKED, turno: 0.001 } })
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

    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, skipped: "unavailable" })
    expect(await storedHeader(pageId)).toBeNull()
    expect(reader.prepareHeader).not.toHaveBeenCalled()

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
      expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, skipped: "disabled" })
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

    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "failed", attempts: 1, error: "El lector de letra manuscrita respondió 500." })
    // Recién fallada no se vuelve a tomar.
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0 })
    expect((await getIntakePageForReview(pageId, access)).header.view).toBe("pending")

    await ageHeader(pageId, 6)
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1 })
    await ageHeader(pageId, 6)
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "failed", attempts: 3 })

    await ageHeader(pageId, 60)
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0 })
    expect((await getIntakePageForReview(pageId, access)).header.view).toBe("failed")
  })

  it("un proveedor externo que no atiende devuelve la página a la cola sin gastar intento, con tope", async () => {
    const pageId = await upload(9)
    reader.transcribe.mockRejectedValue(new PaperReaderError("La API de Anthropic limitó las consultas.", true))

    // Tres veces vuelve a la cola sin gastar intento, y la corrida se detiene en la primera.
    for (const deferred of [1, 2, 3]) {
      expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0, skipped: "unavailable" })
      expect(await storedHeader(pageId)).toMatchObject({ status: "queued", attempts: 0, deferred })
      forgetPaperReaderAvailability()
    }
    // La cuarta cuenta como una falla común: una página no puede trabar la cola para siempre.
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "failed", attempts: 1, deferred: 3 })
  })

  it("una lectura que quedó a medias (el proceso cayó) se vuelve a tomar pasados diez minutos", async () => {
    const pageId = await upload(6)
    await testDb.execute(sql`
      update prevention_inspection_intake_pages
      set extraction = jsonb_set(extraction, '{header}', ${JSON.stringify({ status: "reading", attempts: 1, updatedAt: new Date().toISOString(), readerVersion: "x" })}::jsonb)
      where id = ${pageId}`)
    reader.transcribe.mockResolvedValue({ values: { fecha: null, equipo: "H-16", turno: null, inicio: null, termino: null }, model: "m.gguf", ms: 1 })

    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 0 })
    await ageHeader(pageId, 11)
    expect(await drainPaperHeaderReads()).toEqual({ read: 1, failed: 0 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "done", attempts: 2 })
  })

  it("una página sin tabla reconocible falla de una vez: reintentar no cambia nada", async () => {
    const pageId = await upload(7)
    reader.prepareHeader.mockResolvedValueOnce(null)
    expect(await drainPaperHeaderReads()).toEqual({ read: 0, failed: 1 })
    expect(await storedHeader(pageId)).toMatchObject({ status: "failed", attempts: 3, error: "No se reconoció la tabla de la página." })
    expect(reader.transcribe).not.toHaveBeenCalled()
    expect((await getIntakePageForReview(pageId, access)).header.view).toBe("failed")
  })
})
