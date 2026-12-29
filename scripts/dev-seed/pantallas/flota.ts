/**
 * Pantallas de Flota, GPS y peajes.
 *
 * Los peajes nunca tocan la cola que atiende el servicio `peajes`: sólo consultas terminadas y sin
 * accesos guardados. Las pasadas salen del mismo motor de la plataforma (`detect`) sobre posiciones
 * GPS inventadas, para que la sincronización, si vuelve a correr, obtenga lo mismo.
 */
import { and, asc, desc, eq, isNull, ne, or } from "drizzle-orm"
import * as schema from "../../../db/schema"
import { catalogSchema, initialCatalog, operators, type Catalog, type Gate } from "../../../lib/fleet/tolls/catalog"
import { detect, localTime, price, type Sample } from "../../../lib/fleet/tolls/engine"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "../../../lib/utils"
import { insertInBatches, shortHash, type SeedContext, type SeedResult } from "../shared"

type Vehicle = typeof schema.fuelVehicles.$inferSelect & { worksiteId: string }
type Tally = { inserted: number; skipped: number; notes: string[] }
type Anchor = { value: number; day: string }
type Env = { context: SeedContext; tally: Tally; today: string; vehicles: Vehicle[]; anchors: Map<string, Anchor> }

const HOUR = 3_600_000
const DAY = 86_400_000

/** 0 ≤ n < 1, estable para la misma clave entre corridas y días. */
const unit = (key: string) => parseInt(shortHash(key).slice(0, 8), 16) / 0x1_0000_0000
const between = (key: string, min: number, max: number) => Math.floor(unit(key) * (max - min + 1)) + min
const epochDay = (day: string) => Math.round(Date.parse(day + "T00:00:00Z") / DAY)
const weekday = (day: string) => new Date(day + "T12:00:00Z").getUTCDay()
const isWorkday = (day: string) => weekday(day) !== 0 && weekday(day) !== 6
const at = (day: string, seconds: number) => new Date(Date.parse(chileDayStartInstant(day)) + seconds * 1000).toISOString()
const byKm = (vehicle: Vehicle) => vehicle.meterType === "odometer"
const shortId = (vehicle: Vehicle) => vehicle.id.replace(/^(demo-veh-|dev-)/, "")
const barePlate = (vehicle: Vehicle) => vehicle.plate.replace(/[^A-Z0-9]/gi, "").toUpperCase()

function daysBack(today: string, from: number, to = 0): string[] {
  const days: string[] = []
  for (let n = from; n >= to; n--) days.push(addDaysToPlainDate(today, -n))
  return days
}

/** Puntos repartidos por el Biobío, uno por faena en el orden en que aparecen. */
const TOWNS: readonly [number, number][] = [
  [-36.827, -73.05], [-37.47, -72.353], [-37.502, -72.676], [-37.716, -72.241],
  [-37.034, -72.404], [-37.246, -73.316], [-37.274, -72.717], [-36.974, -72.935],
]

function townOf(env: Env, vehicle: Vehicle): [number, number] {
  const sites = [...new Set(env.vehicles.map((v) => v.worksiteId))].sort()
  return TOWNS[sites.indexOf(vehicle.worksiteId) % TOWNS.length]!
}

/** Dispositivo de cada equipo; los cinco primeros ya existen en el historial de la siembra base. */
function deviceOf(env: Env, vehicle: Vehicle) {
  const index = env.vehicles.indexOf(vehicle)
  const provider: "onway" | "wialon" = index >= 12 ? "wialon" : "onway"
  return { provider, device: index < 5 ? `dev-device-${index + 1}` : `dev-${provider}-${shortId(vehicle)}` }
}

/** La última lectura de la propia línea o, la primera vez, la mayor de las cargas y Mantención: el GPS sigue esa serie. */
async function loadAnchors(context: SeedContext): Promise<Map<string, Anchor>> {
  const [loads, records] = await Promise.all([context.db.select().from(schema.fuelLoads), context.db.select().from(schema.mantRecords)])
  const anchors = new Map<string, Anchor>()
  const keep = (vehicleId: string, value: number | string | null, day: string) => {
    if (value !== null && Number(value) > (anchors.get(vehicleId)?.value ?? 0)) anchors.set(vehicleId, { value: Number(value), day })
  }
  for (const load of loads) keep(load.vehicleId, load.odometerReading ?? load.hourMeterReading, load.loadDate.slice(0, 10))
  for (const record of records) keep(record.vehicleId, record.reading, record.workDate.slice(0, 10))
  for (const last of await context.sql<{ vehicle_id: string; day: string; value: number }[]>`
    select distinct on (vehicle_id) vehicle_id, substr(source_ref, 9) as day, value::float value from fuel_meter_readings
    where id like 'dev-flt-meter-%' order by vehicle_id, occurred_at desc
  `) anchors.set(last.vehicle_id, { value: last.value, day: last.day })
  return anchors
}

/** Medidor acumulado al cierre de un día: siempre creciente. */
function meterAt(env: Env, vehicle: Vehicle, day: string): number {
  const rate = byKm(vehicle) ? between(vehicle.id + "rate", 45, 170) : between(vehicle.id + "rate", 5, 9)
  const anchor = env.anchors.get(vehicle.id) ?? { value: byKm(vehicle) ? 60_000 : 4_000, day: env.today }
  const n = epochDay(day)
  const from = epochDay(anchor.day)
  return Math.max(0, Math.round((anchor.value + rate * (n - from) + rate * 0.4 * (Math.sin(n) - Math.sin(from))) * 10) / 10)
}

async function insertRows<T>(env: Env, rows: T[], run: (chunk: T[]) => Promise<unknown[]>) {
  if (!env.context.apply) { env.tally.skipped += rows.length; return }
  const added = await insertInBatches(rows, async (chunk) => (await run(chunk)).length)
  env.tally.inserted += added
  env.tally.skipped += rows.length - added
}

/* ── Ficha: propietarios, documentos, uso personal y series ─────────────── */

async function seedOwners(env: Env) {
  const { db, apply } = env.context
  const owners: (typeof schema.fleetOwners.$inferInsert)[] = [
    { id: "dev-owner-01", name: "Chome", kind: "propia" },
    { id: "dev-owner-02", name: "Inversiones y Arriendos del Laja", kind: "relacionada" },
    { id: "dev-owner-03", name: "Leasing Austral", kind: "financiera" },
    { id: "dev-owner-04", name: "Transportes Los Aromos", kind: "tercero" },
    { id: "dev-owner-05", name: "Maquinarias Nahuelbuta", kind: "tercero" },
    { id: "dev-owner-06", name: "Arriendos Cordillera", kind: "tercero", isActive: false },
  ]
  await insertRows(env, owners, (chunk) => db.insert(schema.fleetOwners).values(chunk).onConflictDoNothing().returning({ id: schema.fleetOwners.id }))
  if (!apply) return
  const known = new Set((await db.select({ id: schema.fleetOwners.id }).from(schema.fleetOwners)).map((o) => o.id))
  const mix = ["dev-owner-01", "dev-owner-01", "dev-owner-03", "dev-owner-01", "dev-owner-02", "dev-owner-04", "dev-owner-05"]
  for (const [index, vehicle] of env.vehicles.entries()) {
    const ownerId = mix[index % mix.length]!
    if (vehicle.ownerId || !known.has(ownerId)) continue
    await db.update(schema.fuelVehicles).set({ ownerId }).where(and(eq(schema.fuelVehicles.id, vehicle.id), isNull(schema.fuelVehicles.ownerId)))
  }
}

async function seedDocuments(env: Env) {
  const { db, apply, actors } = env.context
  const types = ["SOAP", "Revisión técnica", "Permiso de circulación", "Seguro"] as const
  // Días hasta vencer por equipo: uno vencido, varios por vencer y el resto al día.
  const plan = [[18, 140, 92, 210], [240, -12, 92, 180], [130, 9, 160, 25], [300, 200, 92, 75], [60, 150, -3, 190], [220, 27, 120, 260]]
  const rows = env.vehicles.slice(0, plan.length).flatMap((vehicle, index) =>
    types.map((documentType, position) => ({
      id: `dev-flt-doc-${shortId(vehicle)}-${position + 1}`,
      vehicleId: vehicle.id,
      documentType,
      fileName: `${documentType.toLowerCase().replace(/\s+/g, "-")}-${vehicle.plate}.pdf`,
      filePath: `dev/flota/${vehicle.plate}-${position + 1}.pdf`,
      fileSize: 184_000 + position * 7_300,
      mimeType: "application/pdf",
      expiresAt: addDaysToPlainDate(env.today, plan[index]![position]!),
      status: "current",
      uploadedBy: actors.adminUserId,
      createdAt: at(addDaysToPlainDate(env.today, -150), 36_000),
    } satisfies typeof schema.fleetVehicleDocuments.$inferInsert)),
  )
  await insertRows(env, rows, (chunk) => db.insert(schema.fleetVehicleDocuments).values(chunk).onConflictDoNothing().returning({ id: schema.fleetVehicleDocuments.id }))
  if (!apply) return
  for (const row of rows) {
    await db.update(schema.fleetVehicleDocuments).set({ expiresAt: row.expiresAt })
      .where(and(eq(schema.fleetVehicleDocuments.id, row.id), ne(schema.fleetVehicleDocuments.expiresAt, row.expiresAt)))
  }
}

type Period = { vehicle: Vehicle; from: string; to: string; note: string }

/** Períodos cerrados; las pasadas de peaje de esos días no se siembran. */
function personalPeriods(env: Env): Period[] {
  const month = env.today.slice(0, 8) + "01"
  const plan = [
    { index: 0, start: -55, days: 6, note: "Vacaciones del propietario" },
    { index: 0, start: -130, days: 3, note: "Viaje familiar a Temuco" },
    { index: 6, start: -34, days: 4, note: "Mudanza particular" },
  ]
  return plan.flatMap(({ index, start, days, note }) => {
    const vehicle = env.vehicles[index]
    const from = addDaysToPlainDate(month, start)
    return vehicle ? [{ vehicle, from, to: addDaysToPlainDate(from, days - 1), note }] : []
  })
}

async function seedPersonalUse(env: Env, periods: Period[]) {
  const { db, actors } = env.context
  const existing = await db.select().from(schema.fuelVehiclePersonalUsePeriods)
  // El trigger rechaza solapes aunque haya ON CONFLICT: se filtran antes.
  const rows = periods
    .filter((p) => !existing.some((e) => e.vehicleId === p.vehicle.id && e.startedOn <= p.to && (e.endedOn ?? "9999") >= p.from))
    .map((p) => ({
      id: `dev-flt-personal-${shortId(p.vehicle)}-${p.from}`,
      vehicleId: p.vehicle.id, startedOn: p.from, endedOn: p.to, note: p.note, createdByUserId: actors.adminUserId,
    }))
  await insertRows(env, rows, (chunk) => db.insert(schema.fuelVehiclePersonalUsePeriods).values(chunk).onConflictDoNothing().returning({ id: schema.fuelVehiclePersonalUsePeriods.id }))
}

/** VisionLink sólo reconoce equipos por número de serie: se completa a las máquinas que no lo tienen. */
async function seedSerials(env: Env): Promise<Vehicle[]> {
  const { db, apply } = env.context
  const machines = env.vehicles.filter((v) => !byKm(v))
    .sort((a, b) => Number(b.brand === "Caterpillar") - Number(a.brand === "Caterpillar"))
    .slice(0, 4)
  for (const vehicle of machines) {
    if (vehicle.serialNumber?.trim()) continue
    vehicle.serialNumber = `CAT0${shortHash(vehicle.id).slice(0, 8).toUpperCase()}`
    if (apply) {
      await db.update(schema.fuelVehicles).set({ serialNumber: vehicle.serialNumber })
        .where(and(eq(schema.fuelVehicles.id, vehicle.id), or(isNull(schema.fuelVehicles.serialNumber), eq(schema.fuelVehicles.serialNumber, ""))))
    }
  }
  return machines
}

/** Cada equipo trabaja para un contrato de su propia faena; si la base no tiene contratos, no se crean. */
async function seedContracts(env: Env) {
  const { db, actors } = env.context
  const contracts = await db.select().from(schema.contracts).orderBy(asc(schema.contracts.id))
  if (contracts.length === 0) { env.tally.notes.push("Sin contratos: los equipos quedan sin contrato."); return }
  const assigned = new Set((await db.select().from(schema.contractVehicleAssignments)).map((a) => a.vehicleId))
  const validFrom = addDaysToPlainDate(env.today.slice(0, 8) + "01", -210)
  const rows = env.vehicles.flatMap((vehicle, index) => {
    const own = contracts.filter((c) => c.worksiteId === vehicle.worksiteId)
    const contract = own[index % (own.length || 1)]
    if (!contract || assigned.has(vehicle.id)) return []
    return [{ id: `dev-flt-contract-${shortId(vehicle)}`, contractId: contract.id, vehicleId: vehicle.id, validFrom, createdByUserId: actors.adminUserId }]
  })
  await insertRows(env, rows, (chunk) => db.insert(schema.contractVehicleAssignments).values(chunk).onConflictDoNothing().returning({ id: schema.contractVehicleAssignments.id }))
}

/* ── GPS ────────────────────────────────────────────────────────────────── */

async function seedMeters(env: Env, machines: Vehicle[]) {
  const { db } = env.context
  const rows: (typeof schema.fuelMeterReadings.$inferInsert)[] = []
  for (const vehicle of env.vehicles) {
    const source = machines.includes(vehicle) ? "visionlink_api" : deviceOf(env, vehicle).provider === "wialon" ? "gps_wialon" : "gps_onway"
    for (const day of daysBack(env.today, 200, 1).filter(isWorkday)) {
      rows.push({
        id: `dev-flt-meter-${shortId(vehicle)}-${day}`,
        vehicleId: vehicle.id, plate: barePlate(vehicle), source, sourceRef: `dev-flt-${day}`,
        occurredAt: at(day, 66_600), meterType: vehicle.meterType, value: meterAt(env, vehicle, day),
      })
    }
  }
  await insertRows(env, rows, (chunk) => db.insert(schema.fuelMeterReadings).values(chunk).onConflictDoNothing().returning({ id: schema.fuelMeterReadings.id }))
}

async function seedSyncRuns(env: Env) {
  const { db, actors } = env.context
  const now = env.context.today.getTime()
  const runs: (typeof schema.fleetGpsSyncRuns.$inferInsert)[] = (["onway", "wialon"] as const).flatMap((provider) =>
    daysBack(env.today, 6).map((day, index) => {
      const start = day === env.today ? now - 4 * 60_000 : Date.parse(at(day, 64_800))
      const count = provider === "onway" ? 12 : Math.max(env.vehicles.length - 12, 0) + 2
      return {
        id: `dev-flt-run-${provider}-${day}`, provider, trigger: index % 3 === 0 ? "manual" : "cron", status: "success",
        actorUserId: index % 3 === 0 ? actors.adminUserId : null,
        devicesReceived: count, devicesAccepted: count, devicesUnmatched: provider === "wialon" ? 1 : 0,
        pointsReceived: count * 40, tripsReceived: provider === "onway" ? count : 0, alertsReceived: provider === "onway" ? 5 : 0,
        startedAt: new Date(start).toISOString(), finishedAt: new Date(start + 48_000).toISOString(),
      }
    }),
  )
  await insertRows(env, runs, (chunk) => db.insert(schema.fleetGpsSyncRuns).values(chunk).onConflictDoNothing().returning({ id: schema.fleetGpsSyncRuns.id }))
}

async function seedLatestPositions(env: Env) {
  const { db, apply } = env.context
  const now = env.context.today.getTime()
  const observedAt = new Date(now - 4 * 60_000).toISOString()
  const mappings = await db.select().from(schema.fleetGpsDriverMappings).orderBy(asc(schema.fleetGpsDriverMappings.id))
  const positions: (typeof schema.fleetGpsLatestPositions.$inferInsert)[] = env.vehicles.map((vehicle, index) => {
    const { provider, device } = deviceOf(env, vehicle)
    const [lat, lon] = townOf(env, vehicle)
    const moving = index % 3 === 0
    const reported = new Date(now - (index % 7 === 4 ? 26 * HOUR : between(vehicle.id + "ago", 2, 9) * 60_000)).toISOString()
    return {
      id: `dev-flt-pos-${shortId(vehicle)}`, provider, externalDeviceId: device, externalGroupId: "dev-grupo-chome",
      vehicleId: vehicle.id, worksiteId: vehicle.worksiteId, sourcePlate: vehicle.plate, normalizedPlate: barePlate(vehicle),
      latitude: lat + (unit(vehicle.id + "lat") - 0.5) * 0.06, longitude: lon + (unit(vehicle.id + "lon") - 0.5) * 0.06,
      speedKph: moving ? between(vehicle.id + "v", 18, 82) : 0, headingDegrees: between(vehicle.id + "h", 0, 359),
      ignition: moving || index % 3 === 1, sourceStatus: moving ? "En movimiento" : "Detenido", movementState: moving ? "moving" : "stopped",
      odometer: byKm(vehicle) ? meterAt(env, vehicle, env.today) : null, hourMeter: byKm(vehicle) ? null : meterAt(env, vehicle, env.today),
      fuelLevel: between(vehicle.id + "fuel", 18, 96), driverMappingId: mappings[index]?.id ?? null,
      gpsReportedAt: reported, gprsReportedAt: reported, metersReportedAt: reported, gpsStatus: "ok", gprsStatus: "ok",
      observedAt, syncRunId: `dev-flt-run-${provider}-${env.today}`,
    }
  })
  // Una unidad de Wialon sin patente reconocida, para el panel de vínculos.
  positions.push({
    id: "dev-flt-pos-sin-vinculo", provider: "wialon", externalDeviceId: "dev-wialon-arriendo-7", externalGroupId: "dev-grupo-chome",
    sourcePlate: "Camión aljibe arriendo", normalizedPlate: "CAMIONALJIBEARRIENDO", latitude: -37.459, longitude: -72.36,
    speedKph: 0, headingDegrees: 90, ignition: false, observedAt, gpsReportedAt: new Date(now - 3 * HOUR).toISOString(),
    syncRunId: `dev-flt-run-wialon-${env.today}`,
  })
  await insertRows(env, positions, (chunk) => db.insert(schema.fleetGpsLatestPositions).values(chunk).onConflictDoNothing().returning({ id: schema.fleetGpsLatestPositions.id }))
  if (!apply) return
  // Otro día: la posición se trae al presente en vez de quedar envejecida.
  for (const p of positions) {
    const { observedAt: seen, gpsReportedAt, gprsReportedAt, metersReportedAt, odometer, hourMeter, syncRunId } = p
    await db.update(schema.fleetGpsLatestPositions)
      .set({ observedAt: seen, gpsReportedAt, gprsReportedAt, metersReportedAt, odometer, hourMeter, syncRunId })
      .where(and(eq(schema.fleetGpsLatestPositions.id, p.id!), ne(schema.fleetGpsLatestPositions.syncRunId, syncRunId)))
  }
}

async function seedDeviceLinks(env: Env) {
  const { db, actors } = env.context
  const links: (typeof schema.fleetGpsDeviceLinks.$inferInsert)[] = env.vehicles
    .filter((v) => deviceOf(env, v).provider === "wialon")
    .map((v) => ({ id: `dev-flt-link-${shortId(v)}`, provider: "wialon", externalDeviceId: deviceOf(env, v).device, status: "linked", vehicleId: v.id, createdByUserId: actors.adminUserId }))
  links.push({ id: "dev-flt-link-excluido", provider: "wialon", externalDeviceId: "dev-wialon-generador-2", status: "excluded", reason: "Grupo electrógeno de un contratista, no es de la flota.", createdByUserId: actors.adminUserId })
  await insertRows(env, links, (chunk) => db.insert(schema.fleetGpsDeviceLinks).values(chunk).onConflictDoNothing().returning({ id: schema.fleetGpsDeviceLinks.id }))
}

async function seedTrips(env: Env) {
  const { db } = env.context
  const trips: (typeof schema.fleetGpsTrips.$inferInsert)[] = []
  for (const vehicle of env.vehicles.filter((v) => byKm(v) && deviceOf(env, v).provider === "onway")) {
    for (const day of daysBack(env.today, 45, 1).filter(isWorkday)) {
      const start = at(day, 28_800 + between(vehicle.id + day + "s", 0, 5400))
      const hours = 2 + between(vehicle.id + day + "d", 0, 5)
      const km = Math.max(8, Math.round((meterAt(env, vehicle, day) - meterAt(env, vehicle, addDaysToPlainDate(day, -1))) * 10) / 10)
      trips.push({
        id: `dev-flt-trip-${shortId(vehicle)}-${day}`, provider: "onway", externalDeviceId: deviceOf(env, vehicle).device,
        externalTripKey: `dev-flt-${day}`, vehicleId: vehicle.id, worksiteId: vehicle.worksiteId,
        startedAt: start, endedAt: new Date(Date.parse(start) + hours * HOUR).toISOString(), distanceKm: km,
        idleDuration: "00:25:00", movementDuration: `0${hours - 1}:35:00`, travelDuration: `0${hours}:00:00`,
        beginOdometer: meterAt(env, vehicle, day) - km, endOdometer: meterAt(env, vehicle, day),
      })
    }
  }
  await insertRows(env, trips, (chunk) => db.insert(schema.fleetGpsTrips).values(chunk).onConflictDoNothing().returning({ id: schema.fleetGpsTrips.id }))
}

const ALERT_KINDS = [
  { type: "1", category: "speed", weight: 0.4, title: (d: string) => `El dispositivo ${d} ha excedido la velocidad en segmento vial, límite de 50 km/h.`, priority: "alta" },
  { type: "2", category: "idle", weight: 0.7, title: (d: string) => `Inicio de ralentí, dispositivo ${d}`, priority: "media" },
  { type: "3", category: "unknown", weight: 0.88, title: (d: string) => `El dispositivo ${d} frenó bruscamente`, priority: "media" },
  { type: "4", category: "unknown", weight: 1, title: (d: string) => `El dispositivo ${d} pasó por un bache`, priority: "baja" },
]

async function seedAlerts(env: Env) {
  const { db } = env.context
  const onway = env.vehicles.filter((v) => deviceOf(env, v).provider === "onway")
  const alerts: (typeof schema.fleetGpsAlerts.$inferInsert)[] = []
  for (const day of daysBack(env.today, 120, 1)) {
    for (const vehicle of onway) {
      const key = `${vehicle.id}${day}alert`
      if (unit(key) > 0.11) continue
      const kind = ALERT_KINDS.find((k) => unit(key + "k") <= k.weight)!
      const [lat, lon] = townOf(env, vehicle)
      alerts.push({
        id: `dev-flt-alert-${shortId(vehicle)}-${day}`, provider: "onway", externalDeviceId: deviceOf(env, vehicle).device,
        externalEventKey: `dev-flt-${day}`, vehicleId: vehicle.id, worksiteId: vehicle.worksiteId, alertType: kind.type,
        category: kind.category, title: kind.title(vehicle.code ?? vehicle.plate), priority: kind.priority,
        occurredAt: at(day, between(key + "t", 27_000, 68_000)),
        latitude: lat + (unit(key + "a") - 0.5) * 0.08, longitude: lon + (unit(key + "o") - 0.5) * 0.08,
        speedKph: kind.category === "speed" ? between(key + "v", 62, 104) : null,
        // Nunca «new»: la automatización toma esa cola y puede abrir acciones correctivas.
        processingStatus: "ignored",
      })
    }
  }
  await insertRows(env, alerts, (chunk) => db.insert(schema.fleetGpsAlerts).values(chunk).onConflictDoNothing().returning({ id: schema.fleetGpsAlerts.id }))

  const sample = onway[0]?.code ?? "EQ-001"
  const types = ALERT_KINDS.map((k) => ({
    id: `dev-flt-alert-type-${k.type}`, provider: "onway", alertType: k.type, latestTitle: k.title(sample),
    firstSeenAt: at(addDaysToPlainDate(env.today, -120), 30_000), lastSeenAt: at(addDaysToPlainDate(env.today, -1), 60_000),
  }))
  await insertRows(env, types, (chunk) => db.insert(schema.fleetGpsAlertTypes).values(chunk).onConflictDoNothing().returning({ id: schema.fleetGpsAlertTypes.id }))
}

/* ── VisionLink y turnos ────────────────────────────────────────────────── */

async function seedVisionLinkStatus(env: Env, machines: Vehicle[]) {
  const { db, apply } = env.context
  const now = env.context.today.getTime()
  const status: (typeof schema.visionlinkAssetStatus.$inferInsert)[] = machines.map((vehicle, index) => {
    const seen = new Date(now - (index === 3 ? 9 * DAY : (index + 1) * HOUR)).toISOString()
    const [lat, lon] = townOf(env, vehicle)
    return {
      serialNumber: vehicle.serialNumber!.trim().toUpperCase(), make: "CAT", equipmentName: vehicle.code ?? vehicle.plate, model: vehicle.model,
      subscription: "Cat Product Link Pro", assetStatus: "Active", deviceStatus: index === 3 ? "Not Reporting" : "Reporting", deviceType: "PL641",
      hourMeter: meterAt(env, vehicle, env.today), hourMeterAt: seen, latitude: lat, longitude: lon, address: "Camino forestal, Región del Biobío", locationAt: seen,
      fuelLevelPct: between(vehicle.id + "vl", 22, 88), fuelLevelAt: seen, lifetimeFuelLiters: between(vehicle.id + "life", 38_000, 140_000),
      batteryVolts: 27.4, fetchedAt: new Date(now - 30 * 60_000).toISOString(),
    }
  })
  await insertRows(env, status, (chunk) => db.insert(schema.visionlinkAssetStatus).values(chunk).onConflictDoNothing().returning({ id: schema.visionlinkAssetStatus.serialNumber }))
  if (!apply) return
  for (const row of status) {
    const { fetchedAt, hourMeter, hourMeterAt, locationAt, fuelLevelAt } = row
    await db.update(schema.visionlinkAssetStatus)
      .set({ fetchedAt, hourMeter, hourMeterAt, locationAt, fuelLevelAt })
      .where(and(eq(schema.visionlinkAssetStatus.serialNumber, row.serialNumber), ne(schema.visionlinkAssetStatus.fetchedAt, fetchedAt)))
  }
}

async function seedVisionLinkFaults(env: Env, machines: Vehicle[]) {
  const { db } = env.context
  const codes = [
    { severity: "High", type: "Event", cid: null, eid: 1045, fmi: null, text: "High Engine Coolant Temperature" },
    { severity: "Medium", type: "Diagnostic", cid: 164, eid: null, fmi: 11, text: "Injector Actuation Pressure : Other failure mode" },
    { severity: "Low", type: "Event", cid: null, eid: 265, fmi: null, text: "User Defined Shutdown" },
    { severity: "Medium", type: "Diagnostic", cid: 110, eid: null, fmi: 3, text: "Engine Coolant Temperature Sensor : Voltage above normal" },
  ]
  const faults: (typeof schema.visionlinkFaults.$inferInsert)[] = machines.flatMap((vehicle, index) =>
    [1, 2, 4, 11, 23, 41].map((ago, position) => {
      const code = codes[(index + (position < 3 ? 0 : position)) % codes.length]!
      const day = addDaysToPlainDate(env.today, -ago)
      return {
        id: `dev-flt-fault-${shortId(vehicle)}-${day}`, faultKey: `dev-flt-${shortId(vehicle)}-${day}`,
        serialNumber: vehicle.serialNumber!.trim().toUpperCase(), make: "CAT", equipmentName: vehicle.code ?? vehicle.plate, model: vehicle.model,
        occurredAt: at(day, 40_000 + position * 900), receivedAt: at(day, 40_600 + position * 900), severity: code.severity, faultType: code.type,
        description: code.text, mid: 36, cid: code.cid, eid: code.eid, fmi: code.fmi, occurrences: 1 + position % 3, hourMeter: meterAt(env, vehicle, day),
      }
    }),
  )
  await insertRows(env, faults, (chunk) => db.insert(schema.visionlinkFaults).values(chunk).onConflictDoNothing().returning({ id: schema.visionlinkFaults.id }))
}

async function seedShifts(env: Env, machines: Vehicle[]) {
  const { db, actors, base } = env.context
  const userId = actors.adminUserId
  const shifts: (typeof schema.fleetOperationShifts.$inferInsert)[] = []
  const marks: (typeof schema.fleetOperationDayMarks.$inferInsert)[] = []
  const hourly: (typeof schema.fuelTelemetryHourly.$inferInsert)[] = []
  const fetches: (typeof schema.fuelTelemetryFetches.$inferInsert)[] = []
  for (const vehicle of machines) {
    const crew = base.workers.filter((w) => w.worksiteId === vehicle.worksiteId).sort((a, b) => a.id.localeCompare(b.id)).slice(0, 3)
    if (crew.length === 0) continue
    for (const day of daysBack(env.today, 21, 1)) {
      const key = `${vehicle.id}${day}shift`
      fetches.push({ vehicleId: vehicle.id, day, segmentsFetchedAt: at(addDaysToPlainDate(day, 1), 21_600) })
      if (!isWorkday(day)) {
        marks.push({ id: `dev-flt-mark-${shortId(vehicle)}-${day}`, vehicleId: vehicle.id, day, reason: "sin_operacion_programada", notes: "Fin de semana", createdBy: userId })
        continue
      }
      const worker = crew[between(key, 0, crew.length - 1)]!
      shifts.push({
        id: `dev-flt-shift-${shortId(vehicle)}-${day}`, vehicleId: vehicle.id, shiftDate: day, startHour: 8, endHour: 18,
        operatorWorkerId: worker.id, operatorNameSnapshot: `${worker.firstName} ${worker.lastName}`,
        notes: unit(key + "n") < 0.2 ? "Espera de camiones en cancha" : "", createdBy: userId, updatedBy: userId,
      })
      for (let hour = 8; hour < 18; hour++) {
        const running = hour === 13 ? 900 : 2400 + between(key + hour, 0, 1200)
        const idle = Math.round(running * (0.12 + unit(key + "i" + hour) * 0.3))
        hourly.push({ vehicleId: vehicle.id, day, hour, source: "visionlink", runningSeconds: running, idleSeconds: idle, workingSeconds: running - idle })
      }
    }
  }
  await insertRows(env, shifts, (chunk) => db.insert(schema.fleetOperationShifts).values(chunk).onConflictDoNothing().returning({ id: schema.fleetOperationShifts.id }))
  await insertRows(env, marks, (chunk) => db.insert(schema.fleetOperationDayMarks).values(chunk).onConflictDoNothing().returning({ id: schema.fleetOperationDayMarks.id }))
  await insertRows(env, hourly, (chunk) => db.insert(schema.fuelTelemetryHourly).values(chunk).onConflictDoNothing().returning({ id: schema.fuelTelemetryHourly.vehicleId }))
  await insertRows(env, fetches, (chunk) => db.insert(schema.fuelTelemetryFetches).values(chunk).onConflictDoNothing().returning({ id: schema.fuelTelemetryFetches.vehicleId }))
}

/* ── Peajes ─────────────────────────────────────────────────────────────── */

const tollCategory = (type: string) =>
  type === "Tractocamión" ? "Camión más de 2 ejes" : type.startsWith("Camión") ? "Camión 2 ejes" : "Liviano"

type Profile = { vehicle: Vehicle; category: string; payment: string }
type Passage = { profile: Profile; gate: Gate; hit: ReturnType<typeof detect>[number]; samples: Sample[] }

async function currentTollCatalog(env: Env): Promise<{ id: string; catalog: Catalog }> {
  const [record] = await env.context.db.select().from(schema.tollCatalogs).orderBy(desc(schema.tollCatalogs.createdAt)).limit(1)
  return record ? { id: record.id, catalog: catalogSchema.parse(record.catalog) } : { id: "MOP-2026-12-21-v2", catalog: initialCatalog }
}

/** Dos posiciones a 600 m antes y después del pórtico, un minuto aparte: lo que el motor reconoce como cruce. */
function crossingSamples(env: Env, vehicle: Vehicle, gate: Gate, day: string, second: number, forward: boolean): Sample[] {
  const { provider, device } = deviceOf(env, vehicle)
  const rad = (gate.heading! * Math.PI) / 180
  const scale = 111320 * Math.cos((gate.lat! * Math.PI) / 180)
  return [-600, 600].map((meters, index) => {
    const signed = forward ? meters : -meters
    return {
      vehicleId: vehicle.id, provider, device, time: Date.parse(at(day, second + index * 60)),
      lat: gate.lat! + (signed * Math.cos(rad)) / 111320, lon: gate.lon! + (signed * Math.sin(rad)) / scale,
    }
  })
}

function tollPassagesPlan(env: Env, profiles: Profile[], catalog: Catalog, periods: Period[]): Passage[] {
  const gates = catalog.points.filter((p) => p.reviewed && p.direction === "*")
  if (gates.length === 0) return []
  const plan: Passage[] = []
  for (const [index, profile] of profiles.entries()) {
    const { vehicle } = profile
    const gate = gates[index % gates.length]!
    for (const day of daysBack(env.today, 120, 1)) {
      if (!isWorkday(day) || unit(vehicle.id + day + "toll") > 0.24) continue
      if (periods.some((p) => p.vehicle.id === vehicle.id && p.from <= day && day <= p.to)) continue
      const legs = [between(vehicle.id + day + "ida", 27_000, 36_000), between(vehicle.id + day + "vuelta", 57_000, 68_000)]
      for (const [leg, second] of legs.entries()) {
        const samples = crossingSamples(env, vehicle, gate, day, second, leg === 0)
        const hit = detect(samples, [gate])[0]
        if (hit) plan.push({ profile, gate, hit, samples })
      }
    }
  }
  return plan
}

async function seedTollGps(env: Env, plan: Passage[], catalogId: string) {
  const { db } = env.context
  // La sincronización reescribe las últimas horas con sus propios ids: se compara por el cruce, no por el id.
  const crossing = (vehicleId: string, instant: string, point: string) => `${vehicleId}|${Date.parse(instant)}|${point}`
  const stored = new Set((await db.select().from(schema.tollPassages)).map((p) => crossing(p.vehicleId, p.instant, p.point)))
  const missing = plan.filter((p) => !stored.has(crossing(p.hit.vehicleId, p.hit.instant, p.hit.point)))
  await insertRows(env, missing.map((p) => ({ ...p.hit, id: `dev-flt-pass-${shortId(p.profile.vehicle)}-${p.hit.instant}`, catalog: catalogId })),
    (chunk) => db.insert(schema.tollPassages).values(chunk).onConflictDoNothing().returning({ id: schema.tollPassages.id }))
  // El historial crudo se purga a los 30 días: sólo se siembran los puntos de ese tramo.
  const since = env.context.today.getTime() - 29 * DAY
  const history = plan.flatMap((p) => p.samples.filter((s) => s.time >= since).map((s) => ({
    id: `dev-flt-hist-${shortId(p.profile.vehicle)}-${s.time}`, provider: s.provider, externalDeviceId: s.device,
    externalPointKey: `dev-flt-${s.time}`, vehicleId: s.vehicleId, worksiteId: p.profile.vehicle.worksiteId,
    occurredAt: new Date(s.time).toISOString(), latitude: s.lat, longitude: s.lon, speedKph: 72,
    headingDegrees: p.gate.heading!, ignition: true,
  } satisfies typeof schema.fleetGpsPositionHistory.$inferInsert)))
  await insertRows(env, history, (chunk) => db.insert(schema.fleetGpsPositionHistory).values(chunk).onConflictDoNothing().returning({ id: schema.fleetGpsPositionHistory.id }))
}

type Charge = typeof schema.tollCharges.$inferInsert
type ChargeData = { account: string; plate: string; day: string; time: string; point: string; amount: number; direction: string | null; category: string }

function charge({ time, ...data }: ChargeData): Charge {
  return {
    ...data, revision: `dev-flt-lot-${data.day.slice(0, 7)}-${data.account}`,
    key: `${data.plate}|${data.day}T${time}|${data.point}`, local: `${data.day}T${time}`, timeKnown: true,
  }
}

/** La mayoría calza; algunas cobran otro valor, algunas no se cobran y hay cobros que el GPS no vio. */
function tollChargesFor(env: Env, plan: Passage[], catalog: Catalog): Charge[] {
  const charges: Charge[] = []
  for (const { profile, gate, hit } of plan) {
    const key = `${profile.vehicle.id}${hit.instant}charge`
    const luck = unit(key)
    if (luck < 0.06) continue
    const fallback = gate.rates.at(-1)!.amounts[profile.category === "Liviano" ? 1 : profile.category === "Camión 2 ejes" ? 4 : 6]
    const amount = Math.round(price(catalog, gate, hit, profile).amount ?? fallback ?? 3900) + (luck > 0.92 ? 650 : 0)
    const time = localTime(new Date(Date.parse(hit.instant) + between(key + "s", -40, 40) * 1000).toISOString())
    const common = { account: gate.account, plate: barePlate(profile.vehicle), day: hit.day, category: profile.category }
    charges.push(charge({ ...common, time, point: gate.name, amount, direction: hit.direction === "+" ? gate.forward : gate.reverse }))
    // Un paso por una plaza sin cobertura GPS: queda «Solo concesionaria».
    if (luck > 0.83 && luck < 0.88) charges.push(charge({ ...common, time: "12:41:10", point: "Plaza lateral Laja", amount: 1250, direction: null }))
  }
  for (const month of new Set(charges.map((c) => c.day.slice(0, 7)))) {
    const day = `${month}-03`
    if (day >= env.today) continue
    const common = { day, category: "Liviano" }
    charges.push(charge({ ...common, account: "valles_biobio_chome", plate: "ZZKL34", time: "09:18:22", point: "Huinanco", amount: 3900, direction: "Oriente" }))
    charges.push(charge({ ...common, account: "puente_industrial_chome", plate: barePlate(env.vehicles[0]!), time: "17:02:05", point: "Puente Industrial", amount: 772, direction: null }))
  }
  return charges
}

async function seedTollLots(env: Env, charges: Charge[]) {
  const { db, apply, actors } = env.context
  const current = env.today.slice(0, 7)
  const months = [...new Set(charges.map((c) => c.day.slice(0, 7)))].sort()
  const lots: (typeof schema.tollImports.$inferInsert)[] = months.flatMap((month) => Object.keys(operators).flatMap((account) => {
    const revision = `dev-flt-lot-${month}-${account}`
    const closed = month < current
    const received = charges.some((c) => c.revision === revision)
    if (!closed && !received) return []
    const coverage = !closed ? "incompleta" : received ? "completa" : "sin_movimientos_confirmado"
    return [{
      revision, digest: shortHash(revision), month, official: closed, author: actors.adminUserId, coverage: { [account]: coverage },
      createdAt: closed ? at(addDaysToPlainDate(`${month}-28`, 9), 25_200) : at(env.today, 21_600),
    }]
  }))
  await insertRows(env, lots, (chunk) => db.insert(schema.tollImports).values(chunk).onConflictDoNothing().returning({ id: schema.tollImports.revision }))
  await insertRows(env, charges, (chunk) => db.insert(schema.tollCharges).values(chunk).onConflictDoNothing().returning({ id: schema.tollCharges.key }))
  if (!apply) return
  // Un mes que se sembró abierto y ya terminó queda cerrado.
  for (const lot of lots.filter((l) => l.official)) {
    await db.update(schema.tollImports).set({ official: true, coverage: lot.coverage })
      .where(and(eq(schema.tollImports.revision, lot.revision), eq(schema.tollImports.official, false)))
  }
}

async function seedTollQueries(env: Env, charges: Charge[]) {
  const { db, actors } = env.context
  const months = [...new Set(charges.map((c) => c.day.slice(0, 7)))].filter((m) => m < env.today.slice(0, 7)).sort().slice(-3).reverse()
  if (months.length === 0) return
  const step = (start: number, texts: string[]) => texts.map((text, i) => ({ at: new Date(start + i * 25_000).toISOString(), text }))
  const run = (id: string, account: string, month: string | null, start: number, extra: Partial<typeof schema.tollQueries.$inferInsert>) => ({
    id, account, month, status: "done" as const, author: actors.adminUserId,
    createdAt: new Date(start - 40_000).toISOString(), startedAt: new Date(start).toISOString(),
    heartbeatAt: new Date(start + 150_000).toISOString(), finishedAt: new Date(start + 160_000).toISOString(), ...extra,
  })
  const rows: (typeof schema.tollQueries.$inferInsert)[] = months.flatMap((month) => Object.keys(operators).map((account, index) => {
    const own = charges.filter((c) => c.account === account && c.day.startsWith(month))
    const start = Date.parse(at(addDaysToPlainDate(`${month}-28`, 9), 25_200 + index * 240))
    const first = own[0]
    return run(`dev-flt-query-${month}-${account}`, account, month, start, {
      author: index % 4 === 0 ? actors.adminUserId : null,
      coverage: first ? "completa" : "sin_movimientos_confirmado", passes: own.length,
      steps: step(start, ["Ingresando al portal", "Sesión iniciada", "Descargando los movimientos del mes", first ? `${own.length} cobros leídos` : "El portal no registra movimientos"]),
      repeated: account === "valles_biobio_chome" && month === months[0] && first
        ? [{ plate: first.plate, at: first.local, point: first.point, amount: first.amount, invoice: "481207" }] : [],
    })
  }))
  const month = months[0]!
  const ago = (days: number) => Date.parse(at(addDaysToPlainDate(env.today, -days), 39_600))
  rows.push(
    run(`dev-flt-query-login-${month}`, "costa_arauco_chome", null, ago(4), { coverage: "solo_ingreso", steps: step(ago(4), ["Ingresando al portal", "Sesión iniciada"]) }),
    run(`dev-flt-query-fail-${month}`, "ruta_maipo_chome", month, ago(6), {
      status: "failed", coverage: "fallida", error: "El portal no respondió después de tres intentos.",
      steps: step(ago(6), ["Ingresando al portal", "El portal no respondió", "Se reintenta por la salida de respaldo"]),
    }),
    run(`dev-flt-query-cancel-${month}`, "vespucio_sur_chome", month, ago(7), { status: "cancelled" }),
  )
  await insertRows(env, rows, (chunk) => db.insert(schema.tollQueries).values(chunk).onConflictDoNothing().returning({ id: schema.tollQueries.id }))
}

async function seedTolls(env: Env, periods: Period[]) {
  const { db, actors } = env.context
  const types = new Map((await db.select().from(schema.fuelEquipmentTypes)).map((t) => [t.id, t.name]))
  const profiles: Profile[] = env.vehicles.filter(byKm).map((vehicle) => ({
    vehicle, payment: "TAG", category: tollCategory(types.get(vehicle.equipmentTypeId ?? "") ?? ""),
  }))
  if (profiles.length === 0) { env.tally.notes.push("Sin equipos con odómetro: no se sembraron peajes."); return }
  const since = addDaysToPlainDate(env.today.slice(0, 8) + "01", -200).slice(0, 8) + "01"
  // El último queda sin perfil a propósito, para que Perfiles tenga algo que proponer.
  const withProfile = profiles.length > 2 ? profiles.slice(0, -1) : profiles
  const existing = new Set((await db.select().from(schema.tollProfiles)).map((p) => p.vehicleId))
  await insertRows(env, withProfile.filter((p) => !existing.has(p.vehicle.id)).map((p) => ({
    id: `dev-flt-profile-${shortId(p.vehicle)}`, vehicleId: p.vehicle.id, since, category: p.category, payment: p.payment, author: actors.adminUserId,
  })), (chunk) => db.insert(schema.tollProfiles).values(chunk).onConflictDoNothing().returning({ id: schema.tollProfiles.id }))

  const { id, catalog } = await currentTollCatalog(env)
  const plan = tollPassagesPlan(env, withProfile, catalog, periods)
  await seedTollGps(env, plan, id)
  const charges = tollChargesFor(env, plan, catalog)
  await seedTollLots(env, charges)
  await seedTollQueries(env, charges)
}

/* ── Equipos de servicio ────────────────────────────────────────────────── */

/** Calibraciones pedidas y pagadas: el historial de cada instrumento. */
async function seedEquipmentHistory(env: Env) {
  const { db, actors, base } = env.context
  const equipment = await db.select().from(schema.serviceEquipment).orderBy(asc(schema.serviceEquipment.id)).limit(10)
  const supplier = [...base.suppliers].sort((a, b) => a.id.localeCompare(b.id))[0]
  if (equipment.length === 0 || !supplier) { env.tally.notes.push("Sin equipos de servicio o proveedores: sin intervenciones."); return }
  const requests: (typeof schema.purchaseRequests.$inferInsert)[] = []
  const items: (typeof schema.purchaseRequestItems.$inferInsert)[] = []
  const orders: (typeof schema.purchaseOrders.$inferInsert)[] = []
  const lines: (typeof schema.purchaseOrderItems.$inferInsert)[] = []
  for (const [index, asset] of equipment.entries()) {
    for (const round of index % 3 === 0 ? [1, 2] : [1]) {
      const n = `${String(index + 1).padStart(2, "0")}${round}`
      const day = addDaysToPlainDate(env.today.slice(0, 8) + "01", -(round === 1 ? 40 + index * 6 : 220 + index * 4))
      const created = at(day, 36_000)
      const closed = at(addDaysToPlainDate(day, 12), 50_000)
      const price = between(asset.id + round, 38, 96) * 1000
      const tax = Math.round(price * 0.19)
      const name = round === 1 ? "Calibración anual con certificado" : "Mantención preventiva y cambio de sensor"
      requests.push({
        id: `dev-flt-req-${n}`, code: `SOL-DEV-FLT-${n}`, worksiteId: asset.worksiteId, requesterId: actors.adminUserId,
        requestType: "servicios", status: "closed", submittedAt: created, closedAt: closed, createdAt: created,
      })
      items.push({ id: `dev-flt-reqi-${n}`, requestId: `dev-flt-req-${n}`, productNameFree: name, quantity: 1, status: "received", equipmentId: asset.id, createdAt: created })
      orders.push({
        id: `dev-flt-oc-${n}`, code: `OC-DEV-FLT-${n}`, worksiteId: asset.worksiteId, supplierId: supplier.id, createdBy: actors.adminUserId,
        status: "closed", issuedAt: at(addDaysToPlainDate(day, 2), 40_000), issuedBy: actors.adminUserId, closedAt: closed,
        netAmount: price, taxAmount: tax, totalAmount: price + tax, createdAt: created,
      })
      lines.push({
        id: `dev-flt-oci-${n}`, purchaseOrderId: `dev-flt-oc-${n}`, requestItemId: `dev-flt-reqi-${n}`, productNameFree: name, quantity: 1,
        unitPrice: price, subtotal: price, quantityReceived: 1, costRecordedAt: closed, costRecordedBy: actors.adminUserId,
      })
    }
  }
  await insertRows(env, requests, (chunk) => db.insert(schema.purchaseRequests).values(chunk).onConflictDoNothing().returning({ id: schema.purchaseRequests.id }))
  await insertRows(env, items, (chunk) => db.insert(schema.purchaseRequestItems).values(chunk).onConflictDoNothing().returning({ id: schema.purchaseRequestItems.id }))
  await insertRows(env, orders, (chunk) => db.insert(schema.purchaseOrders).values(chunk).onConflictDoNothing().returning({ id: schema.purchaseOrders.id }))
  await insertRows(env, lines, (chunk) => db.insert(schema.purchaseOrderItems).values(chunk).onConflictDoNothing().returning({ id: schema.purchaseOrderItems.id }))
}

export async function seedPantallasFlota(context: SeedContext): Promise<SeedResult> {
  const tally: Tally = { inserted: 0, skipped: 0, notes: [] }
  const vehicles = context.base.fuelVehicles
    .filter((v): v is Vehicle => Boolean(v.worksiteId) && v.isActive)
    .sort((a, b) => a.id.localeCompare(b.id))
  if (vehicles.length === 0) return { domain: "pantallas-flota", ...tally, notes: ["No hay equipos activos con faena."] }
  const env: Env = { context, tally, today: todayInChile(context.today), vehicles, anchors: await loadAnchors(context) }

  const periods = personalPeriods(env)
  await seedOwners(env)
  await seedDocuments(env)
  await seedPersonalUse(env, periods)
  await seedContracts(env)
  const machines = await seedSerials(env)
  await seedMeters(env, machines)
  await seedSyncRuns(env)
  await seedLatestPositions(env)
  await seedDeviceLinks(env)
  await seedTrips(env)
  await seedAlerts(env)
  await seedVisionLinkStatus(env, machines)
  await seedVisionLinkFaults(env, machines)
  await seedShifts(env, machines)
  await seedTolls(env, periods)
  await seedEquipmentHistory(env)
  return { domain: "pantallas-flota", ...tally }
}
