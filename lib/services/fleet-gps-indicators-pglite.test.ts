import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import type { Session } from "next-auth"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { setVehicleWorksiteForTest } from "@/lib/testing/fleet-stays"
import { IDS, seedControlFixtures } from "@/lib/combustibles/control/queries/test-fixtures"

/**
 * Indicadores GPS (`/flota/indicadores`): alcance por faena y agregación sobre
 * datos reales de la base. Lo que se protege:
 * - un rol acotado a una faena sólo ve sus equipos, y elegir otra faena no amplía nada;
 * - el avance sólo usa las fuentes GPS (nunca `copec_tct`) y una fuente por medidor;
 * - los días se miden en hora de Chile: un viaje a las 23:30 del 3 no es del 4;
 * - las alertas operacionales (apagado, fin de ralentí) no se cuentan;
 * - viajes y alertas exigen `flota:view_gps_history`; el ralentí, `combustibles:view`.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
vi.mock("@/db", () => ({ get db() { return g.__db } }))
vi.mock("server-only", () => ({}))

const { getGpsUsageIndicators, getGpsDrivingIndicators, getGpsIdleIndicators } = await import("./fleet-gps-indicators")

const PERMISSIONS = ["flota:view", "flota:view_gps_history", "combustibles:view"]

function session(worksiteIds: string[] | "global", permissions: string[] = PERMISSIONS): Session {
  return {
    user: { id: IDS.user, isGlobal: worksiteIds === "global", roles: [], worksiteIds: worksiteIds === "global" ? [] : worksiteIds, permissions },
    expires: "2099-01-01",
  } as unknown as Session
}

const period = {
  from: "2026-11-01",
  to: "2026-11-10",
  previous: { from: "2026-10-22", to: "2026-10-31" },
  granularity: "day" as const,
  // La ventana del gráfico es el período mismo (la de un rango de tres meses o más).
  chart: { from: "2026-11-01", to: "2026-11-10", granularity: "day" as const },
}
// Un mes (lo que va de él) con los seis meses que terminan en él: la ventana de los gráficos por defecto.
const periodWithHistory = { ...period, chart: { from: "2026-06-01", to: "2026-11-10", granularity: "month" as const } }

const at = (day: string) => `${day}T15:00:00.000Z`
let seq = 0
const reading = (vehicleId: string, plate: string, source: string, meterType: string, day: string, value: number) => ({
  id: `mr-gps-${++seq}`, vehicleId, plate, source, sourceRef: `ref-${seq}`, occurredAt: at(day), meterType, value,
})

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedControlFixtures(testDb)

  await testDb.insert(schema.fuelMeterReadings).values([
    // vA: odómetro Wialon. Período anterior +30 (cierra el 31/10); período +70, +40, +20.
    reading(IDS.vA, "AA0001", "gps_wialon", "odometer", "2026-10-30", 900),
    reading(IDS.vA, "AA0001", "gps_wialon", "odometer", "2026-10-31", 930),
    reading(IDS.vA, "AA0001", "gps_wialon", "odometer", "2026-11-01", 1_000),
    reading(IDS.vA, "AA0001", "gps_wialon", "odometer", "2026-11-02", 1_040),
    reading(IDS.vA, "AA0001", "gps_wialon", "odometer", "2026-11-03", 1_060),
    // Copec nunca entra: un odómetro de carga con un salto enorme no debe tocar el avance.
    reading(IDS.vA, "AA0001", "copec_tct", "odometer", "2026-11-02", 500_000),
    reading(IDS.vA, "AA0001", "copec_tct", "odometer", "2026-11-03", 900_000),
    // vB (otra faena): horómetro VisionLink +8.
    reading(IDS.vB, "BB0002", "visionlink_api", "hour_meter", "2026-11-02", 100),
    reading(IDS.vB, "BB0002", "visionlink_api", "hour_meter", "2026-11-03", 108),
  ])

  await testDb.insert(schema.fleetGpsDeviceLinks).values({
    id: "link-c", provider: "wialon", externalDeviceId: "unit-c", status: "linked", vehicleId: IDS.vC,
  })

  const trip = (key: string, vehicleId: string, worksiteId: string, startedAt: string, km: number) => ({
    id: `trip-${key}`, provider: "onway", externalDeviceId: `dev-${key}`, externalTripKey: key, vehicleId, worksiteId,
    startedAt, endedAt: new Date(Date.parse(startedAt) + 3_600_000).toISOString(), distanceKm: km,
  })
  await testDb.insert(schema.fleetGpsTrips).values([
    trip("a1", IDS.vA, IDS.wsA, "2026-11-03T15:00:00.000Z", 10),
    trip("a2", IDS.vA, IDS.wsA, "2026-11-03T15:30:00.000Z", 20),
    // 23:30 del 3 de noviembre en Chile (UTC-3): es del día 3, no del 4.
    trip("a3", IDS.vA, IDS.wsA, "2026-11-04T02:30:00.000Z", 6),
    trip("b1", IDS.vB, IDS.wsB, "2026-11-04T15:00:00.000Z", 5),
    trip("a-prev", IDS.vA, IDS.wsA, "2026-10-28T15:00:00.000Z", 9),
  ])

  const alert = (key: string, vehicleId: string | null, worksiteId: string | null, day: string, title: string) => ({
    id: `alert-${key}`, provider: "onway", externalDeviceId: `dev-${key}`, externalEventKey: key, vehicleId, worksiteId,
    alertType: "1", title, occurredAt: at(day),
  })
  const speed = "El dispositivo KA-1 ha excedido la velocidad en segmento vial, límite de 50 km/h."
  await testDb.insert(schema.fleetGpsAlerts).values([
    alert("s1", IDS.vA, IDS.wsA, "2026-11-03", speed),
    alert("s2", IDS.vA, IDS.wsA, "2026-11-04", speed),
    alert("i1", IDS.vA, IDS.wsA, "2026-11-04", "Inicio de ralentí, dispositivo KA-1"),
    alert("i2", IDS.vA, IDS.wsA, "2026-11-04", "Fin de ralentí, dispositivo KA-1"),
    alert("o1", IDS.vA, IDS.wsA, "2026-11-05", "El vehículo KA-1 fue apagado"),
    alert("h1", IDS.vB, IDS.wsB, "2026-11-05", "El dispositivo KB-2 frenó bruscamente"),
    alert("s3", IDS.vB, IDS.wsB, "2026-11-06", speed),
    alert("sp", IDS.vA, IDS.wsA, "2026-10-25", speed),
    alert("orphan", null, null, "2026-11-05", speed),
  ])

  await testDb.insert(schema.fuelTelemetryDaily).values([
    { id: "td-a", vehicleId: IDS.vA, source: "visionlink", day: "2026-11-02", month: "2026-11", operatingHours: 8, idleHours: 2 },
    { id: "td-b", vehicleId: IDS.vB, source: "visionlink", day: "2026-11-03", month: "2026-11", operatingHours: 10, idleHours: 1 },
    { id: "td-prev", vehicleId: IDS.vA, source: "visionlink", day: "2026-10-25", month: "2026-10", operatingHours: 10, idleHours: 4 },
  ])
})

describe("getGpsUsageIndicators", () => {
  it("un rol global suma todas las faenas y sólo con fuentes GPS", async () => {
    const data = await getGpsUsageIndicators(session("global"), period)
    expect(data.km).toEqual({ current: 130, previous: 30 })
    expect(data.hours).toEqual({ current: 8, previous: 0 })
    // Pares equipo-día con lectura GPS (Copec no cuenta): vA 3 días y vB 2 en el período; vA 2 en el anterior.
    expect(data.readingDays).toEqual({ current: 5, previous: 2 })
    expect(data.fleetVehicles).toBe(3)
    expect(data.linkedVehicles).toBe(3) // vA y vB por lecturas, vC por vínculo
    expect(data.vehiclesWithReadings).toBe(2)
    expect(data.vehiclesWithUse).toBe(2)
    expect(data.buckets).toHaveLength(10)
    expect(data.buckets.find((bucket) => bucket.key === "2026-11-01")).toMatchObject({ km: 70 })
    expect(data.buckets.find((bucket) => bucket.key === "2026-11-03")).toMatchObject({ km: 20, hours: 8 })
    expect(data.topByKm.map((row) => row.vehicleId)).toEqual([IDS.vA])
    expect(data.topByHours.map((row) => row.vehicleId)).toEqual([IDS.vB])
    expect(data.byWorksite.map((row) => [row.worksiteId, row.km, row.hours])).toEqual([[IDS.wsA, 130, 0], [IDS.wsB, 0, 8]])
  })

  it("un equipo dado de baja (is_active = false) no cuenta como flota ni como vinculado", async () => {
    await testDb.update(schema.fuelVehicles).set({ isActive: false }).where(eq(schema.fuelVehicles.id, IDS.vC))
    try {
      const data = await getGpsUsageIndicators(session("global"), period)
      expect(data.fleetVehicles).toBe(2)
      expect(data.linkedVehicles).toBe(2)
    } finally {
      await testDb.update(schema.fuelVehicles).set({ isActive: true }).where(eq(schema.fuelVehicles.id, IDS.vC))
    }
  })

  it("un rol acotado a una faena sólo ve sus equipos", async () => {
    const data = await getGpsUsageIndicators(session([IDS.wsA]), period)
    expect(data.fleetVehicles).toBe(1)
    expect(data.km.current).toBe(130)
    expect(data.hours.current).toBe(0)
    expect(data.byWorksite.map((row) => row.worksiteId)).toEqual([IDS.wsA])
  })

  it("elegir una faena ajena al alcance devuelve cero, no esa faena", async () => {
    const data = await getGpsUsageIndicators(session([IDS.wsA]), { ...period, worksiteId: IDS.wsB })
    expect(data.fleetVehicles).toBe(0)
    expect(data.km).toEqual({ current: 0, previous: 0 })
    expect(data.topByKm).toEqual([])
  })

  it("el filtro de faena de un rol global acota la consulta", async () => {
    const data = await getGpsUsageIndicators(session("global"), { ...period, worksiteId: IDS.wsB })
    expect(data.fleetVehicles).toBe(1)
    expect(data.km.current).toBe(0)
    expect(data.hours.current).toBe(8)
  })

  it("la serie sigue a la ventana del gráfico y las cifras al período", async () => {
    const data = await getGpsUsageIndicators(session("global"), periodWithHistory)
    expect(data.buckets.map((bucket) => bucket.key)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"])
    // Octubre trae el avance de vA que cierra el 31/10 (era el «período anterior» y ahora también es serie).
    expect(data.buckets.find((bucket) => bucket.key === "2026-10")).toMatchObject({ km: 30, hours: 0 })
    expect(data.buckets.find((bucket) => bucket.key === "2026-11")).toMatchObject({ km: 130, hours: 8 })
    // Cifras, rankings y comparación, los del período: lo de octubre no entra en `current`.
    expect(data.km).toEqual({ current: 130, previous: 30 })
    expect(data.hours).toEqual({ current: 8, previous: 0 })
    expect(data.byWorksite.map((row) => [row.worksiteId, row.km, row.hours])).toEqual([[IDS.wsA, 130, 0], [IDS.wsB, 0, 8]])
  })

  it("sin flota:view no hay datos", async () => {
    await expect(getGpsUsageIndicators(session("global", []), period)).rejects.toThrow()
  })
})

describe("getGpsDrivingIndicators", () => {
  it("cuenta viajes en hora de Chile y promedia con la distancia", async () => {
    const data = await getGpsDrivingIndicators(session("global"), period)
    expect(data.trips).toEqual({ current: 4, previous: 1, km: 41 })
    // Días con algún viaje o alerta de un equipo: 3, 4, 5 y 6 de noviembre; 25 y 28 de octubre.
    expect(data.coverageDays).toEqual({ current: 4, previous: 2 })
    const byKey = Object.fromEntries(data.tripBuckets.map((bucket) => [bucket.key, bucket]))
    expect(byKey["2026-11-03"]).toMatchObject({ trips: 3, km: 36 })
    expect(byKey["2026-11-04"]).toMatchObject({ trips: 1, km: 5 })
  })

  it("no cuenta las alertas operacionales ni las sin equipo", async () => {
    const data = await getGpsDrivingIndicators(session("global"), period)
    expect(data.alertTotals).toEqual({ speeding: 3, harsh_driving: 1, pothole: 0, idle: 1, other: 0 })
    expect(data.speeding).toEqual({ current: 3, previous: 1 })
    expect(data.topSpeeding.map((row) => [row.vehicleId, row.count])).toEqual([[IDS.vA, 2], [IDS.vB, 1]])
    expect(data.alertGranularity).toBe("week")
  })

  it("respeta el alcance de faena", async () => {
    const data = await getGpsDrivingIndicators(session([IDS.wsB]), period)
    expect(data.trips.current).toBe(1)
    expect(data.alertTotals).toEqual({ speeding: 1, harsh_driving: 1, pothole: 0, idle: 0, other: 0 })
    expect(data.topSpeeding.map((row) => row.vehicleId)).toEqual([IDS.vB])
  })

  it("las series siguen a la ventana del gráfico; los totales, al período", async () => {
    const data = await getGpsDrivingIndicators(session("global"), periodWithHistory)
    expect(data.trips).toEqual({ current: 4, previous: 1, km: 41 })
    expect(data.tripBuckets.map((bucket) => [bucket.key, bucket.trips])).toEqual([
      ["2026-06", 0], ["2026-07", 0], ["2026-08", 0], ["2026-09", 0], ["2026-10", 1], ["2026-11", 4],
    ])
    // Seis meses se leen por semana; la semana del 1 de junio abre la serie y la del 9 de noviembre la cierra.
    expect(data.alertGranularity).toBe("week")
    expect(data.alertBuckets[0]!.key).toBe("2026-06-01")
    expect(data.alertBuckets.at(-1)!.key).toBe("2026-11-09")
    const speedingInChart = data.alertBuckets.reduce((sum, bucket) => sum + bucket.counts.speeding, 0)
    expect(speedingInChart).toBe(4) // los 3 del período y el del 25/10
    expect(data.alertTotals).toEqual({ speeding: 3, harsh_driving: 1, pothole: 0, idle: 1, other: 0 })
    expect(data.speeding).toEqual({ current: 3, previous: 1 })
  })

  it("exige flota:view_gps_history", async () => {
    await expect(getGpsDrivingIndicators(session("global", ["flota:view"]), period)).rejects.toThrow()
  })
})

describe("getGpsIdleIndicators", () => {
  it("el % es ralentí sobre horas de funcionamiento, con el período anterior", async () => {
    const data = await getGpsIdleIndicators(session("global"), period)
    expect(data.months).toEqual([{ key: "2026-11", workingHours: 15, idleHours: 3 }])
    expect(data.vehicles).toBe(2)
    expect(data.operatingHours).toEqual({ current: 18, previous: 10 })
    expect(data.idlePct).toBeCloseTo((3 / 18) * 100, 6)
    expect(data.previousIdlePct).toBeCloseTo((4 / 10) * 100, 6)
  })

  it("la serie mensual sigue a la ventana del gráfico; el % y las horas, al período", async () => {
    const data = await getGpsIdleIndicators(session("global"), periodWithHistory)
    expect(data.months).toEqual([
      { key: "2026-10", workingHours: 6, idleHours: 4 },
      { key: "2026-11", workingHours: 15, idleHours: 3 },
    ])
    expect(data.workingHours).toBe(15)
    expect(data.idleHours).toBe(3)
    expect(data.operatingHours).toEqual({ current: 18, previous: 10 })
    expect(data.idlePct).toBeCloseTo((3 / 18) * 100, 6)
  })

  it("respeta el alcance de faena", async () => {
    const data = await getGpsIdleIndicators(session([IDS.wsA]), period)
    expect(data.vehicles).toBe(1)
    expect(data.idleHours).toBe(2)
  })

  it("exige combustibles:view", async () => {
    await expect(getGpsIdleIndicators(session("global", ["flota:view", "flota:view_gps_history"]), period)).rejects.toThrow()
  })
})

/**
 * Faena del día: un equipo trasladado a mitad de período cuenta cada viaje, alerta y
 * avance de medidor en la faena donde estaba ESE día (la estadía), no en la actual. Se
 * traslada el 15-11 de `wsA` a `wsB`; el día del traslado ya cuenta en la faena nueva.
 */
describe("indicadores GPS por la faena del día", () => {
  const MOVED = "veh-gps-moved"
  const wide = {
    from: "2026-11-01",
    to: "2026-11-20",
    previous: { from: "2026-10-12", to: "2026-10-31" },
    granularity: "day" as const,
    chart: { from: "2026-11-01", to: "2026-11-20", granularity: "day" as const },
  }
  const speed = "El dispositivo MV-1 ha excedido la velocidad en segmento vial, límite de 50 km/h."

  beforeAll(async () => {
    await testDb.insert(schema.fuelVehicles).values({
      id: MOVED, plate: "MV-0001", code: "MV-1", type: "x", equipmentTypeId: IDS.eqType,
      meterType: "odometer", performanceUnit: "km_per_liter", worksiteId: IDS.wsA,
    })
    await setVehicleWorksiteForTest(testDb, MOVED, IDS.wsB, "2026-11-15")

    // Avance: +50 el 12 y +10 el 14 (en A); +10 el 15 (día del traslado, ya en B) y +30 el 17 (en B).
    await testDb.insert(schema.fuelMeterReadings).values([
      reading(MOVED, "MV0001", "gps_wialon", "odometer", "2026-11-11", 5_000),
      reading(MOVED, "MV0001", "gps_wialon", "odometer", "2026-11-12", 5_050),
      reading(MOVED, "MV0001", "gps_wialon", "odometer", "2026-11-14", 5_060),
      reading(MOVED, "MV0001", "gps_wialon", "odometer", "2026-11-15", 5_070),
      reading(MOVED, "MV0001", "gps_wialon", "odometer", "2026-11-17", 5_100),
    ])
    // La faena propia de cada fila ya no sigue al equipo: todas dicen la actual (B) y no deben usarse para la historia.
    const trip = (key: string, startedAt: string, km: number) => ({
      id: `trip-${key}`, provider: "onway", externalDeviceId: `dev-${key}`, externalTripKey: key, vehicleId: MOVED, worksiteId: IDS.wsB,
      startedAt, endedAt: new Date(Date.parse(startedAt) + 3_600_000).toISOString(), distanceKm: km,
    })
    await testDb.insert(schema.fleetGpsTrips).values([
      trip("m-12", "2026-11-12T15:00:00.000Z", 7),
      // 23:30 del 14 en Chile (UTC-3): del 14, todavía en A, aunque en UTC ya sea 15.
      trip("m-14-late", "2026-11-15T02:30:00.000Z", 3),
      trip("m-17", "2026-11-17T15:00:00.000Z", 9),
    ])
    const alert = (key: string, day: string, title: string) => ({
      id: `alert-${key}`, provider: "onway", externalDeviceId: `dev-${key}`, externalEventKey: key, vehicleId: MOVED, worksiteId: IDS.wsB,
      alertType: "1", title, occurredAt: at(day),
    })
    await testDb.insert(schema.fleetGpsAlerts).values([
      alert("m-s12", "2026-11-12", speed),
      alert("m-s17", "2026-11-17", speed),
      alert("m-h17", "2026-11-17", "El dispositivo MV-1 frenó bruscamente"),
    ])
  })

  it("el avance se reparte por la faena de cada día", async () => {
    const data = await getGpsUsageIndicators(session("global"), wide)
    const byWorksite = Object.fromEntries(data.byWorksite.map((row) => [row.worksiteId, row.km]))
    // wsA: los 130 de vA + 50 + 10 del equipo trasladado; wsB: 10 (día del traslado) + 30.
    expect(byWorksite[IDS.wsA]).toBe(190)
    expect(byWorksite[IDS.wsB]).toBe(40)
    expect(data.km.current).toBe(230)
    // El rótulo del equipo sigue siendo su faena actual.
    expect(data.topByKm.find((row) => row.vehicleId === MOVED)).toMatchObject({ km: 100, worksiteId: IDS.wsB })
  })

  it("filtrar por la faena vieja deja fuera lo que el equipo recorrió después", async () => {
    const onA = await getGpsUsageIndicators(session("global"), { ...wide, worksiteId: IDS.wsA })
    expect(onA.km.current).toBe(190)
    expect(onA.topByKm.find((row) => row.vehicleId === MOVED)).toMatchObject({ km: 60 })
    expect(onA.byWorksite.map((row) => row.worksiteId)).toEqual([IDS.wsA])
    const onB = await getGpsUsageIndicators(session("global"), { ...wide, worksiteId: IDS.wsB })
    expect(onB.km.current).toBe(40)
    expect(onB.topByKm.find((row) => row.vehicleId === MOVED)).toMatchObject({ km: 40 })
  })

  it("un rol acotado a la faena vieja ve lo que el equipo hizo allí, no lo de después", async () => {
    const data = await getGpsUsageIndicators(session([IDS.wsA]), wide)
    expect(data.km.current).toBe(190)
    expect(data.byWorksite.map((row) => row.worksiteId)).toEqual([IDS.wsA])
  })

  it("los viajes siguen la faena del día, también pasada la medianoche en UTC", async () => {
    const onA = await getGpsDrivingIndicators(session("global"), { ...wide, worksiteId: IDS.wsA })
    // vA: 3 viajes (36 km) + el equipo trasladado el 12 (7) y el del 14 a las 23:30 de Chile (3).
    expect(onA.trips).toMatchObject({ current: 5, km: 46 })
    const onB = await getGpsDrivingIndicators(session("global"), { ...wide, worksiteId: IDS.wsB })
    // vB: 1 viaje (5 km) + el del 17 (9 km).
    expect(onB.trips).toMatchObject({ current: 2, km: 14 })
  })

  it("las alertas siguen la faena del día", async () => {
    const onA = await getGpsDrivingIndicators(session("global"), { ...wide, worksiteId: IDS.wsA })
    expect(onA.alertTotals).toMatchObject({ speeding: 3, harsh_driving: 0 })
    expect(onA.topSpeeding.map((row) => [row.vehicleId, row.count])).toEqual([[IDS.vA, 2], [MOVED, 1]])
    const onB = await getGpsDrivingIndicators(session("global"), { ...wide, worksiteId: IDS.wsB })
    expect(onB.alertTotals).toMatchObject({ speeding: 2, harsh_driving: 2 })
    // Un rol acotado a B no ve el exceso del 12, cuando el equipo estaba en A.
    const scoped = await getGpsDrivingIndicators(session([IDS.wsB]), wide)
    expect(scoped.alertTotals).toMatchObject({ speeding: 2, harsh_driving: 2 })
  })
})

/**
 * Los indicadores cuentan episodios, no alertas crudas: alertas del mismo equipo y
 * clase separadas por <= 5 min forman un episodio; el episodio cae en el día de su
 * primera alerta. Incluye la redacción de velocidad por zona, con tildes y mayúsculas.
 */
describe("indicadores GPS: episodios de alerta por clase", () => {
  const EPV = "veh-gps-episodios"
  const periodDec = {
    from: "2026-12-10",
    to: "2026-12-10",
    previous: { from: "2026-12-01", to: "2026-12-09" },
    granularity: "day" as const,
    chart: { from: "2026-12-10", to: "2026-12-10", granularity: "day" as const },
  }
  const speed = "El dispositivo EP-1 ha excedido la velocidad en segmento vial, límite de 50 km/h."

  beforeAll(async () => {
    await testDb.insert(schema.fuelVehicles).values({
      id: EPV, plate: "EP-0001", code: "EP-1", type: "x", equipmentTypeId: IDS.eqType,
      meterType: "odometer", performanceUnit: "km_per_liter", worksiteId: IDS.wsA,
    })
    const alert = (key: string, occurredAt: string, title: string) => ({
      id: `alert-${key}`, provider: "onway", externalDeviceId: `dev-${key}`, externalEventKey: key, vehicleId: EPV,
      worksiteId: IDS.wsA, alertType: "1", title, occurredAt,
    })
    await testDb.insert(schema.fleetGpsAlerts).values([
      // Ráfaga de velocidad: 12:00, 12:03 y 12:06:30 (Chile) => 1 episodio; 12:20 => otro.
      alert("ep-s1", "2026-12-10T15:00:00.000Z", speed),
      alert("ep-s2", "2026-12-10T15:03:00.000Z", speed),
      alert("ep-s3", "2026-12-10T15:06:30.000Z", speed),
      alert("ep-s4", "2026-12-10T15:20:00.000Z", speed),
      // Alerta por zona con mayúsculas y tildes => otro episodio de velocidad.
      alert("ep-sz", "2026-12-10T16:00:00.000Z", "El dispositivo EP-1 EXCEDIÓ EL LÍMITE DE VELOCIDAD 30 km/h dentro de zona VELOCIDAD ACCESO"),
      // Conducción brusca: dos juntas (<=5 min) + una separada => 2 episodios.
      alert("ep-h1", "2026-12-10T17:00:00.000Z", "El dispositivo EP-1 frenó bruscamente"),
      alert("ep-h2", "2026-12-10T17:04:00.000Z", "El dispositivo EP-1 frenó bruscamente"),
      alert("ep-h3", "2026-12-10T17:20:00.000Z", "El dispositivo EP-1 frenó bruscamente"),
      alert("ep-p1", "2026-12-10T18:00:00.000Z", "El dispositivo EP-1 tiene alerta de bache."),
      // Operacional: queda fuera de los conteos.
      alert("ep-o1", "2026-12-10T18:05:00.000Z", "El vehículo EP-1 fue apagado"),
    ])
  })

  it("agrupa ráfagas en episodios, separa huecos >5 min e incluye la alerta por zona", async () => {
    const data = await getGpsDrivingIndicators(session("global"), periodDec)

    expect(data.alertTotals).toEqual({ speeding: 3, harsh_driving: 2, pothole: 1, idle: 0, other: 0 })
    expect(data.speeding).toEqual({ current: 3, previous: 0 })
    expect(data.topSpeeding.map((row) => [row.vehicleId, row.count])).toEqual([[EPV, 3]])
    expect(data.speedingVehicles).toBe(1)
    expect(data.coverageDays).toEqual({ current: 1, previous: 0 })
  })
})
