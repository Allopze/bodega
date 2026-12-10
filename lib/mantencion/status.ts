import { currentReading, daysBetween } from "./readings"
import { nextMilestone, serviceOfMilestone } from "./milestones"
import { baseInterval, legacyPointForReading } from "./schedule"
import type { MantEquipmentState, MantEquipmentStatus, MantPreventiveSummary, MantReading } from "./types"

/**
 * Estado de mantención, preventivas duplicadas y equipos en taller (reglas 6, 7
 * y 11). Todo recibe sólo registros VIGENTES.
 */

/**
 * Umbral de «Próxima» por defecto: falta ≤ 15 % del intervalo base.
 *
 * Es el valor de respaldo de `equipmentStatus` cuando el llamador no pasa el
 * ajuste `mant.next_threshold_pct` (`lib/settings/maintenance.ts`). Los
 * servicios de servidor lo leen y lo pasan; el cliente lo recibe por props.
 */
export const NEXT_THRESHOLD = 0.15

/** Opciones del cálculo. `nextThreshold` es una fracción: 0,15 = 15 % del intervalo base. */
export interface StatusOptions {
  /** Umbral de «Próxima» como fracción del intervalo base. Por defecto, `NEXT_THRESHOLD`. */
  nextThreshold?: number
}

export interface StatusInput {
  retired: boolean
  /** Intervalos activos de la pauta asignada; `null` = sin pauta. */
  intervals: readonly number[] | null
  /** Pauta cíclica (ver `legacyPointForReading`). */
  cyclic?: boolean
  readings: readonly MantReading[]
  initial: MantReading | null
  /**
   * La preventiva más reciente entre la última firmada vigente y la declarada anterior a la
   * plataforma (`newerPreventive`).
   */
  lastPreventive: MantPreventiveSummary | null
  /**
   * El mayor hito cubierto por las preventivas vigentes y la declarada (UI-PAN-6). `null` o ausente
   * con una preventiva que manda = la cadena de hitos no se conoce: se usa la regla vieja, marcada.
   */
  coveredMilestone?: number | null
  /** La preventiva más reciente está «por confirmar»: tampoco se confía en `coveredMilestone`. */
  milestoneUnresolved?: boolean
}

/**
 * La más reciente de dos preventivas: por fecha y, si empatan, por lectura. La misma regla para la
 * firmada contra la declarada (servidor) y para la de la cola de la app contra la del catálogo.
 */
export function newerPreventive<T extends { date: string; reading: number }>(a: T | null, b: T | null): T | null {
  if (!a) return b
  if (!b) return a
  return b.date > a.date || (b.date === a.date && b.reading > a.reading) ? b : a
}

/**
 * Regla 6 (UI-PAN-6, 2026-11-30: la pendiente se hace siempre).
 * - próxima = el hito siguiente al mayor cubierto por las preventivas vigentes y la declarada
 *   (`coveredMilestone`, un dato guardado: no se deduce de la lectura), y su intervalo es el
 *   servicio de ese hito;
 * - si la cadena de hitos no está resuelta (`milestoneUnresolved`, o hay una preventiva que manda
 *   y ningún hito conocido) se usa la regla vieja —el punto redondeado de la lectura— y el estado
 *   sale marcado `milestoneUnresolved`, para que el equipo no desaparezca de la lista mientras
 *   jefatura confirma el hito (decisión 4A);
 * - sin ninguna preventiva: si la lectura todavía no llega al primer servicio (equipo nuevo), la
 *   próxima es la base; si ya pasó, el estado es `sin_preventiva` y no se calcula la próxima. Antes
 *   se suponía (piso(lectura / base) + 1) × base, un «al día» sin respaldo (Trinorma, 2026-11-21);
 * - falta = próxima − lectura; vencida si ≤ 0, próxima si ≤ el umbral de la base
 *   (`options.nextThreshold`, 15 % por defecto: el ajuste `mant.next_threshold_pct`).
 */
export function equipmentStatus(input: StatusInput, options: StatusOptions = {}): MantEquipmentStatus {
  const current = currentReading(input.readings, input.initial)
  const empty = { currentReading: current, nextReading: null, remaining: null, nextIntervalValue: null, lastPreventive: input.lastPreventive }
  if (input.retired) return { state: "baja", ...empty }
  if (!input.intervals || input.intervals.length === 0) return { state: "sin_pauta", ...empty }
  if (!current) return { state: "sin_lecturas", ...empty }

  const base = baseInterval(input.intervals)
  if (!input.lastPreventive && current.value >= base) return { state: "sin_preventiva", ...empty }
  const covered = input.coveredMilestone ?? null
  const resolved = Boolean(input.lastPreventive) && !input.milestoneUnresolved && covered !== null
  let nextReading: number
  let nextIntervalValue: number
  if (!input.lastPreventive) {
    nextReading = base
    nextIntervalValue = serviceOfMilestone(input.intervals, input.cyclic, nextReading)
  } else if (resolved) {
    nextReading = nextMilestone(base, covered!)
    nextIntervalValue = serviceOfMilestone(input.intervals, input.cyclic, nextReading)
  } else {
    nextReading = legacyPointForReading(input.intervals, input.lastPreventive.reading, input.cyclic).point + base
    nextIntervalValue = legacyPointForReading(input.intervals, nextReading, input.cyclic).intervalValue
  }
  const remaining = nextReading - current.value
  const threshold = options.nextThreshold ?? NEXT_THRESHOLD
  const state: MantEquipmentState = remaining <= 0 ? "vencida" : remaining <= base * threshold ? "proxima" : "al_dia"
  return {
    state,
    currentReading: current,
    nextReading,
    remaining,
    nextIntervalValue,
    lastPreventive: input.lastPreventive,
    milestone: resolved ? covered : null,
    milestoneUnresolved: Boolean(input.lastPreventive) && !resolved,
  }
}

/** Orden por defecto de la lista de equipos (§10): vencida → próxima → sin preventiva → al día → sin lecturas → sin pauta → baja. */
export function stateRank(state: MantEquipmentState): number {
  return ["vencida", "proxima", "sin_preventiva", "al_dia", "sin_lecturas", "sin_pauta", "baja"].indexOf(state)
}

export interface PreventiveRef {
  id: string
  folio: string | null
  reading: number
  date: string
  intervalValue: number
}

/**
 * Regla 7: hay otra preventiva vigente del mismo equipo y el mismo intervalo
 * hace 7 días o menos, o a menos del 10 % de la base en lectura. Devuelve la
 * anterior para enlazarla; el mecánico puede continuar.
 */
export function findDuplicatePreventive(input: {
  previous: readonly PreventiveRef[]
  intervalValue: number
  reading: number
  workDate: string
  base: number
  excludeId?: string
}): PreventiveRef | null {
  for (const record of input.previous) {
    if (record.id === input.excludeId || record.intervalValue !== input.intervalValue) continue
    const closeInTime = Math.abs(daysBetween(record.date, input.workDate)) <= 7
    const closeInReading = Math.abs(record.reading - input.reading) < input.base * 0.1
    if (closeInTime || closeInReading) return record
  }
  return null
}

/** Cada cuántos días se pide actualizar el estado de un equipo en taller (regla 11). */
export const WORKSHOP_UPDATE_DAYS = 2

export interface WorkshopInput {
  inWorkshop: boolean
  entryDate: string | null
  /** Fecha del trabajo de la correctiva. */
  workDate: string
  /** Actualizaciones ordenadas o no; se usan las fechas `YYYY-MM-DD` de creación. */
  updates: ReadonlyArray<{ kind: "sigue" | "salio"; createdDate: string; exitDate: string | null }>
}

export interface WorkshopState {
  inWorkshop: boolean
  /** Sigue en taller y su última novedad tiene más de 2 días. */
  stale: boolean
  lastActivityDate: string
  exitDate: string | null
  /** Ingreso → salida, o hasta hoy si sigue en taller; `null` sin fecha de ingreso. */
  daysStopped: number | null
}

/** Regla 11. `today` es `todayInChile()` del llamador, para que la función sea pura. */
export function workshopState(input: WorkshopInput, today: string): WorkshopState {
  // Gana la salida MÁS ANTIGUA: con dos filas `salio` (corrección manual o
  // importación) la fecha no puede depender del orden en que llegan las filas.
  // El `sort` es estable, así que en el mismo día decide el orden de inserción.
  const exit = [...input.updates]
    .sort((a, b) => (a.createdDate < b.createdDate ? -1 : a.createdDate > b.createdDate ? 1 : 0))
    .find((update) => update.kind === "salio")
  const lastActivityDate = input.updates.reduce((max, update) => (update.createdDate > max ? update.createdDate : max), input.workDate)
  const inWorkshop = input.inWorkshop && !exit
  const exitDate = exit?.exitDate ?? null
  const end = inWorkshop ? today : exitDate ?? (input.inWorkshop ? null : input.workDate)
  const daysStopped = input.entryDate && end ? Math.max(0, daysBetween(input.entryDate, end)) : null
  return {
    inWorkshop,
    stale: inWorkshop && daysBetween(lastActivityDate, today) > WORKSHOP_UPDATE_DAYS,
    lastActivityDate,
    exitDate,
    daysStopped,
  }
}
