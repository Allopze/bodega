import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import ExcelJS from "exceljs"
import { and, eq, inArray, ne } from "drizzle-orm"
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Session } from "next-auth"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { daysAgo, IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Vistas de jefatura de mantención (§10 y §12) contra Postgres de verdad: la
 * lista respeta el alcance de cada rol, los filtros (incluidas las alertas y la
 * diferencia entre «Hecho por» y «Registrado por») sólo pueden achicar ese
 * alcance, los registros anulados salen de los indicadores y del panel, y el
 * libro de Excel trae sus cinco hojas con las fechas como fecha real.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

// El navegador real no corre aquí: el render del PDF devuelve un archivo distinto en cada llamada.
vi.mock("@/lib/pdf/render-print-page", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pdf/render-print-page")>()),
  renderPrintPageToPdf: vi.fn(async () => Buffer.from("%PDF-1.4 regenerado")),
}))

const storageDir = mkdtempSync(join(tmpdir(), "mant-records-"))
process.env.STORAGE_PATH = storageDir

const { getUserRbacById } = await import("@/lib/auth/rbac")
const { viewerFromSession } = await import("@/lib/services/mantencion/access")
const { listRecords, loadOwnPendingCount, loadRecordFilterOptions, loadRecordIndicators, loadRecordNeighbors, loadRecordReviewCounts, loadRecordWorkOrderLink } = await import("@/lib/services/mantencion/records-query")
const { loadRecordDetail } = await import("@/lib/services/mantencion/records-detail")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { filterFleet } = await import("@/lib/services/mantencion/equipment-list")
const { countPendingReview, fleetScopeFor, loadRecordSeries } = await import("@/lib/services/mantencion/panel")
const { exportRecords } = await import("@/lib/services/mantencion/export-records")
const { observeRecord, replyObservation, requestVoidRecord, voidRecord, VOID_REQUEST_ENTITY } = await import("@/lib/services/mantencion/record-lifecycle")
const lifecycle = await import("@/lib/services/mantencion/record-lifecycle")
const { voidRecordAndReopenWorkOrder } = await import("@/lib/services/mantencion/record-void-reopen")
const { getRecordPdf, pdfMutableFingerprint, pdfRevision, pdfStorageName } = await import("@/lib/services/mantencion/record-pdf")
const { createMantencionFilePath } = await import("@/lib/storage/config")

type Filters = import("@/lib/services/mantencion/records-filters").RecordFilters

async function sessionOf(userId: string): Promise<Session> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session
}
async function viewerOf(userId: string) { return viewerFromSession(await sessionOf(userId)) }

const R = { prev: "rec-prev", manual: "rec-manual", workshop: "rec-workshop", outside: "rec-outside", duplicate: "rec-duplicate" } as const
const PHOTO = (id: string, recordId: string, kind: "filtros" | "sticker" | "correctiva", stampedAt: string, receivedAt: string, sortOrder: number) => ({
  id, recordId, kind, storageKey: `storage/mantencion/${id}.jpg`, mimeType: "image/jpeg", sha256: "0".repeat(64), bytes: 1000,
  width: 100, height: 100, stampedAt, receivedAt, uploadedBy: IDS.mecBio, sortOrder,
})

interface RecordSeed {
  id: string; folio: string; kind: "P" | "C"; vehicleId: string; worksiteId: string; unit: "km" | "h"
  registeredBy: string; executorUserId: string; executorName: string; executorKind?: "yo" | "otro_mecanico"
  reading: number; workDate: string; snapshotCode: string; snapshotPlate: string; worksiteName: string
  intervalValue?: number; suggested?: number; jump?: boolean; outside?: boolean; duplicateOf?: string; signedAt?: string; receivedAt?: string
}

async function insertRecord(seed: RecordSeed) {
  const now = new Date().toISOString()
  const preventive = seed.kind === "P"
  await testDb.insert(schema.mantRecords).values({
    id: seed.id, folio: seed.folio, kind: seed.kind, vehicleId: seed.vehicleId,
    equipmentSnapshot: { code: seed.snapshotCode, plate: seed.snapshotPlate, noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: seed.worksiteName, unit: seed.unit },
    worksiteId: seed.worksiteId, outOfWorksite: seed.outside ?? false, reading: seed.reading, unit: seed.unit, workDate: seed.workDate,
    registeredBy: seed.registeredBy, executorKind: seed.executorKind ?? "yo", executorUserId: seed.executorUserId, executorName: seed.executorName,
    signedAt: seed.signedAt ?? now, receivedAt: seed.receivedAt ?? now, readingJumpAlert: seed.jump ?? false, duplicateOfRecordId: seed.duplicateOf ?? null,
    ...(preventive
      ? {
        scheduleVersion: 1, scheduleNameSnapshot: "Camiones y tractos", intervalValue: seed.intervalValue ?? 10_000,
        suggestedIntervalValue: seed.suggested ?? seed.intervalValue ?? 10_000, notes: "Sin novedad",
        manualScheduleReason: (seed.intervalValue ?? 10_000) === (seed.suggested ?? seed.intervalValue ?? 10_000) ? null : "Pedido de la jefatura",
      }
      : {}),
  })
}

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  await seedMantFixtures(testDb)
  const bio = { worksiteId: IDS.wsBio, worksiteName: "Biodiversa" }

  // R1 · preventiva vigente de Biodiversa, con un ítem no realizado.
  await insertRecord({ id: R.prev, folio: "MP-BIO-0001", kind: "P", vehicleId: IDS.truckBio, ...bio, unit: "km", registeredBy: IDS.mecBio, executorUserId: IDS.mecBio, executorName: "Javier Roa", reading: 10_350, workDate: daysAgo(2), snapshotCode: "KA-135", snapshotPlate: "RBYD-98" })
  await testDb.insert(schema.mantRecordItems).values([
    { id: "it-1", recordId: R.prev, itemKey: "k1", groupName: "Motor", itemName: "Revisión aceite motor", sortOrder: 0, value: "R" },
    { id: "it-2", recordId: R.prev, itemKey: "k4", groupName: "Frenos", itemName: "Revisión pastillas", sortOrder: 1, value: "NR", reason: "Falta repuesto", manufacturerWarning: true },
  ])
  await testDb.insert(schema.mantRecordPhotos).values([
    // `sortOrder` es el de la bitácora (índice de la foto): la base exige que no
    // se repita dentro del registro (índice único parcial de la migración 0371).
    PHOTO("ph-1", R.prev, "filtros", daysAgo(2), new Date().toISOString(), 0),
    // Sello de hace 100 días y recepción hoy, sin período sin señal: debe advertirse (regla 8).
    PHOTO("ph-2", R.prev, "sticker", new Date(Date.now() - 100 * 86_400_000).toISOString(), new Date().toISOString(), 1),
  ])

  // R2 · preventiva registrada por OTRO mecánico en nombre de Javier, pauta elegida a mano y salto de lectura.
  await insertRecord({
    id: R.manual, folio: "MP-BIO-0002", kind: "P", vehicleId: IDS.truckBio, ...bio, unit: "km", registeredBy: IDS.mecBio2, executorUserId: IDS.mecBio,
    executorName: "Javier Roa", executorKind: "otro_mecanico", reading: 10_200, workDate: daysAgo(10), snapshotCode: "KA-135", snapshotPlate: "RBYD-98",
    intervalValue: 20_000, suggested: 10_000, jump: true,
  })

  // R3 · correctiva de Cholguán, el equipo sigue en taller desde hace 5 días y su última novedad tiene 3.
  await insertRecord({ id: R.workshop, folio: "MC-CHO-0001", kind: "C", vehicleId: IDS.truckCho, worksiteId: IDS.wsCho, worksiteName: "Cholguán", unit: "km", registeredBy: IDS.mecCho, executorUserId: IDS.mecCho, executorName: "Pedro Cholguán", reading: 21_000, workDate: daysAgo(5), snapshotCode: "KA-200", snapshotPlate: "BCDF-12" })
  await testDb.insert(schema.mantRecordCorrectives).values({ recordId: R.workshop, workTypes: ["Mecánico"], oils: [], description: "Cambio de bomba de agua", noParts: false, hours: 4.5, inWorkshop: true, workshopEntryDate: daysAgo(5), workshopReason: "Espera la bomba de agua" })
  await testDb.insert(schema.mantRecordJobs).values({ id: "job-1", recordId: R.workshop, workTypeId: IDS.wtMec, workTypeName: "Mecánico", hours: 4.5, noParts: false, sortOrder: 0 })
  await testDb.insert(schema.mantRecordParts).values({ id: "part-1", recordId: R.workshop, jobId: "job-1", quantity: 1, description: "Bomba de agua" })
  await testDb.insert(schema.mantRecordDrivers).values({ recordId: R.workshop, driverId: IDS.driver1, driverName: "AEDO POLANCO JOSE A." })
  await testDb.insert(schema.mantWorkshopUpdates).values({ id: "wu-1", recordId: R.workshop, kind: "sigue", note: "Esperando el repuesto", userId: IDS.mecCho, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() })

  // R4 · correctiva de un mecánico de Cholguán sobre un equipo de Biodiversa (fuera de faena).
  await insertRecord({ id: R.outside, folio: "MC-BIO-0001", kind: "C", vehicleId: IDS.truckBio, ...bio, unit: "km", registeredBy: IDS.mecCho, executorUserId: IDS.mecCho, executorName: "Pedro Cholguán", reading: 10_400, workDate: daysAgo(1), snapshotCode: "KA-135", snapshotPlate: "RBYD-98", outside: true })
  await testDb.insert(schema.mantRecordCorrectives).values({ recordId: R.outside, workTypes: ["Soldadura"], oils: ["Motor"], description: "Soldadura de soporte", noParts: true, hours: 2, inWorkshop: false })
  await testDb.insert(schema.mantRecordJobs).values({ id: "job-2", recordId: R.outside, workTypeId: IDS.wtSold, workTypeName: "Soldadura", hours: 2, noParts: true, sortOrder: 0 })
  await testDb.insert(schema.mantRecordDrivers).values({ recordId: R.outside, driverId: IDS.driver2, driverName: "BELTRAN IRARRAZAVAL HECTOR A." })

  // R5 · preventiva de Arauco marcada como duplicada de R1.
  await insertRecord({ id: R.duplicate, folio: "MP-ARA-0001", kind: "P", vehicleId: IDS.truckAra, worksiteId: IDS.wsAra, worksiteName: "Arauco", unit: "km", registeredBy: IDS.jefe, executorUserId: IDS.jefe, executorName: "Alexis Morales", reading: 10_100, workDate: daysAgo(3), snapshotCode: "KA-300", snapshotPlate: "GHJK-34", duplicateOf: R.prev })
  await testDb.insert(schema.mantRecordItems).values({ id: "it-5", recordId: R.duplicate, itemKey: "k1", groupName: "Motor", itemName: "Revisión aceite motor", sortOrder: 0, value: "R" })
  // Desde 2026-12-02, una preventiva o correctiva sin OT recibida hoy es «Registro sin OT» (alerta). R1 (la preventiva al día)
  // y R3 (la del taller) llegan con su OT, como las de la app nueva: así esta prueba sigue midiendo las alertas de siempre.
  await testDb.insert(schema.mantWorkOrders).values([
    {
      id: "ot-fixture-bio", folio: "OT-BIO-0801", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio,
      equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" },
      repair: true, repairDescription: "Revisión de frenos", requestDate: daysAgo(3), requestedByUserId: IDS.jefe, requesterName: "Alexis Morales",
    },
    {
      id: "ot-fixture-cho", folio: "OT-CHO-0801", vehicleId: IDS.truckCho, worksiteId: IDS.wsCho,
      equipmentSnapshot: { code: "KA-200", plate: "BCDF-12", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Cholguán", unit: "km" },
      repair: true, repairDescription: "Cambio de bomba de agua", requestDate: daysAgo(6), requestedByUserId: IDS.jefe, requesterName: "Alexis Morales",
    },
  ])
  await testDb.update(schema.mantRecords).set({ workOrderId: "ot-fixture-bio" }).where(eq(schema.mantRecords.id, R.prev))
  await testDb.update(schema.mantRecords).set({ workOrderId: "ot-fixture-cho" }).where(eq(schema.mantRecords.id, R.workshop))
})

afterAll(() => { rmSync(storageDir, { recursive: true, force: true }) })

const folios = (rows: Array<{ folio: string | null }>) => rows.map((row) => row.folio).sort()
async function listAs(userId: string, filters: Filters = {}) {
  return listRecords(await viewerOf(userId), { filters, sort: "fecha", dir: "desc", page: 1 })
}

describe("alcance de la lista de registros", () => {
  it("jefatura con view_all ve todos los registros", async () => {
    const result = await listAs(IDS.jefe)
    expect(result.total).toBe(5)
  })

  it("un supervisor ve su faena y lo propio, nunca otra faena", async () => {
    const result = await listAs(IDS.supBio)
    // Biodiversa: R1, R2 y R4 (el mecánico de Cholguán trabajó un equipo de Biodiversa). No ve Cholguán ni Arauco.
    expect(folios(result.rows)).toEqual(["MC-BIO-0001", "MP-BIO-0001", "MP-BIO-0002"])
  })

  it("un mecánico sólo ve lo que registró o ejecutó", async () => {
    // Javier registró R1 y es el ejecutor de R2 (lo registró otro mecánico en su nombre).
    expect(folios((await listAs(IDS.mecBio)).rows)).toEqual(["MP-BIO-0001", "MP-BIO-0002"])
    // Deivis sólo registró R2 (en nombre de Javier).
    expect(folios((await listAs(IDS.mecBio2)).rows)).toEqual(["MP-BIO-0002"])
    expect(folios((await listAs(IDS.mecCho)).rows)).toEqual(["MC-BIO-0001", "MC-CHO-0001"])
  })

  it("quien no tiene ningún permiso de lectura no ve nada", async () => {
    expect((await listAs(IDS.plain)).total).toBe(0)
  })

  it("un filtro de faena sólo achica: un supervisor no abre Arauco pidiéndola por la URL", async () => {
    const result = await listAs(IDS.supBio, { worksiteId: IDS.wsAra })
    expect(result.total).toBe(0)
    const ownScope = await listAs(IDS.supBio, { worksiteId: IDS.wsBio })
    expect(ownScope.total).toBe(3)
  })

  it("las opciones de los selectores salen del alcance de quien mira", async () => {
    const options = await loadRecordFilterOptions(await viewerOf(IDS.supBio))
    expect(options.worksites.map((item) => item.id)).toEqual([IDS.wsBio])
    expect(options.registrars.map((item) => item.label)).not.toContain("Alexis Morales")
    const all = await loadRecordFilterOptions(await viewerOf(IDS.jefe))
    expect(all.worksites.length).toBeGreaterThanOrEqual(2)
  })

  it("PAN-8: una faena desactivada sólo se ofrece si tiene registros visibles, rotulada «(inactiva)» y al final", async () => {
    const emptyInactive = "ws-qa-inactiva-sin-registros"
    await testDb.insert(schema.worksites).values({ id: emptyInactive, name: "AAA Inactiva sin registros", code: "QA-INA-0", isActive: false })
    await testDb.update(schema.worksites).set({ isActive: false }).where(eq(schema.worksites.id, IDS.wsCho))
    try {
      const options = (await loadRecordFilterOptions(await viewerOf(IDS.jefe))).worksites
      expect(options.map((item) => item.id)).not.toContain(emptyInactive)
      const cho = options.find((item) => item.id === IDS.wsCho)
      expect(cho?.name).toMatch(/ \(inactiva\)$/)
      expect(options.at(-1)?.id).toBe(IDS.wsCho)
    } finally {
      await testDb.update(schema.worksites).set({ isActive: true }).where(eq(schema.worksites.id, IDS.wsCho))
      await testDb.delete(schema.worksites).where(eq(schema.worksites.id, emptyInactive))
    }
  })
})

describe("filtros", () => {
  it("alertas: salto de lectura, fuera de faena, pauta a mano y duplicado", async () => {
    expect(folios((await listAs(IDS.jefe, { alert: "salto" })).rows)).toEqual(["MP-BIO-0002"])
    expect(folios((await listAs(IDS.jefe, { alert: "fuera" })).rows)).toEqual(["MC-BIO-0001"])
    expect(folios((await listAs(IDS.jefe, { alert: "pauta" })).rows)).toEqual(["MP-BIO-0002"])
    expect(folios((await listAs(IDS.jefe, { alert: "duplicado" })).rows)).toEqual(["MP-ARA-0001"])
  })

  it("«Hecho por» y «Registrado por» son filtros distintos (regla 10)", async () => {
    // Javier HIZO R1 y R2, pero R2 lo REGISTRÓ Deivis.
    expect(folios((await listAs(IDS.jefe, { executor: `u:${IDS.mecBio}` })).rows)).toEqual(["MP-BIO-0001", "MP-BIO-0002"])
    expect(folios((await listAs(IDS.jefe, { registeredBy: IDS.mecBio })).rows)).toEqual(["MP-BIO-0001"])
    expect(folios((await listAs(IDS.jefe, { registeredBy: IDS.mecBio2 })).rows)).toEqual(["MP-BIO-0002"])
    expect(folios((await listAs(IDS.jefe, { executor: `u:${IDS.mecBio}`, registeredBy: IDS.mecBio2 })).rows)).toEqual(["MP-BIO-0002"])
  })

  it("tipo, equipo, rango de fechas y situación", async () => {
    expect(folios((await listAs(IDS.jefe, { kind: "C" })).rows)).toEqual(["MC-BIO-0001", "MC-CHO-0001"])
    expect(folios((await listAs(IDS.jefe, { equipment: "ka-200" })).rows)).toEqual(["MC-CHO-0001"])
    expect(folios((await listAs(IDS.jefe, { equipment: "GHJK" })).rows)).toEqual(["MP-ARA-0001"])
    expect(folios((await listAs(IDS.jefe, { from: daysAgo(4), to: daysAgo(1) })).rows)).toEqual(["MC-BIO-0001", "MP-ARA-0001", "MP-BIO-0001"])
    expect(folios((await listAs(IDS.jefe, { situation: "en_taller" })).rows)).toEqual(["MC-CHO-0001"])
    expect(folios((await listAs(IDS.jefe, { situation: "no_realizados" })).rows)).toEqual(["MP-BIO-0001"])
    expect(folios((await listAs(IDS.jefe, { situation: "paso_taller" })).rows)).toEqual(["MC-CHO-0001"])
  })

  it("el buscador encuentra el folio, el código y la patente, escritos con o sin guiones, espacios y mayúsculas", async () => {
    // El folio es lo que va impreso en el registro: antes sólo se buscaba por código y patente.
    for (const typed of ["MC-CHO-0001", "mc-cho-0001", "mcCHO0001", "mc cho 0001", "cho-0001"]) {
      expect(folios((await listAs(IDS.jefe, { equipment: typed })).rows), typed).toEqual(["MC-CHO-0001"])
    }
    // Un pedazo del folio sirve: los dos de Biodiversa que terminan en 0001.
    expect(folios((await listAs(IDS.jefe, { equipment: "bio-0001" })).rows)).toEqual(["MC-BIO-0001", "MP-BIO-0001"])
    // El código sin guion («ka91» por «KA-91») y la patente con espacio en vez de guion.
    expect(folios((await listAs(IDS.jefe, { equipment: "ka200" })).rows)).toEqual(["MC-CHO-0001"])
    expect(folios((await listAs(IDS.jefe, { equipment: "KA 300" })).rows)).toEqual(["MP-ARA-0001"])
    expect(folios((await listAs(IDS.jefe, { equipment: "ghjk34" })).rows)).toEqual(["MP-ARA-0001"])
    expect(folios((await listAs(IDS.jefe, { equipment: "bcdf 12" })).rows)).toEqual(["MC-CHO-0001"])
    // Lo que no existe sigue sin aparecer.
    expect((await listAs(IDS.jefe, { equipment: "MP-STF-0147" })).total).toBe(0)
    expect((await listAs(IDS.jefe, { equipment: "ka999" })).total).toBe(0)
  })

  it("buscar por folio sólo achica el alcance: un supervisor no abre el folio de otra faena", async () => {
    expect((await listAs(IDS.supBio, { equipment: "MC-CHO-0001" })).total).toBe(0)
    expect(folios((await listAs(IDS.supBio, { equipment: "mpbio0002" })).rows)).toEqual(["MP-BIO-0002"])
    // Y se combina con los demás filtros en vez de reemplazarlos.
    expect((await listAs(IDS.jefe, { equipment: "bio-0001", kind: "P" })).total).toBe(1)
  })

  it("un texto con comodines se busca literal", async () => {
    expect((await listAs(IDS.jefe, { equipment: "%" })).total).toBe(0)
    expect((await listAs(IDS.jefe, { equipment: "_" })).total).toBe(0)
    // Una búsqueda de sólo signos no se vuelve «cualquier cosa»: no tiene versión compactada y queda la literal.
    expect((await listAs(IDS.jefe, { equipment: "-%-" })).total).toBe(0)
  })

  it("ordena por columna y pagina en el servidor sin repetir ni perder filas", async () => {
    const viewer = await viewerOf(IDS.jefe)
    const first = await listRecords(viewer, { filters: {}, sort: "folio", dir: "asc", page: 1 }, 2)
    const second = await listRecords(viewer, { filters: {}, sort: "folio", dir: "asc", page: 2 }, 2)
    const third = await listRecords(viewer, { filters: {}, sort: "folio", dir: "asc", page: 3 }, 2)
    expect([...first.rows, ...second.rows, ...third.rows].map((row) => row.folio)).toEqual(["MC-BIO-0001", "MC-CHO-0001", "MP-ARA-0001", "MP-BIO-0001", "MP-BIO-0002"])
    expect(first.total).toBe(5)
    // Una página fuera de rango se lleva a la última.
    expect((await listRecords(viewer, { filters: {}, sort: "folio", dir: "asc", page: 99 }, 2)).page).toBe(3)
  })

  it("«Por revisar» por alerta: primero lo que tiene alguna (la misma de la columna) y, dentro de cada grupo, lo más reciente", async () => {
    const viewer = await viewerOf(IDS.jefe)
    const list = await listRecords(viewer, { filters: {}, sort: "alerta", dir: "desc", page: 1 }, 100)
    const inOrder = (rows: Array<{ folio: string | null }>) => rows.map((row) => row.folio)
    expect(inOrder(list.rows)).toEqual(["MC-BIO-0001", "MP-ARA-0001", "MP-BIO-0002", "MP-BIO-0001", "MC-CHO-0001"])
    expect(list.rows.map((row) => Object.values(row.alerts).some(Boolean))).toEqual([true, true, true, false, false])
    // Paginado en el servidor sin repetir ni perder filas, y «siguiente» del detalle en el mismo orden.
    const pages = await Promise.all([1, 2, 3].map((page) => listRecords(viewer, { filters: {}, sort: "alerta", dir: "desc", page }, 2)))
    expect(pages.flatMap((page) => inOrder(page.rows))).toEqual(inOrder(list.rows))
    const neighbors = await loadRecordNeighbors(viewer, { filters: {}, sort: "alerta", dir: "desc", page: 1 }, R.manual)
    expect(neighbors).toMatchObject({ position: 3, previous: { id: R.duplicate }, next: { id: R.prev } })
  })

  it("cuenta cuántos de «Por revisar» son de quien mira (los firmó o los ejecutó)", async () => {
    // El de Arauco lo firmó el jefe; los de Biodiversa, el mecánico (uno lo firmó otro en su nombre).
    expect(await loadOwnPendingCount(await viewerOf(IDS.jefe), {})).toBe(1)
    expect(await loadOwnPendingCount(await viewerOf(IDS.mecBio), {})).toBe(2)
    expect(await loadOwnPendingCount(await viewerOf(IDS.supBio), {})).toBe(0)
    const rows = (await listAs(IDS.mecBio)).rows
    expect(rows.find((row) => row.id === R.prev)?.ownedAs).toBe("registro")
    expect(rows.find((row) => row.id === R.manual)?.ownedAs).toBe("ejecucion")
  })

  it("la fila trae el estado de taller de la correctiva abierta", async () => {
    const row = (await listAs(IDS.jefe)).rows.find((item) => item.id === R.workshop)
    expect(row?.workshop).toMatchObject({ stale: true })
    expect(row?.workshop?.daysStopped).toBeGreaterThanOrEqual(5)
  })
})

describe("bandeja de revisión", () => {
  async function setReview(id: string, review: "pendiente" | "observado" | "revisado", status: "vigente" | "anulado" = "vigente") {
    await testDb.update(schema.mantRecords).set({ review, status }).where(eq(schema.mantRecords.id, id))
  }

  it("cuenta lo vigente por pestaña y respeta los demás filtros", async () => {
    const viewer = await viewerOf(IDS.jefe)
    expect(await loadRecordReviewCounts(viewer, {})).toEqual({ pendiente: 5, observado: 0, revisado: 0 })
    expect((await loadRecordReviewCounts(viewer, { kind: "C" })).pendiente).toBe(2)
    expect((await loadRecordReviewCounts(await viewerOf(IDS.supBio), {})).pendiente).toBe(3)

    await setReview(R.outside, "revisado")
    await setReview(R.manual, "observado")
    try {
      expect(await loadRecordReviewCounts(viewer, {})).toEqual({ pendiente: 3, observado: 1, revisado: 1 })
      // El filtro de revisión no achica su propio conteo: cada pestaña dice cuántos hay en ELLA.
      expect(await loadRecordReviewCounts(viewer, { review: "revisado" })).toEqual({ pendiente: 3, observado: 1, revisado: 1 })
      expect(folios((await listAs(IDS.jefe, { review: "observado" })).rows)).toEqual(["MP-BIO-0002"])
      expect(folios((await listAs(IDS.jefe, { review: "revisado" })).rows)).toEqual(["MC-BIO-0001"])
      // Lo que cuenta la pestaña es lo que trae la lista.
      expect((await listAs(IDS.jefe, { review: "pendiente" })).total).toBe(3)
    } finally {
      await setReview(R.outside, "pendiente")
      await setReview(R.manual, "pendiente")
    }
  })

  it("REGN-4: la fila dice si la ÚLTIMA observación ya tiene respuesta, sin cargar todas las observaciones", async () => {
    const answeredFor = async (id: string) => (await listAs(IDS.jefe)).rows.find((item) => item.id === id)?.lastObservationAnswered
    const at = (daysBack: number) => new Date(Date.now() - daysBack * 86_400_000).toISOString()
    const observe = (id: string, daysBack: number) =>
      testDb.insert(schema.mantRecordObservations).values({ id, recordId: R.manual, text: "Falta la foto del sticker", userId: IDS.supBio, createdAt: at(daysBack) })
    const answer = (id: string) =>
      testDb.update(schema.mantRecordObservations)
        .set({ response: "Ya la subí", respondedBy: IDS.mecBio, respondedAt: new Date().toISOString() })
        .where(eq(schema.mantRecordObservations.id, id))

    await setReview(R.manual, "observado")
    try {
      // Observado sin ninguna observación guardada (dato antiguo): no hay respuesta que mostrar.
      expect(await answeredFor(R.manual)).toBe(false)
      // Observado y el mecánico todavía no contesta: espera al mecánico.
      await observe("obs-regn4-1", 3)
      expect(await answeredFor(R.manual)).toBe(false)
      // Responde: ya espera a jefatura. Es el mismo criterio del detalle (`response` no nulo).
      await answer("obs-regn4-1")
      expect(await answeredFor(R.manual)).toBe(true)
      const detail = await loadRecordDetail(await viewerOf(IDS.jefe), R.manual)
      expect(detail?.observations.every((observation) => observation.response !== null)).toBe(true)
      // Jefatura observa de nuevo: manda la ÚLTIMA, que está sin responder, aunque la anterior sí lo estuviera.
      await observe("obs-regn4-2", 1)
      expect(await answeredFor(R.manual)).toBe(false)
      // Si sólo se responde la más reciente y la anterior queda abierta, igual cuenta la última.
      await testDb.update(schema.mantRecordObservations)
        .set({ response: null, respondedBy: null, respondedAt: null })
        .where(eq(schema.mantRecordObservations.id, "obs-regn4-1"))
      await answer("obs-regn4-2")
      expect(await answeredFor(R.manual)).toBe(true)
      // Los registros sin observaciones no la traen en verdadero.
      expect(await answeredFor(R.prev)).toBe(false)
      // La pestaña «Observados» trae la misma fila con el mismo dato.
      const observed = (await listAs(IDS.jefe, { review: "observado" })).rows
      expect(observed.map((item) => [item.folio, item.lastObservationAnswered])).toEqual([["MP-BIO-0002", true]])
    } finally {
      await testDb.delete(schema.mantRecordObservations).where(inArray(schema.mantRecordObservations.id, ["obs-regn4-1", "obs-regn4-2"]))
      await setReview(R.manual, "pendiente")
    }
  })

  it("un registro anulado no es trabajo por revisar: ni se cuenta ni aparece en las pestañas", async () => {
    await setReview(R.duplicate, "pendiente", "anulado")
    try {
      expect((await loadRecordReviewCounts(await viewerOf(IDS.jefe), {})).pendiente).toBe(4)
      expect(folios((await listAs(IDS.jefe, { review: "pendiente" })).rows)).not.toContain("MP-ARA-0001")
      // «Todos» (sin la pestaña) lo sigue mostrando, marcado.
      expect(folios((await listAs(IDS.jefe)).rows)).toContain("MP-ARA-0001")
    } finally {
      await setReview(R.duplicate, "pendiente", "vigente")
    }
  })

  it("anterior y siguiente son los de la lista: mismo orden, mismo alcance, mismo filtro", async () => {
    const jefe = await viewerOf(IDS.jefe)
    for (const query of [
      { filters: {}, sort: "fecha", dir: "desc" },
      { filters: {}, sort: "folio", dir: "asc" },
      { filters: {}, sort: "lectura", dir: "desc" },
      { filters: { kind: "P" as const }, sort: "faena", dir: "asc" },
    ] as const) {
      const listed = (await listRecords(jefe, { ...query, page: 1 }, 100)).rows
      for (const [index, item] of listed.entries()) {
        const neighbors = await loadRecordNeighbors(jefe, { ...query, page: 1 }, item.id)
        expect(neighbors?.position, `${query.sort} ${query.dir} · ${item.folio}`).toBe(index + 1)
        expect(neighbors?.total).toBe(listed.length)
        expect(neighbors?.previous?.id ?? null).toBe(listed[index - 1]?.id ?? null)
        expect(neighbors?.next?.id ?? null).toBe(listed[index + 1]?.id ?? null)
        expect(neighbors?.next?.folio ?? null).toBe(listed[index + 1]?.folio ?? null)
      }
    }
  })

  it("no cruza el alcance ni el filtro: fuera de la lista no hay vecinos", async () => {
    const sup = await viewerOf(IDS.supBio)
    const query = { filters: {}, sort: "fecha", dir: "desc", page: 1 } as const
    // Supervisor de Biodiversa: R4, R1 y R2 (por fecha). El registro de Cholguán no está en SU lista.
    expect(await loadRecordNeighbors(sup, query, R.workshop)).toBeNull()
    expect(await loadRecordNeighbors(sup, query, "no-existe")).toBeNull()
    const middle = await loadRecordNeighbors(sup, query, R.prev)
    expect(middle).toMatchObject({ position: 2, total: 3, previous: { id: R.outside }, next: { id: R.manual } })
    // Con otro filtro, el registro que ya no coincide tampoco está.
    expect(await loadRecordNeighbors(await viewerOf(IDS.jefe), { ...query, filters: { kind: "C" } }, R.prev)).toBeNull()
  })

  it("la «cola» de revisión: el siguiente se conoce antes de marcar y no se pierde al salir del filtro", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const query = { filters: { review: "pendiente" as const }, sort: "fecha", dir: "desc", page: 1 } as const
    const before = await loadRecordNeighbors(jefe, query, R.prev)
    await setReview(R.prev, "revisado")
    try {
      // Revisado, R1 sale de «Por revisar»: ya no está en su propia cola, pero el siguiente calculado antes sigue en ella.
      expect(await loadRecordNeighbors(jefe, query, R.prev)).toBeNull()
      expect((await listAs(IDS.jefe, { review: "pendiente" })).rows.some((item) => item.id === before?.next?.id)).toBe(true)
    } finally {
      await setReview(R.prev, "pendiente")
    }
  })
})

describe("indicadores de la lista", () => {
  it("cuentan lo vigente, con el rango de fechas, y respetan el alcance", async () => {
    const all = await loadRecordIndicators(await viewerOf(IDS.jefe), {})
    expect(all).toMatchObject({ total: 5, preventive: 3, corrective: 2, workshopEquipment: 1, workshopStale: 1, notDoneItems: 1, notDoneRecords: 1, registrars: 4 })
    expect(all.range).toEqual({ from: daysAgo(10), to: daysAgo(1) })
    const sup = await loadRecordIndicators(await viewerOf(IDS.supBio), {})
    expect(sup).toMatchObject({ total: 3, workshopEquipment: 0 })
  })

  it("filtrar por fechas mueve el rango que se muestra", async () => {
    const recent = await loadRecordIndicators(await viewerOf(IDS.jefe), { from: daysAgo(3) })
    expect(recent.range).toEqual({ from: daysAgo(3), to: daysAgo(1) })
  })
})

describe("detalle de un registro", () => {
  it("es nulo fuera del alcance (el mismo 404 de «no existe»)", async () => {
    expect(await loadRecordDetail(await viewerOf(IDS.supBio), R.workshop)).toBeNull()
    expect(await loadRecordDetail(await viewerOf(IDS.mecBio), R.outside)).toBeNull()
    expect(await loadRecordDetail(await viewerOf(IDS.jefe), "no-existe")).toBeNull()
  })

  it("trae el snapshot, la lectura anterior, los ítems por sistema y el duplicado con su enlace", async () => {
    const detail = await loadRecordDetail(await viewerOf(IDS.jefe), R.prev)
    expect(detail?.equipment.code).toBe("KA-135")
    // La lectura anterior es la del registro vigente previo (R2, hace 10 días)…
    expect(detail?.previousReading).toMatchObject({ value: 10_200 })
    // …y para el más antiguo, la lectura inicial de la ficha (10.000 km hace 200 días).
    expect((await loadRecordDetail(await viewerOf(IDS.jefe), R.manual))?.previousReading).toMatchObject({ value: 10_000, source: "Lectura inicial" })
    expect(detail?.groups.map((group) => group.name)).toEqual(["Motor", "Frenos"])
    expect(detail?.groups[1]?.items[0]).toMatchObject({ value: "NR", reason: "Falta repuesto", manufacturerWarning: true })
    expect(detail?.photos.map((photo) => photo.kind)).toEqual(["filtros", "sticker"])
    const duplicate = await loadRecordDetail(await viewerOf(IDS.jefe), R.duplicate)
    expect(duplicate?.duplicateOf).toEqual({ id: R.prev, folio: "MP-BIO-0001" })
  })

  it("la lectura anterior de un registro antiguo no se pierde aunque el equipo tenga más de 40 registros posteriores", async () => {
    const base = { kind: "P" as const, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, worksiteName: "Biodiversa", unit: "km" as const, registeredBy: IDS.mecBio, executorUserId: IDS.mecBio, executorName: "Javier Roa", snapshotCode: "KA-135", snapshotPlate: "RBYD-98" }
    // La lectura inicial de la ficha es de hace 200 días; el anterior real del objetivo es de hace 170.
    await insertRecord({ ...base, id: "bulk-prev", folio: "MP-BIO-0900", reading: 10_050, workDate: daysAgo(170) })
    await insertRecord({ ...base, id: "bulk-target", folio: "MP-BIO-0901", reading: 10_080, workDate: daysAgo(160) })
    for (let index = 0; index < 45; index += 1) {
      await insertRecord({ ...base, id: `bulk-${index}`, folio: `MP-BIO-1${String(index).padStart(3, "0")}`, reading: 10_100 + index, workDate: daysAgo(150 - index) })
    }
    try {
      const detail = await loadRecordDetail(await viewerOf(IDS.jefe), "bulk-target")
      expect(detail?.previousReading).toMatchObject({ value: 10_050, source: "Registro" })
      // El primero de todos sigue cayendo a la lectura inicial.
      expect((await loadRecordDetail(await viewerOf(IDS.jefe), "bulk-prev"))?.previousReading).toMatchObject({ value: 10_000, source: "Lectura inicial" })
      // Y uno intermedio toma el inmediatamente anterior, no el más reciente del equipo.
      expect((await loadRecordDetail(await viewerOf(IDS.jefe), "bulk-20"))?.previousReading).toMatchObject({ value: 10_119 })
    } finally {
      await testDb.delete(schema.mantRecords).where(inArray(schema.mantRecords.id, ["bulk-prev", "bulk-target", ...Array.from({ length: 45 }, (_, index) => `bulk-${index}`)]))
    }
  })

  it("advierte cuando el sello y la recepción difieren más de 72 h, también con un «sin señal» declarado", async () => {
    const gap = (await loadRecordDetail(await viewerOf(IDS.jefe), R.prev))?.stampGap
    expect(gap?.hours).toBeGreaterThan(72)
    // El aviso nombra QUÉ difiere: aquí, el sello de la foto del sticker (la de hace 100 días).
    expect(gap).toMatchObject({ subject: "foto", photoId: "ph-2" })
    // REG-1: un «sin señal desde» declarado por el teléfono NO suprime la alerta; se muestra junto a ella como dato.
    const silentSince = new Date(Date.now() - 101 * 86_400_000).toISOString()
    await testDb.update(schema.mantRecords).set({ offlineSince: silentSince }).where(eq(schema.mantRecords.id, R.prev))
    const declared = await loadRecordDetail(await viewerOf(IDS.jefe), R.prev)
    expect(declared?.stampGap).toMatchObject({ subject: "foto", photoId: "ph-2" })
    expect(Date.parse(String(declared?.offlineSince))).toBe(Date.parse(silentSince))
    await testDb.update(schema.mantRecords).set({ offlineSince: null }).where(eq(schema.mantRecords.id, R.prev))
  })

  it("REG-1: una firma de 5 días antes de la recepción da brecha de firma aunque venga con «sin señal desde»", async () => {
    const base = { kind: "P" as const, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, worksiteName: "Biodiversa", unit: "km" as const, registeredBy: IDS.mecBio, executorUserId: IDS.mecBio, executorName: "Javier Roa", snapshotCode: "KA-135", snapshotPlate: "RBYD-98" }
    const receivedAt = new Date().toISOString()
    const signedAt = new Date(Date.now() - 5 * 86_400_000).toISOString()
    const offlineSince = new Date(Date.now() - 6 * 86_400_000).toISOString()
    await insertRecord({ ...base, id: "reg1-firma", folio: "MP-BIO-0950", reading: 10_420, workDate: daysAgo(60), signedAt, receivedAt })
    await testDb.update(schema.mantRecords).set({ offlineSince }).where(eq(schema.mantRecords.id, "reg1-firma"))
    try {
      const detail = await loadRecordDetail(await viewerOf(IDS.jefe), "reg1-firma")
      expect(Date.parse(String(detail?.offlineSince))).toBe(Date.parse(offlineSince))
      // La brecha se mide contra la recepción (≈ 120 h), no se suprime por el «sin señal» declarado.
      expect(detail?.stampGap).toMatchObject({ subject: "firma", photoId: null })
      expect(Date.parse(String(detail?.stampGap?.at))).toBe(Date.parse(signedAt))
      expect(detail?.stampGap?.hours).toBeGreaterThanOrEqual(119)
      expect(detail?.stampGap?.hours).toBeLessThanOrEqual(121)
    } finally {
      await testDb.delete(schema.mantRecords).where(eq(schema.mantRecords.id, "reg1-firma"))
    }
  })

  it("EQ-8: la lectura anterior es de la misma unidad y, dentro del día, sólo cuenta lo firmado antes", async () => {
    const base = { kind: "P" as const, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, worksiteName: "Biodiversa", registeredBy: IDS.mecBio, executorUserId: IDS.mecBio, executorName: "Javier Roa", snapshotCode: "KA-135", snapshotPlate: "RBYD-98" }
    // Hace 400 días, antes de la lectura inicial de la ficha (hace 200): sólo estos tres registros cuentan.
    const day = daysAgo(400)
    const at = (hour: number) => `${day}T${String(hour).padStart(2, "0")}:00:00.000Z`
    const ids = ["eq8-first", "eq8-second", "eq8-hours", "eq8-late-hours"]
    await insertRecord({ ...base, id: "eq8-first", folio: "MP-BIO-0951", unit: "km", reading: 10_300, workDate: day, signedAt: at(8) })
    await insertRecord({ ...base, id: "eq8-second", folio: "MP-BIO-0952", unit: "km", reading: 10_400, workDate: day, signedAt: at(16) })
    // Un registro en horas el mismo día: no es anterior de ninguno de los de km, y ningún km es anterior suyo.
    await insertRecord({ ...base, id: "eq8-hours", folio: "MP-BIO-0953", unit: "h", reading: 350, workDate: day, signedAt: at(12) })
    // Un registro en horas de hace 100 días, posterior a la lectura inicial (km, hace 200): la anterior es el de horas, no la inicial.
    await insertRecord({ ...base, id: "eq8-late-hours", folio: "MP-BIO-0954", unit: "h", reading: 360, workDate: daysAgo(100), signedAt: `${daysAgo(100)}T12:00:00.000Z` })
    try {
      const previous = async (id: string) => (await loadRecordDetail(await viewerOf(IDS.jefe), id))?.previousReading ?? null
      // Dentro del mismo día, el de las 16:00 tiene como anterior al de las 08:00, no al revés.
      expect(await previous("eq8-second")).toMatchObject({ value: 10_300 })
      expect(await previous("eq8-first")).toBeNull()
      // El de horas no toma una lectura en km, ni del mismo día ni la inicial (km).
      expect(await previous("eq8-hours")).toBeNull()
      expect(await previous("eq8-late-hours")).toMatchObject({ value: 350 })
    } finally {
      await testDb.delete(schema.mantRecords).where(inArray(schema.mantRecords.id, ids))
    }
  })

  it("una correctiva trae trabajo, repuestos, conductores y taller", async () => {
    const detail = await loadRecordDetail(await viewerOf(IDS.jefe), R.workshop)
    expect(detail?.corrective).toMatchObject({ workTypes: ["Mecánico"], hours: 4.5, inWorkshop: true })
    expect(detail?.corrective?.workshopReason).toBe("Espera la bomba de agua")
    expect(detail?.corrective?.jobs).toEqual([
      { id: "job-1", workTypeName: "Mecánico", hours: 4.5, noParts: false, parts: [{ quantity: 1, description: "Bomba de agua" }] },
    ])
    expect(detail?.corrective?.drivers).toEqual(["AEDO POLANCO JOSE A."])
    expect(detail?.corrective?.workshop?.stale).toBe(true)
    expect(detail?.corrective?.updates[0]).toMatchObject({ kind: "sigue", note: "Esperando el repuesto" })
  })
})

describe("libro de Excel de registros", () => {
  async function workbookOf(userId: string, filters: Filters = {}, recordId?: string) {
    const outcome = await exportRecords({ session: await sessionOf(userId), filters, recordId })
    if (!outcome.ok) return { outcome, workbook: null }
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(outcome.data.base64, "base64") as never)
    return { outcome, workbook }
  }

  it("trae las siete hojas más los metadatos, con fechas de tipo fecha y números de tipo número", async () => {
    const { outcome, workbook } = await workbookOf(IDS.jefe)
    expect(outcome.ok).toBe(true)
    // «Cambios de aceite» (2026-12-11) va entre Repuestos y Conductores: litros por componente, para justificar el aceite
    // comprado con el consumo del período. El Excel de E2E (`mantencion-2-jefatura`) lista las mismas ocho hojas.
    expect(workbook!.worksheets.map((sheet) => sheet.name)).toEqual([
      "Registros", "Ítems de preventivas", "Trabajos", "Repuestos", "Cambios de aceite", "Conductores", "Actualizaciones de taller", "Metadatos",
    ])
    const sheet = workbook!.getWorksheet("Registros")!
    const headers = (sheet.getRow(1).values as unknown[]).slice(1)
    expect(headers).toEqual(expect.arrayContaining(["Folio", "Fecha del trabajo", "Firmado el", "Recibido en la plataforma", "Lectura", "Registrado por", "Hecho por"]))
    expect(sheet.rowCount).toBe(6)

    const column = (name: string) => headers.indexOf(name) + 1
    const first = sheet.getRow(2)
    // Fechas: valor `Date` y tipo de celda «fecha», no texto.
    for (const name of ["Fecha del trabajo", "Firmado el", "Recibido en la plataforma"]) {
      const cell = first.getCell(column(name))
      expect(cell.value).toBeInstanceOf(Date)
      expect(cell.type).toBe(ExcelJS.ValueType.Date)
    }
    expect(first.getCell(column("Fecha del trabajo")).numFmt).toBe("dd-mm-yyyy")
    expect(first.getCell(column("Firmado el")).numFmt).toBe("dd-mm-yyyy hh:mm")
    // Números: la lectura y las horas son número.
    expect(typeof first.getCell(column("Lectura")).value).toBe("number")
    expect(first.getCell(column("Lectura")).type).toBe(ExcelJS.ValueType.Number)
    // Fila 1 fija y autofiltro.
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 })
    expect(sheet.autoFilter).toBeTruthy()
    expect(sheet.getRow(1).font?.bold).toBe(true)
  })

  it("las hojas de detalle traen su contenido, y la autoría dice «Registrado por X en nombre de Y»", async () => {
    const { workbook } = await workbookOf(IDS.jefe)
    expect(workbook!.getWorksheet("Ítems de preventivas")!.rowCount).toBe(1 + 3)
    expect(workbook!.getWorksheet("Repuestos")!.rowCount).toBe(2)
    // Hoja «Trabajos»: tipo y horas por registro; «Repuestos» dice a qué trabajo pertenece cada uno.
    const trabajos = workbook!.getWorksheet("Trabajos")!
    expect(trabajos.rowCount).toBe(1 + 2)
    expect((trabajos.getRow(1).values as unknown[]).slice(6)).toEqual(["Tipo de trabajo", "Horas", "Sin repuestos"])
    const repuestos = workbook!.getWorksheet("Repuestos")!
    expect((repuestos.getRow(1).values as unknown[]).slice(6)).toEqual(["Trabajo", "Cantidad", "Repuesto"])
    expect(repuestos.getRow(2).getCell(6).value).toBe("Mecánico")
    const registros = workbook!.getWorksheet("Registros")!
    const motivoCol = (registros.getRow(1).values as unknown[]).indexOf("Motivo de seguir en taller")
    expect(motivoCol).toBeGreaterThan(0)
    expect(workbook!.getWorksheet("Conductores")!.rowCount).toBe(3)
    const updates = workbook!.getWorksheet("Actualizaciones de taller")!
    expect(updates.rowCount).toBe(2)
    expect(updates.getRow(2).getCell(7).value).toBe("Esperando el repuesto")
    expect(updates.getRow(2).getCell(9).value).toBeInstanceOf(Date)

    const sheet = workbook!.getWorksheet("Registros")!
    const headers = (sheet.getRow(1).values as unknown[]).slice(1)
    const authorship = headers.indexOf("Detalle de autoría") + 1
    const texts: string[] = []
    sheet.eachRow((row, index) => { if (index > 1) texts.push(String(row.getCell(authorship).value)) })
    expect(texts).toContain("Registrado por Deivis González en nombre de Javier Roa")
  })

  it("respeta el alcance: el supervisor sólo exporta su faena", async () => {
    const { workbook } = await workbookOf(IDS.supBio)
    expect(workbook!.getWorksheet("Registros")!.rowCount).toBe(4)
    const { workbook: onlyOwn } = await workbookOf(IDS.mecBio2)
    expect(onlyOwn!.getWorksheet("Registros")!.rowCount).toBe(2)
  })

  it("exporta un solo registro, y no uno que está fuera del alcance", async () => {
    const own = await workbookOf(IDS.jefe, {}, R.workshop)
    expect(own.workbook!.getWorksheet("Registros")!.rowCount).toBe(2)
    expect(own.outcome.ok && own.outcome.data.filename).toContain("MC-CHO-0001")
    const foreign = await workbookOf(IDS.supBio, {}, R.workshop)
    expect(foreign.outcome.ok).toBe(false)
  })

  it("sin registros no genera un libro vacío", async () => {
    const { outcome } = await workbookOf(IDS.jefe, { equipment: "no-existe" })
    expect(outcome).toMatchObject({ ok: false })
  })

  it("deja una fila en la bitácora por exportación, con los filtros", async () => {
    await workbookOf(IDS.jefe, { kind: "P" })
    const logs = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_records_export"))
    expect(logs.length).toBeGreaterThanOrEqual(1)
    const last = logs.find((log) => log.newState?.includes('"kind":"P"'))
    expect(last).toMatchObject({ action: "export", userId: IDS.jefe })
  })
})

describe("PDF archivado", () => {
  it("la revisión del documento cambia al anularse", () => {
    expect(pdfRevision("vigente")).toBe(1)
    expect(pdfRevision("anulado")).toBe(2)
    expect(pdfStorageName("abc", pdfRevision("anulado"))).toBe("abc-2.pdf")
  })

  it("un registro fuera del alcance responde «no encontrado» sin tocar el navegador", async () => {
    const result = await getRecordPdf({ viewer: await viewerOf(IDS.supBio), recordId: R.workshop, origin: "http://127.0.0.1:1", credential: null })
    expect(result).toMatchObject({ ok: false, status: 404 })
  })

  it("entrega el archivo ya archivado sin volver a imprimir", async () => {
    const name = pdfStorageName(R.prev, 1)
    mkdirSync(join(storageDir, "mantencion"), { recursive: true })
    writeFileSync(join(storageDir, "mantencion", name), Buffer.from("%PDF-1.4 archivado"))
    await testDb.update(schema.mantRecords).set({ pdfStorageKey: createMantencionFilePath(name) }).where(eq(schema.mantRecords.id, R.prev))
    const result = await getRecordPdf({ viewer: await viewerOf(IDS.jefe), recordId: R.prev, origin: "http://127.0.0.1:1", credential: null })
    expect(result.ok && result.generated).toBe(false)
    expect(result.ok && result.buffer.toString()).toContain("archivado")
    expect(result.ok && result.filename).toBe("mantencion-MP-BIO-0001.pdf")
  })
})

describe("PDF archivado: lo que cambia después de firmar invalida el archivo", () => {
  const storedKey = async (id: string) => (await testDb.select({ key: schema.mantRecords.pdfStorageKey }).from(schema.mantRecords).where(eq(schema.mantRecords.id, id)))[0]?.key
  const pdfOf = async (id: string) => getRecordPdf({ viewer: await viewerOf(IDS.jefe), recordId: id, origin: "http://127.0.0.1:1", credential: null })

  it("observar y responder cambian la huella; sin nada la huella es vacía y el nombre no cambia", async () => {
    expect(await pdfMutableFingerprint(R.prev, "vigente", "2026-11-01")).toBe("")
    await testDb.insert(schema.mantRecordObservations).values({ id: "obs-pdf", recordId: R.prev, text: "Falta la foto del sticker", userId: IDS.supBio })
    const observed = await pdfMutableFingerprint(R.prev, "vigente", "2026-11-01")
    expect(observed).toMatch(/^[0-9a-f]{10}$/)
    await testDb.update(schema.mantRecordObservations)
      .set({ response: "Ya la subí", respondedBy: IDS.mecBio, respondedAt: new Date().toISOString() })
      .where(eq(schema.mantRecordObservations.id, "obs-pdf"))
    const answered = await pdfMutableFingerprint(R.prev, "vigente", "2026-11-01")
    expect(answered).not.toBe(observed)
    // Una preventiva no depende del día.
    expect(await pdfMutableFingerprint(R.prev, "vigente", "2026-11-02")).toBe(answered)
    await testDb.delete(schema.mantRecordObservations).where(eq(schema.mantRecordObservations.id, "obs-pdf"))
  })

  it("mientras el equipo sigue en taller la huella cambia cada día; anulado o fuera de taller, no", async () => {
    const today = await pdfMutableFingerprint(R.workshop, "vigente", "2026-11-01")
    expect(today).not.toBe(await pdfMutableFingerprint(R.workshop, "vigente", "2026-11-02"))
    // Un anulado no acumula días (queda sólo la novedad de taller, que no cambia con el calendario).
    expect(await pdfMutableFingerprint(R.workshop, "anulado", "2026-11-01")).toBe(await pdfMutableFingerprint(R.workshop, "anulado", "2026-11-02"))
  })

  it("una observación nueva regenera el PDF archivado y la respuesta lo vuelve a regenerar", async () => {
    const plain = pdfStorageName(R.prev, 1)
    mkdirSync(join(storageDir, "mantencion"), { recursive: true })
    writeFileSync(join(storageDir, "mantencion", plain), Buffer.from("%PDF-1.4 archivado"))
    await testDb.update(schema.mantRecords).set({ pdfStorageKey: createMantencionFilePath(plain) }).where(eq(schema.mantRecords.id, R.prev))
    const archived = await pdfOf(R.prev)
    expect(archived.ok && archived.generated).toBe(false)

    await testDb.insert(schema.mantRecordObservations).values({ id: "obs-pdf-2", recordId: R.prev, text: "Revisar el nivel de aceite", userId: IDS.supBio })
    const afterObserve = await pdfOf(R.prev)
    expect(afterObserve.ok && afterObserve.generated).toBe(true)
    expect(afterObserve.ok && afterObserve.buffer.toString()).toContain("regenerado")
    const observedKey = await storedKey(R.prev)
    expect(observedKey).not.toBe(createMantencionFilePath(plain))
    // El archivo anterior ya no lo nombra la fila: se borra.
    expect(existsSync(join(storageDir, "mantencion", plain))).toBe(false)
    // Sin más cambios se reutiliza.
    const again = await pdfOf(R.prev)
    expect(again.ok && again.generated).toBe(false)

    await testDb.update(schema.mantRecordObservations)
      .set({ response: "Revisado, está en el nivel", respondedBy: IDS.mecBio, respondedAt: new Date().toISOString() })
      .where(eq(schema.mantRecordObservations.id, "obs-pdf-2"))
    const afterResponse = await pdfOf(R.prev)
    expect(afterResponse.ok && afterResponse.generated).toBe(true)
    expect(await storedKey(R.prev)).not.toBe(observedKey)

    await testDb.delete(schema.mantRecordObservations).where(eq(schema.mantRecordObservations.id, "obs-pdf-2"))
    await testDb.update(schema.mantRecords).set({ pdfStorageKey: null }).where(eq(schema.mantRecords.id, R.prev))
  })

  it("REG-6: si el registro se anula mientras se imprime, se entrega el PDF de la anulación y la fila no archiva el vigente", async () => {
    const render = await import("@/lib/pdf/render-print-page")
    const raceId = "rec-race"
    await insertRecord({
      id: raceId, folio: "MP-BIO-0960", kind: "P", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, worksiteName: "Biodiversa", unit: "km",
      registeredBy: IDS.mecBio, executorUserId: IDS.mecBio, executorName: "Javier Roa", reading: 10_500, workDate: daysAgo(420),
      snapshotCode: "KA-135", snapshotPlate: "RBYD-98",
    })
    // La anulación se confirma mientras el PDF vigente se imprime: el primer render ya no es el de la fila.
    vi.mocked(render.renderPrintPageToPdf).mockImplementationOnce(async () => {
      expect((await voidRecord({ recordId: raceId, reason: "Registro duplicado por error de carga", viewer: await viewerOf(IDS.jefe) })).ok).toBe(true)
      return Buffer.from("%PDF-1.4 vigente")
    })
    try {
      const result = await pdfOf(raceId)
      expect(result).toMatchObject({ ok: true, filename: "mantencion-MP-BIO-0960-ANULADO.pdf" })
      expect(result.ok && result.buffer.toString()).toContain("regenerado")
      const [row] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, raceId))
      expect(row?.status).toBe("anulado")
      expect(row?.pdfStorageKey).toBe(createMantencionFilePath(pdfStorageName(raceId, 2)))
    } finally {
      await testDb.delete(schema.mantRecordVoids).where(eq(schema.mantRecordVoids.recordId, raceId))
      await testDb.delete(schema.mantRecords).where(eq(schema.mantRecords.id, raceId))
    }
  })
})

describe("anulación y lecturas del Panel", () => {
  /** Registros de la serie semanal del Panel (la consulta que comparten el Panel y los Indicadores). */
  const seriesTotal = async (viewer: Awaited<ReturnType<typeof viewerOf>>) =>
    (await loadRecordSeries(viewer, { from: "2000-01-01", granularity: "week" })).reduce((sum, row) => sum + row.n, 0)

  it("las lecturas del Panel cuentan lo vigente y respetan el alcance de faenas", async () => {
    const jefe = await viewerOf(IDS.jefe)
    expect(await seriesTotal(jefe)).toBe(5)
    expect(await countPendingReview(jefe, undefined)).toBe(5)
    expect(await countPendingReview(jefe, IDS.wsCho)).toBe(1)
    // El supervisor de Biodiversa ve su faena y lo propio, nunca Cholguán.
    const sup = await viewerOf(IDS.supBio)
    expect(await seriesTotal(sup)).toBe(3)
    expect(await countPendingReview(sup, IDS.wsCho)).toBe(0)
  })

  it("el filtro de faena sólo achica el alcance de equipos, nunca lo agranda", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const sup = await viewerOf(IDS.supBio)
    expect(fleetScopeFor(jefe, undefined)).toBe("all")
    expect(fleetScopeFor(jefe, IDS.wsCho)).toEqual([IDS.wsCho])
    expect(fleetScopeFor(sup, IDS.wsBio)).toEqual([IDS.wsBio])
    // Una faena que el supervisor no tiene no le abre nada de la flota.
    expect(fleetScopeFor(sup, IDS.wsCho)).toEqual([])
  })

  it("anular rechaza un motivo de menos de 10 caracteres", async () => {
    const viewer = await viewerOf(IDS.jefe)
    const outcome = await voidRecord({ recordId: R.prev, reason: "123456789", viewer })
    expect(outcome).toMatchObject({ ok: false, field: "reason" })
    expect((await loadRecordDetail(viewer, R.prev))?.status).toBe("vigente")
  })

  it("los registros anulados quedan fuera de las lecturas del Panel y de los indicadores de la lista", async () => {
    const viewer = await viewerOf(IDS.jefe)
    const seriesBefore = await seriesTotal(viewer)
    const pendingBefore = await countPendingReview(viewer, undefined)
    expect(filterFleet(await loadFleet({ scope: "all" }), { includeRetired: false, inWorkshop: true })).toHaveLength(1)

    // Anula la preventiva con el ítem no realizado y la correctiva que dejó el equipo en taller.
    expect((await voidRecord({ recordId: R.prev, reason: "Se registró en el equipo equivocado", viewer })).ok).toBe(true)
    expect((await voidRecord({ recordId: R.workshop, reason: "Duplicada por error de digitación", viewer })).ok).toBe(true)

    expect(await seriesTotal(viewer)).toBe(seriesBefore - 2)
    expect(await countPendingReview(viewer, undefined)).toBe(pendingBefore - 2)
    // La correctiva anulada ya no retiene al equipo en taller.
    expect(filterFleet(await loadFleet({ scope: "all" }), { includeRetired: false, inWorkshop: true })).toHaveLength(0)

    // La lista sigue mostrándolos, marcados, pero los indicadores de la lista tampoco los cuentan.
    const list = await listAs(IDS.jefe)
    expect(list.total).toBe(5)
    expect(list.rows.filter((row) => row.status === "anulado").map((row) => row.folio).sort()).toEqual(["MC-CHO-0001", "MP-BIO-0001"])
    expect((await loadRecordIndicators(viewer, {})).total).toBe(3)
    expect(folios((await listAs(IDS.jefe, { status: "vigente" })).rows)).toHaveLength(3)

    // El PDF archivado dejó de ser válido: la revisión es otra y el archivo viejo no se reutiliza.
    const [row] = await testDb.select({ key: schema.mantRecords.pdfStorageKey }).from(schema.mantRecords).where(eq(schema.mantRecords.id, R.prev))
    expect(row?.key).toBeNull()
  })

  it("el detalle de un anulado conserva su motivo", async () => {
    const detail = await loadRecordDetail(await viewerOf(IDS.jefe), R.prev)
    expect(detail).toMatchObject({ status: "anulado", voided: { reason: "Se registró en el equipo equivocado" } })
  })

  it("una correctiva anulada que dejó el equipo en taller ya no sigue en taller: ni en el detalle ni en el Excel", async () => {
    const detail = await loadRecordDetail(await viewerOf(IDS.jefe), R.workshop)
    expect(detail).toMatchObject({ status: "anulado", corrective: { inWorkshop: true, workshop: null } })

    const outcome = await exportRecords({ session: await sessionOf(IDS.jefe), filters: {}, recordId: R.workshop })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(outcome.data.base64, "base64") as never)
    const sheet = workbook.getWorksheet("Registros")!
    const headers = (sheet.getRow(1).values as unknown[]).slice(1)
    const row = sheet.getRow(2)
    expect(row.getCell(headers.indexOf("Salió de taller") + 1).value || null).toBeNull()
    expect(row.getCell(headers.indexOf("Días en taller") + 1).value || null).toBeNull()
  })
})

describe("alcance de la revisión (UI-REG-4, UI-REG-7, UI-REG-22)", () => {
  // Un registro de la faena de Cholguán sobre un equipo que hoy está en Biodiversa: lo ve el supervisor de Biodiversa
  // (el equipo está en su faena), pero lo firmó otra faena y no lo puede revisar desde la suya (equipo trasladado).
  const TRASLADO = "rec-traslado-cho"
  // Una lectura en horas de Biodiversa: el orden por lectura no debe mezclarla con los kilómetros.
  const HORAS = "rec-horas-bio"
  const jefe = () => viewerOf(IDS.jefe)
  const supervisor = () => viewerOf(IDS.supBio)

  beforeAll(async () => {
    await insertRecord({
      id: TRASLADO, folio: "MC-CHO-0007", kind: "C", vehicleId: IDS.truckBio, worksiteId: IDS.wsCho, worksiteName: "Cholguán", unit: "km",
      registeredBy: IDS.mecCho, executorUserId: IDS.mecCho, executorName: "Pedro Cholguán", reading: 10_500, workDate: daysAgo(1),
      snapshotCode: "KA-135", snapshotPlate: "RBYD-98",
    })
    await insertRecord({
      id: HORAS, folio: "MC-BIO-0009", kind: "C", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, worksiteName: "Biodiversa", unit: "h",
      registeredBy: IDS.mecBio, executorUserId: IDS.mecBio, executorName: "Javier Roa", reading: 8_100, workDate: daysAgo(4),
      snapshotCode: "KA-135", snapshotPlate: "RBYD-98",
    })
  })

  afterAll(async () => {
    await testDb.update(schema.mantRecords).set({ workOrderId: null }).where(eq(schema.mantRecords.id, R.prev))
    await testDb.delete(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, "ot-registro-bio"))
    await testDb.delete(schema.mantRecords).where(inArray(schema.mantRecords.id, [TRASLADO, HORAS]))
  })

  it("la OT del registro se enlaza sólo a quien ve el registro; sin registro visible no revela nada (UI-REG-19, UI-APP-11)", async () => {
    await testDb.insert(schema.mantWorkOrders).values({
      id: "ot-registro-bio", folio: "OT-BIO-0901", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio,
      equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" },
      repair: true, repairDescription: "Cambio de correa", requestDate: daysAgo(3), requestedByUserId: IDS.jefe, requesterName: "Alexis Morales",
    })
    await testDb.update(schema.mantRecords).set({ workOrderId: "ot-registro-bio" }).where(eq(schema.mantRecords.id, R.prev))
    expect(await loadRecordWorkOrderLink(await jefe(), R.prev)).toMatchObject({ id: "ot-registro-bio", folio: "OT-BIO-0901", canOpen: true, workshopEntryAt: null, workshopExitAt: null })
    // Un registro sin OT no tiene enlace.
    expect(await loadRecordWorkOrderLink(await jefe(), R.manual)).toBeNull()
    // Quien no ve el registro no obtiene ni su OT.
    expect(await loadRecordWorkOrderLink(await viewerOf(IDS.plain), R.prev)).toBeNull()
  })

  it("quien ve el registro pero no la OT lo ve con el folio y sin enlace: la OT la pidió jefatura y no está asignada a él (UI-REG-19)", async () => {
    // El mecánico firmó el registro (lo ve por ser suyo), pero la OT no es suya: no la pidió ni tiene asignada.
    const link = await loadRecordWorkOrderLink(await viewerOf(IDS.mecBio), R.prev)
    expect(link).toMatchObject({ id: "ot-registro-bio", folio: "OT-BIO-0901", canOpen: false, workshopEntryAt: null, workshopExitAt: null })
  })

  it("lo de otra faena se ve en «Todos», sin acción, y no es «Por revisar» ni se cuenta en su pestaña (UI-REG-7)", async () => {
    const sup = await supervisor()
    const all = await listRecords(sup, { filters: {}, sort: "fecha", dir: "desc", page: 1 }, 100)
    const traslado = all.rows.find((row) => row.id === TRASLADO)
    expect(traslado?.canAct).toBe(false)
    expect(traslado?.ownRecord).toBe(false)
    // Lo de su faena sí se puede actuar.
    expect(all.rows.find((row) => row.id === R.manual)?.canAct).toBe(true)

    const pending = await listRecords(sup, { filters: { review: "pendiente" }, sort: "fecha", dir: "desc", page: 1 }, 100)
    expect(pending.rows.map((row) => row.id)).not.toContain(TRASLADO)
    expect(pending.rows.every((row) => row.canAct)).toBe(true)
    expect((await loadRecordReviewCounts(sup, {})).pendiente).toBe(pending.total)
    // Lo que es de su faena sigue contado: son los mismos tres de antes.
    expect(await loadRecordReviewCounts(sup, {})).toMatchObject({ pendiente: 3 })
  })

  it("el titular cuenta lo vigente de la lista sin la pestaña de revisión (UI-REG-13)", async () => {
    const jefeViewer = await jefe()
    // Los indicadores no cuentan anulados (regla 13): se compara con la lista ya filtrada a vigentes.
    const vigentes = (await listRecords(jefeViewer, { filters: { status: "vigente" }, sort: "fecha", dir: "desc", page: 1 }, 100)).total
    const titular = await loadRecordIndicators(jefeViewer, { review: undefined })
    expect(titular.total).toBe(vigentes)
  })

  it("lo que firmó o ejecutó quien mira se marca como propio y no se elige (UI-REG-4)", async () => {
    const rows = (await listRecords(await jefe(), { filters: {}, sort: "fecha", dir: "desc", page: 1 }, 100)).rows
    // El registro de Arauco lo firmó el jefe: es propio, aunque actuable.
    expect(rows.find((row) => row.id === R.duplicate)).toMatchObject({ ownRecord: true, canAct: true })
    expect(rows.find((row) => row.id === R.prev)).toMatchObject({ ownRecord: false })
  })

  it("ordenar por lectura agrupa por unidad: kilómetros y horas no se mezclan (UI-REG-22)", async () => {
    const jefeViewer = await jefe()
    for (const dir of ["asc", "desc"] as const) {
      const units = (await listRecords(jefeViewer, { filters: {}, sort: "lectura", dir, page: 1 }, 100)).rows.map((row) => row.unit)
      expect(units).toContain("h")
      expect(units).toContain("km")
      const lastHours = units.lastIndexOf("h")
      const firstKm = units.indexOf("km")
      expect(lastHours).toBeLessThan(firstKm)
    }
  })
})

describe("avisos del ciclo del registro (MEC-AV-1, AR-10)", () => {
  // Registros nuevos de Biodiversa, para no mover la revisión de los que miden las pruebas de arriba. La firmó Deivis y la
  // ejecutó Javier: los dos son «quien firmó o ejecutó» y los dos se enteran.
  const OBS = "rec-av-obs"
  const VOID = "rec-av-void"
  const REQ = "rec-av-req"
  const ARA = "rec-av-ara"
  // Las pruebas de arriba también anulan registros y esos avisos quedan en la tabla: aquí sólo cuentan los de estos cuatro.
  const mine = [OBS, VOID, REQ, ARA]
  const noticesOf = async (type: string) => (await testDb.select().from(schema.notifications)).filter((notice) => notice.type === type && mine.includes(notice.entityId ?? ""))
  const recipientsOf = async (type: string) => (await noticesOf(type)).map((notice) => notice.userId).sort()
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

  beforeAll(async () => {
    const base = { kind: "C" as const, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, worksiteName: "Biodiversa", unit: "km" as const, registeredBy: IDS.mecBio2, executorUserId: IDS.mecBio, executorName: "Javier Roa", executorKind: "otro_mecanico" as const, snapshotCode: "KA-135", snapshotPlate: "RBYD-98", reading: 11_000, workDate: daysAgo(1) }
    await insertRecord({ ...base, id: OBS, folio: "MC-BIO-0101" })
    await insertRecord({ ...base, id: VOID, folio: "MC-BIO-0102", reading: 11_010 })
    await insertRecord({ ...base, id: REQ, folio: "MC-BIO-0103", reading: 11_020 })
    await insertRecord({ ...base, id: ARA, folio: "MC-ARA-0101", vehicleId: IDS.truckAra, worksiteId: IDS.wsAra, worksiteName: "Arauco", snapshotCode: "KA-300", snapshotPlate: "GHJK-34", reading: 10_000 })
    // Javier tiene la app del mecánico conectada; Deivis no.
    await testDb.insert(schema.mantDeviceCredentials).values({ id: "cred-av-1", userId: IDS.mecBio, deviceId: "dev-av-1", tokenHash: "hash-av-1", expiresAt: new Date(Date.now() + 86_400_000).toISOString() })
  })

  it("observar avisa al mecánico: a su app si la tiene y al PC si no, sin avisarle a quien observó", async () => {
    const outcome = await observeRecord({ recordId: OBS, text: "Falta la lectura del horómetro en la foto", viewer: await viewerOf(IDS.supBio) })
    expect(outcome).toMatchObject({ ok: true, notify: [{ event: "observed", recordId: OBS, actorUserId: IDS.supBio }] })
    await vi.waitFor(async () => expect(await recipientsOf("mant_record_observed")).toEqual([IDS.mecBio, IDS.mecBio2].sort()))
    const notices = await noticesOf("mant_record_observed")
    const byUser = Object.fromEntries(notices.map((notice) => [notice.userId, notice]))
    expect(byUser[IDS.mecBio]!.entityHref).toBe("/m/mantencion")
    expect(byUser[IDS.mecBio2]!.entityHref).toBe(`/mantencion/registros/${OBS}`)
    expect(byUser[IDS.mecBio]).toMatchObject({ title: "Observaron tu registro MC-BIO-0101", entityType: "mant_record", entityId: OBS })
    expect(byUser[IDS.mecBio]!.body).toContain("KA-135 · Camión")
    expect(byUser[IDS.mecBio]!.body).toContain("«Falta la lectura del horómetro en la foto»")
    // Un aviso por observación: la clave lleva el id de la observación.
    const [observation] = await testDb.select().from(schema.mantRecordObservations).where(eq(schema.mantRecordObservations.recordId, OBS))
    expect(notices.map((notice) => notice.dedupeKey)).toEqual([`mant-record:observed:${observation!.id}`, `mant-record:observed:${observation!.id}`])
  })

  it("una observación rechazada (sin permiso, otra faena) no avisa a nadie", async () => {
    const before = (await noticesOf("mant_record_observed")).length
    expect((await observeRecord({ recordId: ARA, text: "Revisar el torque", viewer: await viewerOf(IDS.supBio) })).ok).toBe(false)
    expect((await observeRecord({ recordId: OBS, text: "Revisar el torque", viewer: await viewerOf(IDS.mecBio) })).ok).toBe(false)
    await settle()
    expect((await noticesOf("mant_record_observed")).length).toBe(before)
  })

  it("responder avisa a quien observó, al PC; repetir la respuesta no repite el aviso", async () => {
    const [observation] = await testDb.select().from(schema.mantRecordObservations).where(eq(schema.mantRecordObservations.recordId, OBS))
    const reply = await replyObservation({ observationId: observation!.id, response: "Ya subí la foto con el horómetro", userId: IDS.mecBio })
    expect(reply).toMatchObject({ ok: true, notify: [{ event: "replied", observerUserId: IDS.supBio }] })
    await vi.waitFor(async () => expect(await recipientsOf("mant_record_replied")).toEqual([IDS.supBio]))
    const [notice] = await noticesOf("mant_record_replied")
    expect(notice).toMatchObject({ entityHref: `/mantencion/registros/${OBS}`, title: "Respondieron tu observación del registro MC-BIO-0101", dedupeKey: `mant-record:replied:${observation!.id}` })
    expect(notice!.body).toContain("«Ya subí la foto con el horómetro»")

    // El reintento de la misma respuesta (se perdió la confirmación) es el mismo envío: ni error ni segundo aviso.
    const again = await replyObservation({ observationId: observation!.id, response: "Ya subí la foto con el horómetro", userId: IDS.mecBio })
    expect(again.ok).toBe(true)
    expect(again.notify).toBeUndefined()
    await settle()
    expect(await noticesOf("mant_record_replied")).toHaveLength(1)
  })

  it("anular avisa al mecánico que firmó y al que ejecutó, con el motivo, y no a quien anuló", async () => {
    const outcome = await voidRecord({ recordId: VOID, reason: "Se registró en el equipo equivocado", viewer: await viewerOf(IDS.jefe) })
    expect(outcome).toMatchObject({ ok: true, notify: [{ event: "voided", recordId: VOID }] })
    await vi.waitFor(async () => expect(await recipientsOf("mant_record_voided")).toEqual([IDS.mecBio, IDS.mecBio2].sort()))
    const notices = await noticesOf("mant_record_voided")
    // En su app, el aviso abre directo «Crear registro corregido» (sin OT: sólo el registro que se corrige); en el PC, el detalle del registro.
    expect(notices.find((notice) => notice.userId === IDS.mecBio)!.entityHref).toBe(`/m/mantencion?corregir=${VOID}`)
    expect(notices.find((notice) => notice.userId === IDS.mecBio2)!.entityHref).toBe(`/mantencion/registros/${VOID}`)
    expect(notices[0]).toMatchObject({ title: "Se anuló el registro MC-BIO-0102", dedupeKey: `mant-record:voided:${VOID}` })
    expect(notices[0]!.body).toContain("Motivo: Se registró en el equipo equivocado")

    // Anular dos veces se rechaza y no repite el aviso.
    expect((await voidRecord({ recordId: VOID, reason: "Se registró en el equipo equivocado", viewer: await viewerOf(IDS.jefe) })).ok).toBe(false)
    await settle()
    expect(await noticesOf("mant_record_voided")).toHaveLength(2)
  })

  it("pedir la anulación avisa a quien anula en la faena, deja el pedido en la bitácora y no toca el registro", async () => {
    const supervisor = await viewerOf(IDS.supBio)
    const outcome = await requestVoidRecord({ recordId: REQ, reason: "Es un duplicado del registro MC-BIO-0102", viewer: supervisor })
    expect(outcome).toMatchObject({ ok: true, message: "Pedido de anulación enviado (MC-BIO-0103).", notify: [{ event: "void_requested", actorUserId: IDS.supBio }] })
    await vi.waitFor(async () => expect(await recipientsOf("mant_record_void_requested")).toEqual([IDS.adminBio]))
    const recipients = await recipientsOf("mant_record_void_requested")
    // Le llega a quien anula en la faena (su administrador de contrato), no a quien pide ni a los mecánicos.
    expect(recipients).not.toContain(IDS.supBio)
    expect(recipients).not.toContain(IDS.mecBio)
    expect(recipients).not.toContain(IDS.mecBio2)
    const [notice] = (await noticesOf("mant_record_void_requested")).filter((item) => item.userId === IDS.adminBio)
    expect(notice).toMatchObject({ title: "Piden anular el registro MC-BIO-0103", entityHref: `/mantencion/registros/${REQ}`, dedupeKey: `mant-record:void-requested:${REQ}:${IDS.supBio}` })
    expect(notice!.body).toContain("Francisco Amestica pide anularlo")
    expect(notice!.body).toContain("Motivo: Es un duplicado del registro MC-BIO-0102")

    const [record] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, REQ))
    expect(record).toMatchObject({ status: "vigente", review: "pendiente" })
    expect(await testDb.select().from(schema.mantRecordVoids).where(eq(schema.mantRecordVoids.recordId, REQ))).toEqual([])
    const audits = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, VOID_REQUEST_ENTITY), eq(schema.auditLog.entityId, REQ)))
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ userId: IDS.supBio, reason: "Es un duplicado del registro MC-BIO-0102", worksiteId: IDS.wsBio })

    // Pedirlo otra vez no repite ni el aviso ni la bitácora.
    const count = (await noticesOf("mant_record_void_requested")).length
    expect(await requestVoidRecord({ recordId: REQ, reason: "Es un duplicado del registro MC-BIO-0102", viewer: supervisor })).toMatchObject({ ok: true, message: expect.stringContaining("Ya pediste anular") })
    await settle()
    expect((await noticesOf("mant_record_void_requested")).length).toBe(count)
    expect(await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, VOID_REQUEST_ENTITY), eq(schema.auditLog.entityId, REQ)))).toHaveLength(1)
  })

  it("el pedido respeta permiso, alcance y estado: no existe para quien ya anula, para un mecánico ni para otra faena", async () => {
    const before = (await noticesOf("mant_record_void_requested")).length
    expect(await requestVoidRecord({ recordId: REQ, reason: "Es un duplicado del anterior", viewer: await viewerOf(IDS.jefe) })).toMatchObject({ ok: false, message: expect.stringContaining("Puedes anular el registro tú mismo") })
    expect(await requestVoidRecord({ recordId: REQ, reason: "Es un duplicado del anterior", viewer: await viewerOf(IDS.mecBio) })).toMatchObject({ ok: false, message: "No tienes permiso para pedir la anulación de registros." })
    // Un registro de otra faena responde como si no existiera.
    expect(await requestVoidRecord({ recordId: ARA, reason: "Es un duplicado del anterior", viewer: await viewerOf(IDS.supBio) })).toMatchObject({ ok: false, message: "No encontramos ese registro." })
    expect(await requestVoidRecord({ recordId: "no-existe", reason: "Es un duplicado del anterior", viewer: await viewerOf(IDS.supBio) })).toMatchObject({ ok: false })
    // El motivo es obligatorio, con el mismo mínimo que la anulación.
    expect(await requestVoidRecord({ recordId: OBS, reason: "123456789", viewer: await viewerOf(IDS.supBio) })).toMatchObject({ ok: false, field: "reason" })
    // Un registro ya anulado no se pide anular.
    expect(await requestVoidRecord({ recordId: VOID, reason: "Es un duplicado del anterior", viewer: await viewerOf(IDS.supBio) })).toMatchObject({ ok: false, message: expect.stringContaining("ya estaba anulado") })
    await settle()
    expect((await noticesOf("mant_record_void_requested")).length).toBe(before)
    expect(await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, VOID_REQUEST_ENTITY))).toHaveLength(1)
  })

  it("sin nadie que pueda anular, el pedido queda en la bitácora pero el mensaje lo dice con honestidad", async () => {
    await insertRecord({ id: "rec-av-req2", folio: "MC-BIO-0104", kind: "C", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, worksiteName: "Biodiversa", unit: "km", registeredBy: IDS.mecBio2, executorUserId: IDS.mecBio, executorName: "Javier Roa", executorKind: "otro_mecanico", snapshotCode: "KA-135", snapshotPlate: "RBYD-98", reading: 11_030, workDate: daysAgo(1) })
    const supervisor = await viewerOf(IDS.supBio)
    // Todos los demás dados de baja: nadie activo puede anular.
    const others = (await testDb.select({ id: schema.users.id, isActive: schema.users.isActive }).from(schema.users)).filter((user) => user.id !== IDS.supBio)
    await testDb.update(schema.users).set({ isActive: false }).where(ne(schema.users.id, IDS.supBio))
    try {
      const outcome = await requestVoidRecord({ recordId: "rec-av-req2", reason: "Es un duplicado del registro MC-BIO-0102", viewer: supervisor })
      expect(outcome).toMatchObject({ ok: true, message: "Quedó registrado, pero hoy nadie tiene permiso para anular registros: pídeselo a TI." })
      const again = await requestVoidRecord({ recordId: "rec-av-req2", reason: "Es un duplicado del registro MC-BIO-0102", viewer: supervisor })
      expect(again).toMatchObject({ ok: true, message: "Ya pediste anular MC-BIO-0104, pero hoy nadie tiene permiso para anular registros: pídeselo a TI." })
    } finally {
      for (const user of others) await testDb.update(schema.users).set({ isActive: user.isActive }).where(eq(schema.users.id, user.id))
    }
    expect(await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, VOID_REQUEST_ENTITY), eq(schema.auditLog.entityId, "rec-av-req2")))).toHaveLength(1)
  })
})

describe("anular y reabrir la OT en un solo paso (MEC-COR-2)", () => {
  type OtState = "en_ejecucion" | "trabajo_terminado" | "recepcionada" | "cerrada"
  const SNAPSHOT = { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" as const }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50))
  const REASON = "Se registró el odómetro de otro equipo"

  async function actorOf(userId: string) {
    const rbac = (await getUserRbacById(userId, true))!
    return { userId: rbac.id, name: rbac.name, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
  }

  /** Una OT de Biodiversa de Javier en el estado pedido (con todo lo que exige cada estado) y un registro suyo que le da el trabajo. */
  async function orderWithRecord(key: string, state: OtState): Promise<{ orderId: string; recordId: string; folio: string; recordFolio: string }> {
    const orderId = `ot-cor2-${key}`
    const recordId = `rec-cor2-${key}`
    const folio = `OT-BIO-${key.toUpperCase()}`
    const afterExit = state !== "en_ejecucion"
    const afterReception = state === "recepcionada" || state === "cerrada"
    await testDb.insert(schema.mantWorkOrders).values({
      id: orderId, folio, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, equipmentSnapshot: SNAPSHOT, repair: true, maintenance: false, requestDate: daysAgo(5),
      requestedByUserId: IDS.jefe, requesterName: "Alexis Morales", repairDescription: "Cambio de manguera de aire", status: state,
      assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe, assignedAt: "2026-12-01T12:00:00Z",
      workshopKind: "interno", workshopEntryAt: "2026-12-02T08:00:00Z", estimatedDeliveryDate: "2026-12-30", startedAt: "2026-12-02T08:00:00Z", startedByUserId: IDS.mecBio,
      ...(afterExit ? { workshopExitAt: "2026-12-04T08:00:00Z", finishedAt: "2026-12-04T08:00:00Z", finishedByUserId: IDS.mecBio } : {}),
      ...(afterReception ? { receivedAt: "2026-12-04T09:00:00Z", receiverName: "Pedro Soto", receivedByUserId: IDS.adminBio, receivedRecordedAt: "2026-12-04T09:30:00Z" } : {}),
      ...(state === "cerrada" ? { faenaReceivedAt: "2026-12-05T09:00:00Z", faenaReceiverName: "Ana Contrato", faenaReceivedByUserId: IDS.adminBio, closedAt: "2026-12-05T09:00:00Z" } : {}),
    })
    await insertRecord({
      id: recordId, folio: `MC-BIO-C${key.toUpperCase()}`, kind: "C", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, worksiteName: "Biodiversa", unit: "km",
      registeredBy: IDS.mecBio, executorUserId: IDS.mecBio, executorName: "Javier Roa", reading: 12_200, workDate: daysAgo(3), snapshotCode: "KA-135", snapshotPlate: "RBYD-98",
    })
    await testDb.update(schema.mantRecords).set({ workOrderId: orderId }).where(eq(schema.mantRecords.id, recordId))
    return { orderId, recordId, folio, recordFolio: `MC-BIO-C${key.toUpperCase()}` }
  }

  const orderRow = async (id: string) => (await testDb.select().from(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, id)))[0]!
  const recordRow = async (id: string) => (await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, id)))[0]!
  const noticesOfType = async (type: string, entityId: string) => (await testDb.select().from(schema.notifications)).filter((notice) => notice.type === type && notice.entityId === entityId)

  it("anular a secas un registro cuya OT ya salió de taller se rechaza; así nació el problema", async () => {
    const { recordId, orderId } = await orderWithRecord("a1", "cerrada")
    expect(await voidRecord({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe) })).toMatchObject({ ok: false, message: expect.stringContaining("ya salió de taller: reábrela antes de anular") })
    expect((await recordRow(recordId)).status).toBe("vigente")
    expect((await orderRow(orderId)).status).toBe("cerrada")
  })

  it("una OT cerrada se reabre y el registro se anula, en ese orden, con la misma razón y el aviso de cada paso al mecánico", async () => {
    const { recordId, orderId, folio, recordFolio } = await orderWithRecord("a2", "cerrada")
    const outcome = await voidRecordAndReopenWorkOrder({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })
    expect(outcome).toEqual({ ok: true, message: `La ${folio} volvió a taller y el registro ${recordFolio} quedó anulado.`, data: { workOrderId: orderId, reopened: true } })

    // La OT volvió a taller con su mecánico (los datos de cierre se limpian: quedan en el evento) y el registro quedó anulado.
    expect(await orderRow(orderId)).toMatchObject({ status: "en_ejecucion", assignedToUserId: IDS.mecBio, closedAt: null, faenaReceivedAt: null, workshopExitAt: null })
    expect(await recordRow(recordId)).toMatchObject({ status: "anulado" })
    const [voided] = await testDb.select().from(schema.mantRecordVoids).where(eq(schema.mantRecordVoids.recordId, recordId))
    expect(voided).toMatchObject({ reason: REASON, userId: IDS.jefe })
    const [reopened] = (await testDb.select().from(schema.mantWorkOrderEvents).where(eq(schema.mantWorkOrderEvents.workOrderId, orderId))).filter((event) => event.type === "reopened")
    expect(reopened).toMatchObject({ reason: REASON, actorUserId: IDS.jefe, fromStatus: "cerrada", toStatus: "en_ejecucion" })
    // Primero la OT, después el registro.
    expect(Date.parse(reopened!.createdAt)).toBeLessThanOrEqual(Date.parse(voided!.createdAt))
    // Cada función avisa por su cuenta: la OT vuelve a taller y el registro se anuló; los dos le llegan al mecánico.
    await vi.waitFor(async () => {
      expect((await noticesOfType("mant_ot_rejected", orderId)).map((notice) => notice.userId)).toContain(IDS.mecBio)
      expect((await noticesOfType("mant_record_voided", recordId)).map((notice) => notice.userId)).toContain(IDS.mecBio)
    })
    // Y nadie se avisa a sí mismo: quien lo hizo no recibe ninguno.
    expect((await noticesOfType("mant_ot_rejected", orderId)).map((notice) => notice.userId)).not.toContain(IDS.jefe)
    expect((await noticesOfType("mant_record_voided", recordId)).map((notice) => notice.userId)).not.toContain(IDS.jefe)
  })

  it("el aviso de la anulación abre en la app «Crear registro corregido» con la OT del registro (MEC-COR-3); sin la app, el detalle en el PC", async () => {
    const { recordId, orderId } = await orderWithRecord("c3", "en_ejecucion")
    // Javier tiene la app conectada; Deivis, a cuyo nombre no está el registro, no recibe nada.
    await testDb.insert(schema.mantDeviceCredentials).values({ id: "cred-cor3-1", userId: IDS.mecBio, deviceId: "dev-cor3-1", tokenHash: "hash-cor3-1", expiresAt: new Date(Date.now() + 86_400_000).toISOString() }).onConflictDoNothing()
    expect((await voidRecord({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe) })).ok).toBe(true)
    await vi.waitFor(async () => expect((await noticesOfType("mant_record_voided", recordId)).map((notice) => notice.userId)).toContain(IDS.mecBio))
    const notice = (await noticesOfType("mant_record_voided", recordId)).find((entry) => entry.userId === IDS.mecBio)!
    expect(notice.entityHref).toBe(`/m/mantencion?corregir=${recordId}&ot=${orderId}`)
    expect(notice.body).toContain(`Motivo: ${REASON}`)
  })

  it("una OT «por recibir» se devuelve a taller (la jefatura tiene el permiso de recibir) y el registro se anula", async () => {
    const { recordId, orderId, folio } = await orderWithRecord("a3", "trabajo_terminado")
    const outcome = await voidRecordAndReopenWorkOrder({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })
    expect(outcome).toMatchObject({ ok: true, data: { workOrderId: orderId, reopened: true }, message: expect.stringContaining(`La ${folio} volvió a taller`) })
    expect(await orderRow(orderId)).toMatchObject({ status: "en_ejecucion", rejectionCount: 1 })
    expect((await recordRow(recordId)).status).toBe("anulado")
  })

  it("una OT «por conformidad» sólo la devuelve quien da la conformidad: la jefatura no puede, se le dice antes de tocar nada y no cambia nada", async () => {
    const { recordId, orderId, folio } = await orderWithRecord("a4", "recepcionada")
    const outcome = await voidRecordAndReopenWorkOrder({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })
    expect(outcome).toMatchObject({ ok: false, message: expect.stringContaining(`La ${folio} está «Por conformidad» y no puedes devolverla a taller`) })
    expect((await recordRow(recordId)).status).toBe("vigente")
    expect(await orderRow(orderId)).toMatchObject({ status: "recepcionada" })
    await settle()
    expect(await noticesOfType("mant_ot_rejected", orderId)).toEqual([])
  })

  it("con la OT en taller es la anulación de siempre, sin tocar la OT; sin permiso de anular, nada se mueve", async () => {
    const { recordId, orderId } = await orderWithRecord("a5", "en_ejecucion")
    const supervisor = await voidRecordAndReopenWorkOrder({ recordId, reason: REASON, viewer: await viewerOf(IDS.supBio), actor: await actorOf(IDS.supBio) })
    expect(supervisor).toMatchObject({ ok: false, message: "No tienes permiso para anular registros." })
    const done = await voidRecordAndReopenWorkOrder({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })
    expect(done).toMatchObject({ ok: true, data: { workOrderId: orderId, reopened: false } })
    expect((await orderRow(orderId)).version).toBe(1)
    expect((await testDb.select().from(schema.mantWorkOrderEvents).where(eq(schema.mantWorkOrderEvents.workOrderId, orderId)))).toEqual([])
  })

  it("el motivo es obligatorio, y un registro ajeno o inexistente responde como si no existiera, sin mover la OT", async () => {
    const { recordId, orderId } = await orderWithRecord("a6", "cerrada")
    expect(await voidRecordAndReopenWorkOrder({ recordId, reason: "corto", viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })).toMatchObject({ ok: false, field: "reason" })
    expect(await voidRecordAndReopenWorkOrder({ recordId: "no-existe", reason: REASON, viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })).toMatchObject({ ok: false, message: "No encontramos ese registro." })
    expect((await orderRow(orderId)).status).toBe("cerrada")
    expect((await recordRow(recordId)).status).toBe("vigente")
  })

  it("si la OT ya volvió a taller y el registro no se puede anular, lo dice y NO la deshace; repetir la acción sólo anula el registro", async () => {
    const { recordId, orderId, folio } = await orderWithRecord("a7", "cerrada")
    const spy = vi.spyOn(lifecycle, "voidRecord").mockResolvedValueOnce({ ok: false, message: "No se pudo devolver el repuesto a la bodega. Intenta de nuevo o avisa a bodega." })
    const failed = await voidRecordAndReopenWorkOrder({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })
    spy.mockRestore()
    expect(failed).toEqual({
      ok: false, reopened: { workOrderId: orderId },
      message: `La ${folio} volvió a taller, pero el registro no se pudo anular: No se pudo devolver el repuesto a la bodega. Intenta de nuevo o avisa a bodega. Anúlalo desde su detalle.`,
    })
    expect(await orderRow(orderId)).toMatchObject({ status: "en_ejecucion" })
    expect((await recordRow(recordId)).status).toBe("vigente")

    // El segundo intento: la OT ya está en taller, así que es la anulación de siempre, y termina el trabajo.
    const again = await voidRecordAndReopenWorkOrder({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })
    expect(again).toMatchObject({ ok: true, data: { workOrderId: orderId, reopened: false } })
    expect((await recordRow(recordId)).status).toBe("anulado")
    // Y repetirlo otra vez no anula dos veces.
    expect(await voidRecordAndReopenWorkOrder({ recordId, reason: REASON, viewer: await viewerOf(IDS.jefe), actor: await actorOf(IDS.jefe) })).toMatchObject({ ok: false, message: expect.stringContaining("ya estaba anulado") })
  })

  it("la ficha del registro sabe cómo vuelve la OT y si quien mira puede devolverla", async () => {
    const closed = await orderWithRecord("a8", "cerrada")
    const received = await orderWithRecord("a9", "recepcionada")
    const inWorkshop = await orderWithRecord("b1", "en_ejecucion")
    const jefeViewer = await viewerOf(IDS.jefe)
    expect(await loadRecordWorkOrderLink(jefeViewer, closed.recordId)).toMatchObject({ status: "cerrada", returnTransition: "reopen", canReturn: true })
    // La jefatura no da la conformidad: la OT «por conformidad» no la devuelve ella.
    expect(await loadRecordWorkOrderLink(jefeViewer, received.recordId)).toMatchObject({ status: "recepcionada", returnTransition: "reject_conformity", canReturn: false })
    expect(await loadRecordWorkOrderLink(jefeViewer, inWorkshop.recordId)).toMatchObject({ status: "en_ejecucion", returnTransition: null, canReturn: false })
    // Quien da la conformidad (administración de contrato de la faena) sí la devolvería, aunque no anule registros.
    const admin = await viewerOf(IDS.adminBio)
    expect(await loadRecordWorkOrderLink(admin, received.recordId)).toMatchObject({ returnTransition: "reject_conformity", canReturn: true })
  })
})
