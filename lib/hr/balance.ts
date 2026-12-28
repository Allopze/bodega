/**
 * Saldo de vacaciones.
 *
 * Saldo = inicial + devengo − aprobadas ± ajustes. El inicial viene de Talana y ya trae descontadas las vacaciones
 * aprobadas hasta ese día (Talana descuenta al aprobar, aunque partan después): esas ausencias llevan
 * `inOpening` y no se vuelven a restar.
 *
 * El devengo es de 1,25 días por mes, y el mes de cada persona parte el día en que entró. Los días del mes en curso
 * valen 1/30 cada uno. Así crece el saldo en Talana: calza en las 103 personas en cinco fechas entre enero y junio de
 * 2027 (comprobado el 2026-12-27). Contar por mes calendario se aparta hasta 0,08 días a comienzos de mes.
 */
import { addMonths } from "@/lib/utils"
import { calendarDaysBetween } from "./days"
import type { HrSource, VacationBalance, VacationBucket, VacationBucketBalance } from "./types"

export const VACATION_DAYS_PER_MONTH = 1.25
/** Dos períodos de 15 días hábiles: lo más que se puede acumular (art. 70). */
export const MAX_ACCUMULATED_DAYS = 30
/** Diferencia con Talana que es sólo redondeo. */
export const BALANCE_TOLERANCE = 0.01

/** Meses de trabajo a una fecha: los completos, y los días del que va corriendo como treintavos. */
function monthsWorked(since: string, date: string): number {
  if (date <= since) return 0
  const [y1, m1] = since.split("-").map(Number) as [number, number]
  const [y2, m2] = date.split("-").map(Number) as [number, number]
  let months = (y2 - y1) * 12 + (m2 - m1)
  if (addMonths(since, months) > date) months--
  return months + (calendarDaysBetween(addMonths(since, months), date) - 1) / 30
}

/** Días de vacaciones que se ganan entre dos fechas. `since` es la contratación; sin ella el mes parte en `from`. */
export function accruedVacationDays({ since, from, to }: { since: string | null; from: string; to: string }): number {
  if (to <= from) return 0
  return (monthsWorked(since ?? from, to) - monthsWorked(since ?? from, from)) * VACATION_DAYS_PER_MONTH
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

/** Aniversario en un año dado. Quien entró un 29 de febrero cumple el 1 de marzo en los años comunes, igual que `completedYears`. */
function anniversaryIn(year: number, since: string): string {
  const monthDay = since.slice(5)
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return `${year}-${monthDay === "02-29" && !leap ? "03-01" : monthDay}`
}

/** Los abonos progresivos que corresponden después de `from` y hasta `to`: a lo más uno por año, el día del aniversario. */
export function progressiveCredits({ seniorityOn, priorYears, from, to }: {
  seniorityOn: string | null; priorYears: number | null; from: string; to: string
}): { effectiveOn: string; days: number }[] {
  const credits: { effectiveOn: string; days: number }[] = []
  for (let year = Number(from.slice(0, 4)); seniorityOn && year <= Number(to.slice(0, 4)); year++) {
    const effectiveOn = anniversaryIn(year, seniorityOn)
    if (effectiveOn <= from || effectiveOn > to) continue
    const days = progressiveDaysPerYear({ seniorityOn, priorYears, asOf: effectiveOn })
    if (days > 0) credits.push({ effectiveOn, days })
  }
  return credits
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

/**
 * Vacaciones de un contrato anterior, cuando el saldo de éste partió en cero (la apertura dice por qué, en `reason`):
 * registrarlas, aprobarlas o anularlas no lo cambia.
 */
export function isBeforeContract(
  entries: ReadonlyArray<{ bucket: string; kind: string; effectiveOn: string; reason?: string | null }>,
  absence: { vacationBucket?: string | null; startsOn: string },
): boolean {
  const opening = entries.find((entry) => entry.kind === "apertura" && entry.bucket === absence.vacationBucket)
  return !!opening?.reason && absence.startsOn < opening.effectiveOn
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
  seniorityOn: string | null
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
    const accrued = bucket === "normal" && opening
      ? accruedVacationDays({ since: input.seniorityOn, from: opening.effectiveOn, to: input.asOf }) : 0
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
