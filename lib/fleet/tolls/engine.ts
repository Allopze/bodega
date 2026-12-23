import { todayInChile } from "@/lib/utils"
import { categories, type Catalog, type Gate } from "./catalog"

export type Sample = {
  vehicleId: string
  provider: string
  device: string
  time: number
  lat: number
  lon: number
}
type Crossing = {
  vehicleId: string
  provider: string
  point: string
  start: string
  end: string
  instant: string
  direction: string
  confidence: string
  day: string
}
const iso = (ms: number) => new Date(ms).toISOString()
const minuteClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Santiago",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
})
export function localTime(date: string) {
  return minuteClock.format(new Date(date))
}

function cross(a: Sample, b: Sample, p: Gate): Crossing | null {
  if (
    !p.reviewed ||
    p.lat === null ||
    p.lon === null ||
    p.heading === null ||
    a.time >= b.time ||
    b.time - a.time > 900000
  )
    return null
  if (Math.abs(a.lat - p.lat) > 0.45 || Math.abs(a.lon - p.lon) > 0.7) return null
  const scale = 111320 * Math.cos((p.lat * Math.PI) / 180)
  const ax = (a.lon - p.lon) * scale,
    ay = (a.lat - p.lat) * 111320
  const bx = (b.lon - p.lon) * scale,
    by = (b.lat - p.lat) * 111320
  const rad = (p.heading * Math.PI) / 180,
    x = Math.sin(rad),
    y = Math.cos(rad)
  const u = ax * x + ay * y,
    v = bx * x + by * y
  if (u < 0 === v < 0) return null
  const direction = v > u ? "+" : "-"
  if (p.direction !== "*" && p.direction !== direction) return null
  const t = u / (u - v),
    offset = (ax + t * (bx - ax)) * y - (ay + t * (by - ay)) * x
  if (Math.abs(offset) > p.width / 2) return null
  const meters = Math.hypot(bx - ax, by - ay),
    seconds = (b.time - a.time) / 1000
  if (meters / seconds > 50 || Math.abs(v - u) < meters * 0.7) return null
  const instant = iso(a.time + t * (b.time - a.time))
  const uncertain = seconds > 180 || meters < 5 || meters > 3000 || todayInChile(a.time) !== todayInChile(b.time)
  return {
    vehicleId: a.vehicleId,
    provider: a.provider,
    point: p.id,
    start: iso(a.time),
    end: iso(b.time),
    instant,
    day: todayInChile(instant),
    direction,
    confidence: uncertain ? "Baja" : seconds <= 60 ? "Alta" : "Media",
  }
}

// Input ordered by time. Never join samples from two devices or providers.
export function detect(samples: Sample[], points: Gate[]) {
  const previous = new Map<string, Sample>(),
    hits: Crossing[] = []
  const gates = points.filter((p) => p.reviewed)
  for (const b of samples) {
    const key = JSON.stringify([b.vehicleId, b.provider, b.device])
    const a = previous.get(key)
    previous.set(key, b)
    if (!a) continue
    for (const gate of gates) {
      const hit = cross(a, b, gate)
      if (hit) hits.push(hit)
    }
  }
  const latest = new Map<string, Crossing>(),
    result: Crossing[] = []
  const rank = ["Baja", "Media", "Alta"]
  for (const hit of hits.sort((a, b) => a.instant.localeCompare(b.instant))) {
    const key = JSON.stringify([hit.vehicleId, hit.point])
    const last = latest.get(key)
    if (last && Date.parse(hit.instant) - Date.parse(last.instant) < 90000) {
      if (rank.indexOf(hit.confidence) > rank.indexOf(last.confidence)) Object.assign(last, hit)
      continue
    }
    latest.set(key, hit)
    result.push(hit)
  }
  return result
}

export function price(c: Catalog, p: Gate, h: Crossing, profile?: { category: string; payment: string }) {
  const category = categories.findIndex((x) => x === profile?.category)
  const pending = (reason: string) => ({ amount: null, label: reason, source: p.source })
  if (!p.reviewed || h.confidence === "Baja") return pending("Cruce por revisar")
  if (!profile || category < 0) return pending("Sin perfil")
  const weekday = new Date(h.day + "T12:00Z").getUTCDay()
  const holiday = c.holidays.includes(h.day)
  const rules = p.rates.filter(
    (r) =>
      r.from <= h.day &&
      h.day <= r.to &&
      (r.direction === "*" || r.direction === h.direction) &&
      (r.payment === "Ambos" || r.payment === profile.payment),
  )
  if (!rules.length) return pending("Sin tarifa vigente")
  if (rules.some((r) => new Set(r.days).size < 8) && !c.calendarYears.includes(Number(h.day.slice(0, 4))))
    return pending("Falta calendario")
  const values = new Set<number>()
  let label = "",
    source = ""
  // Check every possible minute of the crossing, including the two endpoints.
  const start = Date.parse(h.start),
    end = Date.parse(h.end)
  if (end - start > 180000 || todayInChile(start) !== todayInChile(end)) return pending("Hora incierta")
  for (let time = start; time <= end; time = (Math.floor(time / 60000) + 1) * 60000) {
    const [hour = 0, min = 0] = localTime(iso(time)).split(":").map(Number)
    const minute = hour * 60 + min
    const active = rules.filter(
      (r) => r.days.includes(holiday ? 7 : weekday) && minute >= r.start && minute < r.end,
    )
    if (active.length !== 1 || active[0]!.amounts[category] == null)
      return pending(active.length > 1 ? "Tarifas superpuestas" : "Sin tarifa")
    values.add(active[0]!.amounts[category]!)
    label = active[0]!.label
    source = active[0]!.source
  }
  return values.size === 1
    ? { amount: [...values][0]!, label, source }
    : pending("Horario incierto · $" + Math.min(...values) + " – $" + Math.max(...values))
}
