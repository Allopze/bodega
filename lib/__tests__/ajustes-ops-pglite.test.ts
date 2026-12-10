/**
 * Ajustes de negocio · WS7 (2026-12): consumidores de `ops.*` y retención.
 *
 * Cubre lo que la pantalla de Parámetros operativos promete y antes no cumplía:
 *
 *  - las rutas de export (Reportes, Stock y Kardex) cortan con
 *    `ops.export.max_rows`, no con su constante local de 10.000;
 *  - la subida de evidencia PDTP rechaza por `ops.pdtp.evidence_max_mb` y el
 *    mensaje muestra el valor configurado;
 *  - `ops.pdtp.evidence_retention_days` alimenta un job que, en modo de prueba,
 *    no borra nada, y que sólo borra archivos sin referencia: la evidencia
 *    vinculada —y la de una CAPA u ocurrencia abierta— se conserva y se informa;
 *  - `ops.notifications.retention_days` gobierna la purga diaria de
 *    notificaciones leídas.
 */
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import path, { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { NextRequest } from "next/server"
import { afterAll, beforeEach, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))

// ── Mocks de borde: rutas sin sesión real ni servicios pesados ───────────────

const SESSION = {
  expires: "2099-01-01T00:00:00.000Z",
  user: {
    id: "user-ops",
    name: "Operador Ops",
    email: "ops@chome.cl",
    roles: ["administrador"],
    permissions: ["admin:ops_settings", "prevention:pdtp:execute"],
    worksiteIds: [] as string[],
    primaryWorksiteId: null,
    avatarColor: null,
    isActive: true,
    isGlobal: true,
  },
}

const routeMocks = vi.hoisted(() => ({
  getReportData: vi.fn(),
  buildXlsxBuffer: vi.fn(),
  getStockExport: vi.fn(),
  getKardexExport: vi.fn(),
}))

vi.mock("@/lib/auth/auth", () => ({ auth: async () => SESSION }))
vi.mock("@/lib/auth/can", () => ({
  can: () => true,
  guardAnyPermission: async () => ({ session: SESSION, error: null }),
  requirePermission: async () => SESSION,
}))
vi.mock("@/lib/reports/export-permissions", () => ({
  isReportType: () => true,
  canExportReportType: () => true,
}))
vi.mock("@/lib/reports/export", () => ({
  getReportData: routeMocks.getReportData,
  buildXlsxBuffer: routeMocks.buildXlsxBuffer,
}))
vi.mock("@/lib/services/stock", () => ({
  getStockExport: routeMocks.getStockExport,
  getKardexExport: routeMocks.getKardexExport,
}))
vi.mock("@/lib/services/prevention-pdtp", () => ({
  assertPdtpActivityMechanism: async () => undefined,
  assertWorksiteAccess: () => undefined,
}))

import { GET as reportesExportRoute } from "@/app/api/reportes/export/route"
import { GET as stockExportRoute } from "@/app/api/bodega/stock/export/route"
import { GET as kardexExportRoute } from "@/app/api/bodega/kardex/export/route"
import { POST as pdtpEvidenceRoute } from "@/app/api/prevencion/pdtp/evidence/route"
import { GET as notificationsRetentionRoute } from "@/app/api/cron/notifications-retention/route"
import { runPdtpEvidenceRetention } from "@/lib/services/pdtp/evidence-retention"
import {
  getExportMaxRows,
  getFleetAdminSettings,
  getNotificationRetentionDays,
  getPdtpEvidenceMaxMb,
  getPdtpEvidenceRetentionDays,
} from "@/lib/services/system-settings"

const USER = "user-ops"
const WS = "ws-ops"
const PROGRAM = "prog-ops"
const ACTIVITY = "act-ops"
const nowIso = new Date().toISOString()

let tempDir: string
let originalStoragePath: string | undefined

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.users).values({
    id: USER, name: "Operador Ops", email: "ops@chome.cl", hashedPassword: "x", isActive: true,
  })
  await testDb.insert(schema.worksites).values({ id: WS, name: "Faena Ops", code: "FO", isActive: true })
  await testDb.insert(schema.pdtpPrograms).values({
    id: PROGRAM, year: 2026, version: 1, status: "active", appliesToAllWorksites: true,
    title: "Programa de prueba", elaboratedByName: "X", elaboratedByTitle: "Y",
    createdAt: nowIso, updatedAt: nowIso,
  })
  await testDb.insert(schema.pdtpActivities).values({
    id: ACTIVITY, programId: PROGRAM, n: 1, activity: "Actividad", program: "Programa",
    responsibleSlugs: [], responsibleDisplay: "R", sourceSheetRow: 1, createdAt: nowIso, updatedAt: nowIso,
  })
})

beforeEach(async () => {
  originalStoragePath = process.env.STORAGE_PATH
  tempDir = mkdtempSync(join(tmpdir(), "ajustes-ops-"))
  mkdirSync(join(tempDir, "pdtp-evidence"), { recursive: true })
  process.env.STORAGE_PATH = tempDir
  process.env.CRON_SECRET = "cron-secret-ops"

  await testDb.delete(schema.cronRuns)
  await testDb.delete(schema.auditLog)
  await testDb.delete(schema.notifications)
  await testDb.delete(schema.pdtpEvidenceUploads)
  await testDb.delete(schema.preventionCapaEvidence)
  await testDb.delete(schema.preventionCapaActions)
  await testDb.delete(schema.pdtpScheduledInstanceOutcomeRequests)
  await testDb.delete(schema.pdtpScheduledInstances)
  await testDb.delete(schema.systemSettings)

  routeMocks.getReportData.mockReset()
  routeMocks.buildXlsxBuffer.mockReset()
  routeMocks.getStockExport.mockReset()
  routeMocks.getKardexExport.mockReset()

  routeMocks.getReportData.mockResolvedValue({
    filenameBase: "reporte", worksheetName: "Reporte", headers: ["A"], rows: [], rowLimitApplied: false,
  })
  routeMocks.buildXlsxBuffer.mockResolvedValue(new Uint8Array([0x50, 0x4b]))
  routeMocks.getStockExport.mockResolvedValue({ buffer: new ArrayBuffer(2), filename: "stock.xlsx", truncated: false })
  routeMocks.getKardexExport.mockResolvedValue({ buffer: new ArrayBuffer(2), filename: "kardex.xlsx", truncated: false })
})

afterAll(async () => {
  process.env.STORAGE_PATH = originalStoragePath
  delete testGlobal.__db
  await pg.close()
})

async function setSetting(key: string, value: string | number): Promise<void> {
  const at = new Date().toISOString()
  await testDb.insert(schema.systemSettings)
    .values({ key, value: String(value), updatedAt: at })
    .onConflictDoUpdate({ target: schema.systemSettings.key, set: { value: String(value), updatedAt: at } })
}

function authed(url: string): NextRequest {
  return new NextRequest(url, { headers: { authorization: "Bearer cron-secret-ops" } })
}

// ── 1. Getters magros ────────────────────────────────────────────────────────

describe("getters magros de ops.*", () => {
  it("leen su default sin la clave y el valor configurado cuando existe", async () => {
    await expect(getExportMaxRows()).resolves.toBe(10_000)
    await expect(getPdtpEvidenceMaxMb()).resolves.toBe(25)
    await expect(getPdtpEvidenceRetentionDays()).resolves.toBe(365)
    await expect(getNotificationRetentionDays()).resolves.toBe(90)

    await setSetting("ops.export.max_rows", 250)
    await setSetting("ops.pdtp.evidence_max_mb", 4)
    await setSetting("ops.pdtp.evidence_retention_days", 120)
    await setSetting("ops.notifications.retention_days", 45)

    await expect(getExportMaxRows()).resolves.toBe(250)
    await expect(getPdtpEvidenceMaxMb()).resolves.toBe(4)
    await expect(getPdtpEvidenceRetentionDays()).resolves.toBe(120)
    await expect(getNotificationRetentionDays()).resolves.toBe(45)
  })

  it("acota fuera de rango en vez de devolver un valor absurdo", async () => {
    await setSetting("ops.export.max_rows", 1)
    await setSetting("ops.notifications.retention_days", 99_999)
    await expect(getExportMaxRows()).resolves.toBe(100)
    await expect(getNotificationRetentionDays()).resolves.toBe(3650)
  })

  it("flota ya no expone el estado de vehículo por defecto (clave retirada)", async () => {
    const settings = await getFleetAdminSettings()
    expect(settings).toEqual({ warningDays: 30 })
    expect("defaultVehicleStatus" in settings).toBe(false)
  })
})

// ── 2. Rutas de export usan el ajuste ───────────────────────────────────────

describe("rutas de export · ops.export.max_rows", () => {
  it("Reportes pasa el tope configurado a la consulta y a la hoja de metadatos", async () => {
    await setSetting("ops.export.max_rows", 250)

    const response = await reportesExportRoute(
      new NextRequest("http://app:3000/api/reportes/export?tipo=gasto_faena&from=2026-01-01&to=2026-01-31"),
    )

    expect(response.status).toBe(200)
    expect(routeMocks.getReportData).toHaveBeenCalledTimes(1)
    expect(routeMocks.getReportData.mock.calls[0]?.[3]).toBe(250)
    expect(routeMocks.buildXlsxBuffer.mock.calls[0]?.[1]).toMatchObject({ rowLimit: 250 })
  })

  it("Stock pasa el tope configurado al servicio", async () => {
    await setSetting("ops.export.max_rows", 320)

    const response = await stockExportRoute(new NextRequest("http://app:3000/api/bodega/stock/export?faena=" + WS))

    expect(response.status).toBe(200)
    expect(routeMocks.getStockExport.mock.calls[0]?.[2]).toBe(320)
  })

  it("Kardex pasa el tope configurado al servicio", async () => {
    await setSetting("ops.export.max_rows", 410)

    const response = await kardexExportRoute(
      new NextRequest("http://app:3000/api/bodega/kardex/export?faena=" + WS + "&from=2026-01-01&to=2026-01-31"),
    )

    expect(response.status).toBe(200)
    expect(routeMocks.getKardexExport.mock.calls[0]?.[2]).toBe(410)
  })
})

// ── 3. Evidencia PDTP: tamaño máximo configurado ────────────────────────────

function evidenceFile(megabytes: number): File {
  return new File([new Uint8Array(Math.round(megabytes * 1024 * 1024))], "evidencia.pdf", { type: "application/pdf" })
}

function evidenceRequest(file: File): Request {
  const form = new FormData()
  form.set("file", file)
  form.set("worksiteId", WS)
  return new Request("http://app:3000/api/prevencion/pdtp/evidence", { method: "POST", body: form })
}

describe("subida de evidencia PDTP · ops.pdtp.evidence_max_mb", () => {
  it("rechaza el archivo sobre el máximo configurado y el mensaje usa ese valor", async () => {
    await setSetting("ops.pdtp.evidence_max_mb", 1)

    const response = await pdtpEvidenceRoute(evidenceRequest(evidenceFile(1.5)))

    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("1 MB")
    expect(await testDb.select().from(schema.pdtpEvidenceUploads)).toHaveLength(0)
  })

  it("con el default de 25 MB el mismo archivo pasa el control de tamaño", async () => {
    // Sin la clave rige el default: el archivo de 1,5 MB ya no se rechaza por
    // tamaño y el error que llega es el del contenido, no el del límite.
    const response = await pdtpEvidenceRoute(evidenceRequest(evidenceFile(1.5)))

    expect(response.status).toBe(400)
    expect((await response.json()).error).not.toContain("MB")
  })
})

// ── 4. Retención de evidencia PDTP ──────────────────────────────────────────

const RETENTION_DAYS = 365

function evidencePath(name: string): string {
  return `storage/pdtp-evidence/${name}`
}

function writeEvidence(name: string): string {
  writeFileSync(join(tempDir, "pdtp-evidence", name), `DATA ${name}`)
  return evidencePath(name)
}

function fileExists(name: string): boolean {
  return existsSync(join(tempDir, "pdtp-evidence", name))
}

async function seedUpload(evidenceName: string, ageDays: number): Promise<void> {
  const createdAt = new Date(Date.now() - ageDays * 86_400_000).toISOString()
  await testDb.insert(schema.pdtpEvidenceUploads).values({
    path: evidencePath(evidenceName),
    uploadedByUserId: USER,
    worksiteId: WS,
    sha256: "0".repeat(64),
    sizeBytes: 4,
    mimeType: "application/pdf",
    createdAt,
  })
}

async function seedCapa(id: string, status: string, evidenceName: string): Promise<void> {
  await testDb.insert(schema.preventionCapaActions).values({
    id,
    code: `CAPA-OPS-${id}`,
    sourceType: "pdtp",
    sourceId: "exec-ops",
    worksiteId: WS,
    finding: "Hallazgo de prueba",
    actionDescription: "Acción de prueba",
    targetDate: "2027-01-01",
    status,
    createdByUserId: USER,
    createdAt: nowIso,
    updatedAt: nowIso,
  })
  await testDb.insert(schema.preventionCapaEvidence).values({
    id: `ev-${id}`,
    actionId: id,
    kind: "document",
    reference: evidencePath(evidenceName),
    uploadedByUserId: USER,
    createdAt: nowIso,
  })
}

async function seedInstance(id: string, status: string, evidenceName: string): Promise<void> {
  await testDb.insert(schema.pdtpScheduledInstances).values({
    id,
    programId: PROGRAM,
    activityId: ACTIVITY,
    worksiteId: WS,
    scheduledFor: "2026-01-05",
    isoWeekYear: 2026,
    isoWeek: 1,
    status,
    idempotencyKey: `key-${id}`,
    sourceMetadataJson: { evidenceRef: evidencePath(evidenceName) },
    createdAt: nowIso,
    updatedAt: nowIso,
  })
}

async function seedRetentionScenario(): Promise<void> {
  await setSetting("ops.pdtp.evidence_retention_days", RETENTION_DAYS)
  // Vinculada a una CAPA ya cerrada: venció y está vinculada, pero no es un caso vivo.
  writeEvidence("capa-cerrada.pdf")
  await seedUpload("capa-cerrada.pdf", 400)
  await seedCapa("capa-cerrada", "closed", "capa-cerrada.pdf")
  // Vinculada a una CAPA abierta: jamás se borra y queda en el informe.
  writeEvidence("capa-abierta.pdf")
  await seedUpload("capa-abierta.pdf", 400)
  await seedCapa("capa-abierta", "in_progress", "capa-abierta.pdf")
  // Vinculada a una ocurrencia todavía abierta («inspección» del PDTP).
  writeEvidence("ocurrencia-abierta.pdf")
  await seedUpload("ocurrencia-abierta.pdf", 400)
  await seedInstance("inst-abierta", "in_progress", "ocurrencia-abierta.pdf")
  // Sin ninguna referencia: el único candidato real a borrado.
  writeEvidence("huerfana.pdf")
  await seedUpload("huerfana.pdf", 400)
  // Reciente: no venció, no aparece en el informe.
  writeEvidence("reciente.pdf")
  await seedUpload("reciente.pdf", 10)
}

describe("retención de evidencia PDTP · ops.pdtp.evidence_retention_days", () => {
  it("en modo de prueba informa los vencidos y no borra ni archivos ni registros", async () => {
    await seedRetentionScenario()

    const result = await runPdtpEvidenceRetention()

    expect(result).toMatchObject({
      dryRun: true,
      deleteUnlinked: false,
      retentionDays: RETENTION_DAYS,
      scanned: 4,
      expiredLinked: 3,
      expiredUnlinked: 1,
      retainedOpen: 2,
      deleted: 0,
      failed: 0,
    })
    for (const name of ["capa-cerrada.pdf", "capa-abierta.pdf", "ocurrencia-abierta.pdf", "huerfana.pdf", "reciente.pdf"]) {
      expect(fileExists(name)).toBe(true)
    }
    expect(await testDb.select().from(schema.pdtpEvidenceUploads)).toHaveLength(5)

    const audits = await testDb.select().from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "pdtp_evidence_retention"))
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.newState!)).toMatchObject({
      dryRun: true,
      expiredLinked: 3,
      expiredUnlinked: 1,
      retainedOpen: 2,
      deleted: 0,
    })
  })

  it("en modo real sólo borra lo no vinculado; la CAPA abierta se conserva", async () => {
    await seedRetentionScenario()

    const result = await runPdtpEvidenceRetention({ dryRun: false, deleteUnlinked: true })

    expect(result).toMatchObject({ deleted: 1, expiredUnlinked: 1, expiredLinked: 3, retainedOpen: 2, failed: 0 })
    expect(fileExists("huerfana.pdf")).toBe(false)
    expect(fileExists("capa-abierta.pdf")).toBe(true)
    expect(fileExists("ocurrencia-abierta.pdf")).toBe(true)
    expect(fileExists("capa-cerrada.pdf")).toBe(true)
    expect(fileExists("reciente.pdf")).toBe(true)

    const remaining = await testDb.select({ path: schema.pdtpEvidenceUploads.path }).from(schema.pdtpEvidenceUploads)
    expect(remaining.map((row) => row.path).sort()).toEqual([
      evidencePath("capa-abierta.pdf"),
      evidencePath("capa-cerrada.pdf"),
      evidencePath("ocurrencia-abierta.pdf"),
      evidencePath("reciente.pdf"),
    ])
  })

  it("sin deleteUnlinked tampoco borra aunque se pida el modo real", async () => {
    await seedRetentionScenario()

    const result = await runPdtpEvidenceRetention({ dryRun: false })

    expect(result.deleted).toBe(0)
    expect(fileExists("huerfana.pdf")).toBe(true)
  })
})

// ── 5. Purga de notificaciones ──────────────────────────────────────────────

async function seedNotification(id: string, isRead: boolean, ageDays: number): Promise<void> {
  const createdAt = new Date(Date.now() - ageDays * 86_400_000).toISOString()
  await testDb.insert(schema.notifications).values({
    id, userId: USER, type: "system_alert", title: `Aviso ${id}`, isRead, createdAt,
  })
}

describe("purga de notificaciones · ops.notifications.retention_days", () => {
  it("el cron usa los días configurados y sólo borra leídas más antiguas", async () => {
    await setSetting("ops.notifications.retention_days", 30)
    await seedNotification("notif-vieja-leida", true, 80)
    await seedNotification("notif-media-leida", true, 40)
    await seedNotification("notif-vieja-sin-leer", false, 80)
    await seedNotification("notif-reciente-leida", true, 5)

    const response = await notificationsRetentionRoute(
      authed("http://app:3000/api/cron/notifications-retention"),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      ok: true,
      outcome: "success",
      code: "NOTIFICATIONS_CRON_SUCCESS",
      retentionDays: 30,
      deleted: 2,
    })
    const remaining = await testDb.select({ id: schema.notifications.id }).from(schema.notifications)
    expect(remaining.map((row) => row.id).sort()).toEqual(["notif-reciente-leida", "notif-vieja-sin-leer"])
  })

  it("sin el secreto del cron no purga nada", async () => {
    await setSetting("ops.notifications.retention_days", 30)
    await seedNotification("notif-vieja-leida", true, 80)

    const response = await notificationsRetentionRoute(
      new NextRequest("http://app:3000/api/cron/notifications-retention"),
    )

    expect(response.status).toBe(401)
    expect(await testDb.select().from(schema.notifications)).toHaveLength(1)
  })
})
