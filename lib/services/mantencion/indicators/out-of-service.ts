/**
 * Días-equipo no disponibles del Panel: los intervalos operacionales en mantención o en reparación, recortados a la
 * estadía (faena) donde estaba el equipo cada día. Una baja no cuenta: el equipo sale de la flota, no está indisponible
 * (2026-12-02; antes contaba «fuera de servicio», que ahora es la baja o la reparación según el caso).
 */
import { and, eq, gte, inArray, isNull, lt, lte, or } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicleOperationalIntervals, fuelVehicles, fuelVehicleWorksiteIntervals } from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { isPartialBucket, listBuckets, type DateRange } from "@/lib/indicators/period"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"
import type { MantViewer } from "../access"
import { fleetScopeFor } from "../panel"
import { bucketWindow, type MantIndicatorQuery } from "./shared"

export interface OperationalInterval {
  startedAt: string
  /** `null` = sigue abierto: cuenta hasta `now`. */
  endedAt: string | null
}

/**
 * Días-equipo que los intervalos de detención se traslapan con cada ventana de días civiles
 * chilenos (`from` y `to` inclusive). Un intervalo abierto termina en `now`; el futuro no se
 * mide. El resultado es fraccionario (horas / 24): 6 horas detenido son 0,25 días-equipo.
 */
export function outOfServiceDaysInWindows(
  intervals: readonly OperationalInterval[],
  windows: readonly DateRange[],
  now: Date,
): number[] {
  const nowMs = now.getTime()
  const spans = intervals.map((interval) => ({
    start: Date.parse(interval.startedAt),
    end: interval.endedAt ? Date.parse(interval.endedAt) : nowMs,
  }))
  return windows.map((window) => {
    const start = Date.parse(chileDayStartInstant(window.from))
    const end = Math.min(Date.parse(chileDayStartInstant(addDaysToPlainDate(window.to, 1))), nowMs)
    if (end <= start) return 0
    let ms = 0
    for (const span of spans) {
      const overlap = Math.min(span.end, end) - Math.max(span.start, start)
      if (overlap > 0) ms += overlap
    }
    return ms / 86_400_000
  })
}

export interface OperationalIntervalInStay extends OperationalInterval {
  /** Primer día de la estadía (`YYYY-MM-DD`); `null` = desde siempre. */
  stayStartedOn: string | null
  /** Último día de la estadía, inclusivo; `null` = la vigente. */
  stayEndedOn: string | null
}

/**
 * Recorta cada intervalo a la estadía con la que se une: inicio = el mayor entre el del intervalo y el
 * comienzo del día `stayStartedOn`; fin = el menor entre el del intervalo (`null` = abierto) y el comienzo
 * del día siguiente a `stayEndedOn`. Lo que queda vacío (no solapa) se descarta. El resultado alimenta a
 * `outOfServiceDaysInWindows` sin cambios.
 */
export function clipToStays(rows: readonly OperationalIntervalInStay[]): OperationalInterval[] {
  const clipped: OperationalInterval[] = []
  for (const row of rows) {
    const stayStart = row.stayStartedOn ? chileDayStartInstant(row.stayStartedOn) : null
    const stayEnd = row.stayEndedOn ? chileDayStartInstant(addDaysToPlainDate(row.stayEndedOn, 1)) : null
    const startMs = Math.max(Date.parse(row.startedAt), stayStart ? Date.parse(stayStart) : -Infinity)
    const endMs = Math.min(row.endedAt ? Date.parse(row.endedAt) : Infinity, stayEnd ? Date.parse(stayEnd) : Infinity)
    if (endMs <= startMs) continue
    clipped.push({
      startedAt: new Date(startMs).toISOString(),
      // Abierto sólo si ni el intervalo ni la estadía tienen fin.
      endedAt: Number.isFinite(endMs) ? new Date(endMs).toISOString() : null,
    })
  }
  return clipped
}

const round1 = (value: number) => Math.round(value * 10) / 10

export interface OutOfServicePoint {
  key: string
  /** Días-equipo detenidos en el balde (1 decimal). */
  days: number
  partial: boolean
}

export interface OutOfServiceIndicators {
  points: OutOfServicePoint[]
  total: number
  totalPrevious: number
}

/**
 * Días-equipo no disponibles por balde de la ventana de los gráficos (`query.chart`): traslape de los intervalos operacionales en
 * `mantencion` o `reparacion` (los dos estados que el Panel operacional cuenta como detenido, `FLEET_STOPPED_STATUSES`)
 * de los equipos activos del alcance. El total y el del período
 * anterior se miden sobre el período (`query.from/to`, `query.previous`), no sobre la ventana: una sola
 * consulta de intervalos (la unión de ambos rangos) y cada cifra se calcula con su propia ventana.
 */
export async function loadOutOfService(viewer: MantViewer, query: MantIndicatorQuery, now: Date = new Date()): Promise<OutOfServiceIndicators> {
  const today = query.today ?? todayInChile(now)
  const { chart } = query
  const earliest = [chart.from, query.previous.from, query.from].reduce((min, value) => (value < min ? value : min))
  const latest = chart.to > query.to ? chart.to : query.to
  const rangeStart = chileDayStartInstant(earliest)
  const rangeEnd = chileDayStartInstant(addDaysToPlainDate(latest, 1))
  // Cada intervalo se une con las estadías del equipo que lo solapan y se recorta a la intersección: un
  // día detenido cuenta en la faena donde estaba el equipo ese día (el del traslado, en la nueva), y el
  // alcance y el filtro de faena miden esa faena, no la actual. La estadía sin inicio es «desde siempre» y
  // sin fin es la vigente; `ended_on` es inclusivo, así que el corte es el inicio del día siguiente.
  const rows = await db.select({
    startedAt: fuelVehicleOperationalIntervals.startedAt,
    endedAt: fuelVehicleOperationalIntervals.endedAt,
    stayStartedOn: fuelVehicleWorksiteIntervals.startedOn,
    stayEndedOn: fuelVehicleWorksiteIntervals.endedOn,
  })
    .from(fuelVehicleOperationalIntervals)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, fuelVehicleOperationalIntervals.vehicleId))
    .innerJoin(fuelVehicleWorksiteIntervals, eq(fuelVehicleWorksiteIntervals.vehicleId, fuelVehicleOperationalIntervals.vehicleId))
    .where(and(
      eq(fuelVehicles.isActive, true),
      query.vehicleId ? eq(fuelVehicles.id, query.vehicleId) : undefined,
      inArray(fuelVehicleOperationalIntervals.status, ["mantencion", "reparacion"]),
      worksiteScopeSqlFor(fleetScopeFor(viewer, query.worksiteId), fuelVehicleWorksiteIntervals.worksiteId),
      lt(fuelVehicleOperationalIntervals.startedAt, rangeEnd),
      or(isNull(fuelVehicleOperationalIntervals.endedAt), gte(fuelVehicleOperationalIntervals.endedAt, rangeStart)),
      // La estadía debe tocar el rango: texto contra texto (fechas civiles).
      or(isNull(fuelVehicleWorksiteIntervals.startedOn), lte(fuelVehicleWorksiteIntervals.startedOn, latest)),
      or(isNull(fuelVehicleWorksiteIntervals.endedOn), gte(fuelVehicleWorksiteIntervals.endedOn, earliest)),
    ))
  const intervals = clipToStays(rows)
  const keys = listBuckets(chart.from, chart.to, chart.granularity)
  const range = { from: chart.from, to: chart.to }
  const windows = [
    ...keys.map((key) => bucketWindow(key, chart.granularity, range, today)),
    // La ventana del período completo y la del anterior: el total no es la suma de los baldes
    // (redondeados a 1 decimal y, con la ventana de seis meses, de más meses que el período).
    { from: query.from, to: query.to < today ? query.to : today },
    query.previous,
  ]
  const days = outOfServiceDaysInWindows(intervals, windows, now)
  const bucketDays = days.slice(0, keys.length)
  return {
    points: keys.map((key, index) => ({
      key,
      days: round1(bucketDays[index] ?? 0),
      partial: isPartialBucket(key, chart.granularity, today) && chart.to >= today,
    })),
    total: round1(days[keys.length] ?? 0),
    totalPrevious: round1(days[keys.length + 1] ?? 0),
  }
}
