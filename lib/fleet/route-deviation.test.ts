import { describe, expect, it } from "vitest"
import { routeLocation } from "./route-location"

import {
  ROUTE_BASELINE_DAYS,
  ROUTE_DEVIATION_KM,
  ROUTE_DEVIATION_MIN_MINUTES,
  ROUTE_MAX_POINT_GAP_MINUTES,
  ROUTE_MIN_BASELINE_DAYS,
  detectVehicleRouteDeviations,
  haversineKm,
  type DetectRouteDeviationsResult,
  type GeoPoint,
} from "./route-deviation"

const BASE = { latitude: -33.45, longitude: -70.66 }
const EARTH_RADIUS_KM = 6371

const kmToLatDegrees = (km: number) => (km / EARTH_RADIUS_KM) * (180 / Math.PI)

const pointAtKm = (km: number, occurredAt: string): GeoPoint => ({
  occurredAt,
  latitude: BASE.latitude + kmToLatDegrees(km),
  longitude: BASE.longitude,
})

const baselineForDays = (days: readonly string[]): GeoPoint[] =>
  days.flatMap((day) => [
    { occurredAt: `${day}T12:00:00.000Z`, ...BASE },
    { occurredAt: `${day}T12:30:00.000Z`, ...BASE },
  ])

const DAYS_5 = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"]
const baseline = baselineForDays(DAYS_5)

const at = (minute: number) =>
  new Date(Date.parse("2026-11-10T12:00:00.000Z") + minute * 60_000).toISOString()

function evaluableDeviations(result: DetectRouteDeviationsResult) {
  expect(result.evaluable).toBe(true)
  if (!result.evaluable) throw new Error("se esperaba una base evaluable")
  return result.deviations
}

describe("haversineKm", () => {
  it("calcula distancias entre coordenadas conocidas", () => {
    expect(
      haversineKm(
        { latitude: -33.4489, longitude: -70.6693 },
        { latitude: -33.0472, longitude: -71.6127 },
      ),
    ).toBeCloseTo(98.445, 2)
    expect(
      haversineKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }),
    ).toBeCloseTo(111.195, 2)
    expect(haversineKm(BASE, BASE)).toBe(0)
  })
})

describe("detectVehicleRouteDeviations", () => {
  it("expone los valores por defecto del contrato", () => {
    expect(ROUTE_BASELINE_DAYS).toBe(30)
    expect(ROUTE_DEVIATION_KM).toBe(2)
    expect(ROUTE_DEVIATION_MIN_MINUTES).toBe(5)
    expect(ROUTE_MIN_BASELINE_DAYS).toBe(5)
    expect(ROUTE_MAX_POINT_GAP_MINUTES).toBe(15)
  })

  it("sin base o con menos de 5 días distintos no evalúa", () => {
    const empty = detectVehicleRouteDeviations({ baseline: [], day: [] })
    expect(empty).toEqual({
      evaluable: false,
      reason: "insufficient_history",
      baselineDays: 0,
      deviations: [],
    })

    const fourDays = baselineForDays(DAYS_5.slice(0, 4))
    const short = detectVehicleRouteDeviations({ baseline: fourDays, day: [] })
    expect(short).toEqual({
      evaluable: false,
      reason: "insufficient_history",
      baselineDays: 4,
      deviations: [],
    })
  })

  it("cuenta como historia suficiente cinco días distintos aunque estén separados", () => {
    const result = detectVehicleRouteDeviations({
      baseline: baselineForDays([
        "2026-10-10",
        "2026-10-15",
        "2026-10-20",
        "2026-10-25",
        "2026-11-04",
      ]),
      day: [],
    })
    expect(result).toEqual({ evaluable: true, baselineDays: 5, deviations: [] })
  })

  it("cuenta días calendario chilenos distintos y no fechas UTC", () => {
    const timestamps = [
      "2026-11-01T15:00:00.000Z",
      "2026-11-02T15:00:00.000Z",
      "2026-11-03T15:00:00.000Z",
      "2026-11-04T15:00:00.000Z",
      "2026-11-05T02:30:00.000Z", // 23:30 del 4 de noviembre en Chile
    ]
    const result = detectVehicleRouteDeviations({
      baseline: timestamps.map((occurredAt) => ({ occurredAt, ...BASE })),
      day: [],
    })
    expect(result).toEqual({
      evaluable: false,
      reason: "insufficient_history",
      baselineDays: 4,
      deviations: [],
    })
  })

  it("ignora puntos de base con coordenadas no finitas o fecha inválida", () => {
    const noise: GeoPoint[] = [
      { occurredAt: "2026-11-06T12:00:00.000Z", latitude: Number.NaN, longitude: BASE.longitude },
      { occurredAt: "2026-11-06T12:00:00.000Z", latitude: BASE.latitude, longitude: Number.POSITIVE_INFINITY },
      { occurredAt: "fecha-invalida", latitude: BASE.latitude, longitude: BASE.longitude },
    ]
    const result = detectVehicleRouteDeviations({ baseline: [...baseline, ...noise], day: [] })
    expect(result).toEqual({ evaluable: true, baselineDays: 5, deviations: [] })
  })

  it("un día dentro de 2 km de la base no genera desvíos", () => {
    const day = [pointAtKm(0.5, at(0)), pointAtKm(1.5, at(3)), pointAtKm(1.9, at(8))]
    const result = detectVehicleRouteDeviations({ baseline, day })
    expect(result).toEqual({ evaluable: true, baselineDays: 5, deviations: [] })
  })

  it("puntos fuera por menos de 5 minutos no generan aviso", () => {
    const day = [pointAtKm(4, at(0)), pointAtKm(4, at(3))]
    const result = detectVehicleRouteDeviations({ baseline, day })
    expect(evaluableDeviations(result)).toEqual([])
  })

  it("un tramo fuera sostenido por al menos 5 minutos genera un aviso", () => {
    const day = [pointAtKm(3, at(0)), pointAtKm(5, at(3)), pointAtKm(4, at(6))]
    const deviations = evaluableDeviations(detectVehicleRouteDeviations({ baseline, day }))

    expect(deviations).toHaveLength(1)
    const deviation = deviations[0]!
    expect(deviation.startedAt).toBe(day[0]!.occurredAt)
    expect(deviation.endedAt).toBe(day[2]!.occurredAt)
    expect(deviation.durationMinutes).toBe(6)
    expect(deviation.maxDistanceKm).toBeCloseTo(haversineKm(day[1]!, BASE), 9)
    expect(deviation.farthestPoint).toEqual(day[1])
    expect(deviation.lastPoint).toEqual(day[2])
  })

  it("usa el punto más cercano de toda la base para evaluar y calcular el máximo", () => {
    const north2Km = { latitude: BASE.latitude + kmToLatDegrees(2), longitude: BASE.longitude }
    const spreadBaseline = DAYS_5.flatMap((day) => [
      { occurredAt: `${day}T12:00:00.000Z`, ...BASE },
      { occurredAt: `${day}T12:30:00.000Z`, ...north2Km },
    ])

    const inside = detectVehicleRouteDeviations({
      baseline: spreadBaseline,
      day: [pointAtKm(3, at(0)), pointAtKm(3, at(5))],
    })
    expect(evaluableDeviations(inside)).toEqual([])

    const day = [pointAtKm(5, at(0)), pointAtKm(5, at(5))]
    const deviations = evaluableDeviations(
      detectVehicleRouteDeviations({ baseline: spreadBaseline, day }),
    )
    expect(deviations).toHaveLength(1)
    expect(deviations[0]!.maxDistanceKm).toBeCloseTo(haversineKm(day[0]!, north2Km), 9)
  })

  it("un hueco de más de 15 minutos separa tramos y no permite alcanzar los 5 minutos", () => {
    const day = [
      pointAtKm(4, at(0)),
      pointAtKm(4, at(3)),
      pointAtKm(4, at(19)),
      pointAtKm(4, at(22)),
    ]
    const result = detectVehicleRouteDeviations({ baseline, day })
    expect(evaluableDeviations(result)).toEqual([])
  })

  it("un hueco de exactamente 15 minutos no separa el tramo", () => {
    const day = [
      pointAtKm(4, at(0)),
      pointAtKm(4, at(2)),
      pointAtKm(4, at(17)),
      pointAtKm(4, at(19)),
    ]
    const deviations = evaluableDeviations(detectVehicleRouteDeviations({ baseline, day }))
    expect(deviations).toHaveLength(1)
    expect(deviations[0]!.durationMinutes).toBe(19)
  })

  it("sólo considera fuera una distancia estrictamente mayor al umbral", () => {
    const inside = detectVehicleRouteDeviations({
      baseline,
      day: [pointAtKm(2 - 0.05, at(0)), pointAtKm(2 - 0.05, at(5))],
    })
    expect(evaluableDeviations(inside)).toEqual([])

    const outside = detectVehicleRouteDeviations({
      baseline,
      day: [pointAtKm(2 + 0.05, at(0)), pointAtKm(2 + 0.05, at(5))],
    })
    expect(evaluableDeviations(outside)).toHaveLength(1)

    const edgePoint = pointAtKm(2, at(0))
    const edgeDistance = haversineKm(edgePoint, BASE)
    const edgeDay = [{ ...edgePoint, occurredAt: at(0) }, { ...edgePoint, occurredAt: at(5) }]

    const onEdge = detectVehicleRouteDeviations({
      baseline,
      day: edgeDay,
      options: { distanceKm: edgeDistance },
    })
    expect(evaluableDeviations(onEdge)).toEqual([])

    const justPastEdge = detectVehicleRouteDeviations({
      baseline,
      day: edgeDay,
      options: { distanceKm: edgeDistance - 1e-9 },
    })
    expect(evaluableDeviations(justPastEdge)).toHaveLength(1)
  })

  it("devuelve varios tramos ordenados por startedAt", () => {
    const day = [
      pointAtKm(4, at(30)),
      pointAtKm(4, at(32)),
      pointAtKm(4, at(35)),
      pointAtKm(4, at(0)),
      pointAtKm(4, at(2)),
      pointAtKm(4, at(5)),
    ]
    const deviations = evaluableDeviations(detectVehicleRouteDeviations({ baseline, day }))
    expect(deviations.map((deviation) => deviation.startedAt)).toEqual([at(0), at(30)])
    expect(deviations.map((deviation) => deviation.durationMinutes)).toEqual([5, 5])
  })

  it("respeta los umbrales opcionales y descarta puntos inválidos del día", () => {
    const invalidDay: GeoPoint[] = [
      { occurredAt: "no-es-fecha", latitude: BASE.latitude + kmToLatDegrees(10), longitude: BASE.longitude },
      { occurredAt: at(0), latitude: Number.NaN, longitude: BASE.longitude },
    ]
    const result = detectVehicleRouteDeviations({
      baseline,
      day: [...invalidDay, pointAtKm(4, at(0)), pointAtKm(4, at(4))],
      options: { minMinutes: 4 },
    })
    const deviations = evaluableDeviations(result)
    expect(deviations).toHaveLength(1)
    expect(deviations[0]!.durationMinutes).toBe(4)

    const strictHistory = detectVehicleRouteDeviations({
      baseline,
      day: [],
      options: { minBaselineDays: 6 },
    })
    expect(strictHistory).toEqual({
      evaluable: false,
      reason: "insufficient_history",
      baselineDays: 5,
      deviations: [],
    })
  })
})

describe("referencia del desvío", () => {
  it("identifica el sector y su comuna sin inventar una localidad lejana", () => {
    expect(routeLocation({ latitude: -37.15953, longitude: -72.06936 })).toBe("Sector de Cholguán, Yungay")
    expect(routeLocation({ latitude: -33.04, longitude: -71.5 })).toMatch(/este de El Salto, Viña del Mar/)
    expect(routeLocation({ latitude: -33, longitude: -75 })).toBeNull()
  })
})
