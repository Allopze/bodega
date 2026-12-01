import { formatNumber } from "./format"
import { baseInterval, serviceOfPoint } from "./schedule"

/**
 * Hitos de la preventiva (UI-PAN-6, 2026-11-30). La regla del usuario: la mantención pendiente se
 * hace siempre, los hitos son fijos (múltiplos de la base de la pauta: 40.000, 80.000, 120.000…)
 * y «Tocaba a los» es el hito siguiente al que cubrió la anterior.
 *
 * Un hito es un NÚMERO GUARDADO (`mant_record_milestones`), no se deduce de la lectura: redondear
 * la lectura al múltiplo más cercano se equivoca en las dos direcciones. Este módulo es puro, sin
 * `@/db`: lo importan la app del mecánico, el PC, el servidor y el backfill.
 */

/**
 * Por qué un hito quedó así.
 * - `pendiente`: cubrió el que tocaba.
 * - `salto`: decisión de jefatura de hacer el hito siguiente al pendiente (cubre los dos).
 * - `ancla`: primera preventiva de un equipo sin anterior ni declarada.
 * - `repetida`: hito ya cubierto (llegó con el catálogo atrasado).
 * - `migrada`: la calculó el backfill sin ambigüedad.
 * - `confirmada`: jefatura resolvió un `por_confirmar`.
 * - `por_confirmar`: no se pudo fijar sin adivinar; lo resuelve jefatura.
 */
export const MILESTONE_BASES = ["pendiente", "salto", "ancla", "repetida", "migrada", "confirmada", "por_confirmar"] as const
export type MilestoneBasis = (typeof MILESTONE_BASES)[number]

/** Cómo se dice cada base en pantallas, Excel e impresos. */
export const MILESTONE_BASIS_LABEL: Record<MilestoneBasis, string> = {
  pendiente: "La pendiente",
  salto: "Salto decidido por jefatura",
  ancla: "Primera mantención del equipo",
  repetida: "Hito ya cubierto",
  migrada: "Calculado al cargar los hitos",
  confirmada: "Confirmado por jefatura",
  por_confirmar: "Por confirmar",
}

/** Por qué un hito quedó por confirmar (obligatorio si y sólo si `basis = 'por_confirmar'`). */
export const MILESTONE_REVIEW_CODES = [
  "servicio_no_calza",
  "salto_sin_decision",
  "servicio_distinto",
  "lectura_lejos_del_hito",
  "cadena_interrumpida",
  "pauta_sin_version",
  "payload_antiguo",
] as const
export type MilestoneReviewCode = (typeof MILESTONE_REVIEW_CODES)[number]

export const MILESTONE_REVIEW_LABELS: Record<MilestoneReviewCode, string> = {
  servicio_no_calza: "El servicio hecho no calza con ningún hito cercano a la lectura",
  salto_sin_decision: "Se hizo el servicio siguiente al que tocaba, sin decisión de jefatura",
  servicio_distinto: "El servicio hecho no es el que tocaba ni el siguiente",
  lectura_lejos_del_hito: "La lectura quedó muy lejos del hito que tocaba",
  cadena_interrumpida: "La mantención anterior del equipo también está por confirmar",
  pauta_sin_version: "No se encontró la versión de la pauta con que se firmó",
  payload_antiguo: "Lo envió un teléfono con la versión anterior de la app",
}

/** Motivo mínimo de un salto o de una confirmación (el CHECK de la tabla pide lo mismo). */
export const MIN_JUMP_REASON = 10

/** Desvío máximo, en intervalos base, con que el backfill asigna solo un hito (decisión 5B del usuario). */
export const BACKFILL_MAX_DEVIATION_BASES = 2

type Intervals = readonly number[]

/** El intervalo de la pauta que le corresponde a un hito: 160.000 → 40.000; 240.000 → 120.000. */
export function serviceOfMilestone(intervals: Intervals, cyclic: boolean | undefined, milestone: number): number {
  return serviceOfPoint(intervals, milestone, cyclic ?? false).intervalValue
}

/** El primer múltiplo de la base estrictamente mayor que `covered`. */
export function nextMilestone(base: number, covered: number): number {
  return (Math.floor(covered / base) + 1) * base
}

/**
 * El hito pendiente: el siguiente al mayor cubierto con la base de la pauta vigente. Sin nada
 * cubierto (equipo nuevo) es la base. El hito es una lectura absoluta: si la base cambió, el
 * siguiente es el primer múltiplo de la base NUEVA sobre lo cubierto.
 */
export function pendingMilestone(input: { intervals: Intervals; covered: number | null }): number {
  const base = baseInterval(input.intervals)
  return input.covered === null ? base : nextMilestone(base, input.covered)
}

export type RegistrationClass =
  | { ok: true; basis: Extract<MilestoneBasis, "pendiente" | "salto" | "repetida">; covered: number; due: number }
  | { ok: false; code: "chosen_invalid" | "chosen_ahead" | "jump_forbidden" | "jump_reason"; message: string }

const at = formatNumber

/**
 * Clasifica lo que se quiere registrar contra lo que tocaba. `chosen` es el hito que cubre la
 * preventiva; `pending` el que tocaba; `maxCovered` el mayor ya cubierto.
 * - igual al pendiente: `pendiente`;
 * - el siguiente al pendiente: `salto`, sólo con permiso y motivo (decisión de jefatura);
 * - uno ya cubierto: `repetida` (el trabajo ya se hizo; se acepta y se avisa);
 * - cualquier otro: error en lenguaje del mecánico.
 */
export function classifyRegistration(input: {
  base: number
  pending: number
  chosen: number
  maxCovered: number | null
  canJump: boolean
  reason?: string | null
}): RegistrationClass {
  const { base, pending, chosen } = input
  if (!Number.isInteger(chosen) || chosen <= 0 || chosen % base !== 0) {
    return { ok: false, code: "chosen_invalid", message: `El hito ${at(chosen)} no es un múltiplo de ${at(base)}.` }
  }
  if (chosen === pending) return { ok: true, basis: "pendiente", covered: chosen, due: pending }
  if (input.maxCovered !== null && chosen <= input.maxCovered) return { ok: true, basis: "repetida", covered: chosen, due: pending }
  if (chosen === nextMilestone(base, pending)) {
    if (!input.canJump) {
      return {
        ok: false,
        code: "jump_forbidden",
        message: `Tocaba la de ${at(pending)}. La de ${at(chosen)} la decide jefatura; pídele que lo registre desde el PC.`,
      }
    }
    if ((input.reason ?? "").trim().length < MIN_JUMP_REASON) {
      return { ok: false, code: "jump_reason", message: `Escribe por qué se hace la de ${at(chosen)} en vez de la de ${at(pending)} (mínimo ${MIN_JUMP_REASON} caracteres).` }
    }
    return { ok: true, basis: "salto", covered: chosen, due: pending }
  }
  return { ok: false, code: "chosen_ahead", message: `Tocaba la de ${at(pending)}. No se puede registrar la de ${at(chosen)} sin hacer antes la que falta.` }
}

/**
 * Los hitos cuyo servicio es `service`, del más cercano al más lejano de la lectura (a igual
 * distancia, el menor primero). Sirve para declarar una preventiva anterior, elegir el hito de un
 * ancla y resolver un hito por confirmar. Un empate exacto a la mitad lo ve quien llama
 * (`pickNearest`).
 */
export function candidateMilestones(intervals: Intervals, cyclic: boolean | undefined, service: number, reading: number, limit = 5): number[] {
  const base = baseInterval(intervals)
  const top = Math.max(...intervals)
  const maxK = Math.ceil(Math.max(reading, 0) / base) + Math.ceil(top / base) + 2
  const found: number[] = []
  for (let k = 1; k <= maxK; k++) {
    const milestone = k * base
    if (serviceOfMilestone(intervals, cyclic, milestone) === service) found.push(milestone)
  }
  found.sort((a, b) => Math.abs(a - reading) - Math.abs(b - reading) || a - b)
  return found.slice(0, limit)
}

/**
 * El candidato más cercano a `reading` si queda a no más de `maxDistance` y sin empate; `null` si
 * no hay candidato tan cerca o si dos están igual de cerca (nunca se adivina).
 */
export function pickNearest(candidates: readonly number[], reading: number, maxDistance: number): number | null {
  const first = candidates[0]
  if (first === undefined || Math.abs(first - reading) > maxDistance) return null
  const second = candidates[1]
  if (second !== undefined && Math.abs(second - reading) === Math.abs(first - reading)) return null
  return first
}

export type Lateness = { kind: "atrasada" | "adelantada" | "a_tiempo"; amount: number }

/** Un 1 % de la base es «a tiempo» (un odómetro no se lee al kilómetro): el mismo criterio de `isOnTime`. */
export const ON_TIME_FRACTION = 0.01

/** Cuánto se atrasó (o adelantó) la lectura respecto del hito que toca. */
export function lateness(pending: number, reading: number, base: number): Lateness {
  const delta = reading - pending
  if (Math.abs(delta) <= base * ON_TIME_FRACTION) return { kind: "a_tiempo", amount: 0 }
  return delta > 0 ? { kind: "atrasada", amount: delta } : { kind: "adelantada", amount: -delta }
}

/** Desde este atraso (5 % de la base) el aviso se pinta en rojo, como `timingTone`. */
export const LATE_DANGER_FRACTION = 0.05
