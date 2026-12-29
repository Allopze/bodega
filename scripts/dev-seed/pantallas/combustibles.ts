/**
 * Pantallas de Combustibles: meses de cargas con medidor coherente.
 *
 * Todo sale de UNA lista de eventos por equipo (una carga cada 7 días desde `EPOCH`), así la
 * planilla, el terreno, la tarjeta, las facturas y el proveedor cuentan la misma historia y el
 * medidor nunca retrocede salvo en los errores de digitación puestos a propósito. `EPOCH` es fija:
 * si se moviera con «hoy», las lecturas ya sembradas dejarían de calzar con las nuevas.
 */
import { and, asc, eq, inArray, like, lt, ne, or, sql } from "drizzle-orm"
import type { PgTable } from "drizzle-orm/pg-core"
import * as schema from "../../../db/schema"
import { projectOperationRecords, projectTaeSubmissions, recomputeVehicleSeries } from "../../../lib/combustibles/control/projection"
import { chileLocalDateTimeToUtc, todayInChile } from "../../../lib/utils"
import { addDays, dateOnly, insertInBatches, shortHash, type SeedContext, type SeedResult } from "../shared"

const EPOCH = "2026-07-01"
const MONTH_COUNT = 6
const STEP_DAYS = 7

const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

/** Rendimiento esperado (km/l o l/h) y litros por carga según el tipo de equipo. */
const PROFILES: Record<string, { rate: number; liters: number }> = {
  "Camioneta": { rate: 10, liters: 55 },
  "Station wagon": { rate: 11.5, liters: 40 },
  "Camión 3/4": { rate: 3.8, liters: 90 },
  "Camión": { rate: 3, liters: 180 },
  "Tractocamión": { rate: 2.4, liters: 280 },
  "Excavadora": { rate: 17, liters: 190 },
  "Retroexcavadora": { rate: 9, liters: 85 },
  "Bulldozer": { rate: 21, liters: 230 },
  "Cargador": { rate: 14, liters: 150 },
  "Minicargador": { rate: 7, liters: 60 },
  "Grúa": { rate: 12, liters: 110 },
}

type Vehicle = typeof schema.fuelVehicles.$inferSelect & { worksiteId: string }
type Medium = "tct" | "tae" | "cmpc"
const MEDIA: Record<Medium, { id: string; name: string }> = {
  tct: { id: "fsm-tct", name: "TCT" },
  tae: { id: "fsm-tae", name: "TAE" },
  cmpc: { id: "fsm-cmpc", name: "Surtidor CMPC" },
}

type Load = {
  key: string
  vehicle: Vehicle
  vehicleIndex: number
  date: string
  time: string
  at: string
  month: string
  liters: number
  /** Lectura tal como quedó anotada (puede traer un error de digitación). */
  reading: number
  hours: boolean
  channel: "planilla" | "terreno"
  medium: Medium
  sequence: number
}

type Planned = Omit<Load, "reading"> & { old?: "operation" | "tae"; rate: number; typo: boolean }

type Env = {
  context: SeedContext
  today: string
  yesterday: string
  months: string[]
  vehicles: Vehicle[]
  loads: Load[]
  /** Lecturas que les corresponden a las cargas que sembró el módulo antiguo. */
  oldReadings: Map<string, { reading: number; hours: boolean }>
  inserted: number
}

const unit = (key: string) => parseInt(shortHash(key).slice(0, 8), 16) / 0x1_0000_0000
const between = (key: string, min: number, max: number) => min + unit(key) * (max - min)
const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
const plus = (date: string, days: number) => dateOnly(addDays(new Date(`${date}T12:00:00Z`), days))
const at = (date: string, time = "12:00") => chileLocalDateTimeToUtc(`${date}T${time}`)
const monthName = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
const profileOf = (vehicle: Vehicle) => PROFILES[vehicle.type] ?? { rate: vehicle.performanceUnit === "liters_per_hour" ? 14 : 8, liters: 80 }
const isHours = (vehicle: Vehicle) => vehicle.meterType === "hour_meter"
/** Precio neto del litro, estable por mes. */
const priceOf = (month: string) => Math.round(between(`precio-${month}`, 980, 1_090))

function lastMonths(today: string): string[] {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  return Array.from({ length: MONTH_COUNT }, (_, index) =>
    dateOnly(new Date(Date.UTC(year, month - MONTH_COUNT + index, 1))).slice(0, 7))
}

function personName(workers: SeedContext["base"]["workers"], index: number): string {
  const worker = workers[index % Math.max(1, workers.length)]
  return worker ? `${worker.firstName} ${worker.lastName}` : "Juan Sepúlveda"
}

async function insertNew<T extends PgTable>(env: Env, table: T, rows: T["$inferInsert"][]): Promise<void> {
  if (!env.context.apply || rows.length === 0) return
  env.inserted += await insertInBatches(rows, async (chunk) =>
    (await env.context.db.insert(table as PgTable).values(chunk as never).onConflictDoNothing().returning()).length)
}

/* ── La serie: medidor de cada equipo ─────────────────────────────────────── */

function plannedLoads(vehicle: Vehicle, vehicleIndex: number, yesterday: string): Planned[] {
  const profile = profileOf(vehicle)
  const out: Planned[] = []
  for (let k = 0; ; k++) {
    const date = plus(EPOCH, (vehicleIndex % STEP_DAYS) + k * STEP_DAYS)
    if (date > yesterday) return out
    const key = `${vehicle.id}-${date}`
    const day = Number(date.slice(8, 10))
    const time = `${String(7 + ((vehicleIndex + k) % 10)).padStart(2, "0")}:${String((vehicleIndex * 7 + k * 11) % 60).padStart(2, "0")}`
    let rate = profile.rate * between(`rate-${key}`, 0.95, 1.05)
    // Un equipo gasta de más en la tercera semana de cada mes: sale como atípico.
    if (day >= 15 && day <= 21 && (vehicleIndex === 3 || vehicleIndex === 10)) rate *= isHours(vehicle) ? 1.45 : 0.62
    // Mes por medio hay equipos que rinden peor. La regla depende sólo de la fecha: si dependiera
    // de «hoy», las lecturas nuevas dejarían de calzar con las ya sembradas.
    if (Number(date.slice(5, 7)) % 2 === 0 && (vehicleIndex === 2 || vehicleIndex === 7)) rate *= isHours(vehicle) ? 1.25 : 0.72
    out.push({
      key, vehicle, vehicleIndex, date, time, at: at(date, time), month: date.slice(0, 7),
      liters: round(profile.liters * between(`liters-${key}`, 0.82, 1.18)),
      hours: isHours(vehicle), channel: (vehicleIndex + k) % 4 === 0 ? "terreno" : "planilla",
      medium: !isHours(vehicle) ? "tct" : vehicleIndex % 2 === 0 ? "cmpc" : "tae", sequence: k,
      rate, typo: day >= 8 && day <= 14 && (vehicleIndex === 4 || vehicleIndex === 11),
    })
  }
}

/** Las cargas antiguas (fechas al azar) entran a la misma serie para que no la partan. */
async function oldLoads(context: SeedContext, vehicles: Vehicle[]): Promise<Planned[]> {
  const byId = new Map(vehicles.map((vehicle, index) => [vehicle.id, { vehicle, index }]))
  const [operations, field] = await Promise.all([
    context.db.select().from(schema.fuelOperationRecords).where(like(schema.fuelOperationRecords.id, "dev-fuel-op-record-%")),
    context.db.select().from(schema.fuelTaeSubmissions).where(like(schema.fuelTaeSubmissions.id, "dev-fuel-tae-0%")),
  ])
  const rows = [
    ...operations.map((row) => ({ old: "operation" as const, id: row.id, vehicleId: row.vehicleId, at: at(row.fecha, row.horaCarga ?? "00:00"), liters: Number(row.liters) })),
    ...field.map((row) => ({ old: "tae" as const, id: row.id, vehicleId: row.vehicleId, at: new Date(row.loadedAt).toISOString(), liters: Number(row.liters) })),
  ]
  return rows.flatMap((row) => {
    const match = row.vehicleId ? byId.get(row.vehicleId) : undefined
    if (!match) return []
    const date = todayInChile(row.at)
    return [{
      key: row.id, old: row.old, vehicle: match.vehicle, vehicleIndex: match.index, date, time: "12:00", at: row.at, month: date.slice(0, 7),
      liters: row.liters, hours: isHours(match.vehicle), channel: "planilla" as const, medium: "tct" as const, sequence: 0,
      rate: profileOf(match.vehicle).rate, typo: false,
    }]
  })
}

async function buildSeries(context: SeedContext, vehicles: Vehicle[], yesterday: string) {
  const old = await oldLoads(context, vehicles)
  const loads: Load[] = []
  const oldReadings: Env["oldReadings"] = new Map()
  vehicles.forEach((vehicle, index) => {
    const series = [...plannedLoads(vehicle, index, yesterday), ...old.filter((load) => load.vehicle.id === vehicle.id)]
      .sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key))
    let meter = isHours(vehicle) ? 2_600 + index * 430 : 38_000 + index * 3_150
    for (const load of series) {
      meter += load.hours ? load.liters / load.rate : load.liters * load.rate
      const reading = round(load.typo ? meter - (load.hours ? 600 : 5_000) : meter)
      if (load.old) oldReadings.set(load.key, { reading, hours: load.hours })
      else loads.push({ ...load, reading })
    }
  })
  return { loads, oldReadings }
}

/* ── Planilla de cargas, registros en terreno y su proyección ─────────────── */

const operationId = (load: Load) => `dev-fpl-${load.key}`
/** Cargas de terreno que además alguien anotó en la planilla: salen como duplicadas. */
const repeatedLoads = (env: Env) => env.loads.filter((load) => load.channel === "terreno" && load.vehicleIndex % 8 === 1 && load.sequence % 8 === 3 &&
  env.loads.some((other) => other.channel === "planilla" && other.month === load.month))
const fieldId = (load: Load) => `dev-ftr-${load.key}`

async function seedOperations(env: Env): Promise<void> {
  const { context, today } = env
  const { db, base, actor } = context
  const rows = env.loads.filter((load) => load.channel === "planilla")
  const batchId = (month: string) => `dev-fuel-pl-batch-${month}`
  await insertNew(env, schema.fuelOperationBatches, [...new Set(rows.map((row) => row.month))].map((month) => {
    const hasta = today.startsWith(month) ? env.yesterday : `${month}-28`
    return {
      id: batchId(month), archivoNombre: `Consolidado combustibles ${monthName(month)}.xlsx`, archivoPath: `dev/combustibles/consolidado-${month}.xlsx`,
      hashArchivo: shortHash(batchId(month)), periodoDesde: `${month}-01`, periodoHasta: hasta,
      importadoPor: actor("dev-jt"), notas: "Planilla mensual de cargas en faena.", createdAt: at(hasta, "18:00"),
    }
  }))
  const worksiteName = new Map(base.worksites.map((worksite) => [worksite.id, worksite.name]))
  await insertNew(env, schema.fuelOperationRecords, [...rows, ...repeatedLoads(env)].map((load) => ({
    id: operationId(load), batchId: batchId(load.month), worksiteId: load.vehicle.worksiteId, vehicleId: load.vehicle.id,
    plate: load.vehicle.plate, code: load.vehicle.code, faenaNombre: worksiteName.get(load.vehicle.worksiteId) ?? null,
    tipo: load.vehicle.type, marca: load.vehicle.brand, modelo: load.vehicle.model, anio: load.vehicle.year,
    fecha: load.date, horaCarga: load.time, horometro: load.reading, medidoPor: load.hours ? "hora" : "km", liters: load.liters,
    operador: personName(base.workers, load.vehicleIndex), supervisor: personName(base.workers, load.vehicleIndex + 23),
    proveedorNombre: MEDIA[load.medium].name, precioLitro: priceOf(load.month), monto: Math.round(load.liters * priceOf(load.month)),
    tipoRendimiento: load.hours ? "lt_hr" : "km_lt", createdAt: load.at,
  })))
  const previous = env.months.at(-2)!
  await insertNew(env, schema.fuelControlImportRejections, [1, 2].map((row) => ({
    id: `dev-fuel-pl-rej-${previous}-${row}`, batchKind: "operations", batchId: batchId(previous), rowIndex: 14 * row,
    field: row === 1 ? "litros" : "patente", message: row === 1 ? "La fila no trae litros." : "La patente no está en la flota.",
    rawRow: row === 1 ? { FECHA: `${previous}-09`, PATENTE: env.vehicles[0]!.plate } : { FECHA: `${previous}-16`, PATENTE: "KLPW-31" },
    createdAt: at(`${previous}-28`),
  })))
  if (!context.apply) return
  await db.execute(sql`
    update fuel_operation_batches b set total_filas = t.n + b.filas_invalidas, filas_validas = t.n, total_equipos = t.equipos,
      total_litros = t.litros, total_monto = t.monto, periodo_hasta = greatest(b.periodo_desde, t.hasta)
    from (select batch_id, count(*)::int n, count(distinct vehicle_id)::int equipos, sum(liters) litros, coalesce(sum(monto), 0) monto, max(fecha) hasta
          from fuel_operation_records group by batch_id) t
    where t.batch_id = b.id and b.id like 'dev-fuel-pl-batch-%' and (b.filas_validas, b.total_litros) is distinct from (t.n, t.litros)`)
  await db.execute(sql`
    update fuel_operation_batches set filas_invalidas = 2, total_filas = filas_validas + 2
    where id = ${batchId(previous)} and filas_invalidas <> 2`)
}

async function seedFieldLoads(env: Env): Promise<void> {
  const { context, today } = env
  const { db, base, actor } = context
  const points = await db.select().from(schema.fuelTaeLoadingPoints)
  const previousSeal = new Map<string, string>()
  const submissions: (typeof schema.fuelTaeSubmissions.$inferInsert)[] = []
  const evidence: (typeof schema.fuelTaeEvidence.$inferInsert)[] = []
  const seals: (typeof schema.fuelSealMovements.$inferInsert)[] = []
  for (const load of env.loads.filter((row) => row.channel === "terreno")) {
    const id = fieldId(load)
    const installed = String(300_000 + load.vehicleIndex * 1_000 + load.sequence)
    const removed = previousSeal.get(load.vehicle.id) ?? null
    previousSeal.set(load.vehicle.id, installed)
    const pending = load.date > plus(today, -5)
    const observed = !pending && load.month === env.months.at(-1) && load.vehicleIndex % 9 === 5
    const driver = base.workers[load.vehicleIndex % Math.max(1, base.workers.length)]
    const supervisor = base.workers[(load.vehicleIndex + 23) % Math.max(1, base.workers.length)]
    submissions.push({
      id, clientSubmissionId: `${id}-c`, source: load.sequence % 3 === 0 ? "public_pwa" : "internal_app", publicResultToken: shortHash(`result-${id}`).slice(0, 32),
      worksiteId: load.vehicle.worksiteId, loadingPointId: points.find((point) => point.worksiteId === load.vehicle.worksiteId)?.id ?? null,
      vehicleId: load.vehicle.id, productId: "fuel-diesel", equipmentCodeSnapshot: load.vehicle.code ?? load.vehicle.plate, plateSnapshot: load.vehicle.plate,
      loadedAt: load.at, submittedAt: load.at, driverWorkerId: driver?.id ?? null, driverNameSnapshot: personName(base.workers, load.vehicleIndex),
      supervisorWorkerId: supervisor?.id ?? null, supervisorNameSnapshot: personName(base.workers, load.vehicleIndex + 23),
      meterType: load.hours ? "hour_meter" : "odometer", meterReading: load.reading, meterReadingSource: "manual", liters: load.liters,
      removedSealNumber: removed, installedSealNumber: installed,
      status: observed ? "observed" : pending ? "submitted" : "validated",
      reviewNote: observed ? "La foto del sello instalado no se lee; pedir otra." : null,
      reviewedBy: pending ? null : actor("dev-admin-contrato"), reviewedAt: pending ? null : at(plus(load.date, 1)),
      supplyMediumId: MEDIA[load.medium].id, registeredBy: actor("dev-sup-terreno"), sealChainStatus: removed ? "ok" : "no_previous",
      createdAt: load.at, updatedAt: load.at,
    })
    for (const kind of ["odometer", "liter_meter", "removed_seal", "installed_seal"] as const) {
      evidence.push({ id: `${id}-${kind}`, submissionId: id, kind, fileName: `${kind}-${load.date}.jpg`, filePath: `dev/combustibles/${load.vehicle.plate}-${load.date}-${kind}.jpg`, fileSize: 48_000, mimeType: "image/jpeg", sha256: shortHash(`${id}-${kind}`), capturedAt: load.at, createdAt: load.at })
    }
    if (removed) seals.push({ id: `${id}-out`, submissionId: id, sealNumber: removed, movementType: "removed", changedBy: actor("dev-sup-terreno"), justification: "Retiro para cargar.", createdAt: load.at })
    seals.push({ id: `${id}-in`, submissionId: id, sealNumber: installed, movementType: "installed", changedBy: actor("dev-sup-terreno"), justification: "Instalado al terminar la carga.", createdAt: load.at })
  }
  await insertNew(env, schema.fuelTaeSubmissions, submissions)
  await insertNew(env, schema.fuelTaeEvidence, evidence)
  await insertNew(env, schema.fuelSealMovements, seals)
}

/** Ajusta las lecturas al azar del módulo antiguo y proyecta todo a la serie canónica (el mismo servicio que la app). */
async function projectSeries(env: Env): Promise<void> {
  const { context } = env
  if (!context.apply) return
  await context.db.transaction(async (tx) => {
    const operationIds = [...env.loads.filter((load) => load.channel === "planilla"), ...repeatedLoads(env)].map(operationId)
    const fieldIds = env.loads.filter((load) => load.channel === "terreno").map(fieldId)
    for (const [id, { reading, hours }] of env.oldReadings) {
      if (id.startsWith("dev-fuel-op-record-")) {
        const t = schema.fuelOperationRecords
        await tx.update(t).set({ horometro: reading, medidoPor: hours ? "hora" : "km" })
          .where(and(eq(t.id, id), sql`${t.horometro} is distinct from ${reading}::numeric`))
        operationIds.push(id)
      } else {
        const t = schema.fuelTaeSubmissions
        await tx.update(t).set({ meterReading: reading, meterType: hours ? "hour_meter" : "odometer" })
          .where(and(eq(t.id, id), sql`${t.meterReading} is distinct from ${reading}::numeric`))
        fieldIds.push(id)
      }
    }
    await projectOperationRecords(tx, operationIds)
    await projectTaeSubmissions(tx, fieldIds)
  })
}

/* ── Decisiones de «Por revisar» ──────────────────────────────────────────── */

async function seedDecisions(env: Env): Promise<void> {
  const { context, today } = env
  if (!context.apply) return
  const { db, actor } = context
  const t = schema.fuelEquipmentLoads
  await db.transaction(async (tx) => {
    // Lo de los últimos 12 días queda por decidir, y las lecturas que retroceden siempre: aceptarlas
    // o rechazarlas partiría la serie (lo que corresponde es corregir la lectura).
    const flagged = await tx.select({ id: t.id, vehicleId: t.vehicleId, occurredAt: t.occurredAt, flags: t.flagReasons }).from(t)
      .where(and(eq(t.reviewStatus, "flagged"), lt(t.occurredAt, at(plus(today, -12))), sql`not (${t.flagReasons} ? 'meter_regression')`,
        or(like(t.operationRecordId, "dev-%"), like(t.taeSubmissionId, "dev-%"))))
      .orderBy(asc(t.occurredAt), asc(t.id))
    for (const [index, load] of flagged.entries()) {
      const duplicated = load.flags.includes("duplicate")
      const reviewed = plus(todayInChile(load.occurredAt), 3)
      await tx.update(t).set({
        reviewStatus: duplicated ? "rejected" : "approved",
        reviewedBy: actor(index % 2 === 0 ? "dev-admin-contrato" : "dev-subgerente-ops"),
        reviewedAt: at(reviewed < env.yesterday ? reviewed : env.yesterday, "17:00"),
        reviewNote: duplicated ? "La misma carga quedó anotada en terreno y en la planilla." : "Confirmado con el operador y la guía de despacho.",
      }).where(eq(t.id, load.id))
    }
    for (const vehicleId of new Set(flagged.flatMap((load) => load.vehicleId ? [load.vehicleId] : []))) {
      await recomputeVehicleSeries(tx, vehicleId)
    }
  })
  // Casos abiertos por las lecturas al azar antiguas, que ya quedaron corregidas.
  const cases = schema.fuelAnomalyCases
  await db.update(cases).set({
    status: "resolved", resolution: "Lectura corregida en la planilla de la faena.", resolutionKind: "lectura_corregida",
    resolvedById: actor("dev-admin-contrato"), resolvedAt: at(env.yesterday, "10:30"), updatedAt: at(env.yesterday, "10:30"),
  }).where(and(eq(cases.status, "open"), inArray(cases.ruleCode, ["kilometraje_regresivo", "horometro_regresivo"]),
    or(like(cases.referenceEntityId, "dev-fuel-op-record-%"), like(cases.referenceEntityId, "dev-fuel-tae-0%"))))
}

async function seedReviewMarks(env: Env): Promise<void> {
  const { actor } = env.context
  const planilla = env.loads.filter((load) => load.channel === "planilla").sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key))
  const marks = [
    { load: planilla[3], status: "resolved", notes: "Los litros parecen altos para un turno.", answer: "Se cargó doble turno; la guía coincide." },
    { load: planilla[11], status: "resolved", notes: "El horario no calza con la faena.", answer: "La planilla traía la hora de digitación. Queda como está." },
    { load: planilla[40], status: "resolved", notes: "Revisar el proveedor anotado.", answer: "Corresponde al surtidor CMPC, confirmado." },
    { load: planilla[1], status: "open", notes: "Falta la guía de despacho firmada.", answer: null },
    { load: planilla[8], status: "open", notes: "El operador dice que cargó menos.", answer: null },
  ]
  await insertNew(env, schema.fuelReviewMarks, marks.flatMap(({ load, status, notes, answer }, index) => load ? [{
    id: `dev-fuel-mark-${env.months.at(-1)}-${index + 1}`, entityType: "fuel_operation_record", entityId: operationId(load),
    worksiteId: load.vehicle.worksiteId, markedBy: actor("dev-sup-terreno"), notes, status,
    resolvedBy: status === "resolved" ? actor("dev-admin-contrato") : null,
    resolvedAt: status === "resolved" ? at(env.yesterday, `${11 + index}:15`) : null,
    resolutionNote: answer, createdAt: load.at,
  }] : []))
}

/* ── Facturas, estados de cuenta y pagos ──────────────────────────────────── */

async function seedInvoices(env: Env): Promise<void> {
  const { context } = env
  const { db, base, actor } = context
  if (base.fuelSuppliers.length === 0) return
  const current = env.months.at(-1)!
  const previous = env.months.at(-2)!
  const statements = schema.fuelMonthlyStatements
  const existing = await db.select().from(statements).where(inArray(statements.month, env.months)).orderBy(asc(statements.id))
  const byMonth = new Map<string, { id: string; supplierId: string }>()
  for (const row of existing) if (!byMonth.has(row.month) && row.id.startsWith("dev-")) byMonth.set(row.month, { id: row.id, supplierId: row.fuelSupplierId })
  const missing: (typeof statements.$inferInsert)[] = []
  env.months.forEach((month, index) => {
    if (byMonth.has(month)) return
    const supplierId = base.fuelSuppliers[index % base.fuelSuppliers.length]!.id
    const id = `dev-fuel-stmt-${month}`
    byMonth.set(month, { id, supplierId })
    missing.push({ id, month, fuelSupplierId: supplierId, dueDate: `${plus(`${month}-28`, 7).slice(0, 7)}-15`, status: "open", createdBy: actor("dev-jt"), createdAt: at(`${month}-01`) })
  })
  await insertNew(env, statements, missing)

  const invoiced = env.loads.filter((load) => (load.vehicleIndex + load.sequence) % 2 === 0 && byMonth.has(load.month))
  await insertNew(env, schema.fuelLoads, invoiced.map((load) => {
    const baseAmount = Math.round(load.liters * priceOf(load.month))
    const iecFixed = Math.round(load.liters * 104.67)
    const iecVariable = Math.round(load.liters * 82.07)
    const ivaAmount = Math.round((baseAmount + iecFixed + iecVariable) * 0.19)
    const statement = byMonth.get(load.month)!
    return {
      id: `dev-finv-${load.key}`, statementId: statement.id, loadDate: load.date, month: load.month,
      serviceType: load.medium === "tct" ? "TCT" : "TAE", vehicleId: load.vehicle.id, fuelSupplierId: statement.supplierId,
      worksiteId: load.vehicle.worksiteId, product: "PETROLEO DIESEL", productId: "fuel-diesel",
      receiptNumber: String(480_000 + load.vehicleIndex * 500 + load.sequence),
      odometerReading: load.hours ? null : load.reading, hourMeterReading: load.hours ? load.reading : null,
      liters: load.liters, iecFixed, iecVariable, baseAmount, iecTotal: iecFixed + iecVariable, ivaAmount,
      totalAmount: baseAmount + iecFixed + iecVariable + ivaAmount,
      status: load.month < previous && load.vehicleIndex % 2 === 0 ? "reconciled" : "registered", createdBy: actor("dev-jt"), createdAt: load.at, updatedAt: load.at,
    }
  }))
  if (!context.apply) return
  const loads = schema.fuelLoads
  for (const month of env.months) {
    const statement = byMonth.get(month)!
    await db.execute(sql`update fuel_loads set statement_id = ${statement.id}
      where statement_id is null and month = ${month} and fuel_supplier_id = ${statement.supplierId} and status <> 'cancelled'`)
    const [sum] = await db.select({
      liters: sql<number>`coalesce(sum(${loads.liters}), 0)::float8`,
      base: sql<number>`coalesce(sum(${loads.baseAmount}), 0)::float8`,
      iec: sql<number>`coalesce(sum(${loads.iecTotal}), 0)::float8`,
      iva: sql<number>`coalesce(sum(${loads.ivaAmount}), 0)::float8`,
      total: sql<number>`coalesce(sum(${loads.totalAmount}), 0)::float8`,
    }).from(loads).where(and(eq(loads.statementId, statement.id), ne(loads.status, "cancelled")))
    if (!sum || sum.total <= 0) continue
    const share = month === current ? 0.3 : month === previous ? 0.6 : 1
    const paid = Math.round(sum.total * share)
    const status = share === 1 ? "paid" : "partial"
    await db.update(statements).set({
      totalLiters: sum.liters, totalBaseAmount: sum.base, totalIec: sum.iec, totalIva: sum.iva, totalAmount: sum.total,
      paidAmount: paid, status, notes: "Cargas del mes según las facturas del proveedor.",
    }).where(and(eq(statements.id, statement.id), sql`(${statements.totalAmount}, ${statements.paidAmount}, ${statements.status}) is distinct from (${sum.total}::numeric, ${paid}::numeric, ${status}::text)`))
    await syncPayment(env, statement.id, month, paid)
  }
}

/** Un solo pago de siembra por estado de cuenta, con el monto que el estado dice pagado. */
async function syncPayment(env: Env, statementId: string, month: string, amount: number): Promise<void> {
  const payments = schema.fuelPayments
  const [own] = await env.context.db.select({ id: payments.id }).from(payments)
    .where(and(eq(payments.statementId, statementId), like(payments.id, "dev-%"))).limit(1)
  const followUp = plus(`${month}-28`, 12)
  const paymentDate = followUp < env.yesterday ? followUp : env.yesterday
  const reference = `TRF-${month.replace("-", "")}`
  const notes = "Transferencia según factura del mes."
  if (own) {
    await env.context.db.update(payments).set({ amount, paymentDate, notes, reference })
      .where(and(eq(payments.id, own.id), sql`${payments.amount} is distinct from ${amount}::numeric`))
    return
  }
  await insertNew(env, payments, [{ id: `dev-fuel-pay-${month}`, statementId, paymentDate, amount, paymentMethod: "transferencia", reference, notes, createdBy: env.context.actor("dev-jt"), createdAt: at(paymentDate) }])
}

/* ── Tarjeta Copec: reportes y lecturas ───────────────────────────────────── */

const UNLINKED_PLATES = ["KLPW-31", "RTSB-58"]

async function seedCards(env: Env): Promise<void> {
  const { actor } = env.context
  const card = env.loads.filter((load) => !load.hours && env.months.includes(load.month))
  const batches: (typeof schema.fuelImportBatches.$inferInsert)[] = []
  const records: (typeof schema.fuelConsumptionRecords.$inferInsert)[] = []
  const rejections: (typeof schema.fuelConsumptionImportRejections.$inferInsert)[] = []
  for (const month of env.months) {
    const ofMonth = card.filter((load) => load.month === month)
    const hasta = env.today.startsWith(month) ? env.yesterday : `${month}-28`
    for (const [position, worksiteId] of [...new Set(ofMonth.map((load) => load.vehicle.worksiteId))].sort().entries()) {
      const batchId = `dev-fuel-card-${month}-${worksiteId}`
      const loads = ofMonth.filter((load) => load.vehicle.worksiteId === worksiteId)
      const price = Math.round(priceOf(month) * 1.19)
      const base = { batchId, worksiteId, numeroTarjetas: 1, precioPromedioUnidad: price, periodoDesde: `${month}-01`, periodoHasta: hasta, fuente: "Copec TCT Diesel", createdAt: at(hasta, "08:00") }
      const rows = [...new Set(loads.map((load) => load.vehicle))].map((vehicle) => {
        const own = loads.filter((load) => load.vehicle.id === vehicle.id)
        const liters = round(own.reduce((total, load) => total + load.liters, 0), 2)
        return {
          ...base, id: `${batchId}-${vehicle.id}`, vehicleId: vehicle.id as string | null, patente: vehicle.plate,
          numeroTransacciones: own.length, cantidadUnidad: liters, monto: Math.round(liters * price),
          rendimientoPromedio: round(profileOf(vehicle).rate * between(`card-${batchId}-${vehicle.id}`, 0.94, 1.05), 2),
        }
      })
      // Una patente que la tarjeta trae y la flota no tiene: queda «por vincular» en el mes en curso.
      const patente = env.today.startsWith(month) ? UNLINKED_PLATES[position] : undefined
      if (patente) rows.push({ ...base, id: `${batchId}-${patente}`, vehicleId: null, patente, numeroTransacciones: 3, cantidadUnidad: 164.5, monto: Math.round(164.5 * price), rendimientoPromedio: 0 })
      const hash = shortHash(batchId)
      batches.push({
        id: batchId, worksiteId, fuente: "Copec TCT Diesel", periodoDesde: `${month}-01`, periodoHasta: hasta,
        archivoNombre: `Copec TCT ${monthName(month)}.xlsx`, hashArchivo: hash,
        totalFilas: rows.length + 1, filasValidas: rows.length, filasInvalidas: 1, totalPatentes: rows.length, totalTarjetas: rows.length,
        totalTransacciones: rows.reduce((total, row) => total + row.numeroTransacciones, 0),
        totalCantidad: round(rows.reduce((total, row) => total + row.cantidadUnidad, 0), 2),
        totalMonto: rows.reduce((total, row) => total + row.monto, 0), importadoPor: actor("dev-jt"), createdAt: at(hasta, "08:00"),
      })
      records.push(...rows)
      rejections.push({ id: `${batchId}-rej`, hashArchivo: hash, batchId, rowIndex: rows.length + 2, patente: "SIN PATENTE", field: "patente", message: "La fila no trae patente: es el cobro de administración de la tarjeta.", createdAt: at(hasta, "08:00") })
    }
  }
  await insertNew(env, schema.fuelImportBatches, batches)
  await insertNew(env, schema.fuelConsumptionRecords, records)
  await insertNew(env, schema.fuelConsumptionImportRejections, rejections)
  await insertNew(env, schema.fuelMeterReadings, card.map((load) => ({
    id: `dev-fmr-${load.key}`, vehicleId: load.vehicle.id, plate: load.vehicle.plate.replace(/[^A-Z0-9]/g, ""), source: "copec_tct",
    sourceRef: `66${1_000_000 + load.vehicleIndex * 1_000 + load.sequence}`, occurredAt: load.at, meterType: "odometer", value: load.reading,
    liters: load.liters, stationName: "Copec Ruta 160", cardNumber: `7055-${2_000 + load.vehicleIndex}`,
    providerPerformance: round(profileOf(load.vehicle).rate * between(`prov-${load.key}`, 0.9, 1.1), 2), createdAt: load.at,
  })))
}

/* ── Proveedor: corridas terminadas, cobertura y transacciones ────────────── */

async function seedProvider(env: Env): Promise<void> {
  const { context, today } = env
  const { actor, base } = context
  const current = env.months.at(-1)!
  const supplierId = base.fuelSuppliers[0]?.id ?? null
  const field = env.loads.filter((load) => load.channel === "terreno" && env.months.includes(load.month) && load.medium !== "cmpc")
  const monthRun = (month: string) => `dev-fuel-sync-run-${month}`
  const run = (id: string, from: string, to: string, finished: string, rows: number, rejected = 0): typeof schema.fuelProviderSyncRuns.$inferInsert => ({
    id, provider: "copec", trigger: "cron", requestedFrom: from, requestedTo: to, receivedFrom: from, receivedTo: to, status: "success",
    correlationId: id, pages: 2, files: 2, rowsReceived: rows + rejected, rowsAccepted: rows, rowsRejected: rejected,
    startedAt: at(finished, "06:10"), finishedAt: at(finished, "06:14"),
  })
  await insertNew(env, schema.fuelProviderSyncRuns, [
    ...env.months.map((month) => run(monthRun(month), `${month}-01`, month === current ? env.yesterday : `${month}-28`, month === current ? env.yesterday : plus(`${month}-28`, 5), field.filter((load) => load.month === month).length, 1)),
    ...Array.from({ length: 14 }, (_, offset) => plus(today, -offset)).map((day) => run(`dev-fuel-sync-${day}`, plus(day, -1), plus(day, -1), day, 6)),
  ])
  await insertNew(env, schema.fuelProviderTransactions, field.map((load) => {
    const id = `dev-fptx-${load.key}`
    const quantity = round(load.liters * between(`tx-${load.key}`, 0.995, 1.025), 2)
    return {
      id, syncRunId: monthRun(load.month), provider: "copec", sourceAccount: `${load.medium}:diesel`, supplierId, identityKey: id, externalId: id,
      documentNumber: `GD-${load.vehicleIndex}${String(load.sequence).padStart(3, "0")}`, fingerprint: shortHash(id), sourceRowKey: id,
      worksiteId: load.vehicle.worksiteId, vehicleId: load.vehicle.id, productId: "fuel-diesel", sourceProduct: "DIESEL", sourcePlate: load.vehicle.plate,
      occurredAt: load.at, quantity, unitPrice: priceOf(load.month), amount: Math.round(quantity * priceOf(load.month)), status: "accepted",
      payloadHash: shortHash(`payload-${id}`), createdAt: load.at, updatedAt: load.at,
    }
  }))
  await insertNew(env, schema.fuelProviderRejections, env.months.slice(-2).map((month, index) => ({
    id: `dev-fprej-${month}`, syncRunId: monthRun(month), provider: "copec", sourceAccount: "tct:diesel", sourceRowKey: `dev-fprej-${month}`,
    code: "unknown_plate", message: "La patente no está en la flota.", sourceProduct: "DIESEL", sourcePlate: UNLINKED_PLATES[index]!,
    occurredAt: at(`${month}-03`), quantity: 58.4, amount: Math.round(58.4 * priceOf(month)), status: index === 0 ? "resolved" : "open",
    resolvedBy: index === 0 ? actor("dev-jt") : null, resolvedAt: index === 0 ? at(env.yesterday, "09:40") : null, createdAt: at(`${month}-04`),
  })))
  await insertNew(env, schema.fuelProviderPeriodCoverage, env.months.flatMap((month) => (["TCT", "TAE"] as const).map((channel) => {
    const rows = field.filter((load) => load.month === month && load.medium === channel.toLowerCase()).length
    return {
      id: `dev-fpcov-${channel}-${month}`, provider: "copec", sourceAccount: `${channel.toLowerCase()}:diesel`, channel, product: "diesel",
      periodMonth: `${month}-01`, status: "complete", sourceAvailability: "available", syncRunId: monthRun(month), rowsReceived: rows, rowsAccepted: rows,
    }
  })))
  // Vínculos de patente ya decididos este mes: la tarjeta traía una letra O en vez de un cero.
  await insertNew(env, schema.fuelProviderMappings, env.vehicles.slice(0, 2).map((vehicle, index) => {
    const typed = vehicle.plate.replace("0", "O")
    return {
      id: `dev-fpmap-${current}-${index + 1}`, provider: "copec", sourceAccount: "tct:diesel", externalKey: `${typed} (${current})`, normalizedValue: typed.replace(/[^A-Z0-9]/g, ""),
      worksiteId: vehicle.worksiteId, vehicleId: vehicle.id, decidedBy: actor("dev-jt"), reason: "La tarjeta trae la patente con una letra O en vez de un cero.",
      effectiveFrom: `${current}-01`, createdAt: at(env.yesterday, `0${8 + index}:20`),
    }
  }))
}

/* ── Surtidor, telemetría y estanques ─────────────────────────────────────── */

async function seedSupplyAndTelemetry(env: Env): Promise<void> {
  const { actor } = env.context
  const months = env.months.slice(-3)
  const dispatches = env.loads.filter((load) => load.channel === "terreno" && load.medium === "cmpc" && months.includes(load.month))
  const machines = env.vehicles.filter(isHours)
  const days = Array.from({ length: 45 }, (_, offset) => plus(env.yesterday, -offset))
  const batches = months.flatMap((month) => (["supply_inputs", "telemetry"] as const).map((kind) => {
    const rows = kind === "supply_inputs" ? dispatches.filter((load) => load.month === month).length : days.filter((day) => day.startsWith(month)).length * machines.length
    return {
      id: `dev-fuel-ctl-${kind}-${month}`, kind, fileName: kind === "supply_inputs" ? `Despachos surtidor ${monthName(month)}.xlsx` : `Telemetría equipos ${monthName(month)}.xlsx`,
      fileHash: shortHash(`ctl-${kind}-${month}`), totalRows: rows + 1, insertedRows: rows, rejectedRows: 1,
      importedBy: actor("dev-jt"), createdAt: at(env.today.startsWith(month) ? env.yesterday : plus(`${month}-28`, 2), "09:00"),
    }
  }))
  await insertNew(env, schema.fuelControlImportBatches, batches)
  await insertNew(env, schema.fuelControlImportRejections, batches.map((batch) => ({
    id: `${batch.id}-rej`, batchKind: batch.kind, batchId: batch.id, rowIndex: batch.totalRows + 1,
    field: batch.kind === "telemetry" ? "horas" : "guía", message: batch.kind === "telemetry" ? "Las horas en ralentí superan las horas de motor." : "El despacho no trae número de guía.",
    rawRow: { fila: batch.totalRows + 1 }, createdAt: batch.createdAt,
  })))
  await insertNew(env, schema.fuelSupplyInputs, dispatches.map((load) => ({
    id: `dev-fsin-${load.key}`, batchId: `dev-fuel-ctl-supply_inputs-${load.month}`, supplyMediumId: MEDIA.cmpc.id, worksiteId: load.vehicle.worksiteId,
    vehicleId: load.vehicle.id, occurredAt: load.at, month: load.month, liters: round(load.liters * between(`sin-${load.key}`, 0.99, 1.035), 2),
    reference: `CMPC-${load.vehicleIndex}${String(load.sequence).padStart(3, "0")}`, createdAt: load.at,
  })))
  await insertNew(env, schema.fuelTelemetryDaily, machines.flatMap((vehicle) => days.map((day) => {
    const key = `${vehicle.id}-${day}`
    const operatingHours = round(between(`op-${key}`, 5, 10.5))
    const idleHours = round(operatingHours * between(`idle-${key}`, 0.08, 0.34))
    const month = day.slice(0, 7)
    return {
      id: `dev-ftel-${key}`, batchId: months.includes(month) ? `dev-fuel-ctl-telemetry-${month}` : null, vehicleId: vehicle.id, source: "visionlink", day, month,
      operatingHours, idleHours, litersWorking: round((operatingHours - idleHours) * profileOf(vehicle).rate), litersIdle: round(idleHours * 3.8), createdAt: at(day, "23:00"),
    }
  })))
}

/** Recepciones que cubren lo que cada estanque entregó (registros en terreno y movimientos), para que el ciclo cuadre. */
async function seedTankReceipts(env: Env): Promise<void> {
  const { actor, db, base } = env.context
  const tanks = await db.select().from(schema.fuelStorageLocations).where(like(schema.fuelStorageLocations.id, "dev-%")).orderBy(asc(schema.fuelStorageLocations.id))
  const supplierId = base.fuelSuppliers[0]?.id
  if (!supplierId || tanks.length === 0) return
  for (const month of env.months.slice(-3)) {
    // Un solo cálculo por mes: con las recepciones ya puestas no hay nada que volver a medir.
    const ids = tanks.map((tank) => `dev-fcyc-${tank.id}-${month}`)
    const done = await db.select({ id: schema.fuelCycleMovements.id }).from(schema.fuelCycleMovements).where(inArray(schema.fuelCycleMovements.id, ids))
    const date = `${month}-02`
    if (done.length > 0 || date > env.yesterday) continue
    const rows = await db.execute<{ tank: string | null; inflow: number; outflow: number }>(sql`
      select tank, coalesce(sum(inflow), 0)::float8 inflow, coalesce(sum(outflow), 0)::float8 outflow from (
        select target_location_id tank, quantity inflow, 0 outflow from fuel_cycle_movements
          where event_type in ('received', 'transfer') and to_char(occurred_at at time zone 'America/Santiago', 'YYYY-MM') = ${month}
        union all select source_location_id, 0, quantity from fuel_cycle_movements
          where event_type <> 'received' and to_char(occurred_at at time zone 'America/Santiago', 'YYYY-MM') = ${month}
        union all select p.storage_location_id, 0, s.liters from fuel_tae_submissions s left join fuel_tae_loading_points p on p.id = s.loading_point_id
          where s.status <> 'voided' and to_char(s.loaded_at at time zone 'America/Santiago', 'YYYY-MM') = ${month}
      ) flows group by tank`)
    const flow = new Map([...rows].map((row) => [row.tank, { inflow: Number(row.inflow), outflow: Number(row.outflow) }]))
    const need = tanks.map((tank) => Math.max(0, (flow.get(tank.id)?.outflow ?? 0) - (flow.get(tank.id)?.inflow ?? 0)))
    const total = [...flow.values()].reduce((sum, row) => ({ inflow: sum.inflow + row.inflow, outflow: sum.outflow + row.outflow }), { inflow: 0, outflow: 0 })
    const rest = Math.max(0, total.outflow - total.inflow - need.reduce((sum, value) => sum + value, 0))
    await insertNew(env, schema.fuelCycleMovements, tanks.map((tank, index) => ({
      id: ids[index]!, eventType: "received", worksiteId: tank.worksiteId, productId: tank.productId, supplierId, targetLocationId: tank.id,
      quantity: round(need[index]! + (index === 0 ? rest : 0) + between(`rec-${ids[index]}`, 8, 30)),
      occurredAt: at(date, "08:30"), documentNumber: `GD-${month.replace("-", "")}${index + 1}`, createdBy: actor("dev-sup-terreno"), createdAt: at(date, "08:30"),
    })))
  }
}

export async function seedPantallasCombustibles(context: SeedContext): Promise<SeedResult> {
  const domain = "pantallas-combustibles"
  const vehicles = context.base.fuelVehicles
    .filter((vehicle): vehicle is Vehicle => Boolean(vehicle.worksiteId) && vehicle.isActive && vehicle.meterType !== "none")
    .sort((a, b) => a.id.localeCompare(b.id))
  const media = await context.db.select({ id: schema.fuelSupplyMedia.id }).from(schema.fuelSupplyMedia)
    .where(inArray(schema.fuelSupplyMedia.id, Object.values(MEDIA).map((medium) => medium.id)))
  const hasDiesel = context.base.fuelProducts.some((product) => product.id === "fuel-diesel")
  if (vehicles.length === 0 || media.length !== 3 || !hasDiesel) {
    return { domain, inserted: 0, skipped: 0, notes: ["Faltan equipos con medidor o los catálogos de medios y productos; no se sembró."] }
  }
  const today = todayInChile(context.today)
  const yesterday = plus(today, -1)
  const series = await buildSeries(context, vehicles, yesterday)
  const env: Env = { context, today, yesterday, months: lastMonths(today), vehicles, ...series, inserted: 0 }

  await seedOperations(env)
  await seedFieldLoads(env)
  await projectSeries(env)
  await seedDecisions(env)
  await seedReviewMarks(env)
  await seedInvoices(env)
  await seedCards(env)
  await seedProvider(env)
  await seedSupplyAndTelemetry(env)
  await seedTankReceipts(env)

  context.log(`  combustibles (pantallas): ${env.loads.length} cargas planificadas`)
  return { domain, inserted: env.inserted, skipped: context.apply ? 0 : env.loads.length, notes: [] }
}
