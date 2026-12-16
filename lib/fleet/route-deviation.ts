import { todayInChile } from "@/lib/utils"

export const ROUTE_BASELINE_DAYS = 30
export const ROUTE_DEVIATION_KM = 2
export const ROUTE_DEVIATION_MIN_MINUTES = 5
export const ROUTE_MIN_BASELINE_DAYS = 5
export const ROUTE_MAX_POINT_GAP_MINUTES = 15

export interface GeoPoint {
  occurredAt: string
  latitude: number
  longitude: number
}

export interface RouteDeviation {
  startedAt: string
  endedAt: string
  durationMinutes: number
  maxDistanceKm: number
  farthestPoint: GeoPoint
  lastPoint: GeoPoint
}

export interface DetectRouteDeviationsInput {
  baseline: readonly GeoPoint[]
  day: readonly GeoPoint[]
  options?: {
    distanceKm?: number
    minMinutes?: number
    minBaselineDays?: number
    maxGapMinutes?: number
  }
}

export type DetectRouteDeviationsResult =
  | { evaluable: false; reason: "insufficient_history"; baselineDays: number; deviations: [] }
  | { evaluable: true; baselineDays: number; deviations: RouteDeviation[] }

const EARTH_RADIUS_KM = 6371
const DEG_TO_RAD = Math.PI / 180

export function haversineKm(
  a: Pick<GeoPoint, "latitude" | "longitude">,
  b: Pick<GeoPoint, "latitude" | "longitude">,
): number {
  const lat1 = a.latitude * DEG_TO_RAD
  const lat2 = b.latitude * DEG_TO_RAD
  const dLat = lat2 - lat1
  const dLon = (b.longitude - a.longitude) * DEG_TO_RAD
  const sinLat = Math.sin(dLat / 2)
  const sinLon = Math.sin(dLon / 2)
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(Math.max(0, h))))
}

interface IndexedPoint {
  point: GeoPoint
  x: number
  y: number
  z: number
}

interface UnitVector {
  x: number
  y: number
  z: number
}

function toUnitVector(latitude: number, longitude: number): UnitVector {
  const lat = latitude * DEG_TO_RAD
  const lon = longitude * DEG_TO_RAD
  const cosLat = Math.cos(lat)
  return {
    x: cosLat * Math.cos(lon),
    y: cosLat * Math.sin(lon),
    z: Math.sin(lat),
  }
}

function parseOccurredAt(value: string): number | null {
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

function hasValidCoordinates(point: GeoPoint): boolean {
  return Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
}

function indexBaseline(baseline: readonly GeoPoint[]): {
  baselineDays: number
  entries: IndexedPoint[]
} {
  const days = new Set<string>()
  const entries: IndexedPoint[] = []

  for (const point of baseline) {
    if (!hasValidCoordinates(point)) continue
    if (parseOccurredAt(point.occurredAt) === null) continue
    days.add(todayInChile(point.occurredAt))
    const { x, y, z } = toUnitVector(point.latitude, point.longitude)
    entries.push({ point, x, y, z })
  }

  return { baselineDays: days.size, entries }
}

type SpatialGrid = Map<string, IndexedPoint[]>

function cellKey(ix: number, iy: number, iz: number): string {
  return `${ix},${iy},${iz}`
}

// Celdas de 1 a 10 km en la esfera unitaria: acotan la búsqueda por anillos
// sin generar índices enormes cuando el umbral de distancia es muy chico.
const MIN_CELL_CHORD = 2 * Math.sin(1 / (2 * EARTH_RADIUS_KM))
const MAX_CELL_CHORD = 2 * Math.sin(10 / (2 * EARTH_RADIUS_KM))

function cellChordFor(distanceKm: number): number {
  const targetKm = Number.isFinite(distanceKm)
    ? Math.min(10, Math.max(1, distanceKm))
    : 10
  return Math.min(MAX_CELL_CHORD, Math.max(MIN_CELL_CHORD, 2 * Math.sin(targetKm / (2 * EARTH_RADIUS_KM))))
}

function buildGrid(entries: readonly IndexedPoint[], cellSize: number): SpatialGrid {
  const grid: SpatialGrid = new Map()

  for (const entry of entries) {
    const ix = Math.floor(entry.x / cellSize)
    const iy = Math.floor(entry.y / cellSize)
    const iz = Math.floor(entry.z / cellSize)
    const key = cellKey(ix, iy, iz)
    const bucket = grid.get(key)
    if (bucket) bucket.push(entry)
    else grid.set(key, [entry])
  }

  return grid
}

/**
 * Vecino más cercano exacto sobre la esfera unitaria. La distancia de cuerda
 * es monótona con la distancia haversine, así que sirve para ordenar y acotar.
 */
function nearestEntry(
  point: Pick<GeoPoint, "latitude" | "longitude">,
  entries: readonly IndexedPoint[],
  grid: SpatialGrid,
  cellSize: number,
): IndexedPoint {
  const q = toUnitVector(point.latitude, point.longitude)
  const qix = Math.floor(q.x / cellSize)
  const qiy = Math.floor(q.y / cellSize)
  const qiz = Math.floor(q.z / cellSize)

  let bestSq = Infinity
  let best: IndexedPoint | null = null

  const consider = (entry: IndexedPoint) => {
    const dx = entry.x - q.x
    const dy = entry.y - q.y
    const dz = entry.z - q.z
    const sq = dx * dx + dy * dy + dz * dz
    if (sq < bestSq) {
      bestSq = sq
      best = entry
    }
  }

  const inspect = (ix: number, iy: number, iz: number) => {
    const bucket = grid.get(cellKey(ix, iy, iz))
    if (bucket) for (const entry of bucket) consider(entry)
  }

  const maxRing = Math.ceil(2 / cellSize) + 2
  for (let ring = 0; ring <= maxRing; ring++) {
    if (ring > 0) {
      // Si el anillo ya cuesta más que revisar la base completa, se escanea
      // directo; el resultado sigue siendo exacto.
      if (ring > 2 && 24 * ring * ring > entries.length / 8) {
        for (const entry of entries) consider(entry)
        break
      }

      for (let dx = -ring; dx <= ring; dx++) {
        for (let dy = -ring; dy <= ring; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) {
            for (let dz = -ring; dz <= ring; dz++) inspect(qix + dx, qiy + dy, qiz + dz)
          } else {
            inspect(qix + dx, qiy + dy, qiz - ring)
            inspect(qix + dx, qiy + dy, qiz + ring)
          }
        }
      }
    } else {
      inspect(qix, qiy, qiz)
    }

    if (best) {
      const lower = ring * cellSize * (1 - 1e-12)
      if (lower >= 2 || bestSq <= lower * lower) break
    }
  }

  if (!best) {
    // Resguardo: la base ya se validó como no vacía, pero el escaneo garantiza
    // devolver siempre un vecino.
    for (const entry of entries) consider(entry)
  }

  return best!
}

export function detectVehicleRouteDeviations(
  input: DetectRouteDeviationsInput,
): DetectRouteDeviationsResult {
  const distanceKm = input.options?.distanceKm ?? ROUTE_DEVIATION_KM
  const minMinutes = input.options?.minMinutes ?? ROUTE_DEVIATION_MIN_MINUTES
  const minBaselineDays = input.options?.minBaselineDays ?? ROUTE_MIN_BASELINE_DAYS
  const maxGapMinutes = input.options?.maxGapMinutes ?? ROUTE_MAX_POINT_GAP_MINUTES

  const { baselineDays, entries } = indexBaseline(input.baseline)
  if (entries.length === 0 || baselineDays < minBaselineDays) {
    return { evaluable: false, reason: "insufficient_history", baselineDays, deviations: [] }
  }

  const dayPoints: Array<{ point: GeoPoint; time: number }> = []
  for (const point of input.day) {
    if (!hasValidCoordinates(point)) continue
    const time = parseOccurredAt(point.occurredAt)
    if (time === null) continue
    dayPoints.push({ point, time })
  }
  dayPoints.sort((a, b) => a.time - b.time)

  const cellSize = cellChordFor(distanceKm)
  const grid = buildGrid(entries, cellSize)
  const minDurationMs = minMinutes * 60_000
  const maxGapMs = maxGapMinutes * 60_000

  const deviations: RouteDeviation[] = []
  let segment: {
    startedAt: string
    startedTime: number
    lastTime: number
    endedAt: string
    maxDistanceKm: number
    farthestPoint: GeoPoint
    lastPoint: GeoPoint
  } | null = null

  const flush = () => {
    if (!segment) return
    const durationMs = segment.lastTime - segment.startedTime
    if (durationMs >= minDurationMs) {
      deviations.push({
        startedAt: segment.startedAt,
        endedAt: segment.endedAt,
        durationMinutes: durationMs / 60_000,
        maxDistanceKm: segment.maxDistanceKm,
        farthestPoint: segment.farthestPoint,
        lastPoint: segment.lastPoint,
      })
    }
    segment = null
  }

  for (const { point, time } of dayPoints) {
    const nearest = nearestEntry(point, entries, grid, cellSize)
    const distance = haversineKm(point, nearest.point)

    if (!(distance > distanceKm)) {
      flush()
      continue
    }

    if (segment && time - segment.lastTime > maxGapMs) {
      flush()
    }

    if (!segment) {
      segment = {
        startedAt: point.occurredAt,
        startedTime: time,
        lastTime: time,
        endedAt: point.occurredAt,
        maxDistanceKm: distance,
        farthestPoint: point,
        lastPoint: point,
      }
    } else {
      segment.lastTime = time
      segment.endedAt = point.occurredAt
      if (distance > segment.maxDistanceKm) {
        segment.maxDistanceKm = distance
        segment.farthestPoint = point
      }
      segment.lastPoint = point
    }
  }

  flush()
  deviations.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))

  return { evaluable: true, baselineDays, deviations }
}
