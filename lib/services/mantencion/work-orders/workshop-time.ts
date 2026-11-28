import { and, asc, inArray } from "drizzle-orm"
import { db } from "@/db"
import { mantWorkOrderEvents } from "@/db/schema"
import { daysBetween } from "@/lib/mantencion/readings"
import { todayInChile } from "@/lib/utils"

/**
 * Tiempo en taller de una OT (OT-2). Una OT puede entrar, salir, volver por un rechazo o una reapertura y salir
 * otra vez. Las columnas `workshop_entry_at` y `workshop_exit_at` guardan sólo el último par: el ingreso original se
 * conserva y la salida nueva se resta de él, así que el tiempo que el equipo pasó operando entre la primera salida y
 * el rechazo contaba como taller. Aquí el tiempo se mide como suma de TRAMOS, uno por ciclo, a partir de los eventos.
 */

/** Eventos que abren o cierran un tramo en taller. */
export const WORKSHOP_EVENT_TYPES = ["started", "entry_updated", "finished", "rejected", "reopened"] as const

/** Un tramo: desde que el equipo entra hasta que sale. `endAt` `null` = sigue en taller. */
export interface WorkshopSpell {
  startAt: Date
  endAt: Date | null
}

/** Lo que el cálculo lee de un evento. `createdAt` llega como texto de la base; `changeSet` es el JSON del evento. */
export interface WorkshopEventRow {
  type: string
  createdAt: string | Date
  changeSet: unknown
}

/** Lo que el cálculo lee de la OT: el estado y las columnas, sólo como respaldo si no hay eventos. */
export interface WorkshopOtFacts {
  status: string
  workshopEntryAt: string | Date | null
  workshopExitAt: string | Date | null
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

function dateOf(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null
  const date = value instanceof Date ? value : new Date(String(value))
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Tramos de la OT en taller, en el orden de sus eventos (`created_at`, `id`):
 * - `started` abre el primero con el ingreso que guardó (`changeSet.workshopEntryAt`);
 * - `entry_updated` corrige el ingreso del tramo abierto (`changeSet.after.workshopEntryAt`);
 * - `rejected` y `reopened` devuelven el equipo a taller: abren un tramo nuevo desde ese momento;
 * - `finished` cierra el tramo abierto con la salida que guardó (`changeSet.exitAt`).
 * Lo que pasa entre una salida y la devolución (el equipo ya operando) NO es tiempo en taller.
 * Sin eventos (OT anteriores al historial) queda un tramo con las columnas de la OT, como antes.
 */
export function workshopSpells(events: readonly WorkshopEventRow[], ot: WorkshopOtFacts): WorkshopSpell[] {
  const spells: WorkshopSpell[] = []
  let open: WorkshopSpell | null = null
  for (const event of events) {
    const data = asRecord(event.changeSet)
    if (event.type === "started") {
      open = { startAt: dateOf(data.workshopEntryAt) ?? dateOf(event.createdAt) ?? new Date(0), endAt: null }
      spells.push(open)
    } else if (event.type === "entry_updated") {
      const entryAt = dateOf(asRecord(data.after).workshopEntryAt)
      if (open && entryAt) open.startAt = entryAt
    } else if (event.type === "rejected" || event.type === "reopened") {
      open = { startAt: dateOf(event.createdAt) ?? new Date(0), endAt: null }
      spells.push(open)
    } else if (event.type === "finished") {
      if (open) open.endAt = dateOf(data.exitAt) ?? dateOf(event.createdAt)
      open = null
    }
  }
  if (spells.length > 0) return spells
  const entryAt = dateOf(ot.workshopEntryAt)
  return entryAt ? [{ startAt: entryAt, endAt: dateOf(ot.workshopExitAt) }] : []
}

/** Horas de los tramos dentro de `[periodStart, periodEnd)`; un tramo abierto cuenta hasta `now`. Sin período: 0. */
export function workshopHoursWithin(
  spells: readonly WorkshopSpell[],
  period: { start: Date; end: Date } | null,
  now: Date,
): number {
  if (!period) return 0
  let total = 0
  for (const spell of spells) {
    const end = Math.min((spell.endAt ?? now).getTime(), period.end.getTime())
    const start = Math.max(spell.startAt.getTime(), period.start.getTime())
    if (end > start) total += (end - start) / 3_600_000
  }
  return total
}

/** Horas completas de los tramos cerrados (ingreso → salida de cada ciclo): base del MTTR. */
export function closedWorkshopHours(spells: readonly WorkshopSpell[]): number {
  return spells.reduce((total, spell) => (spell.endAt ? total + (spell.endAt.getTime() - spell.startAt.getTime()) / 3_600_000 : total), 0)
}

/**
 * Días en taller: la suma de los días calendario (hora de Chile) de cada tramo. Un tramo abierto cuenta hasta
 * `today`. `null` si la OT nunca entró.
 */
export function workshopDays(spells: readonly WorkshopSpell[], today: string = todayInChile()): number | null {
  if (spells.length === 0) return null
  return spells.reduce((total, spell) => {
    const startDay = todayInChile(spell.startAt)
    const endDay = spell.endAt ? todayInChile(spell.endAt) : today
    return total + Math.max(0, daysBetween(startDay, endDay))
  }, 0)
}

/**
 * Eventos de tramo de varias OT, en el orden de la base. Un lote por consulta: el llamador
 * arma los tramos con `workshopSpells` sin una consulta por OT.
 */
export async function loadWorkshopEvents(workOrderIds: readonly string[]): Promise<Map<string, WorkshopEventRow[]>> {
  const byOt = new Map<string, WorkshopEventRow[]>()
  if (workOrderIds.length === 0) return byOt
  const rows = await db
    .select({
      workOrderId: mantWorkOrderEvents.workOrderId,
      type: mantWorkOrderEvents.type,
      createdAt: mantWorkOrderEvents.createdAt,
      changeSet: mantWorkOrderEvents.changeSet,
    })
    .from(mantWorkOrderEvents)
    .where(and(inArray(mantWorkOrderEvents.workOrderId, [...workOrderIds]), inArray(mantWorkOrderEvents.type, [...WORKSHOP_EVENT_TYPES])))
    .orderBy(asc(mantWorkOrderEvents.createdAt), asc(mantWorkOrderEvents.id))
  for (const row of rows) {
    const list = byOt.get(row.workOrderId) ?? []
    list.push({ type: row.type, createdAt: row.createdAt, changeSet: row.changeSet })
    byOt.set(row.workOrderId, list)
  }
  return byOt
}
