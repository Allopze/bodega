import { readFile } from "node:fs/promises"
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  fleetGpsAlerts,
  fleetGpsDriverMappings,
  fleetGpsLatestPositions,
  fleetGpsPositionHistory,
  fleetGpsSyncRuns,
  fleetGpsTrips,
  fuelEquipmentLoads,
  fuelTelemetryDaily,
  fuelTelemetryFetches,
  fuelVehiclePersonalUsePeriods,
  fuelVehicles,
  roles,
  systemSettings,
  userRoles,
  users,
  workers,
  worksites,
} from "@/db/schema"
import { operatingAccount } from "@/lib/auth/self-service-accounts"
import { countableLoadSql } from "@/lib/combustibles/control/filters"
import { getAppBaseUrl, sendEmail } from "@/lib/email/smtp"
import { notPersonalUseOnDaySql } from "@/lib/fleet/personal-use-sql"
import { detectVehicleRouteDeviations, type GeoPoint } from "@/lib/fleet/route-deviation"
import { routeLocation } from "@/lib/fleet/route-location"
import {
  groupSpeedingAlertsIntoEpisodes,
  type SpeedingAlertPoint,
} from "@/lib/fleet/speeding-episodes"
import { summarizeSyncCoverage } from "@/lib/fleet/sync-coverage"
import { stayWorksiteOnDaySql } from "@/lib/fleet/stays-sql"
import { VISIONLINK_API_SOURCE } from "@/lib/integrations/visionlink/visionlink-sync"
import { getFleetReportSettings, type FleetReportSettings } from "@/lib/settings/fleet-report"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"
import { getFleetIdleReport } from "./fleet-shifts-views"
import { classifyGpsAlert } from "./fleet-gps-alert-class"
import {
  FLEET_REPORT_LOGO_CID,
  renderFleetDailyReport,
  type FleetDailyReportModel,
  type FleetDailyReportRouteDeviation,
  type FleetDailyReportRouteSection,
  type FleetDailyReportSpeedingEpisode,
} from "./fleet-daily-report-format"

export type FleetDailyReportOutcome = "success" | "disabled" | "partial" | "failed"

export interface FleetDailyReportResult {
  outcome: FleetDailyReportOutcome
  reportDay: string
  recipients: number
  sent: number
  failed: number
  skipped: number
  reason?: string
}

const REPORT_MARKER_KEY = "fleet_daily_report.sent_users"
/** Desenlace de la última corrida programada, para mostrarlo en `/admin/parametros/flota`. */
const LAST_RUN_KEY = "fleet_daily_report.last_run"
const SPEEDING_LIMIT_RE = /l[ií]mite\s+de\s+(?:velocidad\s+)?(\d+(?:[.,]\d+)?)\s*km\s*\/\s*h/i

interface SpeedingAlertDraft extends SpeedingAlertPoint {
  speedLimitKph: number | null
  overLimitKph: number | null
  vehicleLabel: string
  driverName: string | null
  worksiteName: string | null
  mapUrl: string | null
  title: string
}

function vehicleLabel(vehicle: { code?: string | null; plate?: string | null }): string {
  const parts = [vehicle.code, vehicle.plate]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .map((part) => part.trim())
  return parts.join(" · ")
}

function numOrNull(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function mapsUrl(latitude: number | null, longitude: number | null): string | null {
  if (latitude === null || longitude === null) return null
  return `https://www.google.com/maps?q=${latitude},${longitude}`
}

function extractSpeedLimit(title: string): number | null {
  const match = SPEEDING_LIMIT_RE.exec(title)
  if (!match?.[1]) return null
  const value = Number(match[1].replace(",", "."))
  return Number.isFinite(value) ? value : null
}

function reportDayFor(now: Date): string {
  return addDaysToPlainDate(todayInChile(now), -1)
}

function resolveRange(now: Date, baselineDays: number) {
  const reportDay = reportDayFor(now)
  return {
    reportDay,
    dayStart: chileDayStartInstant(reportDay),
    dayEnd: chileDayStartInstant(addDaysToPlainDate(reportDay, 1)),
    baselineStart: chileDayStartInstant(addDaysToPlainDate(reportDay, -baselineDays)),
    previousStart: chileDayStartInstant(addDaysToPlainDate(reportDay, -7)),
  }
}

/** Rol que recibe el informe mientras nadie haya fijado una lista en `/admin/parametros/flota`. */
const DEFAULT_RECIPIENT_ROLE = "jefa_chome"

async function resolveRecipients(
  recipientIds: readonly string[] | null,
): Promise<Array<{ id: string; name: string; email: string }>> {
  const reachable = and(
    eq(users.isActive, true),
    eq(users.emailNotifications, true),
    isNotNull(users.email),
  )
  const rows = recipientIds === null
    ? await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(reachable, eq(roles.name, DEFAULT_RECIPIENT_ROLE), eq(roles.isGlobal, true)))
    : recipientIds.length === 0
      ? []
      : await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(and(reachable, inArray(users.id, [...recipientIds])))

  const byId = new Map<string, { id: string; name: string; email: string }>()
  for (const row of rows) {
    if (row.email && !byId.has(row.id)) byId.set(row.id, { id: row.id, name: row.name, email: row.email })
  }
  return [...byId.values()]
}

async function readSentMarker(reportDay: string): Promise<Set<string>> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, REPORT_MARKER_KEY))
    .limit(1)
  if (!row?.value) return new Set()

  try {
    const parsed = JSON.parse(row.value) as unknown
    if (
      parsed
      && typeof parsed === "object"
      && "day" in parsed
      && "userIds" in parsed
      && (parsed as { day: unknown }).day === reportDay
      && Array.isArray((parsed as { userIds: unknown }).userIds)
    ) {
      return new Set(
        ((parsed as { userIds: unknown[] }).userIds).filter((id): id is string => typeof id === "string"),
      )
    }
  } catch {
    // Un valor corrupto no impide el envío: se trata como si no hubiera marca.
  }
  return new Set()
}

async function markSent(reportDay: string, userIds: ReadonlySet<string>, nowIso: string): Promise<void> {
  const value = JSON.stringify({ day: reportDay, userIds: [...userIds] })
  await db
    .insert(systemSettings)
    .values({ key: REPORT_MARKER_KEY, value, updatedAt: nowIso })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value, updatedAt: nowIso },
    })
}

function isEmailDisabledReason(reason: string): boolean {
  const text = reason.toLowerCase()
  return text.includes("desactivad") || text.includes("no configurad")
}

export async function buildFleetDailyReportModel(
  options: { now?: Date; settings?: FleetReportSettings } = {},
): Promise<FleetDailyReportModel> {
  const now = options.now ?? new Date()
  const { sections, thresholds } = options.settings ?? await getFleetReportSettings()
  const { reportDay, dayStart, dayEnd, baselineStart, previousStart } = resolveRange(now, thresholds.routeBaselineDays)

  const activeRows = await db
    .select({
      id: fuelVehicles.id,
      code: fuelVehicles.code,
      plate: fuelVehicles.plate,
      currentWorksiteId: fuelVehicles.worksiteId,
      worksiteOnDay: stayWorksiteOnDaySql(fuelVehicles.id, sql`${reportDay}`),
    })
    .from(fuelVehicles)
    .where(eq(fuelVehicles.isActive, true))

  const activeIds = activeRows.map((row) => row.id)
  const activeSet = new Set(activeIds)
  const vehicleLabelById = new Map(activeRows.map((row) => [row.id, vehicleLabel(row)]))
  const reportWorksiteByVehicle = new Map(activeRows.map((row) => [row.id, row.worksiteOnDay ?? row.currentWorksiteId]))

  const worksiteRows = await db.select({ id: worksites.id, name: worksites.name }).from(worksites)
  const worksiteNameById = new Map(worksiteRows.map((row) => [row.id, row.name]))

  const alertDayExpr = sql<string>`to_char((${fleetGpsAlerts.occurredAt} at time zone 'America/Santiago'), 'YYYY-MM-DD')`
  const tripDayExpr = sql<string>`to_char((${fleetGpsTrips.startedAt} at time zone 'America/Santiago'), 'YYYY-MM-DD')`
  const historyDayExpr = sql<string>`to_char((${fleetGpsPositionHistory.occurredAt} at time zone 'America/Santiago'), 'YYYY-MM-DD')`
  const fuelDayExpr = sql<string>`to_char((${fuelEquipmentLoads.occurredAt} at time zone 'America/Santiago'), 'YYYY-MM-DD')`
  const syncRunDayExpr = sql<string>`to_char((${fleetGpsSyncRuns.startedAt} at time zone 'America/Santiago'), 'YYYY-MM-DD')`

  const [
    personalRows,
    fetchRows,
    latestRows,
    syncRunRows,
    dayAlertRows,
    previousAlertRows,
    tripAggRows,
    monthRows,
    fuelAggRows,
    previousSyncCoverageRows,
  ] = await Promise.all([
    db
      .select({ vehicleId: fuelVehiclePersonalUsePeriods.vehicleId })
      .from(fuelVehiclePersonalUsePeriods)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fuelVehiclePersonalUsePeriods.vehicleId))
      .where(and(
        eq(fuelVehicles.isActive, true),
        lte(fuelVehiclePersonalUsePeriods.startedOn, reportDay),
        or(
          isNull(fuelVehiclePersonalUsePeriods.endedOn),
          gte(fuelVehiclePersonalUsePeriods.endedOn, reportDay),
        ),
      )),
    db
      .select({ vehicleId: fuelTelemetryFetches.vehicleId })
      .from(fuelTelemetryFetches)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fuelTelemetryFetches.vehicleId))
      .where(and(
        eq(fuelTelemetryFetches.day, reportDay),
        isNotNull(fuelTelemetryFetches.dailyFetchedAt),
        eq(fuelVehicles.isActive, true),
      )),
    activeIds.length === 0
      ? Promise.resolve([] as Array<{
          provider: string
          vehicleId: string | null
          gpsReportedAt: string | null
          observedAt: string
        }>)
      : db
        .select({
          provider: fleetGpsLatestPositions.provider,
          vehicleId: fleetGpsLatestPositions.vehicleId,
          gpsReportedAt: fleetGpsLatestPositions.gpsReportedAt,
          observedAt: fleetGpsLatestPositions.observedAt,
        })
        .from(fleetGpsLatestPositions)
        .where(and(
          inArray(fleetGpsLatestPositions.vehicleId, activeIds),
          isNotNull(fleetGpsLatestPositions.vehicleId),
        )),
    db
      .selectDistinctOn([fleetGpsSyncRuns.provider], {
        provider: fleetGpsSyncRuns.provider,
        status: fleetGpsSyncRuns.status,
        startedAt: fleetGpsSyncRuns.startedAt,
        finishedAt: fleetGpsSyncRuns.finishedAt,
        errorCode: fleetGpsSyncRuns.errorCode,
      })
      .from(fleetGpsSyncRuns)
      .where(and(
        inArray(fleetGpsSyncRuns.provider, ["onway", "wialon"]),
        lte(fleetGpsSyncRuns.startedAt, now.toISOString()),
      ))
      .orderBy(fleetGpsSyncRuns.provider, desc(fleetGpsSyncRuns.startedAt)),
    db
      .select({
        id: fleetGpsAlerts.id,
        vehicleId: fleetGpsAlerts.vehicleId,
        title: fleetGpsAlerts.title,
        occurredAt: fleetGpsAlerts.occurredAt,
        speedKph: fleetGpsAlerts.speedKph,
        latitude: fleetGpsAlerts.latitude,
        longitude: fleetGpsAlerts.longitude,
        worksiteOnDay: stayWorksiteOnDaySql(fleetGpsAlerts.vehicleId, alertDayExpr),
        vehicleCode: fuelVehicles.code,
        vehiclePlate: fuelVehicles.plate,
        driverFirstName: workers.firstName,
        driverLastName: workers.lastName,
      })
      .from(fleetGpsAlerts)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fleetGpsAlerts.vehicleId))
      .leftJoin(
        fleetGpsDriverMappings,
        and(
          eq(fleetGpsDriverMappings.id, fleetGpsAlerts.driverMappingId),
          eq(fleetGpsDriverMappings.isActive, true),
        ),
      )
      .leftJoin(workers, eq(workers.id, fleetGpsDriverMappings.workerId))
      .where(and(
        gte(fleetGpsAlerts.occurredAt, dayStart),
        lt(fleetGpsAlerts.occurredAt, dayEnd),
        eq(fuelVehicles.isActive, true),
        notPersonalUseOnDaySql(fleetGpsAlerts.vehicleId, alertDayExpr),
      )),
    db
      .select({
        vehicleId: fleetGpsAlerts.vehicleId,
        occurredAt: fleetGpsAlerts.occurredAt,
        speedKph: fleetGpsAlerts.speedKph,
        title: fleetGpsAlerts.title,
      })
      .from(fleetGpsAlerts)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fleetGpsAlerts.vehicleId))
      .where(and(
        gte(fleetGpsAlerts.occurredAt, previousStart),
        lt(fleetGpsAlerts.occurredAt, dayStart),
        eq(fuelVehicles.isActive, true),
        notPersonalUseOnDaySql(fleetGpsAlerts.vehicleId, alertDayExpr),
      )),
    db
      .select({
        trips: sql<number>`count(*)::int`,
        km: sql<number>`coalesce(sum(${fleetGpsTrips.distanceKm}), 0)::float8`,
      })
      .from(fleetGpsTrips)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fleetGpsTrips.vehicleId))
      .where(and(
        gte(fleetGpsTrips.startedAt, dayStart),
        lt(fleetGpsTrips.startedAt, dayEnd),
        eq(fuelVehicles.isActive, true),
        notPersonalUseOnDaySql(fleetGpsTrips.vehicleId, tripDayExpr),
      )),
    db
      .select({
        vehicleId: fuelTelemetryDaily.vehicleId,
        day: fuelTelemetryDaily.day,
        litersIdle: fuelTelemetryDaily.litersIdle,
        operatingHours: fuelTelemetryDaily.operatingHours,
        idleHours: fuelTelemetryDaily.idleHours,
      })
      .from(fuelTelemetryDaily)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fuelTelemetryDaily.vehicleId))
      .where(and(
        gte(fuelTelemetryDaily.day, reportDay.slice(0, 8) + "01"),
        lte(fuelTelemetryDaily.day, reportDay),
        eq(fuelTelemetryDaily.source, VISIONLINK_API_SOURCE),
        eq(fuelVehicles.isActive, true),
        notPersonalUseOnDaySql(fuelTelemetryDaily.vehicleId, sql`${fuelTelemetryDaily.day}`),
      )),
    db
      .select({
        liters: sql<number>`coalesce(sum(${fuelEquipmentLoads.liters}), 0)::float8`,
        loads: sql<number>`count(*)::int`,
        withoutVehicle: sql<number>`(count(*) filter (where ${fuelEquipmentLoads.vehicleId} is null))::int`,
      })
      .from(fuelEquipmentLoads)
      .leftJoin(fuelVehicles, eq(fuelVehicles.id, fuelEquipmentLoads.vehicleId))
      .where(and(
        gte(fuelEquipmentLoads.occurredAt, dayStart),
        lt(fuelEquipmentLoads.occurredAt, dayEnd),
        countableLoadSql,
        or(
          isNull(fuelEquipmentLoads.vehicleId),
          and(
            eq(fuelVehicles.isActive, true),
            notPersonalUseOnDaySql(fuelEquipmentLoads.vehicleId, fuelDayExpr),
          ),
        ),
      )),
    // Corridas automáticas completadas por día civil chileno para medir la
    // cobertura de la línea base de excesos (ver lib/fleet/sync-coverage.ts).
    db
      .select({
        day: syncRunDayExpr,
        completedRuns: sql<number>`count(*)::int`,
      })
      .from(fleetGpsSyncRuns)
      .where(and(
        eq(fleetGpsSyncRuns.provider, "onway"),
        eq(fleetGpsSyncRuns.trigger, "cron"),
        inArray(fleetGpsSyncRuns.status, ["success", "partial"]),
        gte(fleetGpsSyncRuns.startedAt, previousStart),
        lt(fleetGpsSyncRuns.startedAt, dayStart),
      ))
      .groupBy(syncRunDayExpr),
  ])

  const personalUseIds = new Set(personalRows.map((row) => row.vehicleId).filter((id) => activeSet.has(id)))
  const personalUse = activeRows
    .filter((row) => personalUseIds.has(row.id))
    .map((row) => vehicleLabel(row))
    .sort((a, b) => a.localeCompare(b, "es"))

  const fetchedVehicleIds = new Set(fetchRows.map((row) => row.vehicleId).filter((id) => activeSet.has(id)))
  const visionlinkSyncRan = fetchedVehicleIds.size > 0

  const latestByVehicle = new Map<string, typeof latestRows>()
  for (const row of latestRows) {
    if (!row.vehicleId) continue
    const list = latestByVehicle.get(row.vehicleId)
    if (list) list.push(row)
    else latestByVehicle.set(row.vehicleId, [row])
  }
  const onwayVehicleIds = new Set(
    latestRows
      .filter((row) => row.provider === "onway" && row.vehicleId && activeSet.has(row.vehicleId))
      .map((row) => row.vehicleId as string),
  )

  // Un equipo con ambos proveedores aporta un solo recorrido.
  const wialonVehicleIds = new Set(latestRows.flatMap(row =>
    row.provider === "wialon" && row.vehicleId ? [row.vehicleId] : [],
  ))
  const routeGpsIds = new Set([...onwayVehicleIds, ...wialonVehicleIds])

  const gpsSignalLost: FleetDailyReportModel["operational"]["gpsSignalLost"] = []
  const gpsNoDevice: string[] = []
  for (const vehicle of activeRows) {
    const rows = latestByVehicle.get(vehicle.id) ?? []
    const label = vehicleLabelById.get(vehicle.id) ?? vehicleLabel(vehicle)
    if (rows.length === 0) {
      gpsNoDevice.push(label)
      continue
    }
    let latestMs: number | null = null
    for (const row of rows) {
      const effective = row.gpsReportedAt ?? row.observedAt
      const ms = Date.parse(effective)
      if (Number.isFinite(ms) && (latestMs === null || ms > latestMs)) latestMs = ms
    }
    if (latestMs === null || now.getTime() - latestMs > thresholds.gpsSilentHours * 3_600_000) {
      gpsSignalLost.push({
        vehicleLabel: label,
        lastReportAt: latestMs === null ? null : new Date(latestMs).toISOString(),
      })
    }
  }
  gpsSignalLost.sort((a, b) => a.vehicleLabel.localeCompare(b.vehicleLabel, "es"))
  gpsNoDevice.sort((a, b) => a.localeCompare(b, "es"))

  // ── Excesos de velocidad y conteos de alertas ─────────────────────────────
  const alertCounts = { speeding: 0, harsh_driving: 0, pothole: 0, idle: 0 }
  const speedingAlerts: SpeedingAlertDraft[] = []

  for (const row of dayAlertRows) {
    const cls = classifyGpsAlert(row.title)
    if (cls === "operational" || cls === "other") continue
    alertCounts[cls] += 1
    if (cls !== "speeding" || !row.vehicleId) continue

    const speedKph = numOrNull(row.speedKph)
    const speedLimitKph = extractSpeedLimit(row.title)
    const overLimitKph = speedKph !== null && speedLimitKph !== null && speedKph > speedLimitKph
      ? Number((speedKph - speedLimitKph).toFixed(1))
      : null
    const latitude = numOrNull(row.latitude)
    const longitude = numOrNull(row.longitude)
    const driverName = [row.driverFirstName, row.driverLastName]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .map((part) => part.trim())
      .join(" ") || null
    const vehicle = activeRows.find((item) => item.id === row.vehicleId)
    const label = vehicle
      ? vehicleLabel(vehicle)
      : vehicleLabel({ code: row.vehicleCode, plate: row.vehiclePlate })
    const worksiteName = row.worksiteOnDay ? (worksiteNameById.get(row.worksiteOnDay) ?? null) : null

    speedingAlerts.push({
      vehicleId: row.vehicleId,
      occurredAt: row.occurredAt,
      speedKph,
      speedLimitKph,
      overLimitKph,
      vehicleLabel: label,
      driverName,
      worksiteName,
      mapUrl: mapsUrl(latitude, longitude),
      title: row.title,
    })
  }

  const episodeOptions = { maxGapMinutes: thresholds.speedingGapMinutes }
  const groupedSpeeding = groupSpeedingAlertsIntoEpisodes(speedingAlerts, episodeOptions)
  const speedingEpisodes: FleetDailyReportSpeedingEpisode[] = groupedSpeeding.map((episode) => {
    const peak = episode.peak
    return {
      vehicleLabel: peak.vehicleLabel,
      driverName: peak.driverName,
      worksiteName: peak.worksiteName,
      startedAt: episode.startedAt,
      endedAt: episode.endedAt,
      durationMinutes: episode.durationMinutes,
      maxSpeedKph: episode.maxSpeedKph,
      speedLimitKph: peak.speedLimitKph,
      overLimitKph: peak.overLimitKph,
      mapUrl: peak.mapUrl,
      title: peak.title,
      alertCount: episode.alertCount,
    }
  })
  const totalAlerts = speedingAlerts.length
  const totalEpisodes = speedingEpisodes.length

  const episodesByVehicle = new Map<string, { vehicleLabel: string; count: number }>()
  const episodesByDriver = new Map<string, number>()
  for (const episode of groupedSpeeding) {
    const vehicle = episodesByVehicle.get(episode.vehicleId)
    if (vehicle) vehicle.count += 1
    else episodesByVehicle.set(episode.vehicleId, { vehicleLabel: episode.peak.vehicleLabel, count: 1 })
    if (episode.peak.driverName) {
      const driverName = episode.peak.driverName
      episodesByDriver.set(driverName, (episodesByDriver.get(driverName) ?? 0) + 1)
    }
  }

  const topVehicles = [...episodesByVehicle.values()]
    .sort((a, b) => b.count - a.count || a.vehicleLabel.localeCompare(b.vehicleLabel, "es"))
    .slice(0, 5)
  const topDrivers = [...episodesByDriver.entries()]
    .map(([driverName, count]) => ({ driverName, count }))
    .sort((a, b) => b.count - a.count || a.driverName.localeCompare(b.driverName, "es"))
    .slice(0, 5)

  const previousSpeedingAlerts: SpeedingAlertPoint[] = previousAlertRows.flatMap((row) => {
    if (!row.vehicleId || classifyGpsAlert(row.title) !== "speeding") return []
    return [{
      vehicleId: row.vehicleId,
      occurredAt: row.occurredAt,
      speedKph: numOrNull(row.speedKph),
    }]
  })
  const previousEpisodes = groupSpeedingAlertsIntoEpisodes(previousSpeedingAlerts, episodeOptions)
  const previousDays = Array.from({ length: 7 }, (_, index) =>
    addDaysToPlainDate(reportDay, index - 7),
  )
  const previousCoverage = summarizeSyncCoverage(previousDays, previousSyncCoverageRows)
  const previousEpisodeCountByDay = new Map<string, number>()
  for (const episode of previousEpisodes) {
    const day = todayInChile(episode.startedAt)
    previousEpisodeCountByDay.set(day, (previousEpisodeCountByDay.get(day) ?? 0) + 1)
  }
  const coveredPreviousDays = previousCoverage.days
    .filter((day) => day.covered)
    .map((day) => day.day)
  const previousEpisodesOnCoveredDays = coveredPreviousDays.reduce(
    (sum, day) => sum + (previousEpisodeCountByDay.get(day) ?? 0),
    0,
  )
  const previous7DayDailyAverage = coveredPreviousDays.length > 0
    ? previousEpisodesOnCoveredDays / coveredPreviousDays.length
    : null

  // ── Viajes, ralentí y combustible ─────────────────────────────────────────
  const tripAgg = tripAggRows[0]
  const trips = Number(tripAgg?.trips ?? 0)
  const tripsKm = Number(tripAgg?.km ?? 0)

  // Una consulta horaria puede haber terminado aunque falle la de utilización diaria.
  // No usar filas diarias antiguas sin constancia de consulta para el día del informe.
  const dailyReadings = monthRows.filter(row => row.day !== reportDay || fetchedVehicleIds.has(row.vehicleId))
  const idleRows = dailyReadings.filter(row => row.day === reportDay)
  const idleVehicleIds = new Set(idleRows.map((row) => row.vehicleId))
  const idleOperating = idleRows.reduce((sum, row) => sum + Number(row.operatingHours ?? 0), 0)
  const idleIdle = idleRows.reduce((sum, row) => sum + Number(row.idleHours ?? 0), 0)
  const idle = {
    detail: await getFleetIdleReport(activeRows, worksiteNameById, dailyReadings, reportDay),
    hasData: visionlinkSyncRan,
    operatingHours: visionlinkSyncRan ? idleOperating : null,
    idleHours: visionlinkSyncRan ? idleIdle : null,
    idlePct: visionlinkSyncRan && idleOperating > 0 ? (idleIdle / idleOperating) * 100 : null,
    vehiclesWithData: idleVehicleIds.size,
    vehiclesFetched: fetchedVehicleIds.size,
    totalActiveVehicles: activeRows.length,
    topVehicles: visionlinkSyncRan
      ? idleRows
          .map((row) => {
            const operating = Number(row.operatingHours ?? 0)
            const idleHours = Number(row.idleHours ?? 0)
            return {
              vehicleLabel: vehicleLabelById.get(row.vehicleId) ?? row.vehicleId,
              idleHours,
              operatingHours: operating,
              idlePct: operating > 0 ? (idleHours / operating) * 100 : null,
            }
          })
          .sort((a, b) => b.idleHours - a.idleHours || a.vehicleLabel.localeCompare(b.vehicleLabel, "es"))
          .slice(0, 5)
      : [],
  }

  const fuelAgg = fuelAggRows[0]
  const fuelLiters = Number(fuelAgg?.liters ?? 0)
  const fuelLoads = Number(fuelAgg?.loads ?? 0)
  const fuelLoadsWithoutVehicle = Number(fuelAgg?.withoutVehicle ?? 0)

  // ── Aviso de salida de ruta habitual ──────────────────────────────────────
  const routeCandidateIds = activeRows
    .filter((row) => routeGpsIds.has(row.id) && !personalUseIds.has(row.id))
    .map((row) => row.id)

  const [baselineRows, dayPointRows] = routeCandidateIds.length === 0
    ? [[], []] as [
        Array<{
          vehicleId: string | null
          occurredAt: string
          latitude: number
          longitude: number
          worksiteId: string | null
        }>,
        Array<{
          vehicleId: string | null
          occurredAt: string
          latitude: number
          longitude: number
          worksiteId: string | null
          driverMappingId: string | null
        }>,
      ]
    : await Promise.all([
        db
          .select({
            vehicleId: fleetGpsPositionHistory.vehicleId,
            occurredAt: fleetGpsPositionHistory.occurredAt,
            latitude: fleetGpsPositionHistory.latitude,
            longitude: fleetGpsPositionHistory.longitude,
            worksiteId: fleetGpsPositionHistory.worksiteId,
          })
          .from(fleetGpsPositionHistory)
          .where(and(
            inArray(fleetGpsPositionHistory.vehicleId, routeCandidateIds),
            gte(fleetGpsPositionHistory.occurredAt, baselineStart),
            lt(fleetGpsPositionHistory.occurredAt, dayStart),
            notPersonalUseOnDaySql(fleetGpsPositionHistory.vehicleId, historyDayExpr),
          )),
        db
          .select({
            vehicleId: fleetGpsPositionHistory.vehicleId,
            occurredAt: fleetGpsPositionHistory.occurredAt,
            latitude: fleetGpsPositionHistory.latitude,
            longitude: fleetGpsPositionHistory.longitude,
            worksiteId: fleetGpsPositionHistory.worksiteId,
            driverMappingId: fleetGpsPositionHistory.driverMappingId,
          })
          .from(fleetGpsPositionHistory)
          .where(and(
            inArray(fleetGpsPositionHistory.vehicleId, routeCandidateIds),
            gte(fleetGpsPositionHistory.occurredAt, dayStart),
            lt(fleetGpsPositionHistory.occurredAt, dayEnd),
            notPersonalUseOnDaySql(fleetGpsPositionHistory.vehicleId, historyDayExpr),
          )),
      ])

  const baselineByVehicle = new Map<string, GeoPoint[]>()
  for (const row of baselineRows) {
    if (!row.vehicleId) continue
    if (row.worksiteId !== reportWorksiteByVehicle.get(row.vehicleId)) continue
    const point: GeoPoint = {
      occurredAt: row.occurredAt,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
    }
    const list = baselineByVehicle.get(row.vehicleId)
    if (list) list.push(point)
    else baselineByVehicle.set(row.vehicleId, [point])
  }

  const dayPointRowsByVehicle = new Map<string, typeof dayPointRows>()
  for (const row of dayPointRows) {
    if (!row.vehicleId) continue
    if (row.worksiteId !== reportWorksiteByVehicle.get(row.vehicleId)) continue
    const list = dayPointRowsByVehicle.get(row.vehicleId)
    if (list) list.push(row)
    else dayPointRowsByVehicle.set(row.vehicleId, [row])
  }

  const driverMappingIds = [
    ...new Set(
      dayPointRows
        .map((row) => row.driverMappingId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ]
  const driverNameByMapping = new Map<string, string>()
  if (driverMappingIds.length > 0) {
    const driverRows = await db
      .select({
        mappingId: fleetGpsDriverMappings.id,
        firstName: workers.firstName,
        lastName: workers.lastName,
      })
      .from(fleetGpsDriverMappings)
      .innerJoin(workers, eq(workers.id, fleetGpsDriverMappings.workerId))
      .where(and(
        inArray(fleetGpsDriverMappings.id, driverMappingIds),
        eq(fleetGpsDriverMappings.isActive, true),
      ))
    for (const row of driverRows) {
      const name = [row.firstName, row.lastName]
        .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
        .map((part) => part.trim())
        .join(" ")
      if (name) driverNameByMapping.set(row.mappingId, name)
    }
  }

  const routeOptions = {
    distanceKm: thresholds.routeDeviationKm,
    minMinutes: thresholds.routeDeviationMinMinutes,
    minBaselineDays: thresholds.routeMinBaselineDays,
  }
  const routeDeviations: FleetDailyReportRouteDeviation[] = []
  const notEvaluated: FleetDailyReportRouteSection["notEvaluated"] = []
  let routeEvaluatedVehicles = 0

  for (const vehicle of activeRows) {
    const label = vehicleLabelById.get(vehicle.id) ?? vehicleLabel(vehicle)
    if (!routeGpsIds.has(vehicle.id)) {
      notEvaluated.push({ vehicleLabel: label, reason: "sin_gps" })
      continue
    }
    if (personalUseIds.has(vehicle.id)) {
      notEvaluated.push({ vehicleLabel: label, reason: "uso_personal" })
      continue
    }

    const baseline = baselineByVehicle.get(vehicle.id) ?? []
    const rawDayRows = dayPointRowsByVehicle.get(vehicle.id) ?? []
    const dayPoints: GeoPoint[] = rawDayRows.map((row) => ({
      occurredAt: row.occurredAt,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
    }))
    const result = detectVehicleRouteDeviations({ baseline, day: dayPoints, options: routeOptions })
    if (!result.evaluable) {
      notEvaluated.push({ vehicleLabel: label, reason: "sin_historial" })
      continue
    }

    if (!dayPoints.length) {
      notEvaluated.push({ vehicleLabel: label, reason: "sin_posiciones" })
      continue
    }
    routeEvaluatedVehicles += 1
    const worksiteId = reportWorksiteByVehicle.get(vehicle.id) ?? null
    const worksiteName = worksiteId ? (worksiteNameById.get(worksiteId) ?? null) : null
    for (const deviation of result.deviations) {
      const { lastPoint, farthestPoint: peak } = deviation
      const peakRow = rawDayRows.find((row) =>
        row.occurredAt === peak.occurredAt
        && Number(row.latitude) === peak.latitude
        && Number(row.longitude) === peak.longitude,
      )
      const driverName = peakRow?.driverMappingId
        ? (driverNameByMapping.get(peakRow.driverMappingId) ?? null)
        : null
      routeDeviations.push({
        vehicleLabel: label,
        driverName,
        worksiteName,
        startedAt: deviation.startedAt,
        endedAt: deviation.endedAt,
        durationMinutes: deviation.durationMinutes,
        maxDistanceKm: deviation.maxDistanceKm,
        farthest: {
          location: routeLocation(peak) ?? `${peak.latitude.toFixed(5)}, ${peak.longitude.toFixed(5)}`,
          occurredAt: peak.occurredAt,
          mapUrl: mapsUrl(peak.latitude, peak.longitude),
        },
        lastPositionUrl: mapsUrl(lastPoint.latitude, lastPoint.longitude),
      })
    }
  }
  routeDeviations.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))

  const onwayCovered = onwayVehicleIds.size
  const totalActive = activeRows.length

  return {
    coverage: {
      reportDay,
      activeVehicles: totalActive,
      onwayVehicles: onwayCovered,
      wialonVehicles: wialonVehicleIds.size,
      gpsVehicles: routeGpsIds.size,
      visionlinkVehicles: fetchedVehicleIds.size,
      routeEvaluatedVehicles,
      syncRuns: syncRunRows.map((row) => ({
        provider: row.provider,
        status: row.status,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
        errorCode: row.errorCode,
      })),
      visionlinkSyncRan,
    },
    speeding: {
      totalEpisodes,
      totalAlerts,
      previous7DayDailyAverage,
      previous7DayCoverage: {
        coveredDays: coveredPreviousDays.length,
        totalDays: previousCoverage.totalDays,
        excludedDays: previousCoverage.excludedDays,
      },
      episodes: speedingEpisodes.slice(0, thresholds.speedingDetailLimit),
      topVehicles,
      topDrivers,
      coveredVehicles: onwayCovered,
      totalActiveVehicles: totalActive,
      uncoveredVehicles: Math.max(0, totalActive - onwayCovered),
    },
    route: {
      deviations: routeDeviations,
      totalDeviations: routeDeviations.length,
      evaluatedVehicles: routeEvaluatedVehicles,
      totalActiveVehicles: totalActive,
      notEvaluated,
      parameters: {
        baselineDays: thresholds.routeBaselineDays,
        distanceKm: thresholds.routeDeviationKm,
        minMinutes: thresholds.routeDeviationMinMinutes,
        minHistoryDays: thresholds.routeMinBaselineDays,
      },
    },
    idle,
    operational: {
      trips,
      tripsKm,
      alertCounts,
      fuelLiters,
      fuelLoads,
      fuelLoadsWithoutVehicle,
      gpsSignalLost,
      gpsNoDevice,
      personalUse,
      onwayCoveredVehicles: onwayCovered,
      totalActiveVehicles: totalActive,
    },
    sections,
    gpsSilentHours: thresholds.gpsSilentHours,
    speedingGapMinutes: thresholds.speedingGapMinutes,
    generatedAt: now.toISOString(),
  }
}

// Una sola conversión por corrida. El correo lleva el mismo emblema que la
// plataforma y puede abrirse sin descargar imágenes del servidor de Chome.
async function loadReportLogo() {
  try {
    const { default: sharp } = await import("sharp")
    const svg = await readFile("public/chome_logo_white.svg")
    const content = await sharp(svg).resize(144, 144).png().toBuffer()
    // Brevo no admite imágenes CID por API: ahí el adaptador reemplaza `cid:` por
    // esta URL pública (el mismo emblema, ya convertido en public/email). Los
    // archivos con punto no pasan por el matcher de `proxy.ts`, así que se sirven
    // sin sesión; Resend sigue usando el adjunto inline.
    return {
      content,
      contentId: FLEET_REPORT_LOGO_CID,
      filename: "chome.png",
      publicUrl: `${getAppBaseUrl()}/email/chome-logo.png`,
    }
  } catch (error) {
    console.warn("[fleet-daily-report] Se usará la cabecera de texto porque falló la carga del logo", error)
    return null
  }
}

export async function runFleetDailyReport(options: { now?: Date } = {}): Promise<FleetDailyReportResult> {
  const now = options.now ?? new Date()
  const result = await runFleetDailyReportOnce(now)
  await recordLastRun(result, now)
  return result
}

async function runFleetDailyReportOnce(now: Date): Promise<FleetDailyReportResult> {
  const reportDay = reportDayFor(now)
  const settings = await getFleetReportSettings()
  const empty = { reportDay, recipients: 0, sent: 0, failed: 0, skipped: 0 }

  if (!settings.enabled) {
    return { ...empty, outcome: "disabled", reason: "El envío está apagado en Administración › Parámetros › Flota." }
  }

  const recipients = await resolveRecipients(settings.recipientIds)
  if (recipients.length === 0) {
    return {
      ...empty,
      outcome: "disabled",
      reason: settings.recipientIds === null
        ? "Sin destinatarios activos con rol jefa_chome."
        : "Ningún destinatario de la lista está activo, con correo y con los avisos por correo encendidos.",
    }
  }

  const alreadySent = await readSentMarker(reportDay)
  const skipped = recipients.filter((recipient) => alreadySent.has(recipient.id)).length
  const pending = recipients.filter((recipient) => !alreadySent.has(recipient.id))
  if (pending.length === 0) {
    return {
      outcome: "success",
      reportDay,
      recipients: recipients.length,
      sent: 0,
      failed: 0,
      skipped,
    }
  }

  const model = await buildFleetDailyReportModel({ now, settings })
  const logo = await loadReportLogo()
  const rendered = renderFleetDailyReport(model, getAppBaseUrl(), { showLogo: Boolean(logo) })

  let sent = 0
  let failed = 0
  const failureReasons: string[] = []
  const marked = new Set(alreadySent)

  for (const recipient of pending) {
    const result = await sendEmail({
      to: recipient.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      ...(logo ? { attachments: [logo] } : {}),
    })
    if (result.sent) {
      sent += 1
      marked.add(recipient.id)
      await markSent(reportDay, marked, now.toISOString())
    } else {
      failed += 1
      failureReasons.push(result.reason)
    }
  }

  let outcome: FleetDailyReportOutcome
  if (sent > 0 && failed > 0) outcome = "partial"
  else if (sent > 0) outcome = "success"
  else if (failureReasons.length > 0 && failureReasons.every(isEmailDisabledReason)) outcome = "disabled"
  else outcome = "failed"

  return {
    outcome,
    reportDay,
    recipients: recipients.length,
    sent,
    failed,
    skipped,
    ...(failureReasons[0] ? { reason: failureReasons[0] } : {}),
  }
}

// ── Estado y apoyo para `/admin/parametros/flota` ───────────────────────────

export interface FleetDailyReportLastRun extends FleetDailyReportResult {
  /** Instante de la corrida (ISO). */
  ranAt: string
}

/**
 * Una sola fila con el desenlace de la última corrida programada. Escribirla
 * nunca tumba el envío: es para mostrarlo, no para decidir nada.
 */
async function recordLastRun(result: FleetDailyReportResult, now: Date): Promise<void> {
  const nowIso = now.toISOString()
  const value = JSON.stringify({ ...result, ranAt: nowIso } satisfies FleetDailyReportLastRun)
  try {
    await db
      .insert(systemSettings)
      .values({ key: LAST_RUN_KEY, value, updatedAt: nowIso })
      .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: nowIso } })
  } catch (error) {
    console.warn("[fleet-daily-report] No se pudo registrar el desenlace de la corrida", error)
  }
}

const OUTCOMES: readonly FleetDailyReportOutcome[] = ["success", "disabled", "partial", "failed"]

export async function getFleetDailyReportLastRun(): Promise<FleetDailyReportLastRun | null> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, LAST_RUN_KEY))
    .limit(1)
  if (!row?.value) return null
  try {
    const parsed = JSON.parse(row.value) as Partial<FleetDailyReportLastRun>
    if (
      typeof parsed.ranAt !== "string"
      || typeof parsed.reportDay !== "string"
      || !OUTCOMES.includes(parsed.outcome as FleetDailyReportOutcome)
    ) return null
    return {
      outcome: parsed.outcome as FleetDailyReportOutcome,
      reportDay: parsed.reportDay,
      ranAt: parsed.ranAt,
      recipients: Number(parsed.recipients) || 0,
      sent: Number(parsed.sent) || 0,
      failed: Number(parsed.failed) || 0,
      skipped: Number(parsed.skipped) || 0,
      ...(typeof parsed.reason === "string" ? { reason: parsed.reason } : {}),
    }
  } catch {
    return null
  }
}

export interface FleetReportCandidate {
  id: string
  name: string
  email: string
  /** `false`: apagó los correos en Mi perfil o se los apagaron; no le llega aunque esté en la lista. */
  emailNotifications: boolean
  isActive: boolean
}

/** Usuarios activos con correo que trabajan en la plataforma: los que se pueden elegir como destinatarios. */
export async function listFleetReportCandidates(): Promise<FleetReportCandidate[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailNotifications: users.emailNotifications,
      isActive: users.isActive,
    })
    .from(users)
    .where(and(operatingAccount, isNotNull(users.email)))
  return rows
    .flatMap((row) => row.email ? [{ ...row, email: row.email }] : [])
    .sort((a, b) => a.name.localeCompare(b.name, "es"))
}

/** Usuarios de una lista guardada que ya no se pueden elegir (desactivados o sin correo). */
export async function listFleetReportUsersByIds(ids: readonly string[]): Promise<FleetReportCandidate[]> {
  if (ids.length === 0) return []
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailNotifications: users.emailNotifications,
      isActive: users.isActive,
    })
    .from(users)
    .where(inArray(users.id, [...ids]))
  return rows.map((row) => ({ ...row, email: row.email ?? "" }))
}

/**
 * Quienes reciben el informe mientras no haya lista guardada: activos, con
 * correo y con el rol global `jefa_chome`. Incluye a quien tiene los correos
 * apagados, para que la pantalla lo muestre con su advertencia.
 */
export async function listFleetReportRoleUserIds(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: users.id })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(
      eq(users.isActive, true),
      isNotNull(users.email),
      eq(roles.name, DEFAULT_RECIPIENT_ROLE),
      eq(roles.isGlobal, true),
    ))
  return rows.map((row) => row.id)
}

/**
 * Manda el informe del día anterior sólo a `to`, con lo guardado, aunque el
 * envío esté apagado: sirve para revisar antes de encenderlo. No marca el día
 * como enviado ni toca el desenlace de la corrida programada.
 */
export async function sendFleetDailyReportPreview(input: { to: string; now?: Date }): Promise<
  { sent: true; reportDay: string } | { sent: false; reason: string }
> {
  const now = input.now ?? new Date()
  const settings = await getFleetReportSettings()
  const model = await buildFleetDailyReportModel({ now, settings })
  const logo = await loadReportLogo()
  const rendered = renderFleetDailyReport(model, getAppBaseUrl(), { showLogo: Boolean(logo) })
  const result = await sendEmail({
    to: input.to,
    subject: `[Prueba] ${rendered.subject}`,
    text: rendered.text,
    html: rendered.html,
    ...(logo ? { attachments: [logo] } : {}),
  })
  return result.sent ? { sent: true, reportDay: model.coverage.reportDay } : { sent: false, reason: result.reason }
}
