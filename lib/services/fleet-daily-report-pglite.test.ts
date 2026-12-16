import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq, gte, lt } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { renderFleetDailyReport } from "./fleet-daily-report-format"
import { ONWAY_EXPECTED_CRON_RUNS_PER_DAY } from "@/lib/fleet/sync-coverage"
import { addDaysToPlainDate, chileDayStartInstant, formatDate } from "@/lib/utils"

/**
 * Informe diario de flota (`runFleetDailyReport` / `buildFleetDailyReportModel`):
 * ventana D-1 en hora de Chile, destinatarias `jefa_chome` globales activas,
 * dedupe por día en `system_settings`, cobertura, excesos clasificados por texto,
 * salida de ruta habitual por historial, ralentí VisionLink, resumen operativo y
 * exclusiones (uso personal, equipos inactivos, otra faena).
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
vi.mock("@/db", () => ({ get db() { return g.__db } }))
vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  getAppBaseUrl: vi.fn(() => "https://app.chome.test"),
}))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: mocks.sendEmail,
  getAppBaseUrl: mocks.getAppBaseUrl,
}))

const {
  buildFleetDailyReportModel,
  getFleetDailyReportLastRun,
  runFleetDailyReport,
  sendFleetDailyReportPreview,
} = await import("./fleet-daily-report")
const { getFleetReportSettings, updateFleetReportSettings } = await import("@/lib/settings/fleet-report")

const NOW = new Date("2026-12-15T10:00:00.000Z") // 07:00 America/Santiago
const REPORT_DAY = "2026-12-14"
const PREVIOUS_COVERAGE_DAYS = Array.from({ length: 7 }, (_, index) =>
  addDaysToPlainDate(REPORT_DAY, index - 7),
)
const COVERAGE_RUN_STATUS = "partial"

const WS_A = "ws-report-a"
const WS_B = "ws-report-b"
const EQ_TYPE = "eq-type-report"
const PRODUCT = "prod-report-diesel"

const USER_JEFA = "user-jefa"
const USER_JEFA_OPT_OUT = "user-jefa-optout"
const USER_JEFA_INACTIVE = "user-jefa-inactive"
const USER_OTRA = "user-operadora"
const ROLE_JEFA = "role-jefa-chome"
const ROLE_OTRA = "role-operadora"

const WORKER_ANA = "worker-ana"
const MAPPING_ANA = "mapping-ana"

const V1 = "veh-report-ka1"
const V2 = "veh-report-kb2"
const V3 = "veh-report-kc3"
const V4 = "veh-report-kd4"
const V_INACTIVE = "veh-report-ke5"

const RUN_ONWAY = "run-onway-report"
const RUN_WIALON = "run-wialon-report"

const FETCHED_AT = "2026-12-15T09:00:00.000Z"
const RUN_ONWAY_STARTED = "2026-12-15T09:00:00.000Z"
const RUN_ONWAY_FINISHED = "2026-12-15T09:05:00.000Z"
const RUN_WIALON_STARTED = "2026-12-15T09:10:00.000Z"
const RUN_WIALON_FINISHED = "2026-12-15T09:12:00.000Z"

const BASE_LAT = -33.0
const BASE_LON = -71.5
const BASE2_LAT = -34.6
const BASE2_LON = -71.2
const BASE3_LAT = -35.0
const BASE3_LON = -71.0
const BASELINE_DAYS = ["2026-11-16", "2026-11-20", "2026-11-24", "2026-11-28", "2026-12-02"]

/** Instante ISO de una hora de pared de Chile, sin depender del offset del proceso. */
function atChile(day: string, hours: number, minutes = 0): string {
  return new Date(
    Date.parse(chileDayStartInstant(day)) + (hours * 60 + minutes) * 60_000,
  ).toISOString()
}

function coverageRunRowsForDay(day: string): Array<typeof schema.fleetGpsSyncRuns.$inferInsert> {
  return Array.from({ length: ONWAY_EXPECTED_CRON_RUNS_PER_DAY }, (_, index) => {
    const startedAt = atChile(day, Math.floor(index / 12), (index % 12) * 5)
    return {
      id: `run-cov-${day}-${String(index).padStart(3, "0")}`,
      provider: "onway" as const,
      trigger: "cron" as const,
      status: COVERAGE_RUN_STATUS,
      startedAt,
      finishedAt: new Date(Date.parse(startedAt) + 30_000).toISOString(),
    }
  })
}

async function setCoverageDayStatus(day: string, status: string) {
  await testDb
    .update(schema.fleetGpsSyncRuns)
    .set({ status })
    .where(and(
      eq(schema.fleetGpsSyncRuns.provider, "onway"),
      eq(schema.fleetGpsSyncRuns.trigger, "cron"),
      gte(schema.fleetGpsSyncRuns.startedAt, chileDayStartInstant(day)),
      lt(schema.fleetGpsSyncRuns.startedAt, chileDayStartInstant(addDaysToPlainDate(day, 1))),
    ))
}

function hasLabel(labels: readonly string[], code: string): boolean {
  return labels.some((label) => label.includes(code))
}

let historySeq = 0
function historyPoint(
  vehicleId: string,
  worksiteId: string,
  occurredAt: string,
  latitude: number,
  longitude: number,
  driverMappingId: string | null = null,
) {
  historySeq += 1
  return {
    id: `gps-history-${historySeq}`,
    provider: "onway",
    externalDeviceId: `dev-${vehicleId}`,
    externalPointKey: `pt-${historySeq}`,
    vehicleId,
    worksiteId,
    driverMappingId,
    occurredAt,
    latitude,
    longitude,
    speedKph: 10,
  }
}

let alertSeq = 0
function gpsAlert(
  vehicleId: string,
  worksiteId: string,
  occurredAt: string,
  title: string,
  overrides: Partial<typeof schema.fleetGpsAlerts.$inferInsert> = {},
): typeof schema.fleetGpsAlerts.$inferInsert {
  alertSeq += 1
  return {
    id: `gps-alert-${alertSeq}`,
    provider: "onway",
    externalDeviceId: `dev-${vehicleId}`,
    externalEventKey: `event-${alertSeq}`,
    vehicleId,
    worksiteId,
    alertType: "1",
    title,
    occurredAt,
    ...overrides,
  }
}

let tripSeq = 0
function gpsTrip(
  vehicleId: string,
  worksiteId: string,
  startedAt: string,
  durationMinutes: number,
  distanceKm: number,
  overrides: Partial<typeof schema.fleetGpsTrips.$inferInsert> = {},
): typeof schema.fleetGpsTrips.$inferInsert {
  tripSeq += 1
  return {
    id: `gps-trip-${tripSeq}`,
    provider: "onway",
    externalDeviceId: `dev-${vehicleId}`,
    externalTripKey: `trip-${tripSeq}`,
    vehicleId,
    worksiteId,
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + durationMinutes * 60_000).toISOString(),
    distanceKm,
    ...overrides,
  }
}

let submissionSeq = 0
function taeSubmission(
  vehicleId: string | null,
  liters: number,
  loadedAt: string,
): typeof schema.fuelTaeSubmissions.$inferInsert {
  submissionSeq += 1
  return {
    id: `sub-report-${submissionSeq}`,
    clientSubmissionId: `client-sub-report-${submissionSeq}`,
    publicResultToken: `token-sub-report-${submissionSeq}`,
    source: "public_pwa",
    worksiteId: WS_A,
    vehicleId,
    productId: PRODUCT,
    equipmentCodeSnapshot: vehicleId ? "KA-1" : "SIN-EQUIPO",
    loadedAt,
    submittedAt: loadedAt,
    driverNameSnapshot: "Ana Pérez",
    supervisorNameSnapshot: "Supervisor Faena",
    meterType: "hour_meter",
    liters,
  }
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

  await testDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena Norte", code: "FN-001" },
    { id: WS_B, name: "Faena Sur", code: "FS-002" },
  ])

  await testDb.insert(schema.fuelEquipmentTypes).values({
    id: EQ_TYPE,
    slug: "camion-reporte",
    name: "Camión",
    category: "truck",
    defaultMeterType: "odometer",
    defaultPerformanceUnit: "km_per_liter",
  })

  await testDb.insert(schema.fuelProducts).values({
    id: PRODUCT,
    code: "DIESEL-REPORT",
    name: "Diésel",
    category: "diesel",
  })

  await testDb.insert(schema.workers).values({
    id: WORKER_ANA,
    rut: "11111111-1",
    firstName: "Ana",
    lastName: "Pérez",
    worksiteId: WS_A,
  })

  await testDb.insert(schema.users).values([
    {
      id: USER_JEFA,
      name: "Jefa Chome",
      email: "jefa@example.cl",
      hashedPassword: "x",
      isActive: true,
      emailNotifications: true,
    },
    {
      id: USER_JEFA_OPT_OUT,
      name: "Jefa Sin Correo",
      email: "jefa-optout@example.cl",
      hashedPassword: "x",
      isActive: true,
      emailNotifications: false,
    },
    {
      id: USER_JEFA_INACTIVE,
      name: "Jefa Inactiva",
      email: "jefa-inactiva@example.cl",
      hashedPassword: "x",
      isActive: false,
      emailNotifications: true,
    },
    {
      id: USER_OTRA,
      name: "Operadora",
      email: "operadora@example.cl",
      hashedPassword: "x",
      isActive: true,
      emailNotifications: true,
    },
  ])

  await testDb.insert(schema.roles).values([
    { id: ROLE_JEFA, name: "jefa_chome", label: "Jefa Chome", isGlobal: true },
    { id: ROLE_OTRA, name: "operadora", label: "Operadora", isGlobal: false },
  ])

  await testDb.insert(schema.userRoles).values([
    { userId: USER_JEFA, roleId: ROLE_JEFA },
    { userId: USER_JEFA_OPT_OUT, roleId: ROLE_JEFA },
    { userId: USER_JEFA_INACTIVE, roleId: ROLE_JEFA },
    { userId: USER_OTRA, roleId: ROLE_OTRA },
  ])

  const vehicleDefaults = {
    type: "camion",
    equipmentTypeId: EQ_TYPE,
    meterType: "odometer",
    performanceUnit: "km_per_liter",
  } as const
  await testDb.insert(schema.fuelVehicles).values([
    {
      ...vehicleDefaults,
      id: V1,
      plate: "AA0001",
      code: "KA-1",
      worksiteId: WS_A,
      serialNumber: "SER-REPORT-001",
      isActive: true,
    },
    {
      ...vehicleDefaults,
      id: V2,
      plate: "BB0002",
      code: "KB-2",
      worksiteId: WS_B,
      serialNumber: "SER-REPORT-002",
      isActive: true,
    },
    {
      ...vehicleDefaults,
      id: V3,
      plate: "CC0003",
      code: "KC-3",
      worksiteId: WS_A,
      isActive: true,
    },
    {
      ...vehicleDefaults,
      id: V4,
      plate: "DD0004",
      code: "KD-4",
      worksiteId: WS_B,
      isActive: true,
    },
    {
      ...vehicleDefaults,
      id: V_INACTIVE,
      plate: "EE0005",
      code: "KE-5",
      worksiteId: WS_A,
      isActive: false,
    },
  ])

  await testDb.insert(schema.fleetGpsDriverMappings).values({
    id: MAPPING_ANA,
    provider: "onway",
    externalDriverHash: "hash-driver-ana-report",
    externalDriverCiphertext: "cipher-driver-ana-report",
    displayNameCiphertext: "display-driver-ana-report",
    workerId: WORKER_ANA,
    mappedByUserId: USER_JEFA,
    isActive: true,
  })

  await testDb.insert(schema.fleetGpsSyncRuns).values([
    {
      id: RUN_ONWAY,
      provider: "onway",
      trigger: "cron",
      status: "success",
      startedAt: RUN_ONWAY_STARTED,
      finishedAt: RUN_ONWAY_FINISHED,
    },
    {
      id: RUN_WIALON,
      provider: "wialon",
      trigger: "cron",
      status: "partial",
      errorCode: "WIALON_PARTIAL",
      startedAt: RUN_WIALON_STARTED,
      finishedAt: RUN_WIALON_FINISHED,
    },
  ])
  // 288 corridas cron completadas (`partial`) por cada uno de los 7 días previos:
  // así todos los días quedan cubiertos sobre el umbral del 50 % (144).
  for (const day of PREVIOUS_COVERAGE_DAYS) {
    await testDb.insert(schema.fleetGpsSyncRuns).values(coverageRunRowsForDay(day))
  }

  await testDb.insert(schema.fleetGpsDeviceLinks).values([
    {
      id: "link-report-v1",
      provider: "onway",
      externalDeviceId: `dev-${V1}`,
      status: "linked",
      vehicleId: V1,
    },
    {
      id: "link-report-v2",
      provider: "onway",
      externalDeviceId: `dev-${V2}`,
      status: "linked",
      vehicleId: V2,
    },
    {
      id: "link-report-v3",
      provider: "onway",
      externalDeviceId: `dev-${V3}`,
      status: "linked",
      vehicleId: V3,
    },
  ])

  const positionBase = {
    provider: "onway",
    externalGroupId: "group-report",
    sourcePlate: "AA0001",
    normalizedPlate: "AA0001",
    latitude: BASE_LAT,
    longitude: BASE_LON,
    speedKph: 0,
    headingDegrees: 0,
    ignition: true,
    syncRunId: RUN_ONWAY,
  } as const
  await testDb.insert(schema.fleetGpsLatestPositions).values([
    {
      ...positionBase,
      id: "pos-report-v1",
      externalDeviceId: `dev-${V1}`,
      vehicleId: V1,
      worksiteId: WS_A,
      gpsReportedAt: "2026-12-15T08:00:00.000Z",
      observedAt: "2026-12-15T08:01:00.000Z",
      driverMappingId: MAPPING_ANA,
    },
    {
      ...positionBase,
      id: "pos-report-v2",
      externalDeviceId: `dev-${V2}`,
      vehicleId: V2,
      worksiteId: WS_B,
      sourcePlate: "BB0002",
      normalizedPlate: "BB0002",
      // Sin gpsReportedAt: el umbral usa observedAt como respaldo.
      gpsReportedAt: null,
      observedAt: "2026-12-13T08:00:00.000Z",
    },
    {
      ...positionBase,
      id: "pos-report-v3",
      externalDeviceId: `dev-${V3}`,
      vehicleId: V3,
      worksiteId: WS_A,
      sourcePlate: "CC0003",
      normalizedPlate: "CC0003",
      gpsReportedAt: "2026-12-15T09:00:00.000Z",
      observedAt: "2026-12-15T09:00:00.000Z",
    },
  ])

  const historyRows: Array<typeof schema.fleetGpsPositionHistory.$inferInsert> = []
  // v1: base de 5 días hábiles de historial cerca de BASE y desvío el día reportado.
  for (const day of BASELINE_DAYS) {
    historyRows.push(historyPoint(V1, WS_A, atChile(day, 12), BASE_LAT, BASE_LON, MAPPING_ANA))
  }
  historyRows.push(
    historyPoint(V1, WS_A, atChile(REPORT_DAY, 10, 0), -33.03, BASE_LON, MAPPING_ANA),
    historyPoint(V1, WS_A, atChile(REPORT_DAY, 10, 4), -33.041, BASE_LON, MAPPING_ANA),
    historyPoint(V1, WS_A, atChile(REPORT_DAY, 10, 7), -33.04, BASE_LON, MAPPING_ANA),
  )
  // v3: historial suficiente y puntos fuera, pero está en uso personal el día reportado.
  for (const day of BASELINE_DAYS) {
    historyRows.push(historyPoint(V3, WS_A, atChile(day, 12), BASE2_LAT, BASE2_LON))
  }
  historyRows.push(
    historyPoint(V3, WS_A, atChile(REPORT_DAY, 10, 0), BASE2_LAT - 0.04, BASE2_LON),
    historyPoint(V3, WS_A, atChile(REPORT_DAY, 10, 5), BASE2_LAT - 0.04, BASE2_LON),
    historyPoint(V3, WS_A, atChile(REPORT_DAY, 10, 10), BASE2_LAT - 0.04, BASE2_LON),
  )
  // v2: 5 días de historial, pero en OTRA faena (su estadía del día es WS_B).
  for (const day of BASELINE_DAYS) {
    historyRows.push(historyPoint(V2, WS_A, atChile(day, 12), BASE3_LAT, BASE3_LON))
  }
  await testDb.insert(schema.fleetGpsPositionHistory).values(historyRows)

  const reportDayAlerts: Array<typeof schema.fleetGpsAlerts.$inferInsert> = [
    gpsAlert(
      V1,
      WS_A,
      atChile(REPORT_DAY, 8, 30),
      "El dispositivo KA-1 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
      {
        speedKph: 68,
        latitude: -33.03,
        longitude: BASE_LON,
        processingStatus: "new",
        driverMappingId: MAPPING_ANA,
      },
    ),
    gpsAlert(
      V1,
      WS_A,
      atChile(REPORT_DAY, 8, 32),
      "El dispositivo KA-1 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
      {
        speedKph: 72,
        latitude: -33.031,
        longitude: BASE_LON,
        driverMappingId: MAPPING_ANA,
      },
    ),
    gpsAlert(
      V2,
      WS_B,
      atChile(REPORT_DAY, 9, 15),
      "El dispositivo KB-2 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
      { speedKph: 55, processingStatus: "actioned" },
    ),
    gpsAlert(
      V2,
      WS_B,
      atChile(REPORT_DAY, 9, 16),
      "El dispositivo KB-2 excedió el límite de velocidad 30 km/h dentro de zona VELOCIDAD ACCESO CT CABBRERO VELOCIDAD BIODIVERSA",
      { speedKph: 62 },
    ),
    gpsAlert(V2, WS_B, atChile(REPORT_DAY, 9, 20), "El dispositivo KB-2 frenó bruscamente"),
    gpsAlert(V1, WS_A, atChile(REPORT_DAY, 9, 30), "El dispositivo KA-1 detectó baches en la vía"),
    gpsAlert(V1, WS_A, atChile(REPORT_DAY, 9, 40), "Inicio de ralentí, dispositivo KA-1"),
    gpsAlert(V1, WS_A, atChile(REPORT_DAY, 9, 45), "El vehículo KA-1 fue apagado"),
    // v3 está en uso personal: no debe sumar.
    gpsAlert(
      V3,
      WS_A,
      atChile(REPORT_DAY, 9, 50),
      "El dispositivo KC-3 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
      { speedKph: 80 },
    ),
    // Equipo inactivo: fuera de la flota.
    gpsAlert(
      V_INACTIVE,
      WS_A,
      atChile(REPORT_DAY, 9, 55),
      "El dispositivo KE-5 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
      { speedKph: 90 },
    ),
  ]
  // Un episodio por cada uno de los 7 días previos (D-7..D-1) → promedio diario = 1.
  // El día con dos alertas a 2 min (offset 3) sigue siendo un solo episodio (hueco ≤5 min).
  for (let offset = 7; offset >= 1; offset -= 1) {
    const day = new Date(Date.parse(`${REPORT_DAY}T00:00:00Z`) - offset * 86_400_000)
      .toISOString()
      .slice(0, 10)
    reportDayAlerts.push(
      gpsAlert(
        V1,
        WS_A,
        atChile(day, 10),
        "El dispositivo KA-1 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
        { speedKph: 65 },
      ),
    )
    if (offset === 3) {
      reportDayAlerts.push(
        gpsAlert(
          V1,
          WS_A,
          atChile(day, 10, 2),
          "El dispositivo KA-1 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
          { speedKph: 66 },
        ),
      )
    }
  }
  // Un exceso fuera de la ventana de 7 días previos no debe entrar al promedio.
  reportDayAlerts.push(
    gpsAlert(
      V1,
      WS_A,
      atChile("2026-12-06", 10),
      "El dispositivo KA-1 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
      { speedKph: 65 },
    ),
  )
  await testDb.insert(schema.fleetGpsAlerts).values(reportDayAlerts)

  await testDb.insert(schema.fleetGpsTrips).values([
    gpsTrip(V1, WS_A, atChile(REPORT_DAY, 8, 0), 30, 12.5, {
      driverMappingId: MAPPING_ANA,
    }),
    // v3 en uso personal: no suma.
    gpsTrip(V3, WS_A, atChile(REPORT_DAY, 9, 0), 30, 50),
    // Equipo inactivo: no suma.
    gpsTrip(V_INACTIVE, WS_A, atChile(REPORT_DAY, 9, 0), 30, 20),
    // Día anterior: fuera de la ventana del informe.
    gpsTrip(V1, WS_A, atChile("2026-12-13", 8, 0), 30, 9),
  ])

  await testDb.insert(schema.fuelTelemetryDaily).values([
    {
      id: "telemetry-v1-day",
      vehicleId: V1,
      source: "visionlink-api",
      day: REPORT_DAY,
      month: "2026-12",
      operatingHours: 10,
      idleHours: 2.5,
      litersIdle: 6.25,
    },
    {
      id: "telemetry-v2-day",
      vehicleId: V2,
      source: "visionlink-api",
      day: REPORT_DAY,
      month: "2026-12",
      operatingHours: 8,
      idleHours: 1.5,
    },
    {
      // Otra fuente: no entra al ralentí VisionLink API.
      id: "telemetry-v1-other-source",
      vehicleId: V1,
      source: "visionlink",
      day: REPORT_DAY,
      month: "2026-12",
      operatingHours: 20,
      idleHours: 10,
    },
  ])

  await testDb.insert(schema.fuelTelemetryFetches).values([
    { vehicleId: V1, day: REPORT_DAY, dailyFetchedAt: FETCHED_AT, segmentsFetchedAt: FETCHED_AT },
    { vehicleId: V2, day: REPORT_DAY, dailyFetchedAt: FETCHED_AT },
  ])

  // Dos bases distintas. KA-1 tiene turnos y telemetría horaria, KB-2 sólo utilización.
  await testDb.insert(schema.workers).values({
    id: "worker-juan", rut: "22222222-2", firstName: "Juan", lastName: "Ríos", worksiteId: WS_A,
  })
  const shift = (id: string, vehicleId: string, shiftDate: string, startHour = 6, endHour = 14) => ({
    id, vehicleId, shiftDate, startHour, endHour,
    operatorWorkerId: WORKER_ANA, operatorNameSnapshot: "Ana Pérez",
    createdBy: USER_JEFA, updatedBy: USER_JEFA,
  })
  const hours = (day: string, start: number, length: number, idleSeconds: number) =>
    Array.from({ length }, (_, i) => ({
      day, vehicleId: V1, source: "visionlink-api", hour: start + i, idleSeconds, workingSeconds: 3600 - idleSeconds,
    }))
  const history = [900, 1800, 1200, 1440, 1350, 0, 1800, 0, 1200, 1440, 1800, 1620, 900]
    .map((idle, i) => ({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, idle }))
  const used = history.filter(row => row.idle > 0)
  await testDb.insert(schema.fuelTelemetryDaily).values(used.map(({ day, idle }) => ({
    id: "idle-" + day, vehicleId: V1, day, source: "visionlink-api", month: "2026-12",
    operatingHours: 6, idleHours: idle / 600, litersIdle: idle / 240,
  })))
  // El uso personal de KC-3 es sólo el 14. Su uso anterior sí entra en la serie diaria de faena.
  await testDb.insert(schema.fuelTelemetryDaily).values([...history.map(r => r.day), REPORT_DAY].map(day => ({
    id: "daily-kc-" + day, vehicleId: V3, day, source: "visionlink-api", month: "2026-12",
    operatingHours: 4, idleHours: 1, litersIdle: 3,
  })))
  await testDb.insert(schema.fuelTelemetryFetches).values([
    ...history.map(({ day }) => ({ day, vehicleId: V1, dailyFetchedAt: FETCHED_AT, segmentsFetchedAt: FETCHED_AT })),
    { day: "2026-12-15", vehicleId: V1, segmentsFetchedAt: NOW.toISOString() },
  ])
  await testDb.insert(schema.fuelTelemetryHourly).values([
    ...used.flatMap(({ day, idle }) => hours(day, 6, 6, idle)),
    ...hours(REPORT_DAY, 6, 6, 1350), ...hours(REPORT_DAY, 14, 3, 0),
    ...hours(REPORT_DAY, 22, 1, 900), ...hours("2026-12-15", 0, 4, 1800),
  ])
  await testDb.insert(schema.fleetOperationShifts).values([
    ...used.map(({ day }) => shift("shift-" + day, V1, day)),
    shift("morning", V1, REPORT_DAY),
    { ...shift("night", V1, REPORT_DAY, 22, 6), operatorWorkerId: "worker-juan", operatorNameSnapshot: "Juan Ríos" },
    shift("pending", V4, REPORT_DAY, 14, 22),
    shift("personal", V3, REPORT_DAY),
    shift("inactive", V_INACTIVE, REPORT_DAY),
  ])

  const submissionValid = taeSubmission(V1, 120.5, atChile(REPORT_DAY, 10))
  const submissionVoid = taeSubmission(V1, 80, atChile(REPORT_DAY, 11))
  const submissionNoVehicle = taeSubmission(null, 30, atChile(REPORT_DAY, 12))
  await testDb.insert(schema.fuelTaeSubmissions).values([
    submissionValid,
    submissionVoid,
    submissionNoVehicle,
  ])

  await testDb.insert(schema.fuelEquipmentLoads).values([
    {
      id: "load-report-valid",
      source: "field",
      taeSubmissionId: submissionValid.id,
      vehicleId: V1,
      worksiteId: WS_A,
      occurredAt: atChile(REPORT_DAY, 10),
      month: "2026-12",
      liters: 120.5,
      reviewStatus: "ok",
    },
    {
      id: "load-report-voided",
      source: "field",
      taeSubmissionId: submissionVoid.id,
      vehicleId: V1,
      worksiteId: WS_A,
      occurredAt: atChile(REPORT_DAY, 11),
      month: "2026-12",
      liters: 80,
      reviewStatus: "ok",
      voidedAt: atChile(REPORT_DAY, 15),
      voidReason: "Carga anulada para la prueba",
    },
    {
      id: "load-report-no-vehicle",
      source: "field",
      taeSubmissionId: submissionNoVehicle.id,
      vehicleId: null,
      worksiteId: WS_A,
      occurredAt: atChile(REPORT_DAY, 12),
      month: "2026-12",
      liters: 30,
      reviewStatus: "ok",
    },
  ])

  await testDb.insert(schema.fuelVehiclePersonalUsePeriods).values({
    id: "personal-use-v3",
    vehicleId: V3,
    startedOn: REPORT_DAY,
    endedOn: REPORT_DAY,
    note: "Uso personal de prueba",
    createdByUserId: USER_JEFA,
  })
}, 120_000)

describe("buildFleetDailyReportModel", () => {
  it("arma cobertura, excesos, ruta, ralentí y resumen operativo del día anterior en Chile", async () => {
    const model = await buildFleetDailyReportModel({ now: NOW })

    expect(Date.parse(model.generatedAt)).toBeGreaterThanOrEqual(NOW.getTime() - 1_000)
    expect(Date.parse(model.generatedAt)).toBeLessThanOrEqual(NOW.getTime() + 1_000)

    // ── Cobertura ────────────────────────────────────────────────────────────
    expect(model.coverage.reportDay).toBe(REPORT_DAY)
    expect(model.coverage.activeVehicles).toBe(4)
    expect(model.coverage.onwayVehicles).toBe(3)
    expect(model.coverage.visionlinkVehicles).toBe(2)
    expect(model.coverage.routeEvaluatedVehicles).toBe(1)
    expect(model.coverage.visionlinkSyncRan).toBe(true)
    expect(model.coverage.syncRuns).toHaveLength(2)
    const onwayRun = model.coverage.syncRuns.find((run) => /onway/i.test(run.provider))
    const wialonRun = model.coverage.syncRuns.find((run) => /wialon/i.test(run.provider))
    expect(onwayRun).toMatchObject({ status: "success", errorCode: null })
    expect(Date.parse(onwayRun?.startedAt ?? "")).toBe(Date.parse(RUN_ONWAY_STARTED))
    expect(Date.parse(onwayRun?.finishedAt ?? "")).toBe(Date.parse(RUN_ONWAY_FINISHED))
    expect(wialonRun).toMatchObject({ status: "partial", errorCode: "WIALON_PARTIAL" })
    expect(Date.parse(wialonRun?.startedAt ?? "")).toBe(Date.parse(RUN_WIALON_STARTED))

    // ── Excesos de velocidad ────────────────────────────────────────────────
    const speeding = model.speeding
    expect(speeding.totalEpisodes).toBe(2)
    expect(speeding.totalAlerts).toBe(4)
    expect(speeding.episodes).toHaveLength(2)
    expect(speeding.previous7DayDailyAverage).toBeCloseTo(1, 5)
    expect(speeding.previous7DayCoverage).toEqual({
      coveredDays: 7,
      totalDays: 7,
      excludedDays: [],
    })
    expect(speeding.coveredVehicles).toBe(3)
    expect(speeding.totalActiveVehicles).toBe(4)
    expect(speeding.uncoveredVehicles).toBe(1)

    const episodeKa1 = speeding.episodes.find((episode) => episode.vehicleLabel.includes("KA-1"))
    expect(episodeKa1).toBeDefined()
    expect(episodeKa1!.title).toBe(
      "El dispositivo KA-1 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
    )
    expect(Date.parse(episodeKa1!.startedAt)).toBe(Date.parse(atChile(REPORT_DAY, 8, 30)))
    expect(Date.parse(episodeKa1!.endedAt)).toBe(Date.parse(atChile(REPORT_DAY, 8, 32)))
    expect(episodeKa1!.durationMinutes).toBe(2)
    expect(episodeKa1!.driverName).toBe("Ana Pérez")
    expect(episodeKa1!.worksiteName).toBe("Faena Norte")
    expect(episodeKa1!.maxSpeedKph).toBe(72)
    expect(episodeKa1!.speedLimitKph).toBe(50)
    expect(episodeKa1!.overLimitKph).toBe(22)
    expect(episodeKa1!.alertCount).toBe(2)
    expect(episodeKa1!.mapUrl).toMatch(/google\.com\/maps/)
    expect(episodeKa1!.mapUrl).toContain("-33.031")

    const episodeKb2 = speeding.episodes.find((episode) => episode.vehicleLabel.includes("KB-2"))
    expect(episodeKb2).toBeDefined()
    expect(episodeKb2!.driverName).toBeNull()
    expect(episodeKb2!.worksiteName).toBe("Faena Sur")
    expect(Date.parse(episodeKb2!.startedAt)).toBe(Date.parse(atChile(REPORT_DAY, 9, 15)))
    expect(Date.parse(episodeKb2!.endedAt)).toBe(Date.parse(atChile(REPORT_DAY, 9, 16)))
    expect(episodeKb2!.durationMinutes).toBe(1)
    expect(episodeKb2!.maxSpeedKph).toBe(62)
    expect(episodeKb2!.speedLimitKph).toBe(30)
    expect(episodeKb2!.overLimitKph).toBe(32)
    expect(episodeKb2!.alertCount).toBe(2)
    expect(episodeKb2!.title).toContain("excedió el límite de velocidad 30 km/h")
    expect(episodeKb2!.mapUrl).toBeNull()

    // Uso personal (KC-3) e inactivo (KE-5) no aparecen en excesos.
    expect(speeding.episodes.some((episode) => episode.vehicleLabel.includes("KC-3"))).toBe(false)
    expect(speeding.episodes.some((episode) => episode.vehicleLabel.includes("KE-5"))).toBe(false)

    expect(speeding.topVehicles).toHaveLength(2)
    expect(speeding.topVehicles.every((item) => item.count === 1)).toBe(true)
    expect(speeding.topVehicles.some((item) => item.vehicleLabel.includes("KA-1"))).toBe(true)
    expect(speeding.topVehicles.some((item) => item.vehicleLabel.includes("KB-2"))).toBe(true)
    expect(speeding.topDrivers).toEqual([{ driverName: "Ana Pérez", count: 1 }])

    // ── Salida de ruta habitual ─────────────────────────────────────────────
    const route = model.route
    expect(route.parameters).toEqual({
      baselineDays: 30,
      distanceKm: 2,
      minMinutes: 5,
      minHistoryDays: 5,
    })
    expect(route.evaluatedVehicles).toBe(1)
    expect(route.totalActiveVehicles).toBe(4)
    expect(route.totalDeviations).toBe(1)
    expect(route.deviations).toHaveLength(1)

    const deviation = route.deviations[0]!
    expect(deviation.vehicleLabel).toContain("KA-1")
    expect(deviation.driverName).toBe("Ana Pérez")
    expect(deviation.worksiteName).toBe("Faena Norte")
    expect(Date.parse(deviation.startedAt)).toBe(Date.parse(atChile(REPORT_DAY, 10, 0)))
    expect(Date.parse(deviation.endedAt)).toBe(Date.parse(atChile(REPORT_DAY, 10, 7)))
    expect(deviation.durationMinutes).toBeCloseTo(7, 5)
    expect(deviation.maxDistanceKm).toBeGreaterThan(4)
    expect(deviation.maxDistanceKm).toBeLessThan(5)
    expect(deviation.lastPositionUrl).toMatch(/google\.com\/maps/)
    expect(deviation.lastPositionUrl).toContain("-33.04")
    expect(deviation.farthest?.location).toContain("El Salto, Viña del Mar")
    expect(deviation.farthest?.mapUrl).toContain("-33.041,-71.5")
    expect(Date.parse(deviation.farthest!.occurredAt)).toBe(Date.parse(atChile(REPORT_DAY, 10, 4)))

    expect(route.notEvaluated).toHaveLength(3)
    const notEvaluatedReason = (code: string) =>
      route.notEvaluated.find((item) => item.vehicleLabel.includes(code))?.reason
    expect(notEvaluatedReason("KB-2")).toBe("sin_historial")
    expect(notEvaluatedReason("KC-3")).toBe("uso_personal")
    expect(notEvaluatedReason("KD-4")).toBe("sin_gps")
    expect(route.notEvaluated.some((item) => item.vehicleLabel.includes("KE-5"))).toBe(false)

    // ── Ralentí VisionLink ──────────────────────────────────────────────────
    const idle = model.idle
    expect(idle.hasData).toBe(true)
    expect(idle.operatingHours).toBe(18)
    expect(idle.idleHours).toBe(4)
    expect(idle.idlePct).toBeCloseTo((4 / 18) * 100, 2)
    expect(idle.vehiclesWithData).toBe(2)
    expect(idle.vehiclesFetched).toBe(2)
    expect(idle.totalActiveVehicles).toBe(4)
    expect(idle.detail?.target).toBe(0.3)
    const [north, south] = idle.detail!.sites
    expect(idle.detail!.sites).toHaveLength(2)
    expect(north).toMatchObject({ name: "Faena Norte", dailyPct: 0.25, dailyCodes: ["KA-1"] })
    expect(north!.shiftTotal).toMatchObject({ engineHours: 11, idleHours: 4.5, offHours: 5, liters: 6.25, partial: true })
    expect(north!.shiftTotal.idlePct).toBeCloseTo(4.5 / 11)
    expect(north!.gaps).toEqual([{ code: "KA-1", hours: 3, ranges: "14–17" }])
    expect(north!.shifts[1]).toMatchObject({ window: "22–06", name: "Juan Ríos", liters: 0.625, partial: true })
    expect(north!.equipment[0]).toMatchObject({ name: "KA-1", engineHours: 76, partial: false })
    expect(north!.operators[0]).toMatchObject({ name: "Ana Pérez", count: 12 })
    expect(north!.excluded).toEqual([])
    expect(north!.usageCodes).toEqual(["KA-1", "KC-3"])
    expect(north!.usage.at(-1)?.cumulative).toBeCloseTo((north!.equipmentTotal.idleHours + 13) / (76 + 13 * 4))
    expect(north!.hourly.at(-1)?.cumulative).toBeCloseTo(north!.equipmentTotal.idlePct!)
    expect(south).toMatchObject({ name: "Faena Sur", dailyPct: 1.5 / 8, shifts: [] })
    expect(south!.excluded).toMatchObject([{ code: "KD-4", shift: "14–22", reason: "Sin telemetría" }])
    expect(idle.topVehicles).toHaveLength(2)
    expect(idle.topVehicles[0]!.vehicleLabel).toContain("KA-1")
    expect(idle.topVehicles[0]!.idleHours).toBe(2.5)
    expect(idle.topVehicles[0]!.operatingHours).toBe(10)
    expect(idle.topVehicles[0]!.idlePct).toBeCloseTo(25, 2)
    expect(idle.topVehicles[1]!.vehicleLabel).toContain("KB-2")
    expect(idle.topVehicles[1]!.idleHours).toBe(1.5)
    expect(idle.topVehicles[1]!.operatingHours).toBe(8)
    expect(idle.topVehicles[1]!.idlePct).toBeCloseTo((1.5 / 8) * 100, 2)

    // ── Resumen operativo ───────────────────────────────────────────────────
    const op = model.operational
    expect(op.trips).toBe(1)
    expect(op.tripsKm).toBeCloseTo(12.5, 5)
    expect(op.alertCounts).toEqual({
      speeding: 4,
      harsh_driving: 1,
      pothole: 1,
      idle: 1,
    })
    // 120,5 L válidos + 30 L sin vehículo; la anulada (80 L) no suma.
    expect(op.fuelLiters).toBeCloseTo(150.5, 5)
    expect(op.fuelLoads).toBe(2)
    expect(op.fuelLoadsWithoutVehicle).toBe(1)

    expect(op.gpsSignalLost).toHaveLength(1)
    expect(op.gpsSignalLost[0]!.vehicleLabel).toContain("KB-2")
    expect(Date.parse(op.gpsSignalLost[0]!.lastReportAt ?? "")).toBe(
      Date.parse("2026-12-13T08:00:00.000Z"),
    )

    expect(op.gpsNoDevice).toHaveLength(1)
    expect(hasLabel(op.gpsNoDevice, "KD-4")).toBe(true)
    expect(hasLabel(op.gpsNoDevice, "KE-5")).toBe(false)

    expect(op.personalUse).toHaveLength(1)
    expect(hasLabel(op.personalUse, "KC-3")).toBe(true)

    expect(op.onwayCoveredVehicles).toBe(3)
    expect(op.totalActiveVehicles).toBe(4)
  })

  it("excluye del promedio los días previos sin cobertura suficiente", async () => {
    const excludedDay = "2026-12-11"
    const extraAlert = gpsAlert(
      V1,
      WS_A,
      atChile(excludedDay, 14),
      "El dispositivo KA-1 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
      { speedKph: 65 },
    )
    await testDb.insert(schema.fleetGpsAlerts).values(extraAlert)
    await setCoverageDayStatus(excludedDay, "failed")
    try {
      const model = await buildFleetDailyReportModel({ now: NOW })
      expect(model.speeding.previous7DayCoverage).toEqual({
        coveredDays: 6,
        totalDays: 7,
        excludedDays: [excludedDay],
      })
      expect(model.speeding.previous7DayDailyAverage).toBeCloseTo(1, 5)
      const { html, text } = renderFleetDailyReport(model, "https://app.chome.cl")
      for (const output of [html, text]) {
        expect(output).toContain("Promedio 6 días con cobertura: 1,0 episodios/día")
        expect(output).toContain(`Días excluidos del promedio: ${formatDate(excludedDay)}`)
        expect(output).toContain("Datos incompletos")
      }
    } finally {
      await testDb.delete(schema.fleetGpsAlerts).where(eq(schema.fleetGpsAlerts.id, extraAlert.id))
      await setCoverageDayStatus(excludedDay, COVERAGE_RUN_STATUS)
    }
  })

  it("deja el promedio en null cuando ningún día previo tiene cobertura", async () => {
    for (const day of PREVIOUS_COVERAGE_DAYS) await setCoverageDayStatus(day, "failed")
    try {
      const model = await buildFleetDailyReportModel({ now: NOW })
      expect(model.speeding.previous7DayDailyAverage).toBeNull()
      expect(model.speeding.previous7DayCoverage).toEqual({
        coveredDays: 0,
        totalDays: 7,
        excludedDays: PREVIOUS_COVERAGE_DAYS,
      })
      const { html, text } = renderFleetDailyReport(model, "https://app.chome.cl")
      for (const output of [html, text]) {
        expect(output).toContain("Sin base comparable: ningún día con cobertura completa")
        expect(output).toContain("Sin base comparable")
        expect(output).toContain("Datos incompletos")
        expect(output).toContain("Cobertura histórica insuficiente: 0 de 7 días previos con cobertura completa.")
      }
      expect(html).not.toContain("NaN")
    } finally {
      for (const day of PREVIOUS_COVERAGE_DAYS) {
        await setCoverageDayStatus(day, COVERAGE_RUN_STATUS)
      }
    }
  })

  it("trata la velocidad igual al límite como ausencia de exceso numérico", async () => {
    const equalLimitAlert = gpsAlert(
      V2,
      WS_B,
      atChile(REPORT_DAY, 11),
      "El dispositivo KB-2 ha excedido la velocidad en segmento vial, límite de 50 km/h.",
      { speedKph: 50 },
    )
    await testDb.insert(schema.fleetGpsAlerts).values(equalLimitAlert)
    try {
      const model = await buildFleetDailyReportModel({ now: NOW })
      const episode = model.speeding.episodes.find(
        (item) => Date.parse(item.startedAt) === Date.parse(atChile(REPORT_DAY, 11)),
      )
      expect(episode).toBeDefined()
      expect(episode!.overLimitKph).toBeNull()
      const { html, text } = renderFleetDailyReport(model, "https://app.chome.cl")
      expect(html).toContain("Velocidad máxima 50 km/h · Límite 50 km/h")
      expect(text).toContain("Exceso máximo: —")
      expect(text).not.toContain("Exceso máximo: 0")
    } finally {
      await testDb.delete(schema.fleetGpsAlerts).where(eq(schema.fleetGpsAlerts.id, equalLimitAlert.id))
    }
  })

  it("conserva litros diarios sin atribuir cero horas cuando solo se conoce el motor encendido", async () => {
    const model = await buildFleetDailyReportModel({ now: NOW })
    const equipment = model.idle.detail!.sites[0]!.equipment
    equipment.push({
      ...equipment[0]!, name: "CR-51", idleHours: 0, workingHours: 0, idlePct: null, liters: 344, excess: 0,
    })
    const { html, text } = renderFleetDailyReport(model, "https://app.chome.cl")
    for (const output of [html, text]) {
      expect(output).toContain("CR-51 · Motor encendido sin desglose horario")
      expect(output).toContain("344,0")
    }
    expect(text).toContain("Ralentí sin desglose · — | Litros en ralentí 344,0 · sobre meta —")
  })

  it("evalúa Wialon con historial y puntos del día, sin duplicar equipos con ambos proveedores", async () => {
    const position = {
      provider: "wialon", externalGroupId: "0", sourcePlate: "DD0004", normalizedPlate: "DD0004",
      latitude: BASE_LAT, longitude: BASE_LON, speedKph: 0, headingDegrees: 0, ignition: false,
      observedAt: NOW.toISOString(), syncRunId: RUN_WIALON,
    }
    const point = (time: string, lat: number) => ({
      ...historyPoint(V4, WS_B, time, lat, BASE_LON), provider: "wialon",
    })
    try {
      await testDb.insert(schema.fleetGpsLatestPositions).values([
        { ...position, id: "w4", externalDeviceId: "w4", vehicleId: V4, worksiteId: WS_B },
        { ...position, id: "w1", externalDeviceId: "w1", vehicleId: V1, worksiteId: WS_A },
      ])
      await testDb.insert(schema.fleetGpsPositionHistory).values(BASELINE_DAYS.map(day => point(atChile(day, 12), BASE_LAT)))
      const first = await buildFleetDailyReportModel({ now: NOW })
      expect(first.coverage).toMatchObject({ gpsVehicles: 4, wialonVehicles: 2, onwayVehicles: 3, routeEvaluatedVehicles: 1 })
      expect(first.route.notEvaluated).toContainEqual({ vehicleLabel: expect.stringContaining("KD-4"), reason: "sin_posiciones" })
      await testDb.insert(schema.fleetGpsPositionHistory).values([
        point(atChile(REPORT_DAY, 10, 0), -33.04), point(atChile(REPORT_DAY, 10, 7), -33.04),
      ])
      const second = await buildFleetDailyReportModel({ now: NOW })
      expect(second.route.evaluatedVehicles).toBe(2)
      expect(second.route.deviations.map(d => d.vehicleLabel)).toContainEqual(expect.stringContaining("KD-4"))
      expect(second.speeding).toEqual(first.speeding)
    } finally {
      await testDb.delete(schema.fleetGpsPositionHistory).where(eq(schema.fleetGpsPositionHistory.provider, "wialon"))
      await testDb.delete(schema.fleetGpsLatestPositions).where(eq(schema.fleetGpsLatestPositions.provider, "wialon"))
    }
  })

  it("informa ralentí sin dato cuando no hay marca de fetch diario de VisionLink", async () => {
    await testDb
      .update(schema.fuelTelemetryFetches)
      .set({ dailyFetchedAt: null })
      .where(eq(schema.fuelTelemetryFetches.day, REPORT_DAY))
    try {
      const model = await buildFleetDailyReportModel({ now: NOW })
      expect(model.coverage.visionlinkSyncRan).toBe(false)
      expect(model.idle.hasData).toBe(false)
      expect(model.idle.operatingHours).toBeNull()
      expect(model.idle.idleHours).toBeNull()
      expect(model.idle.idlePct).toBeNull()
      expect(model.idle.detail!.sites[0]!.dailyPct).toBeNull()
      expect(model.idle.detail!.sites[0]!.shiftTotal.idlePct).toBeCloseTo(4.5 / 11)
      expect(model.idle.detail!.sites[0]!.shiftTotal.liters).toBeNull()
    } finally {
      await testDb
        .update(schema.fuelTelemetryFetches)
        .set({ dailyFetchedAt: FETCHED_AT })
        .where(eq(schema.fuelTelemetryFetches.day, REPORT_DAY))
    }
  })
})

describe("runFleetDailyReport", () => {
  it("envía a la jefa activa, usa asunto/formato y deduplica el reenvío del mismo día", async () => {
    mocks.sendEmail.mockReset()
    mocks.sendEmail.mockResolvedValue({ sent: true })

    const first = await runFleetDailyReport({ now: NOW })
    expect(first.outcome).toBe("success")
    expect(first.reportDay).toBe(REPORT_DAY)
    expect(first.recipients).toBe(1)
    expect(first.sent).toBe(1)
    expect(first.failed).toBe(0)
    expect(first.skipped).toBe(0)

    expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    const message = mocks.sendEmail.mock.calls[0]![0] as {
      to: string
      subject: string
      html: string
      text: string
      attachments: Array<{ content: Buffer; contentId: string; filename: string }>
    }
    expect(message.attachments).toHaveLength(1)
    const logo = message.attachments[0]!
    expect(logo.filename).toBe("chome.png")
    expect(logo.content.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
    expect(message.html).toContain(`src="cid:${logo.contentId}"`)
    expect(message.html).not.toContain("data:image/")
    expect(message.to).toBe("jefa@example.cl")
    expect(message.subject).toBe(`Resumen diario de flota — ${formatDate(REPORT_DAY)}`)
    expect(message.subject).toBe("Resumen diario de flota — 14-12-2026")
    for (const section of [
      "Cobertura",
      "Excesos de velocidad",
      "Salida de ruta habitual",
      "Ralentí VisionLink",
      "Resumen operativo",
    ]) {
      expect(message.html).toContain(section)
    }
    expect(message.html).toContain("https://app.chome.test/flota/monitoreo")
    expect(message.html).toContain("https://app.chome.test/flota/indicadores")
    expect(message.html).toContain("KA-1")
    for (const part of [message.html, message.text]) {
      expect(part).toContain("Servicios Industriales Chome")
      expect(part).toContain("Promedio 7 días: 1,0 episodios/día")
      expect(part).not.toContain("Datos incompletos")
      expect(part).toContain("Avisos de sincronización")
      expect(part).toContain("El Salto, Viña del Mar")
      expect(part).toContain("https://www.google.com/maps?q=-33.041,-71.5")
      expect(part).toContain("Revisar turnos del 14-12-2026")
      expect(part).toContain("/flota/turnos?dia=2026-12-14")
      expect(part).toContain("Faena Norte · Meta 30%")
      expect(part).toContain("40,9%")
      expect(part).toContain("25,0%")
      expect(part).toContain("KA-1 · 3,0 h de motor sin turno (14–17)")
      expect(part).toContain("KA-1 · 22–06")
      expect(part).toContain("0,6*")
      expect(part).toContain("* Litros parciales. Falta el dato de combustible de KA-1 · 15-12-2026")
      expect(part).toContain("Acumulado del mes")
      expect(part).toContain("Por equipo · día calendario")
      expect(part).toContain("Ralentí diario · equipos con telemetría horaria")
      expect(part).toContain("Ralentí diario · total faena")
      expect(part).not.toMatch(/atendid[oa]|ignorad[oa]/i)
    }

    const [setting] = await testDb
      .select()
      .from(schema.systemSettings)
      .where(eq(schema.systemSettings.key, "fleet_daily_report.sent_users"))
    expect(setting).toBeDefined()
    const parsed = JSON.parse(setting!.value) as { day: string; userIds: string[] }
    expect(parsed.day).toBe(REPORT_DAY)
    expect(parsed.userIds).toContain(USER_JEFA)
    expect(parsed.userIds).not.toContain(USER_JEFA_OPT_OUT)
    expect(parsed.userIds).not.toContain(USER_JEFA_INACTIVE)
    expect(parsed.userIds).not.toContain(USER_OTRA)

    mocks.sendEmail.mockClear()
    const second = await runFleetDailyReport({ now: NOW })
    expect(mocks.sendEmail).not.toHaveBeenCalled()
    expect(second.reportDay).toBe(REPORT_DAY)
    expect(second.recipients).toBe(1)
    expect(second.sent).toBe(0)
    expect(second.skipped).toBeGreaterThanOrEqual(1)
  })

  it("devuelve disabled cuando sendEmail informa que el envío está desactivado", async () => {
    const now = new Date("2026-12-16T10:00:00.000Z")
    mocks.sendEmail.mockReset()
    mocks.sendEmail.mockResolvedValue({
      sent: false,
      reason: "Envío de correos desactivado",
    })

    const result = await runFleetDailyReport({ now })
    expect(result.outcome).toBe("disabled")
    expect(result.reportDay).toBe("2026-12-15")
    expect(result.sent).toBe(0)
  })

  it("devuelve disabled cuando no hay destinatarias", async () => {
    const now = new Date("2026-12-17T10:00:00.000Z")
    await testDb
      .update(schema.users)
      .set({ isActive: false })
      .where(eq(schema.users.id, USER_JEFA))
    try {
      mocks.sendEmail.mockReset()
      mocks.sendEmail.mockResolvedValue({ sent: true })

      const result = await runFleetDailyReport({ now })
      expect(result.outcome).toBe("disabled")
      expect(result.reportDay).toBe("2026-12-16")
      expect(result.recipients).toBe(0)
      expect(result.sent).toBe(0)
      expect(mocks.sendEmail).not.toHaveBeenCalled()
    } finally {
      await testDb
        .update(schema.users)
        .set({ isActive: true })
        .where(eq(schema.users.id, USER_JEFA))
    }
  })

  it("devuelve failed y no marca dedupe si sendEmail falla", async () => {
    const now = new Date("2026-12-18T10:00:00.000Z")
    mocks.sendEmail.mockReset()
    mocks.sendEmail.mockResolvedValue({ sent: false, reason: "SMTP no disponible" })

    const result = await runFleetDailyReport({ now })
    expect(result.outcome).toBe("failed")
    expect(result.reportDay).toBe("2026-12-17")
    expect(result.sent).toBe(0)
    expect(result.failed).toBe(1)

    const [setting] = await testDb
      .select()
      .from(schema.systemSettings)
      .where(eq(schema.systemSettings.key, "fleet_daily_report.sent_users"))
    const parsed = setting ? (JSON.parse(setting.value) as { day: string; userIds: string[] }) : null
    expect(parsed?.day).not.toBe("2026-12-17")
  })
})

describe("ajustes de /admin/parametros/flota", () => {
  const ACTOR = { userId: USER_JEFA, userEmail: "jefa@example.cl" }
  const DEFAULT_THRESHOLDS = {
    speedingGapMinutes: "5",
    speedingDetailLimit: "50",
    routeDeviationKm: "2",
    routeDeviationMinMinutes: "5",
    routeBaselineDays: "30",
    routeMinBaselineDays: "5",
    gpsSilentHours: "24",
  }
  const ALL_SECTIONS = { speeding: true, route: true, idle: true, gps: true, operational: true, coverage: true }

  async function resetReportSettings() {
    await testDb.delete(schema.systemSettings).where(and(
      gte(schema.systemSettings.key, "fleet.daily_report."),
      lt(schema.systemSettings.key, "fleet.daily_report/"),
    ))
    await testDb.delete(schema.systemSettings).where(and(
      gte(schema.systemSettings.key, "fleet.gps."),
      lt(schema.systemSettings.key, "fleet.gps/"),
    ))
  }

  it("sin ajustes guardados lee los de fábrica y el rol jefa_chome decide", async () => {
    await resetReportSettings()
    const settings = await getFleetReportSettings()
    expect(settings.enabled).toBe(true)
    expect(settings.recipientIds).toBeNull()
    expect(Object.values(settings.sections).every(Boolean)).toBe(true)
    expect(settings.thresholds).toMatchObject({ speedingGapMinutes: 5, gpsSilentHours: 24, routeBaselineDays: 30 })
  })

  it("apagado: no envía a nadie y deja el desenlace a la vista", async () => {
    await resetReportSettings()
    await updateFleetReportSettings(
      { enabled: false, recipientIds: [], sections: ALL_SECTIONS, thresholds: DEFAULT_THRESHOLDS },
      ACTOR,
    )
    mocks.sendEmail.mockReset()
    mocks.sendEmail.mockResolvedValue({ sent: true })

    const result = await runFleetDailyReport({ now: new Date("2026-12-20T10:00:00.000Z") })
    expect(result.outcome).toBe("disabled")
    expect(result.reason).toContain("apagado")
    expect(mocks.sendEmail).not.toHaveBeenCalled()

    const lastRun = await getFleetDailyReportLastRun()
    expect(lastRun).toMatchObject({ outcome: "disabled", reportDay: "2026-12-19", sent: 0 })
    expect(lastRun?.ranAt).toBe("2026-12-20T10:00:00.000Z")
  })

  it("lista fija: envía sólo a los elegidos que están activos y con correos encendidos, no al rol", async () => {
    await resetReportSettings()
    await updateFleetReportSettings(
      {
        enabled: true,
        // La operadora no tiene el rol; la que apagó los correos y la inactiva quedan fuera igual.
        recipientIds: [USER_OTRA, USER_JEFA_OPT_OUT, USER_JEFA_INACTIVE],
        sections: { ...ALL_SECTIONS, route: false },
        thresholds: { ...DEFAULT_THRESHOLDS, gpsSilentHours: "12" },
      },
      ACTOR,
    )
    mocks.sendEmail.mockReset()
    mocks.sendEmail.mockResolvedValue({ sent: true })

    const result = await runFleetDailyReport({ now: new Date("2026-12-21T10:00:00.000Z") })
    expect(result).toMatchObject({ outcome: "success", recipients: 1, sent: 1 })
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    const message = mocks.sendEmail.mock.calls[0]![0] as { to: string; html: string; text: string }
    expect(message.to).toBe("operadora@example.cl")
    expect(message.text).not.toContain("Salida de ruta habitual")
    expect(message.text).toContain("Equipos sin señal GPS (>12 h):")

    expect(await getFleetDailyReportLastRun()).toMatchObject({ outcome: "success", sent: 1, recipients: 1 })
  })

  it("lista fija sin nadie alcanzable: no envía y lo explica", async () => {
    await resetReportSettings()
    await updateFleetReportSettings(
      { enabled: true, recipientIds: [USER_JEFA_INACTIVE], sections: ALL_SECTIONS, thresholds: DEFAULT_THRESHOLDS },
      ACTOR,
    )
    mocks.sendEmail.mockReset()
    const result = await runFleetDailyReport({ now: new Date("2026-12-22T10:00:00.000Z") })
    expect(result.outcome).toBe("disabled")
    expect(result.reason).toContain("Ningún destinatario de la lista")
    expect(mocks.sendEmail).not.toHaveBeenCalled()
  })

  it("la prueba llega sólo a quien la pide, aunque esté apagado, y no marca el día como enviado", async () => {
    await resetReportSettings()
    await updateFleetReportSettings(
      { enabled: false, recipientIds: [], sections: ALL_SECTIONS, thresholds: DEFAULT_THRESHOLDS },
      ACTOR,
    )
    const [markerBefore] = await testDb.select().from(schema.systemSettings)
      .where(eq(schema.systemSettings.key, "fleet_daily_report.sent_users"))
    const lastRunBefore = await getFleetDailyReportLastRun()
    mocks.sendEmail.mockReset()
    mocks.sendEmail.mockResolvedValue({ sent: true })

    const result = await sendFleetDailyReportPreview({ to: "admin@example.cl", now: new Date("2026-12-23T10:00:00.000Z") })
    expect(result).toEqual({ sent: true, reportDay: "2026-12-22" })
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    const message = mocks.sendEmail.mock.calls[0]![0] as { to: string; subject: string }
    expect(message.to).toBe("admin@example.cl")
    expect(message.subject).toBe("[Prueba] Resumen diario de flota — 22-12-2026")

    const [markerAfter] = await testDb.select().from(schema.systemSettings)
      .where(eq(schema.systemSettings.key, "fleet_daily_report.sent_users"))
    expect(markerAfter?.value).toBe(markerBefore?.value)
    expect(await getFleetDailyReportLastRun()).toEqual(lastRunBefore)
  })

  it("rechaza encenderlo sin destinatarios o con el mínimo de historial mayor que el historial, sin escribir nada", async () => {
    await resetReportSettings()
    await expect(updateFleetReportSettings(
      { enabled: true, recipientIds: [], sections: ALL_SECTIONS, thresholds: DEFAULT_THRESHOLDS },
      ACTOR,
    )).rejects.toMatchObject({ field: "recipientIds" })
    await expect(updateFleetReportSettings(
      {
        enabled: true,
        recipientIds: [USER_JEFA],
        sections: ALL_SECTIONS,
        thresholds: { ...DEFAULT_THRESHOLDS, routeBaselineDays: "10", routeMinBaselineDays: "20" },
      },
      ACTOR,
    )).rejects.toMatchObject({ field: "routeMinBaselineDays" })
    expect((await getFleetReportSettings()).recipientIds).toBeNull()
  })

  it("guarda con una sola fila de auditoría y un valor corrupto vuelve al de fábrica", async () => {
    await resetReportSettings()
    const auditBefore = await testDb.select().from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "fleet_report_settings"))
    const saved = await updateFleetReportSettings(
      {
        enabled: true,
        recipientIds: [USER_JEFA, USER_JEFA],
        sections: ALL_SECTIONS,
        thresholds: { ...DEFAULT_THRESHOLDS, routeDeviationKm: "1,5", speedingGapMinutes: "8" },
      },
      ACTOR,
    )
    expect(saved.recipientIds).toEqual([USER_JEFA])
    expect(saved.thresholds.routeDeviationKm).toBe(1.5)
    expect(saved.thresholds.speedingGapMinutes).toBe(8)
    const auditAfter = await testDb.select().from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "fleet_report_settings"))
    expect(auditAfter).toHaveLength(auditBefore.length + 1)

    await testDb.update(schema.systemSettings).set({ value: "no-es-número" })
      .where(eq(schema.systemSettings.key, "fleet.gps.silent_hours"))
    await testDb.update(schema.systemSettings).set({ value: "{roto" })
      .where(eq(schema.systemSettings.key, "fleet.daily_report.recipient_ids"))
    const degraded = await getFleetReportSettings()
    expect(degraded.thresholds.gpsSilentHours).toBe(24)
    expect(degraded.recipientIds).toBeNull()
    await resetReportSettings()
  })
})

