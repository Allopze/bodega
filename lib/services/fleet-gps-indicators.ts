import type { Session } from "next-auth"
import { and, desc, eq, gte, inArray, isNotNull, lt, or, sql, type AnyColumn, type SQL } from "drizzle-orm"
import { db } from "@/db"
import {
  fleetGpsAlerts,
  fleetGpsDeviceLinks,
  fleetGpsLatestPositions,
  fleetGpsTrips,
  fuelAnomalyRules,
  fuelEquipmentTypes,
  fuelMeterReadings,
  fuelTelemetryDaily,
  fuelVehicleWorksiteIntervals,
  fuelVehicles,
  worksites,
} from "@/db/schema"
import { can } from "@/lib/auth/can"
import { worksiteScopeSql } from "@/lib/auth/scope"
import { stayWorksiteOnIsoTextDaySql } from "@/lib/combustibles/control/queries/field-filters"
import { stayWorksiteOnDaySql } from "@/lib/fleet/stays-sql"
import { isPersonalUseDay, type PersonalUseIndex } from "@/lib/fleet/personal-use"
import { notPersonalUseOnDaySql } from "@/lib/fleet/personal-use-sql"
import { loadPersonalUseIndex } from "@/lib/services/fleet-personal-use"
import { maxMeterRatePerDayOf, meterSeriesSegments, segmentTouchesExcludedDay, type MeterSeriesPoint } from "@/lib/combustibles/meter-series"
import { getIdleFleetMonths, listIdleVehicles } from "@/lib/combustibles/control/queries/idle"
import type { ControlFilters } from "@/lib/combustibles/control/filters"
import { bucketKey, listBuckets, rangeLengthDays, type DateRange, type IndicatorGranularity } from "@/lib/indicators/period"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"
import {
  isCountedGpsAlertClass,
  type CountedGpsAlertClass,
  type GpsAlertClass,
} from "./fleet-gps-alert-class"
import { getSpeedingEpisodeGapMinutes } from "@/lib/settings/fleet-report"

/**
 * Indicadores GPS de Control operacional (`/flota/indicadores`): uso de la flota
 * (km y horas de motor), ralentí y conducción.
 *
 * Fuentes, y por qué cada una:
 * - `fuel_meter_readings` con las tres fuentes GPS (`gps_onway`, `gps_wialon`,
 *   `visionlink_api`), nunca `copec_tct`: el avance de odómetro y horómetro.
 * - `fuel_telemetry_daily` (VisionLink): horas de trabajo y de ralentí. Se lee con
 *   `getIdleFleetMonths`, la misma consulta de «Motor en vacío», para que las dos
 *   pantallas no discrepen.
 * - `fleet_gps_trips` y `fleet_gps_alerts` (sólo OnWay): viajes y alertas. Las
 *   columnas de duración de los viajes no se usan: su formato no es uniforme
 *   (`PT5H` en unos, `00:10:00` en otros).
 *
 * Todas las consultas se acotan por faena con `worksiteScopeSql`; una faena fuera
 * del alcance del rol devuelve cero filas, no las de esa faena.
 */

// ── Fuentes de medidor ───────────────────────────────────────────────────────

export type GpsMeterSource = "visionlink_api" | "gps_wialon" | "gps_onway"
export type GpsMeterType = "odometer" | "hour_meter"

export const GPS_METER_SOURCES: readonly GpsMeterSource[] = ["visionlink_api", "gps_wialon", "gps_onway"]

/**
 * Orden de preferencia por medidor. Es el de `computeGpsAdvance` en
 * `operational-control.ts`: el horómetro oficial de Cat (VisionLink) primero, y
 * para el odómetro Wialon antes que OnWay.
 */
const SOURCE_PRIORITY: Record<GpsMeterType, readonly GpsMeterSource[]> = {
  hour_meter: ["visionlink_api", "gps_wialon", "gps_onway"],
  odometer: ["gps_wialon", "gps_onway"],
}

/**
 * Elige UNA fuente por equipo y medidor: nunca se encadenan puntos de
 * proveedores distintos, porque son medidores y calibraciones distintas
 * (misma regla que el Panel operacional).
 *
 * Una adaptación respecto del Panel: allá se exige que la fuente cubra el
 * período completo, porque el avance divide un gasto de ese período. Aquí se
 * grafica actividad dentro de una ventana, así que no se exige cobertura total;
 * en cambio una fuente con apenas un puñado de lecturas no desplaza a otra con
 * historia: gana la de mayor prioridad cuyo número de lecturas diarias llegue a
 * la mitad de la mejor.
 */
export function pickGpsMeterSource(
  meterType: GpsMeterType,
  readingDays: Partial<Record<GpsMeterSource, number>>,
): GpsMeterSource | null {
  const candidates = SOURCE_PRIORITY[meterType].filter((source) => (readingDays[source] ?? 0) >= 2)
  if (candidates.length === 0) return null
  const best = Math.max(...candidates.map((source) => readingDays[source] ?? 0))
  return candidates.find((source) => (readingDays[source] ?? 0) >= best / 2) ?? candidates[0]!
}

/**
 * Avance atribuido a cada día: el de los pares consecutivos que ningún control
 * objeta (`meterSeriesSegments`: sin retrocesos ni saltos imposibles, con la cota
 * `maxPerDay`), asignado al día de la lectura que cierra el par. La serie trae una
 * lectura por día chileno.
 *
 * `isExcludedDay` (uso personal del equipo): un par que recorre algún día excluido
 * no se suma —la misma regla de `meterSeriesAdvance`, para que un equipo no
 * muestre km distintos en dos pantallas de gestión—. Las lecturas no se quitan:
 * quitarlas haría que el par que salta el hueco sumara los km del uso personal.
 */
export function dailyAdvanceFromSeries(
  points: readonly MeterSeriesPoint[],
  maxPerDay: number,
  isExcludedDay?: (day: string) => boolean,
): Array<{ day: string; advance: number }> {
  const out: Array<{ day: string; advance: number }> = []
  for (const segment of meterSeriesSegments(points, maxPerDay)) {
    if (segment.status !== "counted" || segment.advance <= 0) continue
    if (isExcludedDay && segmentTouchesExcludedDay(segment, isExcludedDay)) continue
    out.push({ day: todayInChile(segment.to.occurredAt), advance: segment.advance })
  }
  return out
}

// ── Semanas ──────────────────────────────────────────────────────────────────

/** Lunes de la semana de una fecha civil «YYYY-MM-DD». */
export function weekStart(plainDate: string): string {
  const dow = new Date(Date.parse(`${plainDate}T00:00:00Z`)).getUTCDay() // 0 = domingo
  return addDaysToPlainDate(plainDate, -((dow + 6) % 7))
}

/** Semanas del rango (por su lunes), incluidas las vacías. */
export function listWeeks(from: string, to: string): string[] {
  const keys: string[] = []
  for (let week = weekStart(from); week <= to; week = addDaysToPlainDate(week, 7)) keys.push(week)
  return keys
}

export type AlertGranularity = "week" | "month"

/** Hasta ~6 meses las alertas se leen por semana; sobre eso, por mes (más de 27 columnas apiladas no se leen). */
export const ALERT_WEEK_MAX_DAYS = 190

export function alertGranularity(from: string, to: string): AlertGranularity {
  return rangeLengthDays(from, to) <= ALERT_WEEK_MAX_DAYS ? "week" : "month"
}

export function alertBucketKey(plainDate: string, granularity: AlertGranularity): string {
  return granularity === "week" ? weekStart(plainDate) : plainDate.slice(0, 7)
}

export function listAlertBuckets(from: string, to: string, granularity: AlertGranularity): string[] {
  return granularity === "week" ? listWeeks(from, to) : listBuckets(from, to, "month")
}

// ── Entrada común ────────────────────────────────────────────────────────────

export interface GpsIndicatorsInput {
  /** Período medido: de él salen las cifras, los rankings y los desgloses (por equipo, por faena). */
  from: string
  to: string
  previous: DateRange
  granularity: IndicatorGranularity
  /**
   * Ventana de los gráficos de evolución (`IndicatorPeriod.chart`): el propio período si abarca tres
   * meses o más; si no, los seis meses que terminan en él. Las series (baldes) siguen a esta ventana
   * y todo lo demás, al período: no se mezclan.
   */
  chart: { from: string; to: string; granularity: IndicatorGranularity }
  /** Faena elegida; el alcance del rol manda sobre ella. */
  worksiteId?: string
}

/** El día más temprano que alguna cifra o serie necesita: el menor entre la ventana del gráfico y el período anterior. */
function earliestDay(input: GpsIndicatorsInput): string {
  return input.chart.from < input.previous.from ? input.chart.from : input.previous.from
}

/** Rango [from, to] de la consulta como instantes: inicio del primer día y del día siguiente al último. */
function instantRange(from: string, to: string): { start: string; end: string } {
  return { start: chileDayStartInstant(from), end: chileDayStartInstant(addDaysToPlainDate(to, 1)) }
}

const chileDay = (column: SQL | AnyColumn) =>
  sql<string>`to_char((${column} at time zone 'America/Santiago'), 'YYYY-MM-DD')`

/**
 * Equipos que cuentan como flota: los que no están dados de baja (igual que
 * `gpsCross.totalVehicles` del Panel). «Inactivo» no es un valor de `operational_status`
 * (operativo, mantencion, reparacion, baja): el Panel lo deriva de `is_active = false`, así que
 * el filtro va sobre `is_active`.
 *
 * El alcance y la faena elegida NO se miden por la faena actual del equipo sino por la del día
 * de cada dato (`stayWorksiteOnDaySql`): un equipo trasladado cuenta sus viajes, alertas y lecturas
 * anteriores en la faena donde estaba. Esta condición sólo deja pasar a los equipos activos; el
 * filtro por faena lo aplica cada consulta sobre su propio día.
 */
const ACTIVE_VEHICLE = eq(fuelVehicles.isActive, true)

/**
 * Equipos que pertenecieron al alcance (y a la faena elegida) en algún momento de la ventana
 * `[fromDay, toDay]`: los de la faena actual más los que estuvieron en ella y ya se fueron. La
 * lista de «Uso de la flota» necesita a los segundos para repartir lo que recorrieron allí.
 */
function vehiclesInScopeDuring(session: Session, worksiteId: string | undefined, fromDay: string, toDay: string): SQL | undefined {
  const stayScope = worksiteScopeSql(session, sql`i.worksite_id`, worksiteId)
  return and(
    ACTIVE_VEHICLE,
    or(
      worksiteScopeSql(session, fuelVehicles.worksiteId, worksiteId),
      sql`exists (
        select 1 from ${fuelVehicleWorksiteIntervals} i
        where i.vehicle_id = "fuel_vehicles"."id"
          and ${stayScope ?? sql`true`}
          and (i.started_on is null or i.started_on <= ${toDay})
          and (i.ended_on is null or i.ended_on >= ${fromDay})
      )`,
    ),
  )
}

// ── Uso de la flota ──────────────────────────────────────────────────────────

export interface GpsVehicleUsage {
  vehicleId: string
  code: string | null
  plate: string
  typeName: string
  worksiteId: string
  worksiteName: string
  km: number
  hours: number
}

export interface GpsWorksiteUsage {
  worksiteId: string
  name: string
  km: number
  hours: number
  vehicles: number
}

export interface GpsUsageBucket {
  key: string
  km: number
  hours: number
}

export interface GpsUsageIndicators {
  /** Equipos de la flota en el alcance (no dados de baja). */
  fleetVehicles: number
  /** Los que tienen GPS o telemetría vinculados: dispositivo, posición, lecturas de medidor o telemetría VisionLink. */
  linkedVehicles: number
  /** Vinculados con alguna lectura de medidor en el período. */
  vehiclesWithReadings: number
  /** Con avance de km u horas en el período. */
  vehiclesWithUse: number
  /** Con km en el período (los que entran al ranking de recorrido, que muestra los primeros). */
  vehiclesWithKm: number
  /** Con horas de motor en el período (los que entran al ranking de horas). */
  vehiclesWithHours: number
  km: { current: number; previous: number }
  hours: { current: number; previous: number }
  /**
   * Cobertura de lecturas de cada período: pares equipo-día con alguna lectura GPS. Los dos
   * períodos miden lo mismo (igual largo), así que sirve para saber si el anterior es comparable.
   */
  readingDays: { current: number; previous: number }
  /** La serie de la ventana del gráfico (`period.chart`), no del período: puede abarcar más meses que las cifras. */
  buckets: GpsUsageBucket[]
  byWorksite: GpsWorksiteUsage[]
  /** Con más km primero; sólo los que recorrieron algo. */
  topByKm: GpsVehicleUsage[]
  /** Con más horas primero; sólo los que registraron horas. */
  topByHours: GpsVehicleUsage[]
}

export interface GpsUsageVehicleRow {
  id: string
  code: string | null
  plate: string
  typeName: string
  typeSlug: string
  worksiteId: string
  worksiteName: string
}

export interface GpsMeterReadingRow {
  vehicleId: string | null
  source: string
  meterType: string
  occurredAt: string
  value: number | string
  /**
   * Faena en que estaba el equipo el día de la lectura (su estadía), no la actual. Sin ella
   * (filas armadas a mano) el día cuenta en la faena actual del equipo.
   */
  worksiteId?: string | null
  /** La faena del día está dentro del alcance del rol y de la faena elegida. Sin ella, sí. */
  inScope?: boolean
}

const TOP_VEHICLES = 8

/** Lo que la agregación necesita, sin acceso a datos (la prueba pura la alimenta a mano). */
export function buildGpsUsage(input: {
  vehicles: readonly GpsUsageVehicleRow[]
  meterRows: readonly GpsMeterReadingRow[]
  /** Equipos con GPS/telemetría vinculados además de los que traen lecturas. */
  linkedExtra: ReadonlySet<string>
  rule: { config: string | null }
  period: GpsIndicatorsInput
  /** Nombre de cada faena, para rotular el reparto por faena (las faenas de días pasados no están en la lista de equipos). */
  worksiteNames?: ReadonlyMap<string, string>
  /** Períodos de uso personal de los equipos: sus días no suman km ni horas. Sin él, nada se excluye. */
  personalUse?: PersonalUseIndex
}): GpsUsageIndicators {
  const { vehicles, meterRows, linkedExtra, rule, period } = input
  const vehicleById = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]))
  // Faena y alcance de cada equipo-día, según la lectura de ese día: el avance de un día cuenta
  // en la faena donde estaba el equipo ESE día y sólo si esa faena está en el alcance.
  const dayContext = new Map<string, { worksiteId: string | null; inScope: boolean }>()
  for (const row of meterRows) {
    if (!row.vehicleId) continue
    dayContext.set(`${row.vehicleId}|${todayInChile(row.occurredAt)}`, {
      worksiteId: row.worksiteId === undefined ? (vehicleById.get(row.vehicleId)?.worksiteId ?? null) : row.worksiteId,
      inScope: row.inScope ?? true,
    })
  }

  // Series por equipo, fuente y medidor (ya llegan ordenadas por día).
  const series = new Map<string, MeterSeriesPoint[]>()
  const readingVehicles = new Set<string>()
  const readingDaysCurrent = new Set<string>()
  const readingDaysPrevious = new Set<string>()
  const anyReadingVehicles = new Set<string>()
  for (const row of meterRows) {
    if (!row.vehicleId || !vehicleById.has(row.vehicleId)) continue
    // La serie lleva TODAS las lecturas del equipo, también las de días en otra faena: el avance
    // de un día sale del par con la lectura anterior, y saltarse días de otra faena lo inflaría.
    const key = `${row.vehicleId}|${row.meterType}|${row.source}`
    const list = series.get(key) ?? []
    list.push({ value: Number(row.value), occurredAt: row.occurredAt })
    series.set(key, list)
    if (row.inScope === false) continue
    anyReadingVehicles.add(row.vehicleId)
    const day = todayInChile(row.occurredAt)
    if (day >= period.from && day <= period.to) {
      readingVehicles.add(row.vehicleId)
      readingDaysCurrent.add(`${row.vehicleId}|${day}`)
    } else if (day >= period.previous.from && day <= period.previous.to) {
      readingDaysPrevious.add(`${row.vehicleId}|${day}`)
    }
  }

  const bucketKeys = listBuckets(period.chart.from, period.chart.to, period.chart.granularity)
  const buckets = new Map(bucketKeys.map((key) => [key, { key, km: 0, hours: 0 }]))
  const perVehicle = new Map<string, { km: number; hours: number }>()
  /** Lo mismo por faena del día: `faena|equipo`. */
  const perWorksiteVehicle = new Map<string, { worksiteId: string; vehicleId: string; km: number; hours: number }>()
  const km = { current: 0, previous: 0 }
  const hours = { current: 0, previous: 0 }

  for (const vehicle of vehicles) {
    for (const meterType of ["odometer", "hour_meter"] as const) {
      const counts: Partial<Record<GpsMeterSource, number>> = {}
      for (const source of GPS_METER_SOURCES) {
        const points = series.get(`${vehicle.id}|${meterType}|${source}`)
        if (points) counts[source] = points.length
      }
      const source = pickGpsMeterSource(meterType, counts)
      if (!source) continue
      const points = series.get(`${vehicle.id}|${meterType}|${source}`) ?? []
      const maxPerDay = maxMeterRatePerDayOf(rule, meterType === "odometer" ? "km" : "hora", vehicle.typeSlug || undefined)
      const total = meterType === "odometer" ? km : hours
      const field = meterType === "odometer" ? "km" : "hours"
      const personalUse = input.personalUse
      const isExcludedDay = personalUse ? (day: string) => isPersonalUseDay(personalUse, vehicle.id, day) : undefined
      for (const { day, advance } of dailyAdvanceFromSeries(points, maxPerDay, isExcludedDay)) {
        const context = dayContext.get(`${vehicle.id}|${day}`)
        if (context && !context.inScope) continue
        // La serie y las cifras son comprobaciones independientes: un día puede estar en la
        // ventana del gráfico, en el período, en el anterior, o en varios a la vez.
        if (day >= period.chart.from && day <= period.chart.to) {
          const bucket = buckets.get(bucketKey(day, period.chart.granularity))
          if (bucket) bucket[field] += advance
        }
        if (day >= period.from && day <= period.to) {
          total.current += advance
          const acc = perVehicle.get(vehicle.id) ?? { km: 0, hours: 0 }
          acc[field] += advance
          perVehicle.set(vehicle.id, acc)
          const worksiteId = context?.worksiteId ?? vehicle.worksiteId
          const cell = perWorksiteVehicle.get(`${worksiteId}|${vehicle.id}`) ?? { worksiteId, vehicleId: vehicle.id, km: 0, hours: 0 }
          cell[field] += advance
          perWorksiteVehicle.set(`${worksiteId}|${vehicle.id}`, cell)
        } else if (day >= period.previous.from && day <= period.previous.to) {
          total.previous += advance
        }
      }
    }
  }

  const usageRows: GpsVehicleUsage[] = [...perVehicle.entries()].flatMap(([vehicleId, used]) => {
    const vehicle = vehicleById.get(vehicleId)
    if (!vehicle || (used.km <= 0 && used.hours <= 0)) return []
    return [{
      vehicleId,
      code: vehicle.code,
      plate: vehicle.plate,
      typeName: vehicle.typeName,
      worksiteId: vehicle.worksiteId,
      worksiteName: vehicle.worksiteName,
      km: used.km,
      hours: used.hours,
    }]
  })

  // El reparto por faena suma lo que cada equipo hizo en cada faena, día a día: un equipo trasladado
  // aparece en las dos, con lo que recorrió en cada una. Los rótulos de equipo siguen con la faena actual.
  const worksiteNameOf = (worksiteId: string) =>
    input.worksiteNames?.get(worksiteId) ?? vehicles.find((vehicle) => vehicle.worksiteId === worksiteId)?.worksiteName ?? worksiteId
  const byWorksiteMap = new Map<string, GpsWorksiteUsage>()
  for (const cell of perWorksiteVehicle.values()) {
    if (cell.km <= 0 && cell.hours <= 0) continue
    const acc = byWorksiteMap.get(cell.worksiteId) ?? { worksiteId: cell.worksiteId, name: worksiteNameOf(cell.worksiteId), km: 0, hours: 0, vehicles: 0 }
    acc.km += cell.km
    acc.hours += cell.hours
    acc.vehicles += 1
    byWorksiteMap.set(cell.worksiteId, acc)
  }

  const byCode = (a: GpsVehicleUsage, b: GpsVehicleUsage) => (a.code ?? a.plate).localeCompare(b.code ?? b.plate, "es")
  const linked = new Set<string>([...linkedExtra, ...anyReadingVehicles].filter((id) => vehicleById.has(id)))
  return {
    fleetVehicles: vehicles.length,
    linkedVehicles: linked.size,
    vehiclesWithReadings: [...readingVehicles].filter((id) => linked.has(id)).length,
    vehiclesWithUse: usageRows.length,
    vehiclesWithKm: usageRows.filter((row) => row.km > 0).length,
    vehiclesWithHours: usageRows.filter((row) => row.hours > 0).length,
    km,
    hours,
    readingDays: { current: readingDaysCurrent.size, previous: readingDaysPrevious.size },
    buckets: bucketKeys.map((key) => buckets.get(key)!),
    byWorksite: [...byWorksiteMap.values()].sort((a, b) => b.km - a.km || b.hours - a.hours || a.name.localeCompare(b.name, "es")),
    topByKm: usageRows.filter((row) => row.km > 0).sort((a, b) => b.km - a.km || byCode(a, b)).slice(0, TOP_VEHICLES),
    topByHours: usageRows.filter((row) => row.hours > 0).sort((a, b) => b.hours - a.hours || byCode(a, b)).slice(0, TOP_VEHICLES),
  }
}

/** «Uso de la flota»: km y horas de motor por balde, faena y equipo, con el período anterior para la variación. */
export async function getGpsUsageIndicators(session: Session, input: GpsIndicatorsInput): Promise<GpsUsageIndicators> {
  if (!can(session, "flota:view")) throw new Error("Sin permisos para ver los indicadores GPS")
  // Equipos que estuvieron en el alcance durante la ventana que se lee (la lectura previa del primer día incluida).
  const windowFrom = addDaysToPlainDate(earliestDay(input), -1)
  const scope = vehiclesInScopeDuring(session, input.worksiteId, windowFrom, input.to)

  const vehicleRows = await db
    .select({
      id: fuelVehicles.id,
      code: fuelVehicles.code,
      plate: fuelVehicles.plate,
      typeName: fuelEquipmentTypes.name,
      typeSlug: fuelEquipmentTypes.slug,
      worksiteId: fuelVehicles.worksiteId,
      worksiteName: worksites.name,
    })
    .from(fuelVehicles)
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .where(scope)
    .orderBy(fuelVehicles.plate)

  if (vehicleRows.length === 0) return buildGpsUsage({ vehicles: [], meterRows: [], linkedExtra: new Set(), rule: { config: null }, period: input })
  const vehicleIds = vehicleRows.map((vehicle) => vehicle.id)
  const personalUsePromise = loadPersonalUseIndex(vehicleIds)

  // Una lectura por equipo, fuente, medidor y día chileno (la última del día), igual
  // que el Panel. Una sola consulta cubre la unión de la ventana del gráfico y el período
  // anterior (los dos terminan en `to`); así la serie larga no suma una consulta por cada
  // rango, y `buildGpsUsage` reparte cada día entre serie, período y anterior. Se parte un
  // día antes: el par que abre el primer día necesita su lectura previa.
  const { start, end } = instantRange(windowFrom, input.to)
  const dayExpr = chileDay(sql`${fuelMeterReadings.occurredAt}::timestamptz`)
  // Faena del día de la lectura (no la actual) y si cae en el alcance: se traen TODAS las lecturas de los
  // equipos y el alcance se aplica por día en la agregación, porque filtrar en la consulta dejaría pares
  // de lecturas que saltan los días de otra faena.
  const readingWorksite = stayWorksiteOnIsoTextDaySql(fuelMeterReadings.vehicleId, fuelMeterReadings.occurredAt)
  const readingInScope = worksiteScopeSql(session, readingWorksite, input.worksiteId) ?? sql`true`
  const [meterRows, ruleRows, positionRows, linkRows, telemetryRows, worksiteRows] = await Promise.all([
    db.selectDistinctOn(
      [fuelMeterReadings.vehicleId, fuelMeterReadings.source, fuelMeterReadings.meterType, dayExpr],
      {
        vehicleId: fuelMeterReadings.vehicleId,
        source: fuelMeterReadings.source,
        meterType: fuelMeterReadings.meterType,
        occurredAt: fuelMeterReadings.occurredAt,
        value: fuelMeterReadings.value,
        worksiteId: readingWorksite,
        inScope: sql<boolean>`coalesce(${readingInScope}, false)`,
      },
    )
      .from(fuelMeterReadings)
      .where(and(
        inArray(fuelMeterReadings.source, [...GPS_METER_SOURCES]),
        inArray(fuelMeterReadings.vehicleId, vehicleIds),
        gte(fuelMeterReadings.occurredAt, start),
        lt(fuelMeterReadings.occurredAt, end),
      ))
      .orderBy(
        fuelMeterReadings.vehicleId,
        fuelMeterReadings.source,
        fuelMeterReadings.meterType,
        dayExpr,
        desc(fuelMeterReadings.occurredAt),
      ),
    db.select({ config: fuelAnomalyRules.config }).from(fuelAnomalyRules).where(eq(fuelAnomalyRules.code, "salto_medidor_implausible")).limit(1),
    db.selectDistinct({ vehicleId: fleetGpsLatestPositions.vehicleId }).from(fleetGpsLatestPositions).where(inArray(fleetGpsLatestPositions.vehicleId, vehicleIds)),
    db.selectDistinct({ vehicleId: fleetGpsDeviceLinks.vehicleId }).from(fleetGpsDeviceLinks)
      .where(and(eq(fleetGpsDeviceLinks.status, "linked"), inArray(fleetGpsDeviceLinks.vehicleId, vehicleIds))),
    db.selectDistinct({ vehicleId: fuelTelemetryDaily.vehicleId }).from(fuelTelemetryDaily).where(inArray(fuelTelemetryDaily.vehicleId, vehicleIds)),
    db.select({ id: worksites.id, name: worksites.name }).from(worksites),
  ])

  const linkedExtra = new Set<string>()
  for (const row of [...positionRows, ...linkRows, ...telemetryRows]) if (row.vehicleId) linkedExtra.add(row.vehicleId)

  return buildGpsUsage({
    vehicles: vehicleRows,
    meterRows,
    linkedExtra,
    rule: { config: ruleRows[0]?.config ?? null },
    period: input,
    worksiteNames: new Map(worksiteRows.map((row) => [row.id, row.name])),
    personalUse: await personalUsePromise,
  })
}

// ── Ralentí (VisionLink) ─────────────────────────────────────────────────────

export interface GpsIdleMonth {
  /** «YYYY-MM». */
  key: string
  workingHours: number
  idleHours: number
}

export interface GpsIdleIndicators {
  /** Un elemento por mes de la ventana del gráfico con telemetría; los meses sin ella no aparecen (un hueco, no un cero). */
  months: GpsIdleMonth[]
  /** Equipos con telemetría VisionLink en el período. */
  vehicles: number
  /** Σ ralentí ÷ Σ funcionamiento, en %; `null` sin horas. */
  idlePct: number | null
  previousIdlePct: number | null
  workingHours: number
  idleHours: number
  /** Horas de funcionamiento (trabajo + ralentí) de cada período: la cobertura para comparar. */
  operatingHours: { current: number; previous: number }
}

function controlFilters(range: DateRange, worksiteId?: string): ControlFilters {
  return { year: Number(range.from.slice(0, 4)), months: [], worksiteId, from: range.from, to: range.to, page: 1 }
}

function pctOf(idleHours: number, workingHours: number): number | null {
  const operating = idleHours + workingHours
  return operating > 0 ? (idleHours / operating) * 100 : null
}

/**
 * Horas de trabajo y de ralentí por mes. Las horas de funcionamiento incluyen el
 * ralentí (trabajo = funcionamiento − ralentí), como en «Motor en vacío»; por eso el
 * % es ralentí ÷ (trabajo + ralentí). Exige `combustibles:view`, el permiso de la
 * pantalla a la que remite.
 */
export async function getGpsIdleIndicators(session: Session, input: GpsIndicatorsInput): Promise<GpsIdleIndicators> {
  if (!can(session, "combustibles:view")) throw new Error("Sin permisos para ver el ralentí")
  const current = controlFilters({ from: input.from, to: input.to }, input.worksiteId)
  // La serie mensual sigue a la ventana del gráfico y el % y las horas, al período. Cuando la
  // ventana ES el período (rangos de tres meses o más) se reutiliza la misma consulta; si no,
  // se suma una sola agregación por mes sobre la ventana (`getIdleFleetMonths` no da días, así
  // que el período no puede sacarse de los meses completos de la ventana).
  const sameWindow = input.chart.from === input.from && input.chart.to === input.to
  const [periodRows, previousRows, chartRows, vehicles] = await Promise.all([
    getIdleFleetMonths(session, current),
    getIdleFleetMonths(session, controlFilters(input.previous, input.worksiteId)),
    sameWindow ? Promise.resolve(null) : getIdleFleetMonths(session, controlFilters(input.chart, input.worksiteId)),
    listIdleVehicles(session, current),
  ])
  const months = (chartRows ?? periodRows).map((row) => ({ key: row.month, workingHours: row.workingHours, idleHours: row.idleHours }))
  const workingHours = periodRows.reduce((sum, row) => sum + row.workingHours, 0)
  const idleHours = periodRows.reduce((sum, row) => sum + row.idleHours, 0)
  const previousIdle = previousRows.reduce((sum, row) => sum + row.idleHours, 0)
  const previousWorking = previousRows.reduce((sum, row) => sum + row.workingHours, 0)
  return {
    months,
    vehicles: vehicles.length,
    idlePct: pctOf(idleHours, workingHours),
    previousIdlePct: pctOf(previousIdle, previousWorking),
    workingHours,
    idleHours,
    operatingHours: { current: workingHours + idleHours, previous: previousWorking + previousIdle },
  }
}

// ── Viajes y alertas (OnWay) ─────────────────────────────────────────────────

export interface GpsTripBucket {
  key: string
  trips: number
  km: number
}

export interface GpsAlertBucket {
  key: string
  counts: Record<CountedGpsAlertClass, number>
}

export interface GpsSpeedingVehicle {
  vehicleId: string
  code: string | null
  plate: string
  typeName: string
  count: number
}

export interface GpsDrivingIndicators {
  /** Días con algún viaje o alerta de OnWay en cada período: la cobertura para comparar. */
  coverageDays: { current: number; previous: number }
  trips: { current: number; previous: number; km: number }
  /** La serie de la ventana del gráfico; `trips` y `coverageDays` son del período. */
  tripBuckets: GpsTripBucket[]
  alertGranularity: AlertGranularity
  /** La serie de la ventana del gráfico (semanas o meses), no del período; cuenta episodios por clase. */
  alertBuckets: GpsAlertBucket[]
  /** Total del período por clase (sin las operacionales): episodios, no alertas crudas. */
  alertTotals: Record<CountedGpsAlertClass, number>
  speeding: { current: number; previous: number }
  topSpeeding: GpsSpeedingVehicle[]
  /** Equipos con algún episodio de exceso en el período: el ranking muestra los primeros. */
  speedingVehicles: number
}

const emptyCounts = (): Record<CountedGpsAlertClass, number> => ({ speeding: 0, harsh_driving: 0, pothole: 0, idle: 0, other: 0 })

/**
 * Agregación pura de los episodios de alertas ya agrupados por equipo, día y clase.
 * La consulta SQL hace la clasificación y el agrupamiento por episodio (misma
 * regla que `groupSpeedingAlertsIntoEpisodes`: hueco de hasta la separación de
 * `/admin/parametros/flota` (5 minutos de fábrica) entre alertas del mismo equipo y clase,
 * asignado al día de la primera alerta); aquí sólo se reparten entre baldes,
 * período y período anterior.
 */
export function buildGpsAlertAggregates(input: {
  rows: ReadonlyArray<{ vehicleId: string | null; day: string; alertClass: GpsAlertClass; n: number }>
  vehicles: ReadonlyMap<string, { code: string | null; plate: string; typeName: string }>
  period: GpsIndicatorsInput
}): Pick<GpsDrivingIndicators, "alertGranularity" | "alertBuckets" | "alertTotals" | "speeding" | "topSpeeding" | "speedingVehicles"> {
  const { rows, vehicles, period } = input
  const granularity = alertGranularity(period.chart.from, period.chart.to)
  const keys = listAlertBuckets(period.chart.from, period.chart.to, granularity)
  const buckets = new Map<string, GpsAlertBucket>(keys.map((key) => [key, { key, counts: emptyCounts() }]))
  const totals = emptyCounts()
  const speeding = { current: 0, previous: 0 }
  const speedingByVehicle = new Map<string, number>()

  for (const row of rows) {
    const cls = row.alertClass
    if (!isCountedGpsAlertClass(cls)) continue
    const inChart = row.day >= period.chart.from && row.day <= period.chart.to
    const inCurrent = row.day >= period.from && row.day <= period.to
    const inPrevious = row.day >= period.previous.from && row.day <= period.previous.to
    // La serie sigue a la ventana del gráfico; totales, excesos y ranking, al período.
    if (inChart) {
      const bucket = buckets.get(alertBucketKey(row.day, granularity))
      if (bucket) bucket.counts[cls] += row.n
    }
    if (cls === "speeding") {
      if (inCurrent) speeding.current += row.n
      else if (inPrevious) speeding.previous += row.n
    }
    if (!inCurrent) continue
    totals[cls] += row.n
    if (cls === "speeding" && row.vehicleId) speedingByVehicle.set(row.vehicleId, (speedingByVehicle.get(row.vehicleId) ?? 0) + row.n)
  }

  const speedingRows = [...speedingByVehicle.entries()].flatMap(([vehicleId, count]) => {
    const vehicle = vehicles.get(vehicleId)
    return vehicle ? [{ vehicleId, code: vehicle.code, plate: vehicle.plate, typeName: vehicle.typeName, count }] : []
  }).sort((a, b) => b.count - a.count || (a.code ?? a.plate).localeCompare(b.code ?? b.plate, "es"))

  return {
    alertGranularity: granularity,
    alertBuckets: keys.map((key) => buckets.get(key)!),
    alertTotals: totals,
    speeding,
    topSpeeding: speedingRows.slice(0, TOP_VEHICLES),
    speedingVehicles: speedingRows.length,
  }
}

/**
 * Clasificación SQL equivalente a `classifyGpsAlert`: mismo orden de reglas y
 * mismas expresiones, sobre el título normalizado a minúsculas y sin tildes.
 * Se evalúa en la consulta de episodios para no traer las alertas crudas a JS.
 */
const GPS_ALERT_ACCENTED = ["áàâäãå", "éèêë", "íìîï", "óòôöõ", "úùûü", "ñçýÿ"].join("")
const GPS_ALERT_PLAIN = ["aaaaaa", "eeee", "iiii", "ooooo", "uuuu", "ncyy"].join("")
const GPS_ALERT_COMBINING_MARKS = "[\\u0300-\\u036f]"
const gpsAlertWord = (body: string) => `(^|[^a-z0-9_])${body}([^a-z0-9_]|$)`
const GPS_ALERT_RX_FIN_RALENTI = gpsAlertWord("fin de ralenti")
const GPS_ALERT_RX_INICIO_RALENTI = [gpsAlertWord("inicio de ralenti"), gpsAlertWord("ralenti")].join("|")
const GPS_ALERT_RX_SPEEDING = [
  "exced[a-z0-9_]*\\s+((de\\s+|la\\s+)?velocidad|el\\s+limite\\s+de\\s+velocidad)",
  "exceso de velocidad",
  "limite de (velocidad\\s+)?[0-9]+([.,][0-9]+)?\\s*km\\s*/\\s*h",
].join("|")
const GPS_ALERT_RX_HARSH = "brusc"
const GPS_ALERT_RX_POTHOLE = gpsAlertWord("baches?")
const GPS_ALERT_RX_OPERATIONAL = [
  gpsAlertWord("fue (apagado|encendido)"),
  gpsAlertWord("(apagado|encendido)"),
  gpsAlertWord("se (movio|detuvo)"),
  gpsAlertWord("movimiento"),
  gpsAlertWord("detenido"),
  gpsAlertWord("detencion"),
].join("|")

type GpsAlertAggregateRow = {
  vehicleId: string | null
  day: string
  alertClass: GpsAlertClass
  n: number
  code: string | null
  plate: string
  typeName: string
}

/** Normaliza la respuesta de `db.execute`: postgres.js devuelve un array y PGlite `{ rows }`. */
function driverRows<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows?: T[] }).rows) ?? []
}

/**
 * Viajes por balde y alertas por semana o mes, con el período anterior para las
 * variaciones. Son historial de recorridos: exige `flota:view_gps_history`.
 *
 * Los conteos de alertas son episodios por equipo y clase (no alertas crudas):
 * dos alertas de la misma clase en el mismo equipo entran al mismo episodio si
 * están a lo más la separación configurada (`getSpeedingEpisodeGapMinutes`, la misma
 * del informe diario por correo); el episodio se asigna
 * al día chileno de su primera alerta. La agrupación se hace en la base con
 * funciones de ventana, porque la serie puede cubrir seis meses.
 */
export async function getGpsDrivingIndicators(session: Session, input: GpsIndicatorsInput): Promise<GpsDrivingIndicators> {
  if (!can(session, "flota:view") || !can(session, "flota:view_gps_history")) throw new Error("Sin permisos para ver el historial GPS")
  // Un solo rango, la unión de la ventana del gráfico y el período anterior (terminan en `to`):
  // ambas consultas agrupan por día, así que `buildGpsAlertAggregates` y el bucle de viajes
  // reparten cada día entre serie, período y anterior sin volver a la base.
  const { start, end } = instantRange(earliestDay(input), input.to)
  const gapMinutes = await getSpeedingEpisodeGapMinutes()
  const tripDay = chileDay(fleetGpsTrips.startedAt)
  const alertDay = chileDay(fleetGpsAlerts.occurredAt)
  // Alcance y faena elegida por la faena del equipo el día del viaje o la alerta, no la actual: tras un
  // traslado cada uno cuenta donde ocurrió. El día es el civil chileno (`tripDay`/`alertDay`).
  const tripScope = worksiteScopeSql(session, stayWorksiteOnDaySql(fleetGpsTrips.vehicleId, tripDay), input.worksiteId)
  const alertScope = worksiteScopeSql(session, stayWorksiteOnDaySql(fleetGpsAlerts.vehicleId, alertDay), input.worksiteId)

  // Filtros de la consulta cruda de alertas, con el alias `a` de `fleet_gps_alerts`:
  // las mismas condiciones que usa la consulta de viajes y la de días de cobertura.
  const rawAlertDay = chileDay(sql`a.occurred_at`)
  const rawAlertScope = worksiteScopeSql(session, stayWorksiteOnDaySql(sql`a.vehicle_id`, rawAlertDay), input.worksiteId)
  const rawNotPersonalUse = notPersonalUseOnDaySql(sql`a.vehicle_id`, rawAlertDay)

  const alertEpisodeQuery = sql`
    with candidate as (
      select a.id, a.vehicle_id, a.occurred_at, a.title
      from ${fleetGpsAlerts} a
      inner join ${fuelVehicles} v on v.id = a.vehicle_id
      where v.is_active = true
        and a.vehicle_id is not null
        and a.occurred_at >= ${start}
        and a.occurred_at < ${end}
        and ${rawAlertScope ?? sql`true`}
        and ${rawNotPersonalUse}
    ),
    normalized as (
      select
        c.vehicle_id,
        c.occurred_at,
        c.id,
        regexp_replace(
          translate(lower(coalesce(c.title, '')), ${GPS_ALERT_ACCENTED}, ${GPS_ALERT_PLAIN}),
          ${GPS_ALERT_COMBINING_MARKS},
          '',
          'g'
        ) as title_norm
      from candidate c
    ),
    classified as (
      select
        vehicle_id,
        occurred_at,
        id,
        case
          when title_norm ~ ${GPS_ALERT_RX_FIN_RALENTI} then 'operational'
          when title_norm ~ ${GPS_ALERT_RX_INICIO_RALENTI} then 'idle'
          when title_norm ~ ${GPS_ALERT_RX_SPEEDING} then 'speeding'
          when title_norm ~ ${GPS_ALERT_RX_HARSH} then 'harsh_driving'
          when title_norm ~ ${GPS_ALERT_RX_POTHOLE} then 'pothole'
          when title_norm ~ ${GPS_ALERT_RX_OPERATIONAL} then 'operational'
          else 'other'
        end as alert_class
      from normalized
    ),
    ordered as (
      select
        vehicle_id,
        occurred_at,
        alert_class,
        lag(occurred_at) over (
          partition by vehicle_id, alert_class
          order by occurred_at, id
        ) as prev_at
      from classified
      where alert_class <> 'operational'
    )
    select
      ${chileDay(sql`o.occurred_at`)} as "day",
      o.vehicle_id as "vehicleId",
      o.alert_class as "alertClass",
      count(*)::int as "n",
      v.code as "code",
      v.plate as "plate",
      et.name as "typeName"
    from ordered o
    inner join ${fuelVehicles} v on v.id = o.vehicle_id
    inner join ${fuelEquipmentTypes} et on et.id = v.equipment_type_id
    where o.prev_at is null
      or o.occurred_at - o.prev_at > (${gapMinutes}::int * interval '1 minute')
    group by o.vehicle_id, ${chileDay(sql`o.occurred_at`)}, o.alert_class, v.code, v.plate, et.name
  `

  const [tripRows, episodeResult, alertDayRows] = await Promise.all([
    db.select({
      day: tripDay,
      n: sql<number>`count(*)::int`,
      km: sql<number>`coalesce(sum(${fleetGpsTrips.distanceKm}), 0)::float8`,
    })
      .from(fleetGpsTrips)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fleetGpsTrips.vehicleId))
      .where(and(
        ACTIVE_VEHICLE,
        tripScope,
        isNotNull(fleetGpsTrips.vehicleId),
        gte(fleetGpsTrips.startedAt, start),
        lt(fleetGpsTrips.startedAt, end),
        // Uso personal: los viajes de esos días (día de Chile, el mismo de `tripDay`) no son operación.
        notPersonalUseOnDaySql(fleetGpsTrips.vehicleId, tripDay),
      ))
      .groupBy(tripDay),
    db.execute<GpsAlertAggregateRow>(alertEpisodeQuery),
    // Días con cualquier alerta (incluidas las operacionales) para `coverageDays`: los episodios
    // no traen las operacionales, pero la definición de cobertura no cambió.
    db.selectDistinct({ day: alertDay })
      .from(fleetGpsAlerts)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fleetGpsAlerts.vehicleId))
      .where(and(
        ACTIVE_VEHICLE,
        alertScope,
        isNotNull(fleetGpsAlerts.vehicleId),
        gte(fleetGpsAlerts.occurredAt, start),
        lt(fleetGpsAlerts.occurredAt, end),
        // Uso personal: los excesos y demás alertas de esos días (día de Chile, el mismo de `alertDay`) no entran
        // al ranking de la faena. Monitoreo GPS y el historial crudo de alertas no cambian.
        notPersonalUseOnDaySql(fleetGpsAlerts.vehicleId, alertDay),
      )),
  ])

  const tripKeys = listBuckets(input.chart.from, input.chart.to, input.chart.granularity)
  const tripBuckets = new Map<string, GpsTripBucket>(tripKeys.map((key) => [key, { key, trips: 0, km: 0 }]))
  const trips = { current: 0, previous: 0, km: 0 }
  for (const row of tripRows) {
    if (row.day >= input.chart.from && row.day <= input.chart.to) {
      const bucket = tripBuckets.get(bucketKey(row.day, input.chart.granularity))
      if (bucket) { bucket.trips += row.n; bucket.km += row.km }
    }
    if (row.day >= input.from && row.day <= input.to) {
      trips.current += row.n
      trips.km += row.km
    } else if (row.day >= input.previous.from && row.day <= input.previous.to) {
      trips.previous += row.n
    }
  }

  const episodeRows = driverRows<GpsAlertAggregateRow>(episodeResult)
  const alertRows = episodeRows.map((row) => ({
    vehicleId: row.vehicleId,
    day: row.day,
    alertClass: row.alertClass as GpsAlertClass,
    n: Number(row.n),
  }))
  const alertDays = alertDayRows.map((row) => row.day)
  const daysIn = (range: DateRange) => new Set(
    [...tripRows.map((row) => row.day), ...alertDays].filter((day) => day >= range.from && day <= range.to),
  ).size
  const vehicles = new Map(episodeRows.flatMap((row) => row.vehicleId ? [[row.vehicleId, { code: row.code, plate: row.plate, typeName: row.typeName }] as const] : []))
  return {
    coverageDays: { current: daysIn({ from: input.from, to: input.to }), previous: daysIn(input.previous) },
    trips,
    tripBuckets: tripKeys.map((key) => tripBuckets.get(key)!),
    ...buildGpsAlertAggregates({ rows: alertRows, vehicles, period: input }),
  }
}
