/**
 * Saldo de vacaciones.
 *
 * Saldo = inicial + devengo − aprobadas ± ajustes. El inicial viene de Talana y ya trae descontadas las vacaciones
 * aprobadas hasta ese día (Talana descuenta al aprobar, aunque partan después): esas ausencias llevan
 * `inOpening` y no se vuelven a restar.
 *
 * El devengo es de 1,25 días por cada 30, con meses de 30 días: es como crece el saldo en Talana (comprobado el
 * 2026-12-26: del 31-03 al 30-09 sumó 7,458 días, que son 179/30 × 1,25).
 */
import type { HrSource, VacationBalance, VacationBucket, VacationBucketBalance } from "./types"

export const VACATION_DAYS_PER_30 = 1.25
/** Dos períodos de 15 días hábiles: lo más que se puede acumular (art. 70). */
export const MAX_ACCUMULATED_DAYS = 30
/** Diferencia con Talana que es sólo redondeo. */
export const BALANCE_TOLERANCE = 0.01

/** Días entre dos fechas con meses de 30, sin recortar el día 31. */
export function days360(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number) as [number, number, number]
  const [y2, m2, d2] = to.split("-").map(Number) as [number, number, number]
  return ((y2 - y1) * 12 + (m2 - m1)) * 30 + (d2 - d1)
}

/** Días de vacaciones que se ganan entre dos fechas. Nunca negativo. */
export function accruedVacationDays(from: string, to: string): number {
  return to <= from ? 0 : Math.max(0, days360(from, to)) * VACATION_DAYS_PER_30 / 30
}

/** Años completos entre dos fechas. */
export function completedYears(from: string, to: string): number {
  if (to < from) return 0
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4))
  return to.slice(5) >= from.slice(5) ? years : years - 1
}

/**
 * Días progresivos por año (art. 68): uno por cada tres años trabajados después de los primeros diez, contando
 * hasta diez de otros empleadores.
 */
export function progressiveDaysPerYear(input: { seniorityOn: string; priorYears: number | null; asOf: string }): number {
  const years = Math.min(10, Math.max(0, input.priorYears ?? 0)) + completedYears(input.seniorityOn, input.asOf)
  return Math.max(0, Math.floor((years - 10) / 3))
}

export interface BalanceEntryInput {
  bucket: VacationBucket
  kind: "apertura" | "ajuste" | "progresivo_anual"
  days: number
  effectiveOn: string
}

export interface BalanceAbsenceInput {
  bucket: VacationBucket
  status: string
  businessDays: number
  inOpening: boolean
}

/** Dos decimales: lo que se muestra y con lo que se decide si un saldo queda negativo. */
export function roundDays(days: number): number {
  const rounded = Math.round((days + Number.EPSILON) * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

export function computeVacationBalance(input: {
  workerId: string
  asOf: string
  source: HrSource
  entries: BalanceEntryInput[]
  absences: BalanceAbsenceInput[]
}): VacationBalance {
  const bucketOf = (bucket: VacationBucket): VacationBucketBalance => {
    const entries = input.entries.filter((entry) => entry.bucket === bucket)
    const opening = entries.find((entry) => entry.kind === "apertura")
    // Un ajuste con fecha futura todavía no cuenta.
    const adjustments = entries.filter((entry) => entry.kind !== "apertura" && entry.effectiveOn <= input.asOf)
      .reduce((sum, entry) => sum + entry.days, 0)
    const taken = input.absences
      .filter((absence) => absence.bucket === bucket && absence.status === "aprobada" && !absence.inOpening)
      .reduce((sum, absence) => sum + absence.businessDays, 0)
    const accrued = bucket === "normal" && opening ? accruedVacationDays(opening.effectiveOn, input.asOf) : 0
    return {
      available: roundDays((opening?.days ?? 0) + accrued + adjustments - taken),
      opening: opening?.days ?? 0,
      openingOn: opening?.effectiveOn ?? null,
      accrued: roundDays(accrued),
      adjustments: roundDays(adjustments),
      taken: roundDays(taken),
    }
  }
  const normal = bucketOf("normal")
  const progressive = bucketOf("progresivo")
  return {
    workerId: input.workerId,
    asOf: input.asOf,
    source: input.source,
    known: normal.openingOn !== null,
    normal,
    progressive,
    total: roundDays(normal.available + progressive.available),
    pending: roundDays(input.absences.filter((absence) => absence.status === "solicitada").reduce((sum, absence) => sum + absence.businessDays, 0)),
    overTwoPeriods: normal.available > MAX_ACCUMULATED_DAYS,
  }
}
