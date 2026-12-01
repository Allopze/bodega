/**
 * Seed compartido de las suites PGlite del tablero Looker (`looker-pglite-*.test.ts`). Es el SQL del tablero contra Postgres
 * de verdad: la unión de correctivas (histórico, OT y registro), la paginación, el % de cumplimiento con corte histórico y
 * nativo, y la matriz de checklist. Los datos son mínimos y fijos; no dependen del día en que corre la prueba.
 *
 * Cada suite instancia su propia base, migra y siembra con `seedLookerBase`. El `vi.mock("@/db")` va en cada archivo de
 * prueba (`vi` iza por archivo), no aquí.
 */
import { eq } from "drizzle-orm"
import type { DB } from "@/db"
import * as schema from "@/db/schema"
import type { LookerFilters } from "@/lib/services/mantencion/looker/types"

export const WS = "ws-looker"
export const U = "u-looker"
export const V = { hist: "v-looker-hist", ot: "v-looker-ot", rec: "v-looker-rec", hours: "v-looker-hours" } as const
export const GLOBAL = { userId: U, email: null, permissions: ["mant:records:view_all", "mant:ot:view_all"], worksiteIds: [], isGlobal: true }
export const SNAP = (code: string, plate: string) => ({ code, plate, noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Faena Looker", unit: "km" as const })

/**
 * Filtros de una pestaña. `camiones`/`maquinas` (los nombres de antes) se leen como Correctivo en km u horas, igual
 * que la URL; el tercer argumento también acepta una pestaña nueva, que va en km salvo `unit`.
 */
export const filters = (
  from: string,
  to: string,
  tab: "camiones" | "maquinas" | "planificacion" | "correctivo" | "preventivo" = "camiones",
  unit?: "km" | "h",
): LookerFilters => ({
  tab: tab === "camiones" || tab === "maquinas" ? "correctivo" : tab,
  unit: unit ?? (tab === "maquinas" ? "h" : "km"),
  from,
  to,
  requestedFrom: from,
  requestedTo: to,
  invalidPeriod: false,
  worksiteIds: [],
  equipmentIds: [],
  frequencies: [],
  page: 1,
  cross: {},
  planningState: null,
  dateField: "proxima",
  dateFrom: null,
  dateTo: null,
  invalidDateRange: false,
  sheetVehicleId: null,
  sheetCheckId: null,
})

/** Siembra la base común del tablero Looker: usuario, faena, equipos, histórico, OT, registros, pautas y una pauta de horas. */
export async function seedLookerBase(testDb: DB, now: string): Promise<void> {
  await testDb.insert(schema.users).values({ id: U, name: "Usuario Looker", email: `${U}@chome.test`, hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.worksites).values({ id: WS, name: "Faena Looker", code: "LOOKER", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-looker", slug: "looker-km", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter" })
  await testDb.insert(schema.mantBrands).values({ id: "b-looker", name: "Scania", nameKey: "scania" })
  await testDb.insert(schema.fuelVehicles).values([
    { id: V.hist, code: "KA-H", plate: "HIST-01", type: "Camión", equipmentTypeId: "fet-looker", worksiteId: WS, model: "R450", year: 2021, brand: "Scania" },
    { id: V.ot, code: "KA-OT", plate: "OT-01", type: "Camión", equipmentTypeId: "fet-looker", worksiteId: WS, model: "R450", year: 2021, brand: "Scania" },
    { id: V.rec, code: "KA-R", plate: "REC-01", type: "Camión", equipmentTypeId: "fet-looker", worksiteId: WS, model: "R450", year: 2021, brand: "Scania" },
  ])
  await testDb.insert(schema.mantEquipmentProfiles).values([V.hist, V.ot, V.rec].map((vehicleId) => ({ vehicleId, brandId: "b-looker" })))

  // Historial: correctiva del 15-10 con dos conductores y 3 h.
  await testDb.insert(schema.mantHistoricalRecords).values({
    sourceKey: "hist-correctiva-1", fingerprint: "fp-1", sourceFile: "consolidado.xlsx", sourceSheet: "MANTENCIONES", sourceRow: 10,
    submittedAt: "2026-10-16 10:00:00", worksiteText: "Faena Looker", worksiteId: WS, equipmentText: "KA-H / HIST-01", vehicleId: V.hist,
    equipmentMatch: "linked", orderText: "33873", kindText: "CORRECTIVA", readingText: "145.000", description: "Cambio de cruceta",
    entryDate: "2026-10-15", exitDate: "2026-10-16", hoursText: "3", fields: [
      { header: "CONDUCTOR QUE UTILIZO EL EQUIPO", value: "JUAN PEREZ, PEDRO SOTO" },
    ], importedBy: U, actionType: "correctiva", laborHours: 3, isTest: false,
  })

  // OT en taller el 20-10; queda fuera una OT sin ingreso.
  const ot = (id: string, entryAt: string | null) => ({
    id, folio: `OT-${id}`, vehicleId: V.ot, worksiteId: WS, equipmentSnapshot: SNAP("KA-OT", "OT-01"),
    repair: true, maintenance: false, requestDate: "2026-10-18", requestedByUserId: U, requesterName: "Solicitante",
    repairDescription: "Reparación de prueba", status: "en_ejecucion", assignedToUserId: U, assignedByUserId: U,
    assignedAt: entryAt ?? "2026-10-18T12:00:00Z", workshopKind: "interno", workshopEntryAt: entryAt,
    estimatedDeliveryDate: "2026-10-30", startedAt: entryAt, startedByUserId: U, actionType: "correctiva", laborHours: 4,
    workPerformed: "Reparación de frenos",
    ...(entryAt ? {} : { status: "asignada", workshopKind: null, estimatedDeliveryDate: null, startedAt: null, startedByUserId: null }),
  })
  await testDb.insert(schema.mantWorkOrders).values([
    ot("with-entry", "2026-10-20T12:00:00Z"),
    ot("without-entry", null),
  ])

  // Registro correctivo nativo desde el corte (05-12) con dos conductores.
  await testDb.insert(schema.mantRecords).values({
    id: "rec-correctiva", folio: "MR-C-1", kind: "C", vehicleId: V.rec, equipmentSnapshot: SNAP("KA-R", "REC-01"), worksiteId: WS,
    reading: 150_000, unit: "km", workDate: "2026-12-05", registeredBy: U, executorKind: "yo", executorUserId: U,
    executorName: "Mecánico Nativo", signedAt: "2026-12-05T15:00:00Z", receivedAt: "2026-12-05T15:00:00Z",
    status: "vigente", review: "pendiente",
  })
  await testDb.insert(schema.mantRecordCorrectives).values({
    recordId: "rec-correctiva", workTypes: ["Mecánico"], oils: [], description: "Cambio de filtro", noParts: true, hours: 2, inWorkshop: false,
  })
  await testDb.insert(schema.mantDrivers).values([
    { id: "d-ana", name: "ANA DIAZ", nameKey: "ana diaz" },
    { id: "d-luis", name: "LUIS ROJAS", nameKey: "luis rojas" },
  ])
  await testDb.insert(schema.mantRecordDrivers).values([
    { recordId: "rec-correctiva", driverId: "d-ana", driverName: "ANA DIAZ" },
    { recordId: "rec-correctiva", driverId: "d-luis", driverName: "LUIS ROJAS" },
  ])

  // Registro preventivo nativo desde el corte: 2 R, 1 NR y 1 NA → 66,7 %.
  await testDb.insert(schema.mantRecords).values({
    id: "rec-preventiva", folio: "MR-P-1", kind: "P", vehicleId: V.rec, equipmentSnapshot: SNAP("KA-R", "REC-01"), worksiteId: WS,
    reading: 151_000, unit: "km", workDate: "2026-12-10", registeredBy: U, executorKind: "yo", executorUserId: U,
    executorName: "Mecánico Nativo", signedAt: "2026-12-10T15:00:00Z", receivedAt: "2026-12-10T15:00:00Z",
    status: "vigente", review: "pendiente", scheduleVersion: 1, scheduleNameSnapshot: "Camiones", intervalValue: 40_000,
    suggestedIntervalValue: 40_000, notes: "Pauta de diciembre",
  })
  // El hito de esa preventiva (UI-PAN-6): tocaba y cubrió el 150.000. La próxima es el 160.000, no el redondeo de la lectura.
  await testDb.insert(schema.mantRecordMilestones).values({ recordId: "rec-preventiva", covered: 150_000, due: 150_000, basis: "migrada" })
  await testDb.insert(schema.mantRecordItems).values([
    { id: "i-r1", recordId: "rec-preventiva", itemKey: "r1", groupName: "Motor", itemName: "Cambio aceite", sortOrder: 0, value: "R" },
    { id: "i-r2", recordId: "rec-preventiva", itemKey: "r2", groupName: "Motor", itemName: "Filtro aire", sortOrder: 1, value: "R" },
    { id: "i-nr", recordId: "rec-preventiva", itemKey: "nr", groupName: "Frenos", itemName: "Revisión frenos", sortOrder: 2, value: "NR", reason: "Sin repuesto" },
    { id: "i-na", recordId: "rec-preventiva", itemKey: "na", groupName: "Frenos", itemName: "Revisión ABS", sortOrder: 3, value: "NA" },
  ])
  // El registro nativo trae sus dos fotos de evidencia (filtros y sticker): fotos completas.
  await testDb.insert(schema.mantRecordPhotos).values(["filtros", "sticker"].map((kind, index) => ({
    id: `ph-rec-prev-${kind}`, recordId: "rec-preventiva", kind, storageKey: `storage/mantencion/ph-rec-prev-${kind}.jpg`, mimeType: "image/jpeg",
    sha256: "0".repeat(64), bytes: 4, width: 100, height: 100, stampedAt: "2026-12-10T15:00:00Z", uploadedBy: U, sortOrder: index,
  })))

  // Pauta histórica del 15-10 con mecánico, observación y detalle por ítem.
  await testDb.insert(schema.mantHistoricalScheduleChecks).values({
    sourceKey: "pauta-hist-1", fingerprint: "fp-p1", sourceFile: "consolidado.xlsx", sourceSheet: "PAUTAS_PREVENTIVAS", sourceRow: 3,
    submittedAt: "2026-10-16 10:00:00", performedOn: "2026-10-15", formKind: "CAMIONES", scheduleLabel: "40.000 KM",
    equipmentText: "KA-H / HIST-01", vehicleId: V.hist, equipmentMatch: "linked", worksiteText: "Faena Looker", worksiteId: WS,
    reading: 145_000, doneCount: 39, notDoneCount: 1, notApplicableCount: 9, compliance: 0.975,
    mechanic: "Javier Roa", observations: "Cambio de refrigerante pendiente", isTest: false, fields: [], importedBy: U,
    // Sólo el enlace de filtros: sin sticker, la pauta cuenta como de fotos incompletas.
    filtersPhotoUrl: "https://drive.google.com/open?id=filtros-1",
  })
  await testDb.insert(schema.mantHistoricalScheduleItems).values([
    { sourceKey: "item-h-1", checkSourceKey: "pauta-hist-1", itemName: "Cambio aceite motor", result: "realizado", sortOrder: 0 },
    { sourceKey: "item-h-2", checkSourceKey: "pauta-hist-1", itemName: "Revisión frenos", result: "no_realizado", sortOrder: 1 },
    { sourceKey: "item-h-3", checkSourceKey: "pauta-hist-1", itemName: "Revisión ABS", result: "no_aplica", sortOrder: 2 },
  ])

  // Pauta publicada para el equipo nativo: la usa `loadFleet` para calcular A, B y la próxima.
  await testDb.insert(schema.mantSchedules).values({ id: "s-looker", name: "Camiones", nameKey: "camiones-looker", unit: "km", version: 1 })
  await testDb.insert(schema.mantScheduleVersions).values({
    scheduleId: "s-looker",
    version: 1,
    snapshot: {
      id: "s-looker", name: "Camiones", unit: "km", version: 1, intervals: [10_000, 40_000], groups: [], brandRules: [],
    },
    summary: "Pauta de prueba",
    createdBy: U,
  })
  await testDb.update(schema.mantEquipmentProfiles).set({ scheduleId: "s-looker" }).where(eq(schema.mantEquipmentProfiles.vehicleId, V.rec))

  // Una máquina por horas con su pauta (300 h y 900 h): sirve para ver que Camiones no la ofrece.
  await testDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-looker-h", slug: "looker-h", name: "Excavadora", category: "heavy", defaultMeterType: "hour_meter", defaultPerformanceUnit: "liters_per_hour" })
  await testDb.insert(schema.fuelVehicles).values({ id: V.hours, code: "TO-H", plate: "HRS-01", type: "Excavadora", equipmentTypeId: "fet-looker-h", worksiteId: WS, model: "D4", year: 2020, brand: "Caterpillar" })
  await testDb.insert(schema.mantEquipmentProfiles).values({ vehicleId: V.hours, brandId: "b-looker" })
  await testDb.insert(schema.mantSchedules).values({ id: "s-looker-h", name: "Maquinaria", nameKey: "maquinaria-looker", unit: "h", version: 1 })
  await testDb.insert(schema.mantScheduleVersions).values({
    scheduleId: "s-looker-h",
    version: 1,
    snapshot: { id: "s-looker-h", name: "Maquinaria", unit: "h", version: 1, intervals: [300, 900], groups: [], brandRules: [] },
    summary: "Pauta de máquinas de prueba",
    createdBy: U,
  })
  await testDb.update(schema.mantEquipmentProfiles).set({ scheduleId: "s-looker-h" }).where(eq(schema.mantEquipmentProfiles.vehicleId, V.hours))
}

/** La pestaña Correctivo como la arma la página: contexto desde la URL y todos sus bloques con los filtros que cada uno aplica. */
export async function correctiveTab(raw: Record<string, string>, seriesLimit?: number) {
  // Imports diferidos: el `vi.mock("@/db")` del archivo que llama ya está izado cuando estos módulos se cargan.
  const { loadLookerContext } = await import("@/lib/services/mantencion/looker/resolve")
  const { loadCorrectiveTabData } = await import("@/lib/services/mantencion/looker/corrective-tab-data")
  const { loadCorrectivePage } = await import("@/lib/services/mantencion/looker/corrective")
  const context = await loadLookerContext(GLOBAL, { pestana: "correctivo", ...raw }, raw.hasta ?? "2026-12-31")
  const data = await loadCorrectiveTabData(
    GLOBAL,
    context,
    () => loadCorrectivePage(GLOBAL, context.filters, context.cross),
    seriesLimit === undefined ? {} : { seriesLimit },
  )
  return { context, ...data }
}
