import { addDaysToPlainDate, chileDayStartInstant, formatDate } from "@/lib/utils"
import { rankOperators, SHIFT_STATUS_LABEL, summarizeEquipmentDay, summarizeShift, type VehicleTelemetry } from "./calc"
import { daysBetween, hourEndInstant, hourKeyId, shiftHourKeys } from "./hours"
import type { ShiftWindow } from "./types"

export type IdleDailyReading = {
  vehicleId: string
  day: string
  operatingHours: number
  idleHours: number
  litersIdle: number | null
}

type Shift = ShiftWindow & { vehicleId: string; operatorWorkerId: string; operatorName: string }
type ReportInput = {
  day: string
  target: number
  vehicles: { id: string; code: string | null; plate: string }[]
  daily: IdleDailyReading[]
  telemetry: Map<string, VehicleTelemetry>
  shifts: Shift[]
  siteNames: Map<string, string>
  siteOnDay: (id: string, day: string) => string | null
  personal: (id: string, day: string) => boolean
  outOfService: (id: string, day: string) => boolean
}

type Hours = { engineHours: number; workingHours: number; idleHours: number }
type Fuel = { liters: number | null; excess: number | null; partial: boolean }
type Metrics = Hours & Fuel & { offHours: number; idlePct: number | null }
type ShiftReading = Shift & { code: string; summary: ReturnType<typeof summarizeShift>; metrics: Metrics }
type CalendarReading = { day: string; id: string; code: string; metrics: Metrics }
type Site = {
  shifts: ShiftReading[]
  equipment: CalendarReading[]
  stopped: Map<string, number>
  missingFuel: Set<string>
  usage: (IdleDailyReading & { code: string })[]
  gaps: { code: string; hours: number; ranges: string }[]
  excluded: { day: string; code: string; shift: string; operator: string; reason: string }[]
}

const hour = (h: number) => String(h).padStart(2, "0")
const windowLabel = (shift: ShiftWindow) => `${hour(shift.startHour)}–${hour(shift.endHour)}`
const percentage = (idle: number, hours: number) => hours > 0 ? idle / hours : null
const byPct = (a: Metrics, b: Metrics) => (a.idlePct ?? 2) - (b.idlePct ?? 2)

// Exceso con el trabajo constante. Se calcula por turno o equipo-día antes de sumar.
function metrics(hours: Hours, duration: number, liters: number | null, partial: boolean, target: number): Metrics {
  const { engineHours, workingHours, idleHours } = hours
  const avoidable = Math.max(0, idleHours - workingHours * target / (1 - target))
  return {
    engineHours, workingHours, idleHours, offHours: Math.max(0, duration - engineHours),
    idlePct: percentage(idleHours, workingHours + idleHours),
    liters, partial, excess: liters === null ? null : idleHours > 0 ? liters * avoidable / idleHours : 0,
  }
}

function total(rows: Metrics[]): Metrics {
  const sum = (key: keyof Hours | "offHours") => rows.reduce((n, row) => n + row[key], 0)
  const known = rows.filter(row => row.liters !== null)
  const idleHours = sum("idleHours")
  const workingHours = sum("workingHours")
  return {
    engineHours: sum("engineHours"), offHours: sum("offHours"), idleHours, workingHours,
    idlePct: percentage(idleHours, idleHours + workingHours),
    liters: known.length ? known.reduce((n, row) => n + row.liters!, 0) : null,
    excess: known.length ? known.reduce((n, row) => n + row.excess!, 0) : null,
    partial: rows.some(row => row.partial),
  }
}

function estimateShift(shift: Shift, tele: VehicleTelemetry, calendar: Map<string, Metrics>, target: number) {
  const summary = summarizeShift(shift, tele, target)
  const keys = shiftHourKeys(shift)
  let liters: number | null = null
  const missing = new Set<string>()
  // El denominador incluye el ralentí sin turno. Una noche usa las tasas de
  // sus dos fechas civiles, nunca el combustible de un día aún abierto.
  for (const key of keys) {
    const seconds = tele.hours.get(hourKeyId(key))?.idle ?? 0
    if (!seconds) continue
    const day = calendar.get(key.day)
    if (!day?.idleHours || day.liters === null) missing.add(key.day)
    else liters = (liters ?? 0) + day.liters * seconds / (day.idleHours * 3600)
  }
  const start = shift.startHour === 0 ? Date.parse(chileDayStartInstant(shift.shiftDate))
    : hourEndInstant({ day: shift.shiftDate, hour: shift.startHour - 1 })
  const duration = (hourEndInstant(keys.at(-1)!) - start) / 3_600_000
  return { summary, missing, metrics: metrics(summary, duration, summary.idleHours === 0 ? 0 : liters, missing.size > 0, target) }
}

// Sólo se señalan horas de reloj con motor comprobado. No se deduce qué turno se pactó.
function uncoveredRanges(day: string, shifts: Shift[], tele: VehicleTelemetry) {
  const covered = new Set(shifts.flatMap(shiftHourKeys).map(hourKeyId))
  const ranges: { from: number; to: number }[] = []
  for (let h = 0; h < 24; h++) {
    const key = hourKeyId({ day, hour: h })
    const s = tele.hours.get(key)
    if (!s || covered.has(key) || !(s.idle + s.working + s.running)) continue
    const last = ranges.at(-1)
    if (last?.to === h) last.to++
    else ranges.push({ from: h, to: h + 1 })
  }
  return ranges.map(r => `${hour(r.from)}–${hour(r.to)}`).join(", ")
}

function trend(days: string[], readings: { day: string; idleHours: number; operatingHours: number }[]) {
  const grouped = Map.groupBy(readings, row => row.day)
  let idle = 0
  let hours = 0
  return days.map(day => {
    const group = grouped.get(day) ?? []
    const dailyIdle = group.reduce((n, row) => n + row.idleHours, 0)
    const dailyHours = group.reduce((n, row) => n + row.operatingHours, 0)
    idle += dailyIdle
    hours += dailyHours
    return { day, daily: percentage(dailyIdle, dailyHours), cumulative: percentage(idle, hours), stopped: group.length > 0 && !dailyHours }
  })
}

function summarizeSite(site: Site, name: string, days: string[], day: string) {
  const today = site.shifts.filter(s => s.shiftDate === day)
  const daily = site.usage.filter(r => r.day === day && r.operatingHours > 0)
  const shiftsByOperator = Map.groupBy(site.shifts, s => s.operatorWorkerId)
  const operators = rankOperators(site.shifts).rows.map(row => ({
    name: row.operatorName, count: row.shifts,
    ...total(shiftsByOperator.get(row.operatorWorkerId)!.map(s => s.metrics)),
  }))
  const equipment = Array.from(Map.groupBy(site.equipment, row => row.id).values())
    .filter(rows => rows.some(row => row.metrics.engineHours > 0) || site.stopped.has(rows[0]!.id))
    .map(rows => ({
      name: rows[0]!.code, stopped: site.stopped.get(rows[0]!.id) ?? 0,
      ...total(rows.map(row => row.metrics)),
    })).sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }))
  const shifts = today.map(s => ({
    name: s.operatorName, code: s.code, window: windowLabel(s), ...s.metrics,
  })).sort(byPct)
  const usage = trend(days, site.usage)
  return {
    name, shifts, operators, equipment, gaps: site.gaps, missingFuel: [...site.missingFuel],
    shiftTotal: total(shifts), operatorTotal: total(operators), equipmentTotal: total(equipment),
    inTarget: today.filter(s => s.summary.status === "en_meta").length,
    excluded: site.excluded.filter(row => row.day === day),
    excludedMonth: Array.from(Map.groupBy(site.excluded, row => row.reason), ([reason, rows]) => ({
      reason, count: rows.length,
      codes: Array.from(Map.groupBy(rows, row => row.code), ([code, group]) => `${code} × ${group.length}`),
    })),
    usage, usageCodes: [...new Set(site.usage.filter(row => row.operatingHours > 0).map(row => row.code))].sort(),
    dailyPct: usage.at(-1)!.daily, dailyCodes: daily.map(row => row.code).sort(),
    operatingHours: daily.reduce((n, row) => n + row.operatingHours, 0),
    hourly: trend(days, site.equipment.map(({ day, metrics: m }) => ({
      day, idleHours: m.idleHours, operatingHours: m.idleHours + m.workingHours,
    }))),
  }
}

export type IdleSite = ReturnType<typeof summarizeSite>
export type IdleMetrics = Metrics

export function buildIdleReport(input: ReportInput) {
  const { day, target } = input
  const days = daysBetween(day.slice(0, 8) + "01", day)
  const durations = new Map(days.map(d => [d,
    (Date.parse(chileDayStartInstant(addDaysToPlainDate(d, 1))) - Date.parse(chileDayStartInstant(d))) / 3_600_000,
  ]))
  const sites = new Map<string | null, Site>()
  const dailyByVehicle = Map.groupBy(input.daily, r => r.vehicleId)
  const shiftsByVehicle = Map.groupBy(input.shifts, s => s.vehicleId)
  for (const vehicle of input.vehicles) {
    const { id } = vehicle
    const code = vehicle.code?.trim() || vehicle.plate
    const tele = input.telemetry.get(id)
    if (!tele) continue
    const shifts = shiftsByVehicle.get(id) ?? []
    const byDate = Map.groupBy(shifts, s => s.shiftDate)
    const daily = new Map((dailyByVehicle.get(id) ?? []).map(r => [r.day, r]))
    const calendar = new Map<string, Metrics>()
    for (const date of days) {
      if (input.personal(id, date)) continue
      const reading = daily.get(date)
      const starting = byDate.get(date) ?? []
      const stopped = tele.linked && input.outOfService(id, date)
      if (!reading && !starting.length && !tele.segmentsFetchedAt.has(date) && !stopped) continue
      const siteId = input.siteOnDay(id, date)
      let site = sites.get(siteId)
      if (!site) {
        site = { shifts: [], equipment: [], stopped: new Map(), missingFuel: new Set(), usage: [], gaps: [], excluded: [] }
        sites.set(siteId, site)
      }
      if (reading) site.usage.push({ ...reading, code })
      if (stopped) site.stopped.set(id, (site.stopped.get(id) ?? 0) + 1)
      if (tele.linked && tele.segmentsFetchedAt.has(date)) {
        const window = [...(byDate.get(addDaysToPlainDate(date, -1)) ?? []), ...starting]
        const summary = summarizeEquipmentDay(date, window, tele, { outOfService: stopped })
        if (summary.signal === "ok" && (summary.engineHours > 0 || !reading?.operatingHours)) {
          const liters = reading?.litersIdle ?? (summary.idleHours ? null : 0)
          const row = metrics(summary, durations.get(date)!, liters, liters === null, target)
          site.equipment.push({ day: date, id, code, metrics: row })
          calendar.set(date, row)
          if (date === day && summary.warnUnassigned) {
            site.gaps.push({ code, hours: summary.unassignedEngineHours, ranges: uncoveredRanges(date, window, tele) })
          }
        }
      }
    }
    for (const shift of shifts) {
      if (shift.shiftDate < days[0]! || shift.shiftDate > day || shiftHourKeys(shift).some(k => input.personal(id, k.day))) continue
      const site = sites.get(input.siteOnDay(id, shift.shiftDate))!
      const reading = estimateShift(shift, tele, calendar, target)
      const status = reading.summary.status
      if (status === "en_meta" || status === "sobre_meta") {
        site.shifts.push({ ...shift, code, summary: reading.summary, metrics: reading.metrics })
        if (shift.shiftDate === day) {
          for (const date of reading.missing) site.missingFuel.add(`${code} · ${formatDate(date)}`)
        }
      } else {
        site.excluded.push({ day: shift.shiftDate, code, shift: windowLabel(shift), operator: shift.operatorName, reason: SHIFT_STATUS_LABEL[status] })
      }
    }
  }
  return {
    target,
    sites: Array.from(sites, ([id, site]) => summarizeSite(site, (id && input.siteNames.get(id)) || "Sin faena registrada", days, day))
      .filter(site => site.dailyCodes.length || site.shifts.length || site.excluded.length || site.gaps.length || site.equipment.length || site.operators.length)
      .sort((a, b) => b.shifts.length - a.shifts.length || b.operatingHours - a.operatingHours || a.name.localeCompare(b.name, "es")),
  }
}
