import { and, eq, isNull, like, ne } from "drizzle-orm"
import type { Tx } from "../../../db"
import * as schema from "../../../db/schema"
import type { MantEquipmentSnapshot } from "../../../db/schema"
import type { Specialty } from "../../../lib/mantencion/action-type"
import { formatNumber } from "../../../lib/mantencion/format"
import { FORMS_CUTOVER_DATE } from "../../../lib/mantencion/forms-cutover"
import { nextMilestone, serviceOfMilestone } from "../../../lib/mantencion/milestones"
import { nameKey } from "../../../lib/mantencion/normalize"
import type { MantScheduleSnapshot, MantUnit } from "../../../lib/mantencion/types"
import { nextFolio } from "../../../lib/services/mantencion/folio"
import { addDaysToPlainDate, chileDayStartInstant, formatDate, todayInChile } from "../../../lib/utils"
import { insertInBatches, shortHash, type SeedContext, type SeedResult } from "../shared"

/**
 * La historia de Mantención desde julio: preventivas en los hitos de cada pauta, órdenes de trabajo de principio a fin,
 * correctivas con mecánico y conductor, y los formularios que cuentan hasta el corte. Toda lectura sale de la línea del
 * medidor que siembra «Flota, GPS y peajes», así que el Panel, la ficha del equipo y el GPS dicen lo mismo.
 *
 * Las filas «de demostración» que dejaron los módulos anteriores (lecturas inventadas, textos genéricos) se reescriben
 * una vez sobre esa misma línea. No toca los equipos que ya tienen registros u órdenes hechos en la app.
 */

const DOMAIN = "mantencion-historia"
const HISTORY_FROM = "2026-07-01"
const HOUR = 3_600_000
const DAY = 24 * HOUR

const DEMO_CORRECTIVE = "Registro correctivo de demostración."
const DEMO_PREVENTIVE = "Preventiva de demostración ejecutada según la pauta del equipo."
const DEMO_ORDER = "Orden de trabajo de demostración."

type Point = { t: number; value: number }
type Vehicle = {
  id: string; code: string; plate: string; noPlate: boolean; model: string | null; year: number | null
  type: string; brand: string; worksiteId: string; worksite: string; unit: MantUnit
  schedule: MantScheduleSnapshot | null; prior: boolean
  /** Sus registros y órdenes son todos de la siembra. */
  own: boolean
  line: Point[]
}
type Preventive = { vehicle: Vehicle; milestone: number; service: number; t: number; day: string; reading: number }
type Task = {
  unit: MantUnit | null; ask: string; cause: string; done: string; lines: string[]
  types: string[]; specialty: Specialty; hours: number; days: number
}
type Action = "correctiva" | "preventiva" | "predictiva"
type Order = {
  id: string; vehicle: Vehicle; entry: number; action: Action; task: Task; job?: Preventive
  status: "asignada" | "en_ejecucion" | "trabajo_terminado" | "cerrada"
}
type Workshop = { id: string; name: string; kind: string; worksite_id: string | null }
/** Lo que ya hay en la base. Se lee antes de la transacción: la siembra trabaja con una sola conexión. */
type Stored = {
  drivers: { id: string; name: string }[]
  preventives: { id: string; vehicle_id: string; day: string; notes: string | null; milestone: number | null; basis: string | null }[]
  forms: { id: string; vehicle_id: string | null; day: string | null; mechanic: string | null }[]
  demoWorks: { id: string; vehicle_id: string; day: string }[]
}
type Run = {
  context: SeedContext; tx: Tx; now: number; saved: number; vehicles: Vehicle[]; stored: Stored
  workTypes: Map<string, string>; workshops: Workshop[]
  records: Map<string, { folio: string | null; notes: string | null; day: string; vehicleId: string }>
  orders: Map<string, { folio: string; text: string | null; status: string; vehicleId: string }>
}

/* ── Azar fijo y tiempo ─────────────────────────────────────────────────── */

const luck = (key: string) => parseInt(shortHash(key).slice(0, 8), 16) / 2 ** 32
const between = (key: string, min: number, max: number) => Math.floor(luck(key) * (max - min + 1)) + min
const choose = <T>(key: string, values: readonly T[]): T => values[Math.floor(luck(key) * values.length)]!
const uuidOf = (key: string) => shortHash(key).replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, "$1-$2-4$3-a$4-$5")

const dayOf = (t: number) => todayInChile(new Date(t))
const at = (day: string, hour: number) => Date.parse(chileDayStartInstant(day)) + hour * HOUR
const stamp = (t: number) => new Date(t).toISOString()

/** El mismo momento llevado a la jornada: de 8:30 a 18:00 y sin domingos. */
function inShift(t: number): number {
  const day = dayOf(t)
  if (new Date(`${day}T12:00:00Z`).getUTCDay() === 0) return at(addDaysToPlainDate(day, 1), 8.5)
  return Math.min(Math.max(t, at(day, 8.5)), at(day, 18))
}

/* ── La línea del medidor ───────────────────────────────────────────────── */

/** Lectura en un instante; antes o después de la línea sigue con su ritmo medio. */
function readingAt({ line }: Vehicle, t: number): number {
  const next = line.findIndex((point) => point.t >= t)
  const [a, b] = next > 0 ? [line[next - 1]!, line[next]!] : [line[0]!, line.at(-1)!]
  return Math.max(0, Math.round(a.value + ((b.value - a.value) * (t - a.t)) / (b.t - a.t)))
}

/** Cuándo pasó la línea por una lectura; `null` si todavía no llega. */
function momentOf({ line }: Vehicle, value: number): number | null {
  const next = line.findIndex((point) => point.value >= value)
  if (next <= 0) return null
  const [a, b] = [line[next - 1]!, line[next]!]
  return a.t + ((b.t - a.t) * (value - a.value)) / (b.value - a.value)
}

async function loadVehicles({ sql }: SeedContext): Promise<Vehicle[]> {
  // Por equipo y unidad: hay camiones que miden en km y se mantienen por horas, y esos no tienen línea con que sembrar.
  const lines = new Map<string, Point[]>()
  for (const row of await sql<{ key: string; occurred_at: string; value: number }[]>`
    select vehicle_id || case meter_type when 'hour_meter' then '-h' else '-km' end as key, occurred_at, value::float value
    from fuel_meter_readings where id like 'dev-flt-meter-%' order by occurred_at
  `) lines.set(row.key, [...(lines.get(row.key) ?? []), { t: Date.parse(row.occurred_at), value: row.value }])

  const rows = await sql<Omit<Vehicle, "line">[]>`
    select v.id, coalesce(v.code, v.plate) code, v.plate, p.no_plate "noPlate", v.model, v.year, t.name type, b.name brand,
      v.worksite_id "worksiteId", w.name worksite, p.prior_preventive_date is not null prior,
      coalesce(p.unit, case t.default_meter_type when 'hour_meter' then 'h' else 'km' end) unit,
      (select s.snapshot from mant_schedule_versions s where s.schedule_id = p.schedule_id order by s.version desc limit 1) schedule,
      not exists (select 1 from mant_records r where r.vehicle_id = v.id and r.id not like 'dev-%')
        and not exists (select 1 from mant_work_orders o where o.vehicle_id = v.id and o.id not like 'dev-%') own
    from mant_equipment_profiles p
    join fuel_vehicles v on v.id = p.vehicle_id and v.is_active
    join fuel_equipment_types t on t.id = v.equipment_type_id
    join mant_brands b on b.id = p.brand_id
    join worksites w on w.id = v.worksite_id
  `
  return rows
    .flatMap((row) => {
      const line = lines.get(`${row.id}-${row.unit}`)
      return line && line.length > 1 ? [{ ...row, line }] : []
    })
    .sort((a, b) => a.code.localeCompare(b.code, "es", { numeric: true }))
}

/** Un trabajo por hito desde julio: la mitad a tiempo, el resto algo antes o después. */
function planPreventives(vehicle: Vehicle, now: number): Preventive[] {
  const { schedule, id } = vehicle
  if (!schedule || schedule.unit !== vehicle.unit || !vehicle.own) return []
  const base = Math.min(...schedule.intervals)
  const jobs: Preventive[] = []
  for (let milestone = nextMilestone(base, readingAt(vehicle, Math.max(at(HISTORY_FROM, 0), vehicle.line[0]!.t))); ; milestone += base) {
    const roll = luck(`${id}-${milestone}`)
    const shift = roll < 0.5 ? 0 : roll < 0.7 ? (0.4 - roll) / 4 : roll < 0.92 ? (roll - 0.6) / 5 : (roll - 0.9) * 1.6
    const moment = momentOf(vehicle, milestone + shift * base)
    if (moment === null || inShift(moment) > now) break
    const t = inShift(moment)
    const service = serviceOfMilestone(schedule.intervals, schedule.cyclic, milestone)
    jobs.push({ vehicle, milestone, service, t, day: dayOf(t), reading: readingAt(vehicle, t) })
  }
  // Algunos equipos llegan a hoy con la última sin hacer: son las vencidas del Panel.
  const last = jobs.at(-1)
  if (last && now - last.t < 30 * DAY && luck(`${id}-pendiente`) < 0.3) jobs.pop()
  return jobs
}

/* ── Trabajos posibles ──────────────────────────────────────────────────── */

const WORK_TYPES = ["Mecánica general", "Electricidad", "Hidráulica", "Soldadura", "Neumáticos", "Transmisión"]

const task = (unit: Task["unit"], specialty: Specialty, types: string[], hours: number, days: number, ask: string, cause: string, done: string, ...lines: string[]): Task =>
  ({ unit, specialty, types, hours, days, ask, cause, done, lines })

const FAULTS: readonly Task[] = [
  task("h", "hidraulica", ["Hidráulica"], 14, 3, "Pierde fuerza al levantar carga.", "Fuga interna en el cilindro del brazo; sellos gastados.",
    "Se desmontó el cilindro, se cambió el kit de sellos y se probó con carga.", "Cambiar kit de sellos del cilindro del brazo", "Probar con carga"),
  task("h", "hidraulica", ["Hidráulica"], 3.5, 0, "Fuga de aceite por una manguera del balde.", "Manguera de alta presión rozada contra el pasador.",
    "Se cambió la manguera, se repuso el aceite y se corrigió el tendido.", "Cambiar manguera de alta presión", "Reponer aceite hidráulico"),
  task("h", "electrica", ["Electricidad"], 2.5, 0, "No parte en frío.", "Baterías con poca carga y bornes sulfatados.",
    "Se cambiaron las baterías, se limpiaron los bornes y se midió la carga del alternador.", "Cambiar baterías", "Medir carga del alternador"),
  task("h", "mecanica", ["Mecánica general"], 16, 4, "Ruido metálico en el tren de rodado.", "Dos rodillos inferiores gastados y cadena suelta.",
    "Se cambiaron los dos rodillos y se tensaron ambas cadenas.", "Cambiar rodillos inferiores", "Tensar cadenas"),
  task("h", "soldadura", ["Soldadura"], 6, 1, "Fisura en el costado derecho del balde.", "Grieta de 18 cm en la plancha lateral.",
    "Se soldó la grieta con refuerzo y se revisaron los dientes.", "Soldar y reforzar el costado del balde", "Revisar dientes"),
  task("h", "mecanica", ["Mecánica general", "Cambio de filtros"], 5, 1, "La temperatura del motor sube en la tarde.", "Radiador tapado con polvo y correa del ventilador floja.",
    "Se lavó el radiador, se cambió la correa y se probó dos horas en faena.", "Lavar radiador", "Cambiar correa del ventilador", "Cambiar filtro de aire"),
  task("h", "electrica", ["Electricidad"], 2, 0, "No encienden las luces de trabajo.", "Relé quemado y conector con humedad.",
    "Se cambió el relé y se selló el conector.", "Cambiar relé de luces", "Sellar conector"),
  task("h", "mecanica", ["Transmisión"], 11, 3, "Gotea aceite por el mando final.", "Retén del mando final dañado.",
    "Se cambió el retén y se repuso el aceite del mando.", "Cambiar retén del mando final", "Reponer aceite del mando"),
  task("h", "electrica", ["Electricidad"], 3, 1, "El aire acondicionado de la cabina no enfría.", "Condensador sucio y carga de gas baja.",
    "Se limpió el condensador y se cargó gas; enfría a 8 grados.", "Limpiar condensador", "Cargar gas"),
  task("h", "mecanica", ["Mecánica general"], 4, 0, "Juego en los pasadores de la pluma.", "Bujes gastados por falta de engrase.",
    "Se cambiaron los bujes y se engrasaron todos los puntos.", "Cambiar bujes de la pluma", "Engrase general"),
  task("km", "mecanica", ["Revisión de frenos"], 4.5, 1, "Frenos largos y chirrido al detener.", "Pastillas delanteras al límite y discos rayados.",
    "Se cambiaron las pastillas y se rectificaron los discos; prueba en ruta sin ruido.", "Cambiar pastillas delanteras", "Rectificar discos"),
  task("km", "mecanica", ["Mecánica general"], 3.5, 0, "Vibra el volante sobre 80 km/h.", "Terminal de dirección con juego y ruedas desbalanceadas.",
    "Se cambió el terminal, se balancearon las ruedas y se alineó.", "Cambiar terminal de dirección", "Alinear y balancear"),
  task("km", "mecanica", ["Neumáticos"], 1.5, 0, "Neumático trasero cortado en el camino.", "Corte lateral sin reparación posible.",
    "Se cambió el neumático y se revisó la presión del resto.", "Cambiar neumático trasero", "Revisar presiones"),
  task("km", "electrica", ["Electricidad"], 3, 1, "Testigo de motor encendido.", "Sensor de presión del riel con lectura errática.",
    "Se cambió el sensor y se borró el código; prueba en ruta sin fallas.", "Cambiar sensor de presión del riel", "Prueba en ruta"),
  task("km", "mecanica", ["Transmisión"], 18, 4, "El embrague patina con carga.", "Disco de embrague gastado.",
    "Se cambió el kit de embrague y se reguló el pedal.", "Cambiar kit de embrague", "Regular pedal"),
  task("km", "mecanica", ["Revisión de frenos"], 5, 1, "Pierde aire el sistema de frenos.", "Válvula relé con fuga.",
    "Se cambió la válvula y se probó la estanqueidad.", "Cambiar válvula relé", "Probar estanqueidad"),
  task("km", "electrica", ["Electricidad"], 4, 1, "El alternador no carga.", "Regulador del alternador dañado.",
    "Se cambió el regulador; carga 14,1 V con el motor en marcha.", "Cambiar regulador del alternador", "Medir carga"),
  task("km", "mecanica", ["Mecánica general"], 4, 1, "Rebota al pasar los lomos de toro.", "Amortiguadores delanteros con fuga.",
    "Se cambiaron los dos amortiguadores delanteros.", "Cambiar amortiguadores delanteros"),
  task("km", "mecanica", ["Mecánica general"], 3, 0, "Baja el nivel del refrigerante.", "Manguera inferior del radiador agrietada.",
    "Se cambió la manguera, se repuso refrigerante y se revisó la tapa.", "Cambiar manguera del radiador", "Reponer refrigerante"),
  task("km", "soldadura", ["Soldadura"], 2.5, 0, "La puerta del conductor no cierra bien.", "Bisagra superior fisurada.",
    "Se soldó la bisagra y se ajustó la puerta.", "Soldar bisagra", "Ajustar puerta"),
  task("km", "mecanica", ["Mecánica general", "Cambio de aceite"], 6, 1, "Mancha de aceite bajo el motor al estacionar.", "Empaquetadura del cárter dañada.",
    "Se cambió la empaquetadura y el aceite; sin fugas tras la prueba.", "Cambiar empaquetadura del cárter", "Cambiar aceite de motor"),
]

const PREDICTIVE: readonly Task[] = [
  task(null, "mecanica", ["Cambio de aceite"], 1, 0, "Muestra de aceite de motor para laboratorio.", "Control programado por uso.",
    "Se tomó la muestra; el informe salió normal, sin partículas metálicas.", "Tomar muestra de aceite", "Revisar informe del laboratorio"),
  task(null, "electrica", ["Electricidad"], 1.5, 0, "Termografía del sistema eléctrico.", "Control programado.",
    "Un borne con 18 grados sobre el resto; se reapretó y quedó en rango.", "Termografía de tablero y bornes", "Reapretar borne"),
  task(null, "mecanica", ["Mecánica general"], 2, 0, "Medición de vibraciones de la transmisión.", "Control programado.",
    "Valores dentro del rango; se repite en tres meses.", "Medir vibraciones"),
]

const NOT_DONE = ["Sin repuesto en faena; queda pedido.", "Se hará en la próxima detención.", "Falta herramienta especial."]
const MECHANICS = ["Luis Arriagada Soto", "Rodrigo Venegas Parra", "Marcela Cifuentes Rojas", "Claudio Riffo Mella"]

const FORM_ITEMS: Record<MantUnit, string[]> = {
  h: ["Cambio de aceite hidráulico", "Cambio de filtro hidráulico", "Cambio de filtro de aire", "Engrase de pasadores", "Revisión de mangueras",
    "Revisión del tren de rodado", "Revisión de luces y alarma", "Niveles de fluidos"],
  km: ["Cambio de aceite de motor", "Cambio de filtro de aceite", "Cambio de filtro de aire", "Cambio de filtro de combustible", "Revisión de frenos",
    "Revisión de suspensión", "Revisión de luces", "Revisión de neumáticos", "Niveles de fluidos"],
}

/** Una falla de la unidad del equipo que no repita la anterior del mismo equipo. */
function faultFor(vehicle: Vehicle, key: string, nth: number): Task {
  const own = FAULTS.filter((fault) => fault.unit === vehicle.unit)
  return own[(between(`${vehicle.id}-fallas`, 0, own.length - 1) + nth * 3 + between(key, 0, 1)) % own.length]!
}

function preventiveTask(job: Preventive): Task {
  const label = `${formatNumber(job.service)} ${job.vehicle.unit}`
  return task(job.vehicle.unit, "mecanica", ["Cambio de aceite", "Cambio de filtros"], job.service === Math.min(...job.vehicle.schedule!.intervals) ? 3 : 5, 0,
    `Mantención de ${label} según la pauta.`, "Mantención programada.", `Se ejecutó la pauta de ${label} y quedó pegado el adhesivo con la próxima.`,
    ...checklist(job).map((item) => item.name))
}

/** Los puntos de la pauta que tocan en el servicio del hito. */
function checklist(job: Preventive) {
  const { groups, intervals } = job.vehicle.schedule!
  const column = intervals.indexOf(job.service)
  return groups.flatMap((group) => group.items.filter((item) => item.applies[column]).map((item) => ({ ...item, group: group.name })))
}

function snapshotOf(vehicle: Vehicle): MantEquipmentSnapshot {
  const { code, plate, noPlate, type, brand, model, year, worksite, unit } = vehicle
  return { code, plate, noPlate, type, brand, model, year, worksite, unit }
}

/* ── Escritura ──────────────────────────────────────────────────────────── */

async function insert<T>(run: Run, rows: T[], write: (chunk: T[]) => Promise<unknown[]>): Promise<void> {
  run.saved += await insertInBatches(rows, async (chunk) => (await write(chunk)).length)
}

async function seedCatalog(run: Run): Promise<void> {
  const { tx, vehicles } = run
  await insert(run, WORK_TYPES.map((name, index) => ({ id: `dev-mant-tipo-${index + 1}`, name, nameKey: nameKey(name), sortOrder: 40 + index * 10 })),
    (chunk) => tx.insert(schema.mantWorkTypes).values(chunk).onConflictDoNothing().returning({ id: schema.mantWorkTypes.id }))
  // La faena con más equipos tiene su propio taller; el central atiende al resto.
  const crowd = (vehicle: Vehicle) => vehicles.filter((other) => other.worksiteId === vehicle.worksiteId).length
  const main = vehicles.reduce((best, vehicle) => (crowd(vehicle) > crowd(best) ? vehicle : best))
  const own = [{ name: "Taller Central", worksiteId: null }, { name: `Taller ${main.worksite}`, worksiteId: main.worksiteId }]
  await insert(run, own.map((row, index) => ({ ...row, id: `dev-mant-taller-${index + 1}`, nameKey: nameKey(row.name), kind: "interno", sortOrder: index + 1 })),
    (chunk) => tx.insert(schema.mantWorkshops).values(chunk).onConflictDoNothing().returning({ id: schema.mantWorkshops.id }))

  for (const row of await tx.select().from(schema.mantWorkTypes)) run.workTypes.set(row.name, row.id)
  run.workshops = (await tx.select().from(schema.mantWorkshops)).filter((row) => row.isActive)
    .map((row) => ({ id: row.id, name: row.name, kind: row.kind, worksite_id: row.worksiteId })).sort((a, b) => a.id.localeCompare(b.id))
}

const photoRow = (run: Run, recordId: string, kind: "filtros" | "sticker" | "correctiva", t: number, sortOrder: number) => ({
  id: uuidOf(`${recordId}-${kind}`), recordId, kind, storageKey: `storage/mantencion/${recordId}-${kind}.jpg`, mimeType: "image/jpeg",
  sha256: shortHash(`${recordId}-${kind}`), bytes: between(`${recordId}-${kind}`, 120_000, 900_000), width: 960, height: 720,
  takenAtExif: stamp(t), stampedAt: stamp(t), receivedAt: stamp(t), uploadedBy: run.context.actor("dev-mecanico"), sortOrder,
})

const savePhotos = (run: Run, rows: ReturnType<typeof photoRow>[]) => insert(run, rows,
  (chunk) => run.tx.insert(schema.mantRecordPhotos).values(chunk).onConflictDoNothing().returning({ id: schema.mantRecordPhotos.id }))

/** Guarda un registro nuevo o reescribe uno de demostración. `false` si ya estaba hecho. */
async function saveRecord(run: Run, id: string, demo: string, kind: "P" | "C", vehicle: Vehicle, t: number, reading: number,
  rest: Partial<typeof schema.mantRecords.$inferInsert>): Promise<string | false> {
  const old = run.records.get(id)
  if (old && old.notes !== demo) return false
  const mechanic = run.context.actor("dev-mecanico")
  const folio = old?.folio ?? await nextFolio(run.tx, vehicle.worksiteId, kind)
  // Casi siempre firma quien hizo el trabajo; a veces anota lo de un compañero sin cuenta.
  const mate = luck(`${id}-mecanico`) < 0.25 ? choose(`${id}-companero`, MECHANICS) : null
  const row = {
    folio, kind, vehicleId: vehicle.id, worksiteId: vehicle.worksiteId, equipmentSnapshot: snapshotOf(vehicle), reading, unit: vehicle.unit, workDate: dayOf(t),
    registeredBy: mechanic, executorKind: mate ? "otro_mecanico" : "yo", executorUserId: mechanic, executorName: mate ?? "Mecánico (dev)",
    signedAt: stamp(t), receivedAt: stamp(t + HOUR / 10), createdAt: stamp(t), updatedAt: stamp(t), ...rest,
  }
  const reviewed = run.now - t > 9 * DAY
  if (old) {
    await run.tx.update(schema.mantRecords).set(row).where(eq(schema.mantRecords.id, id))
    if (reviewed) await run.tx.update(schema.mantRecords).set({ review: "revisado" }).where(and(eq(schema.mantRecords.id, id), eq(schema.mantRecords.review, "pendiente")))
  } else await run.tx.insert(schema.mantRecords).values({ id, review: reviewed ? "revisado" : "pendiente", ...row })
  run.records.set(id, { folio, notes: row.notes ?? null, day: row.workDate, vehicleId: vehicle.id })
  run.saved += 1
  return folio
}

async function saveCorrective(run: Run, id: string, vehicle: Vehicle, t: number, work: Task, order?: { id: string; folio: string; external: Workshop | null }): Promise<void> {
  const { tx } = run
  const folio = await saveRecord(run, id, DEMO_CORRECTIVE, "C", vehicle, t, readingAt(vehicle, t), {
    notes: null, workOrderId: order?.id ?? null,
    ...(order?.external && { executorKind: "externo", executorUserId: null, executorWorkshopId: order.external.id, executorName: order.external.name }),
  })
  if (!folio) return
  const first = Math.max(0.5, Math.ceil(work.hours * 1.2) / 2)
  const hours = work.types.length === 1 ? [work.hours] : [first, work.hours - first]
  await insert(run, [{ recordId: id, workTypes: work.types, oils: [], description: work.done, noParts: work.hours <= 1.5, hours: work.hours, inWorkshop: false, workOrder: order?.folio ?? null }],
    (chunk) => tx.insert(schema.mantRecordCorrectives).values(chunk).onConflictDoNothing().returning({ id: schema.mantRecordCorrectives.recordId }))
  await insert(run, work.types.map((name, index) => ({ id: `${id}-trabajo-${index + 1}`, recordId: id, workTypeId: run.workTypes.get(name)!, workTypeName: name, hours: hours[index]!, sortOrder: index })),
    (chunk) => tx.insert(schema.mantRecordJobs).values(chunk).onConflictDoNothing().returning({ id: schema.mantRecordJobs.id }))
  if (run.stored.drivers.length > 0) {
    const driver = choose(`${id}-conductor`, run.stored.drivers)
    await insert(run, [{ recordId: id, driverId: driver.id, driverName: driver.name }],
      (chunk) => tx.insert(schema.mantRecordDrivers).values(chunk).onConflictDoNothing().returning({ id: schema.mantRecordDrivers.recordId }))
  }
  if (luck(`${id}-foto`) < 0.75) await savePhotos(run, [photoRow(run, id, "correctiva", t, 2)])
  if (order) await saveEvents(run, order.id, [["record_linked", null, null, t, { kind: "C", folio, recordId: id }]], 9)
}

async function savePreventive(run: Run, id: string, job: Preventive, chain: { first: boolean; doubtful: boolean }, order?: { id: string }): Promise<void> {
  const { tx } = run
  const { vehicle, t, milestone } = job
  const schedule = vehicle.schedule!
  const top = Math.max(...schedule.intervals)
  const interval = chain.doubtful ? top : job.service
  const folio = await saveRecord(run, id, DEMO_PREVENTIVE, "P", vehicle, t, job.reading, {
    scheduleId: schedule.id, scheduleVersion: schedule.version, scheduleNameSnapshot: schedule.name, intervalValue: interval, suggestedIntervalValue: job.service,
    manualScheduleReason: chain.doubtful ? `Se hizo la de ${formatNumber(top)} porque los filtros venían saturados.` : null,
    notes: choose(`${id}-nota`, ["Pauta completa; niveles y luces revisados al entregar.", "Sin novedades. Queda operativo.", "Se limpió la cabina y se dejó engrasado.", "Se avisó a la faena la próxima mantención."]),
    workOrderId: order?.id ?? null,
  })
  if (!folio) return
  await tx.delete(schema.mantRecordItems).where(eq(schema.mantRecordItems.recordId, id))
  await insert(run, checklist({ ...job, service: interval }).map((item, index) => {
    const value = luck(`${id}-${item.key}`) < 0.18 ? "NR" : "R"
    return {
      id: `${id}-punto-${index + 1}`, recordId: id, itemKey: item.key, groupName: item.group, itemName: item.name, sortOrder: index + 1, value,
      reason: value === "NR" ? choose(`${id}-${item.key}-motivo`, NOT_DONE) : null,
    }
  }), (chunk) => tx.insert(schema.mantRecordItems).values(chunk).onConflictDoNothing().returning({ id: schema.mantRecordItems.id }))
  const state = chain.doubtful
    ? { covered: null, due: milestone, basis: "por_confirmar", reviewCode: "servicio_distinto" }
    : { covered: milestone, due: milestone, basis: chain.first ? "ancla" : "pendiente", reviewCode: null }
  await tx.insert(schema.mantRecordMilestones).values({ recordId: id, ...state }).onConflictDoUpdate({ target: schema.mantRecordMilestones.recordId, set: { ...state, reason: null, decidedBy: null, decidedAt: null } })
  const photos = luck(`${id}-foto`)
  if (photos < 0.9) await savePhotos(run, [photoRow(run, id, "filtros", t, 2), ...(photos < 0.8 ? [photoRow(run, id, "sticker", t, 3)] : [])])
  const [oil] = await tx.select().from(schema.mantOils).orderBy(vehicle.unit === "h" ? schema.mantOils.sortOrder : schema.mantOils.nameKey).limit(1)
  if (oil) {
    await tx.delete(schema.mantRecordOilChanges).where(eq(schema.mantRecordOilChanges.recordId, id))
    await insert(run, [{ id: `${id}-aceite`, recordId: id, vehicleId: vehicle.id, workDate: job.day, oilId: oil.id, component: vehicle.unit === "h" ? "Sistema hidráulico" : "Motor", liters: between(`${id}-litros`, 7, 24) }],
      (chunk) => tx.insert(schema.mantRecordOilChanges).values(chunk).onConflictDoNothing().returning({ id: schema.mantRecordOilChanges.id }))
  }
  if (order) await saveEvents(run, order.id, [["record_linked", null, null, t, { kind: "P", folio, recordId: id }]], 9)
}

/* ── Órdenes de trabajo ─────────────────────────────────────────────────── */

type EventRow = [type: string, from: string | null, to: string | null, t: number, changeSet: Record<string, unknown>, actor?: string]

function saveEvents(run: Run, orderId: string, events: EventRow[], from = 1): Promise<void> {
  return insert(run, events.map(([type, fromStatus, toStatus, t, changeSet, actor], index) => ({
    id: `${orderId}-evento-${from + index}`, workOrderId: orderId, type, fromStatus, toStatus, changeSet, createdAt: stamp(t), actorUserId: actor ?? run.context.actor("dev-mecanico"),
  })), (chunk) => run.tx.insert(schema.mantWorkOrderEvents).values(chunk).onConflictDoNothing().returning({ id: schema.mantWorkOrderEvents.id }))
}

/** Pedido, ingreso, salida y cierre de una orden, siempre en horas de trabajo. */
function timesOf({ id, entry, task: { days, hours } }: Order) {
  const day = dayOf(entry)
  const requested = at(addDaysToPlainDate(day, -between(`${id}-pedido`, 1, 3)), 9 + luck(`${id}-hora`) * 6)
  const exit = days === 0 ? entry + Math.min(hours, 6) * HOUR : inShift(at(addDaysToPlainDate(day, days), 14 + luck(`${id}-salida`) * 4))
  const closed = inShift(at(addDaysToPlainDate(dayOf(exit), between(`${id}-cierre`, 1, 2)), 10 + luck(`${id}-cierre`) * 6))
  return { requested, exit, received: exit + HOUR / 2, closed }
}

/** Hasta que la orden pudo cerrarse no se siembra: la creará un deploy posterior. */
const isOver = (run: Run, order: Order) => timesOf(order).closed < run.now

async function saveOrder(run: Run, order: Order): Promise<void> {
  const { tx, context } = run
  const { id, vehicle, entry, status, action, task: work, job } = order
  const old = run.orders.get(id)
  if (old && old.text !== DEMO_ORDER) return
  const [mechanic, boss, site] = [context.actor("dev-mecanico"), context.actor("dev-jefe-mant"), context.actor("dev-admin-contrato")]
  const { requested, exit, received, closed } = timesOf(order)
  const folio = old?.folio ?? await nextFolio(tx, vehicle.worksiteId, "OT")
  const outside = run.workshops.filter((row) => row.kind === "externo")
  const external = work.days >= 3 && outside.length > 0 && luck(`${id}-taller`) < 0.6 ? choose(`${id}-cual`, outside) : null
  const inside = run.workshops.filter((row) => row.kind === "interno")
  const workshop = external ?? inside.find((row) => row.worksite_id === vehicle.worksiteId) ?? inside.find((row) => row.worksite_id === null)!
  const driver = run.stored.drivers.length > 0 ? choose(`${id}-registro-conductor`, run.stored.drivers) : null
  const inShop = status !== "asignada"
  const finished = status === "trabajo_terminado" || status === "cerrada"
  const reading = readingAt(vehicle, entry)
  const row = {
    folio, vehicleId: vehicle.id, worksiteId: vehicle.worksiteId, equipmentSnapshot: snapshotOf(vehicle), status, actionType: action,
    repair: action === "correctiva", maintenance: action !== "correctiva",
    repairDescription: action === "correctiva" ? work.ask : null, observations: action === "correctiva" ? null : work.ask,
    requestDate: dayOf(requested), requestedByUserId: mechanic, requesterName: "Mecánico (dev)", specialties: [work.specialty],
    assignedToUserId: mechanic, assignedByUserId: boss, assignedAt: stamp(requested + HOUR), createdAt: stamp(requested), updatedAt: stamp(requested + HOUR),
    ...(job && { scheduleId: job.vehicle.schedule!.id, scheduleInterval: job.service }),
    ...(inShop && {
      workshopKind: workshop.kind, workshopId: workshop.id, workshopName: workshop.name, operatorDriverId: driver?.id ?? null, operatorName: driver?.name ?? null,
      workshopEntryAt: stamp(entry), startedAt: stamp(entry), startedByUserId: mechanic, updatedAt: stamp(entry), diagnosis: work.cause,
      entryOdometer: vehicle.unit === "km" ? reading : null, entryHourmeter: vehicle.unit === "h" ? reading : null,
      estimatedDeliveryDate: addDaysToPlainDate(dayOf(entry), Math.max(1, work.days - between(`${id}-plazo`, 0, 1))),
    }),
    ...(finished && { workshopExitAt: stamp(exit), finishedAt: stamp(exit), finishedByUserId: mechanic, workPerformed: work.done, laborHours: work.hours, updatedAt: stamp(exit) }),
    ...(status === "cerrada" && {
      receivedAt: stamp(received), receivedRecordedAt: stamp(received), receivedByUserId: boss, receiverName: "Jefe de mantención (dev)",
      faenaReceivedAt: stamp(closed), faenaReceivedByUserId: site, faenaReceiverName: "Administrador de contrato (dev)", closedAt: stamp(closed), updatedAt: stamp(closed),
    }),
  }
  if (old) await tx.update(schema.mantWorkOrders).set(row).where(eq(schema.mantWorkOrders.id, id))
  else await tx.insert(schema.mantWorkOrders).values({ id, ...row })
  run.orders.set(id, { folio, text: work.ask, status, vehicleId: vehicle.id })
  run.saved += 1

  await insert(run, work.lines.map((description, index) => ({
    id: `${id}-linea-${index + 1}`, workOrderId: id, kind: action === "preventiva" ? "mantencion" : "anexo", origin: index === 0 || action === "preventiva" ? "solicitud" : "taller",
    description, sortOrder: index + 1, createdByUserId: mechanic, createdAt: stamp(requested),
    ...(finished && { done: "si", markedByUserId: mechanic, markedAt: stamp(exit) }),
  })), (chunk) => tx.insert(schema.mantWorkOrderItems).values(chunk).onConflictDoNothing().returning({ id: schema.mantWorkOrderItems.id }))

  const events: EventRow[] = [
    ["created", null, "solicitada", requested, { folio, repair: row.repair, maintenance: row.maintenance }],
    ["assigned", "solicitada", "asignada", requested + HOUR, { from: null, to: mechanic }, boss],
    ...(inShop ? [["started", "asignada", "en_ejecucion", entry, {
      workshopEntryAt: stamp(entry), workshopKind: workshop.kind, workshopId: workshop.id, workshopName: workshop.name, estimatedDeliveryDate: row.estimatedDeliveryDate,
      entryOdometer: row.entryOdometer, entryHourmeter: row.entryHourmeter,
    }] satisfies EventRow] : []),
    ...(finished ? [["finished", "en_ejecucion", "trabajo_terminado", exit, { exitAt: stamp(exit), rejectionCount: 0 }] satisfies EventRow] : []),
    ...(status === "cerrada" ? [
      ["received", "trabajo_terminado", "recepcionada", received, { receivedAt: stamp(received), receiverName: row.receiverName }, boss] satisfies EventRow,
      ["conformed", "recepcionada", "cerrada", closed, { faenaReceivedAt: stamp(closed), faenaReceiverName: row.faenaReceiverName }, site] satisfies EventRow,
    ] : []),
  ]
  await saveEvents(run, id, events)
  // El trabajo queda firmado en su registro; el de una preventiva lo guarda quien llama.
  if (finished && action !== "preventiva") await saveCorrective(run, `${id}-registro`, vehicle, exit, work, { id, folio, external })
}

/** Órdenes y correctivas sueltas, mes a mes. Un deploy posterior agrega los meses que falten. */
function planMonthly(run: Run): { orders: Order[]; correctives: { id: string; vehicle: Vehicle; t: number; task: Task }[] } {
  const own = run.vehicles.filter((vehicle) => vehicle.own)
  const orders: Order[] = []
  const correctives: ReturnType<typeof planMonthly>["correctives"] = []
  if (own.length === 0) return { orders, correctives }
  const today = dayOf(run.now)
  for (let month = HISTORY_FROM.slice(0, 7), index = 0; month <= today.slice(0, 7); month = addDaysToPlainDate(`${month}-28`, 5).slice(0, 7), index += 1) {
    for (let nth = 0; nth < 5; nth += 1) {
      const id = `dev-mant-ot-${month}-${nth + 1}`
      const vehicle = own[(index * 5 + nth + 5) % own.length]!
      const day = `${month}-${String(3 + nth * 5 + between(`${id}-dia`, 0, 3)).padStart(2, "0")}`
      const work = nth === 4 ? PREDICTIVE[index % PREDICTIVE.length]! : faultFor(vehicle, id, index)
      orders.push({ id, vehicle, entry: inShift(at(day, 8.5 + luck(id) * 2.5)), status: "cerrada", action: nth === 4 ? "predictiva" : "correctiva", task: work })
    }
    // Antes del corte, las correctivas sin orden están en los formularios.
    if (`${month}-28` < FORMS_CUTOVER_DATE) continue
    for (const vehicle of own) {
      const id = `dev-mant-correctiva-${month}-${vehicle.id.slice(-5)}`
      const t = inShift(at(`${month}-${String(between(`${id}-dia`, 12, 26)).padStart(2, "0")}`, 9 + luck(id) * 8))
      if (t < run.now) correctives.push({ id, vehicle, t, task: FAULTS.filter((fault) => fault.unit === vehicle.unit && fault.days < 2)[between(id, 0, 5)]! })
    }
  }
  return { orders: orders.filter((order) => isOver(run, order)), correctives }
}

/** Las órdenes de demostración que siguen su curso: unas cerradas, otras en taller. Días desde el ingreso. */
const OLD_ORDERS: Record<string, [status: Order["status"], back: number]> = {
  "dev-mant-wo-2": ["cerrada", 21], "dev-mant-wo-5": ["cerrada", 17], "dev-mant-wo-8": ["cerrada", 27], "dev-mant-wo-10": ["cerrada", 29],
  "dev-mant-wo-11": ["en_ejecucion", 4], "dev-mant-wo-12": ["trabajo_terminado", 6], "dev-mant-wo-6": ["asignada", 2], "dev-mant-wo-7": ["asignada", 3],
}

/** Las demás conservan su estado y sus fechas: sólo cambian el texto genérico y la lectura de ingreso. */
async function retextOrder(run: Run, id: string, vehicle: Vehicle): Promise<void> {
  const [row] = await run.tx.select().from(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, id))
  if (!row) return
  const work = faultFor(vehicle, id, 4)
  const reading = row.workshopEntryAt ? readingAt(vehicle, Date.parse(row.workshopEntryAt)) : null
  const [linked] = await run.tx.select({ id: schema.mantRecords.id }).from(schema.mantRecords).where(eq(schema.mantRecords.workOrderId, id)).limit(1)
  await run.tx.update(schema.mantWorkOrders).set({
    ...(row.repair ? { repairDescription: work.ask } : { observations: work.ask }), specialties: [work.specialty],
    ...(reading !== null && { diagnosis: work.cause, entryOdometer: vehicle.unit === "km" ? reading : null, entryHourmeter: vehicle.unit === "h" ? reading : null }),
    ...(row.workshopExitAt && { workPerformed: work.done, ...(!linked && { laborHours: work.hours }) }),
  }).where(eq(schema.mantWorkOrders.id, id))
  run.saved += 1
}

/* ── Preventivas ────────────────────────────────────────────────────────── */

/** Reparte los hitos: desde el corte van en la plataforma; antes, en los formularios y en la ficha del equipo. */
async function planChains(run: Run) {
  const kept = new Set<string>()
  const demo = new Map<string, { id: string; day: string }[]>()
  let doubt = false
  for (const row of run.stored.preventives) {
    if (row.notes === DEMO_PREVENTIVE) { demo.set(row.vehicle_id, [...(demo.get(row.vehicle_id) ?? []), row]); continue }
    kept.add(`${row.vehicle_id}-${row.milestone}`)
    doubt ||= row.basis === "por_confirmar"
  }

  const signed: { id: string; job: Preventive; first: boolean; doubtful: boolean }[] = []
  const forms: Preventive[] = []
  for (const vehicle of run.vehicles) {
    const jobs = planPreventives(vehicle, run.now)
    const free = jobs.filter((job) => !kept.has(`${vehicle.id}-${job.milestone}`))
    const ids = new Map<Preventive, string>()
    for (const row of demo.get(vehicle.id) ?? []) {
      const open = free.filter((job) => !ids.has(job))
      const far = (job: Preventive) => Math.abs(Date.parse(job.day) - Date.parse(row.day))
      const job = open.filter(({ day }) => day >= FORMS_CUTOVER_DATE).sort((a, b) => far(a) - far(b))[0] ?? open.at(-1)
      if (job) ids.set(job, row.id)
    }
    const mine = free.flatMap((job) => {
      const id = ids.get(job) ?? (job.day >= FORMS_CUTOVER_DATE ? `dev-mant-hito-${vehicle.id.slice(-5)}-${job.milestone}` : null)
      return id ? [{ id, job, first: job === jobs[0] && !vehicle.prior, doubtful: false }] : []
    })
    const early = free.filter((job) => job.day < FORMS_CUTOVER_DATE && !ids.has(job))
    forms.push(...early)
    // Una sola queda por confirmar: se hizo un servicio distinto del que tocaba y lo resuelve jefatura.
    const last = mine.at(-1)
    if (!doubt && last && last.job === jobs.at(-1) && last.job.day >= FORMS_CUTOVER_DATE && last.job.service < Math.max(...vehicle.schedule!.intervals)) {
      last.doubtful = true
      doubt = true
    }
    signed.push(...mine)

    // La ficha declara la última anterior a la plataforma: de ahí parte la cadena de hitos.
    const start = mine[0]?.job.t ?? Infinity
    const before = early.filter((job) => job.t < start).at(-1)
    if (!before || vehicle.prior) continue
    run.saved += (await run.tx.update(schema.mantEquipmentProfiles).set({
      priorPreventiveDate: before.day, priorPreventiveReading: before.reading, priorPreventiveInterval: before.service, priorPreventiveMilestone: before.milestone,
      priorPreventiveEvidence: `Formulario de mantención preventiva del ${formatDate(before.day)}`, priorPreventiveDeclaredBy: run.context.actor("dev-jefe-mant"),
    }).where(and(eq(schema.mantEquipmentProfiles.vehicleId, vehicle.id), isNull(schema.mantEquipmentProfiles.priorPreventiveDate)))
      .returning({ id: schema.mantEquipmentProfiles.vehicleId })).length
  }
  return { signed, forms }
}

/* ── Formularios anteriores al corte ────────────────────────────────────── */

async function saveForms(run: Run, jobs: Preventive[]): Promise<void> {
  const { tx, context } = run
  const stored = run.stored.forms
  const kept = new Set(stored.filter((row) => row.mechanic !== "Mecánico (dev)").map((row) => `${row.vehicle_id}-${row.day}`))
  const demo = stored.filter((row) => row.mechanic === "Mecánico (dev)")
  const rows: (typeof schema.mantHistoricalScheduleChecks.$inferInsert)[] = []
  const items: (typeof schema.mantHistoricalScheduleItems.$inferInsert)[] = []
  for (const [index, job] of jobs.sort((a, b) => a.t - b.t).entries()) {
    const { vehicle, day } = job
    if (kept.has(`${vehicle.id}-${day}`)) continue
    const old = demo.findIndex((row) => row.vehicle_id === vehicle.id)
    const id = old >= 0 ? demo.splice(old, 1)[0]!.id : `dev-mant-pauta-${vehicle.id.slice(-5)}-${job.milestone}`
    const mechanic = choose(`${id}-mecanico`, MECHANICS)
    const results = FORM_ITEMS[vehicle.unit].map((itemName, position) => {
      const roll = luck(`${id}-${itemName}`)
      return { sourceKey: shortHash(`${id}-${itemName}`), checkSourceKey: id, itemName, result: roll < 0.08 ? "no_realizado" : roll < 0.13 ? "no_aplica" : "realizado", sortOrder: position + 1 }
    })
    const count = (result: string) => results.filter((item) => item.result === result).length
    const [done, missed] = [count("realizado"), count("no_realizado")]
    const label = `${formatNumber(job.service)} ${vehicle.unit === "h" ? "HORAS" : "KM"}`
    const backing = luck(`${id}-foto`)
    const link = (kind: string) => `https://drive.google.com/dev/${vehicle.code}-${job.milestone}-${kind}`
    const row = {
      sourceKey: id, fingerprint: shortHash(`${id}-${day}`), sourceFile: "Mantenciones preventivas 2026 (dev).xlsx", sourceSheet: "PAUTAS_PREVENTIVAS", sourceRow: index + 2,
      submittedAt: `${day} 18:20:00`, performedOn: day, formKind: vehicle.unit === "h" ? "MAQUINAS" : "CAMIONES", scheduleLabel: label,
      equipmentText: vehicle.code, vehicleId: vehicle.id, equipmentMatch: "linked", worksiteText: vehicle.worksite, worksiteId: vehicle.worksiteId, reading: job.reading,
      doneCount: done, notDoneCount: missed, notApplicableCount: count("no_aplica"), compliance: Number((done / (done + missed)).toFixed(4)), mechanic,
      observations: missed > 0 ? choose(`${id}-motivo`, NOT_DONE) : "Sin observaciones.", itemsNotDone: results.filter((item) => item.result === "no_realizado").map((item) => item.itemName),
      filtersPhotoUrl: backing < 0.92 ? link("filtros") : null, stickerPhotoUrl: backing < 0.8 ? link("adhesivo") : null,
      fields: [{ header: "EQUIPO", value: vehicle.code }, { header: "PAUTA", value: label }, { header: "FECHA", value: day }, { header: "MECANICO", value: mechanic }],
      importedBy: context.actors.adminUserId, importedAt: stamp(at(FORMS_CUTOVER_DATE, 9)),
    }
    if (old >= 0) {
      await tx.delete(schema.mantHistoricalScheduleItems).where(eq(schema.mantHistoricalScheduleItems.checkSourceKey, id))
      await tx.update(schema.mantHistoricalScheduleChecks).set(row).where(eq(schema.mantHistoricalScheduleChecks.sourceKey, id))
      run.saved += 1
    } else rows.push(row)
    items.push(...results)
  }
  await insert(run, rows, (chunk) => tx.insert(schema.mantHistoricalScheduleChecks).values(chunk).onConflictDoNothing().returning({ id: schema.mantHistoricalScheduleChecks.sourceKey }))
  await insert(run, items, (chunk) => tx.insert(schema.mantHistoricalScheduleItems).values(chunk).onConflictDoNothing().returning({ id: schema.mantHistoricalScheduleItems.sourceKey }))
}

/** Los trabajos del formulario anterior: las mismas preventivas y las fallas de cada mes. */
async function saveFormWorks(run: Run, jobs: Preventive[]): Promise<void> {
  const { tx, context, vehicles } = run
  let position = 1
  const rowOf = (id: string, vehicle: Vehicle, t: number, action: Action, work: Task) => {
    const [entry, exit] = [dayOf(t), addDaysToPlainDate(dayOf(t), work.days)]
    const outside = run.workshops.filter((row) => row.kind === "externo")
    const external = work.days >= 3 && outside.length > 0 && luck(`${id}-taller`) < 0.6 ? choose(`${id}-cual`, outside).name : "NO"
    position += 1
    return {
      sourceKey: id, fingerprint: shortHash(`${id}-${entry}`), sourceFile: "Registro de mantenciones 2026 (dev).xlsx", sourceSheet: "Respuestas de formulario 1", sourceRow: position,
      submittedAt: `${exit} 18:05:00`, worksiteText: vehicle.worksite, worksiteId: vehicle.worksiteId, equipmentText: vehicle.code, vehicleId: vehicle.id, equipmentMatch: "linked",
      orderText: String(4_100 + between(id, 0, 899)), kindText: action.toUpperCase(), actionType: action, readingText: formatNumber(readingAt(vehicle, t)),
      description: `${work.ask} ${work.done}`, entryDate: entry, exitDate: exit, hoursText: String(work.hours), laborHours: work.hours, downtimeDays: work.days, specialties: [work.specialty],
      fields: [
        { header: "CONDUCTOR", value: run.stored.drivers.length > 0 ? choose(`${id}-conductor`, run.stored.drivers).name : "" },
        { header: "MECANICO", value: choose(`${id}-mecanico`, MECHANICS) }, { header: "TALLER EXTERNO", value: external },
      ],
      importedBy: context.actors.adminUserId, importedAt: stamp(at(FORMS_CUTOVER_DATE, 9)),
    }
  }

  const own = vehicles.filter((vehicle) => vehicle.own)
  const rows = jobs.map((job) => rowOf(`dev-mant-trabajo-${job.vehicle.id.slice(-5)}-${job.milestone}`, job.vehicle, job.t, "preventiva", preventiveTask(job)))
  for (let month = HISTORY_FROM.slice(0, 7); own.length > 0 && `${month}-28` < FORMS_CUTOVER_DATE; month = addDaysToPlainDate(`${month}-28`, 5).slice(0, 7)) {
    for (let nth = 0; nth < between(`${month}-trabajos`, 13, 19); nth += 1) {
      const id = `dev-mant-falla-${month}-${nth + 1}`
      const vehicle = own[Math.floor(luck(`${id}-equipo`) ** 1.4 * own.length)]!
      const t = inShift(at(`${month}-${String(between(`${id}-dia`, 1, 27)).padStart(2, "0")}`, 9 + luck(id) * 8))
      rows.push(rowOf(id, vehicle, t, "correctiva", faultFor(vehicle, id, nth)))
    }
  }
  await insert(run, rows.filter((row) => row.entryDate < FORMS_CUTOVER_DATE),
    (chunk) => tx.insert(schema.mantHistoricalRecords).values(chunk).onConflictDoNothing().returning({ id: schema.mantHistoricalRecords.sourceKey }))

  const byId = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]))
  for (const old of run.stored.demoWorks) {
    const vehicle = byId.get(old.vehicle_id)
    if (!vehicle) continue
    const { sourceKey, ...row } = rowOf(old.id, vehicle, at(old.day, 10), "correctiva", faultFor(vehicle, old.id, 5))
    await tx.update(schema.mantHistoricalRecords).set(row).where(eq(schema.mantHistoricalRecords.sourceKey, sourceKey))
    run.saved += 1
  }
}

/* ── Módulo ─────────────────────────────────────────────────────────────── */

async function seedHistory(run: Run): Promise<void> {
  await seedCatalog(run)
  const byId = new Map(run.vehicles.map((vehicle) => [vehicle.id, vehicle]))
  const { signed, forms } = await planChains(run)
  const monthly = planMonthly(run)
  /** En orden de fecha: los folios de cada faena salen correlativos. */
  const steps: { t: number; save: () => Promise<void> }[] = []

  for (const { id, job, first, doubtful } of signed) {
    const task = preventiveTask(job)
    const order: Order = { id: `dev-mant-ot-${job.vehicle.id.slice(-5)}-${job.milestone}`, vehicle: job.vehicle, entry: Math.max(at(job.day, 8), job.t - 3 * HOUR), status: "cerrada", action: "preventiva", task, job }
    const ordered = isOver(run, order) && !doubtful && (job.day < FORMS_CUTOVER_DATE || luck(order.id) < 0.35)
    steps.push({
      t: ordered ? timesOf(order).requested : job.t,
      save: async () => {
        if (ordered) await saveOrder(run, order)
        await savePreventive(run, id, job, { first, doubtful }, ordered ? order : undefined)
      },
    })
  }
  for (const [id, old] of run.orders) {
    const vehicle = byId.get(old.vehicleId)
    if (!vehicle || (old.text !== DEMO_ORDER && !old.text?.startsWith("Falla de demostración"))) continue
    const plan = old.status === "anulada" ? undefined : OLD_ORDERS[id]
    if (!plan) { steps.push({ t: 0, save: () => retextOrder(run, id, vehicle) }); continue }
    const work = faultFor(vehicle, id, 2)
    monthly.orders.push({
      id, vehicle, entry: inShift(at(addDaysToPlainDate(dayOf(run.now), -plan[1]), 9)), status: plan[0], action: "correctiva",
      task: { ...work, days: Math.min(work.days, plan[0] === "trabajo_terminado" ? 2 : 3) },
    })
  }
  for (const order of monthly.orders) steps.push({ t: timesOf(order).requested, save: () => saveOrder(run, order) })
  for (const [id, old] of run.records) {
    const vehicle = byId.get(old.vehicleId)
    if (!vehicle || old.notes !== DEMO_CORRECTIVE) continue
    monthly.correctives.push({ id, vehicle, t: inShift(at(old.day, 9 + luck(id) * 8)), task: faultFor(vehicle, id, 1) })
  }
  for (const { id, vehicle, t, task } of monthly.correctives) steps.push({ t, save: () => saveCorrective(run, id, vehicle, t, task) })

  for (const step of steps.sort((a, b) => a.t - b.t)) await step.save()
  await saveForms(run, forms)
  await saveFormWorks(run, forms)
}

export async function seedMantencionHistoria(context: SeedContext): Promise<SeedResult> {
  if (!context.apply) return { domain: DOMAIN, inserted: 0, skipped: 0, notes: ["Planificado."] }
  const { sql } = context
  const vehicles = await loadVehicles(context)
  if (vehicles.length === 0) return { domain: DOMAIN, inserted: 0, skipped: 0, notes: ["Sin equipos con ficha de Mantención y medidor sembrado."] }

  const records = await sql<{ id: string; folio: string | null; notes: string | null; day: string; vehicleId: string }[]>`
    select id, folio, notes, work_date as day, vehicle_id "vehicleId" from mant_records order by id`
  const orders = await sql<{ id: string; folio: string; text: string | null; status: string; vehicleId: string }[]>`
    select id, folio, coalesce(repair_description, observations) as text, status, vehicle_id "vehicleId" from mant_work_orders order by id`
  const stored: Stored = {
    drivers: await sql`select id, name from mant_drivers where is_active order by name_key`,
    preventives: await sql`
      select r.id, r.vehicle_id, r.work_date as day, r.notes, coalesce(m.covered, m.due) milestone, m.basis
      from mant_records r left join mant_record_milestones m on m.record_id = r.id where r.kind = 'P' order by r.id`,
    forms: await sql`select source_key id, vehicle_id, performed_on as day, mechanic from mant_historical_schedule_checks order by source_key`,
    demoWorks: await sql`
      select source_key id, vehicle_id, entry_date as day from mant_historical_records
      where source_key like 'dev-historical-%' and description like 'Trabajo histórico de demostración%' order by source_key`,
  }
  const inserted = await context.db.transaction(async (tx) => {
    const run: Run = {
      context, tx, now: context.today.getTime(), saved: 0, vehicles, stored, workTypes: new Map(), workshops: [],
      records: new Map(records.map((row) => [row.id, row])), orders: new Map(orders.map((row) => [row.id, row])),
    }
    await seedHistory(run)
    // Las fotos de demostración de una correctiva venían como «filtros» o «adhesivo».
    run.saved += (await tx.update(schema.mantRecordPhotos).set({ kind: "correctiva" })
      .where(and(like(schema.mantRecordPhotos.recordId, "dev-mant-record-%"), ne(schema.mantRecordPhotos.kind, "correctiva")))
      .returning({ id: schema.mantRecordPhotos.id })).length
    return run.saved
  })
  return { domain: DOMAIN, inserted, skipped: 0, notes: [] }
}
