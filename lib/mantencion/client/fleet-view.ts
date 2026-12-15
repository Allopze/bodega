import type { CatalogEquipment, MantCatalog } from "../contracts"
import { nameKey } from "../normalize"
import { currentReading, daysBetween } from "../readings"
import { equipmentStatus, newerPreventive, NEXT_THRESHOLD, WORKSHOP_UPDATE_DAYS, type PreventiveRef } from "../status"
import type { MantEquipmentStatus, MantReading, MantScheduleSnapshot } from "../types"
import { todayInChile } from "@/lib/utils"
import { equipmentFromWorkOrder, recordApplies } from "./ot-model"
import type { QueueItem, QueueRecordItem, StoredCatalog } from "./types"

/**
 * Lo que el teléfono sabe de la flota, sin servidor: el catálogo bajado más lo
 * que el propio teléfono registró y todavía no envió. Sin esa capa, una segunda
 * preventiva hecha sin señal se validaría contra una lectura vieja y «Le toca
 * mantención» seguiría mostrando un equipo que ya se mantuvo.
 */

export interface FleetRow {
  eq: CatalogEquipment
  schedule: MantScheduleSnapshot | null
  status: MantEquipmentStatus
  readings: MantReading[]
  initial: MantReading | null
  recentPreventives: PreventiveRef[]
  /**
   * La cadena de hitos del equipo (UI-PAN-6): el mayor hito cubierto —el del catálogo más lo que el propio teléfono registró y
   * aún no envió— y si está sin resolver (su preventiva más reciente está por confirmar, o el dato no llegó: el estado usa la
   * regla vieja, marcado).
   */
  chain: { covered: number | null; unresolved: boolean }
  /** Su faena es una de las del usuario. */
  mine: boolean
}

export interface WorkshopEntry {
  vehicleId: string
  recordId: string
  /** OT que tiene el equipo en taller; `null` si lo detuvo una correctiva. */
  workOrderId: string | null
  worksiteId: string
  equipmentCode: string
  equipmentPlate: string
  folio: string | null
  entryDate: string | null
  lastActivityDate: string
  stale: boolean
  daysStopped: number | null
}

/**
 * En taller por una orden de trabajo: su ingreso y su salida se registran en la OT,
 * no con «Sigue en taller» / «Ya salió» (que son de la correctiva). Manda
 * `workOrderId`; el folio `OT-…` es el respaldo de un catálogo guardado antes del
 * formato 4, que no traía el campo.
 */
export function isWorkOrderEntry(entry: Pick<WorkshopEntry, "workOrderId" | "folio">): boolean {
  return entry.workOrderId !== null || (entry.folio?.startsWith("OT-") ?? false)
}

/** El id con el que se abre la OT de un equipo en taller (con caché vieja, el de la OT es el `recordId`). */
export function workshopWorkOrderId(entry: Pick<WorkshopEntry, "workOrderId" | "recordId">): string {
  return entry.workOrderId ?? entry.recordId
}

/**
 * Registros del propio teléfono que todavía cuentan: ni rechazados, ni enviados
 * que el catálogo ya refleja, ni anulados por jefatura (`recordApplies`).
 */
export function localRecords(queue: readonly QueueItem[], catalog: MantCatalog | null | undefined): QueueRecordItem[] {
  return queue.filter((item): item is QueueRecordItem => item.type === "record" && recordApplies(item, catalog))
}

export function allEquipment(stored: StoredCatalog | null): CatalogEquipment[] {
  if (!stored) return []
  const mine = stored.catalog.equipment
  const seen = new Set(mine.map((eq) => eq.id))
  const others = (stored.others?.equipment ?? []).filter((eq) => !seen.has(eq.id))
  for (const eq of others) seen.add(eq.id)
  // Equipos que sólo conocemos por una OT (de otra faena, con el catálogo liviano aún sin bajar): se puede registrar trabajo igual.
  const fromOrders: CatalogEquipment[] = []
  for (const ot of stored.catalog.workOrders ?? []) {
    if (seen.has(ot.vehicleId)) continue
    seen.add(ot.vehicleId)
    fromOrders.push(equipmentFromWorkOrder(ot))
  }
  return [...mine, ...others, ...fromOrders]
}

export function schedulesById(catalog: MantCatalog | null | undefined): Map<string, MantScheduleSnapshot> {
  return new Map((catalog?.schedules ?? []).map((schedule) => [schedule.id, schedule]))
}

/**
 * `nextThreshold` es el umbral de «Próxima» como fracción (0,15 = 15 %), el ajuste `mant.next_threshold_pct`. El
 * teléfono no lee la base: lo recibe de quien arma las filas y, sin él, cae al valor por defecto de `NEXT_THRESHOLD`
 * para que una versión vieja del catálogo no cambie el semáforo.
 */
export function buildRow(
  eq: CatalogEquipment,
  schedule: MantScheduleSnapshot | null,
  queue: readonly QueueRecordItem[],
  worksiteIds: ReadonlySet<string>,
  nextThreshold: number = NEXT_THRESHOLD,
): FleetRow {
  const mine = queue.filter((item) => item.summary.vehicleId === eq.id)
  const initial: MantReading | null = eq.initialReading ? { value: eq.initialReading.value, date: eq.initialReading.date, source: "Lectura inicial" } : null
  const readings: MantReading[] = eq.readings.map((reading) => ({ value: reading.value, date: reading.date, source: reading.source }))
  const recentPreventives: PreventiveRef[] = [...eq.recentPreventives]
  let lastPreventive = eq.lastPreventive
  // Un catálogo anterior al formato 10 no trae la cadena: con una preventiva que manda, el hito se desconoce.
  const chain = { covered: eq.milestone?.covered ?? null, unresolved: eq.milestone ? eq.milestone.unresolved : eq.lastPreventive !== null }
  for (const item of mine) {
    readings.push({ value: item.summary.reading, date: item.summary.workDate, source: item.folio ?? "registro pendiente de envío" })
    if (item.summary.kind === "P" && item.summary.intervalValue != null) {
      const milestone = item.summary.milestone ?? null
      const ref = { reading: item.summary.reading, date: item.summary.workDate, intervalValue: item.summary.intervalValue, milestone }
      recentPreventives.push({ id: item.id, folio: item.folio, ...ref })
      lastPreventive = newerPreventive(lastPreventive, ref)
      // Una cola de la app anterior (sin hito) deja la cadena sin resolver; una con hito la avanza.
      if (milestone === null) chain.unresolved = true
      else chain.covered = Math.max(chain.covered ?? 0, milestone)
    }
  }

  const status: MantEquipmentStatus = mine.length > 0 && schedule
    ? equipmentStatus({ retired: false, intervals: schedule.intervals, cyclic: schedule.cyclic, readings, initial, lastPreventive, coveredMilestone: chain.covered, milestoneUnresolved: chain.unresolved }, { nextThreshold })
    : {
        state: eq.state,
        currentReading: currentReading(readings, initial),
        nextReading: eq.nextReading,
        remaining: eq.remaining,
        nextIntervalValue: eq.nextIntervalValue,
        lastPreventive,
        milestone: chain.covered,
        milestoneUnresolved: chain.unresolved,
      }
  return { eq, schedule, status, readings, initial, recentPreventives, chain, mine: worksiteIds.has(eq.worksiteId) }
}

export function buildRows(
  stored: StoredCatalog | null,
  queue: readonly QueueItem[],
  nextThreshold: number = NEXT_THRESHOLD,
): FleetRow[] {
  if (!stored) return []
  const schedules = schedulesById(stored.catalog)
  const worksiteIds = new Set(stored.catalog.user.worksiteIds)
  const local = localRecords(queue, stored.catalog)
  return allEquipment(stored).map((eq) => buildRow(eq, eq.scheduleId ? schedules.get(eq.scheduleId) ?? null : null, local, worksiteIds, nextThreshold))
}

/** «KA-140 · SGCP-84», o sólo el código cuando el equipo no tiene patente propia. */
export function equipmentLabel(eq: Pick<CatalogEquipment, "code" | "plate">): string {
  return eq.code === eq.plate ? eq.code : `${eq.code} · ${eq.plate}`
}

/** Lo que se lee donde de un registro sólo quedó un identificador interno. Nunca el id. */
export const EQUIPMENT_WITHOUT_DATA = "Equipo sin datos"

/**
 * Un id de la plataforma es un nanoid: 21 caracteres de `A-Za-z0-9_-`. Un código o una patente
 * («KA-140», «SGCP-84») nunca lo parece; se exige además mayúscula Y minúscula, porque un código
 * legítimo de 21 caracteres («CAMIONETA-DE-APOYO-01») es todo en mayúsculas.
 */
const INTERNAL_ID_SHAPE = /^(?=.*[a-z])(?=.*[A-Z])[A-Za-z0-9_-]{21}$/

export function looksLikeInternalId(value: string): boolean {
  return INTERNAL_ID_SHAPE.test(value)
}

/**
 * Código y patente para mostrar de un registro que guardó su propia foto del equipo («snapshot»).
 *
 * Esa foto puede traer el id del equipo en vez de su código (datos de demostración, importaciones
 * viejas): se resuelve contra el equipo vigente del catálogo y, si no está, se queda con lo que sí
 * sea un código o una patente. Si no queda nada legible, «Equipo sin datos»: un id crudo no le dice
 * nada al mecánico.
 */
export function displayableEquipment(
  code: string,
  plate: string,
  byId: ReadonlyMap<string, Pick<CatalogEquipment, "code" | "plate">>,
): { code: string; plate: string } {
  const current = byId.get(code) ?? byId.get(plate)
  if (current) return { code: current.code, plate: current.plate }
  const usable = (value: string) => value.trim() !== "" && !looksLikeInternalId(value)
  if (usable(code) && usable(plate)) return { code, plate }
  if (usable(code)) return { code, plate: code }
  if (usable(plate)) return { code: plate, plate }
  return { code: EQUIPMENT_WITHOUT_DATA, plate: EQUIPMENT_WITHOUT_DATA }
}

/** Clave de búsqueda: sin tildes, mayúsculas ni separadores («ka140» encuentra «KA-140»). */
export function searchKey(value: string): string {
  return nameKey(value).replace(/[\s\-·._]/g, "")
}

const DUE_RANK: Partial<Record<MantEquipmentStatus["state"], number>> = { vencida: 0, proxima: 1 }

function urgency(row: FleetRow): number {
  const base = row.schedule ? Math.min(...row.schedule.intervals) : 1
  return (row.status.remaining ?? 0) / base
}

/** Vencidos y próximos primero (los más atrasados antes), después el resto por código. */
export function sortForPicking(rows: FleetRow[]): FleetRow[] {
  return [...rows].sort((a, b) => {
    const ra = DUE_RANK[a.status.state] ?? 9
    const rb = DUE_RANK[b.status.state] ?? 9
    if (ra !== rb) return ra - rb
    if (ra < 9) return urgency(a) - urgency(b)
    return a.eq.code.localeCompare(b.eq.code, "es")
  })
}

export function filterForPicking(rows: FleetRow[], options: { scope: "mine" | "all"; query: string }): FleetRow[] {
  const query = searchKey(options.query)
  const visible = rows.filter((row) => {
    if (options.scope === "mine" && !row.mine) return false
    if (!query) return true
    return searchKey(`${row.eq.code}${row.eq.plate}${row.eq.brandName}${row.eq.model ?? ""}${row.eq.typeName}`).includes(query)
  })
  return sortForPicking(visible)
}

/** «Le toca mantención»: vencidos y próximos de las faenas del usuario. */
export function dueRows(rows: FleetRow[], limit = 5): FleetRow[] {
  return sortForPicking(rows.filter((row) => row.mine && (row.status.state === "vencida" || row.status.state === "proxima"))).slice(0, limit)
}

/**
 * Equipos en taller de las faenas del usuario, con lo que el propio teléfono ya
 * hizo encima: una actualización «salió» lo saca de la lista, una «sigue» le
 * quita el aviso de «Toca actualizar», y una correctiva recién firmada con el
 * equipo en taller aparece aunque todavía no llegue al servidor. Una correctiva
 * ya enviada sólo cuenta mientras el catálogo no la refleje: si la web ya
 * registró la salida, el equipo no reaparece en taller (APPN-2).
 */
export function workshopEntries(rows: FleetRow[], queue: readonly QueueItem[], catalog: MantCatalog | null | undefined, today: string = todayInChile()): WorkshopEntry[] {
  const entries = new Map<string, WorkshopEntry>()
  for (const row of rows) {
    const w = row.eq.workshop
    if (!w || !row.mine) continue
    entries.set(w.recordId, {
      vehicleId: row.eq.id, recordId: w.recordId, workOrderId: w.workOrderId ?? null, worksiteId: row.eq.worksiteId,
      equipmentCode: row.eq.code, equipmentPlate: row.eq.plate, folio: w.folio, entryDate: w.entryDate,
      lastActivityDate: w.lastActivityDate, stale: w.stale,
      daysStopped: w.entryDate ? Math.max(0, daysBetween(w.entryDate, today)) : w.daysStopped,
    })
  }
  const rowByVehicle = new Map(rows.map((row) => [row.eq.id, row]))
  for (const item of localRecords(queue, catalog)) {
    const { summary } = item
    if (!summary.inWorkshop || entries.has(item.id)) continue
    const row = rowByVehicle.get(summary.vehicleId)
    if (!row?.mine) continue
    entries.set(item.id, {
      vehicleId: summary.vehicleId, recordId: item.id, workOrderId: null, worksiteId: row.eq.worksiteId,
      equipmentCode: summary.equipmentCode, equipmentPlate: summary.equipmentPlate, folio: item.folio,
      entryDate: summary.workshopEntryDate, lastActivityDate: summary.workDate, stale: false,
      daysStopped: summary.workshopEntryDate ? Math.max(0, daysBetween(summary.workshopEntryDate, today)) : null,
    })
  }
  const updates = queue.filter((item) => item.type === "workshop" && item.status !== "rejected").sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  for (const item of updates) {
    if (item.type !== "workshop") continue
    const entry = entries.get(item.payload.recordId)
    if (!entry) continue
    if (item.payload.kind === "salio") { entries.delete(item.payload.recordId); continue }
    const activity = todayInChile(new Date(item.payload.createdAt))
    entry.lastActivityDate = activity > entry.lastActivityDate ? activity : entry.lastActivityDate
    entry.stale = daysBetween(entry.lastActivityDate, today) > WORKSHOP_UPDATE_DAYS
  }
  return [...entries.values()].sort((a, b) => a.equipmentCode.localeCompare(b.equipmentCode, "es"))
}
