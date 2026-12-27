/**
 * Días de una ausencia. El sábado no es hábil para el feriado (art. 69) y los feriados salen de la regla legal
 * (`lib/prevention/miper/business-days.ts`). Este conteo coincide con el de Talana en 639 de las 641 vacaciones
 * de la empresa; las otras dos son medios días de un sábado.
 */
import { addBusinessDays, businessDaysBetween, isBusinessDay } from "@/lib/prevention/miper/business-days"
import { addDaysToPlainDate } from "@/lib/utils"
import { LEGAL_KIND_RULES } from "./catalog"
import type { AbsenceDays, AbsenceSpan, AbsenceUnit, HalfDayPart, LegalKind } from "./types"

/** Lo que ocupa una fila de la base, donde la unidad y la parte del día son texto. */
export function spanOf(row: {
  startsOn: string; endsOn: string; unit: string; halfDayPart: string | null; startTime: string | null; endTime: string | null
}): Required<AbsenceSpan> {
  const { startsOn, endsOn, startTime, endTime } = row
  return { startsOn, endsOn, startTime, endTime, unit: row.unit as AbsenceUnit, halfDayPart: row.halfDayPart as HalfDayPart | null }
}

export function calendarDaysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}

export function countAbsenceDays(span: AbsenceSpan): AbsenceDays {
  if (span.unit !== "dias") {
    const businessDays = span.unit === "medio_dia" && isBusinessDay(span.startsOn) ? 0.5 : 0
    return { businessDays, calendarDays: 1, returnsOn: span.startsOn }
  }
  return {
    businessDays: Math.max(0, businessDaysBetween(span.startsOn, span.endsOn)),
    calendarDays: calendarDaysBetween(span.startsOn, span.endsOn),
    returnsOn: addBusinessDays(span.endsOn, 1),
  }
}

/** Último día de un permiso legal que se toma de corrido. Nulo si el largo lo decide quien lo pide. */
export function legalKindEndsOn(kind: LegalKind, startsOn: string): string | null {
  const length = LEGAL_KIND_RULES[kind].length
  if (!length) return null
  if (length.counting === "medio_dia") return startsOn
  if (length.counting === "corridos") return addDaysToPlainDate(startsOn, length.count - 1)
  // Si parte un sábado o un feriado, el primer día hábil siguiente es el primero que cuenta.
  return addBusinessDays(startsOn, isBusinessDay(startsOn) ? length.count - 1 : length.count)
}

/** Las dos mitades se cruzan al mediodía: la hora de colación cambia con el turno. */
const HALF_DAYS = { manana: ["00:00", "14:00"], tarde: ["12:00", "24:00"] } as const

/** Qué horas del día puede ocupar. Si no se sabe cuáles, todas. */
function hoursOf({ unit, halfDayPart, startTime, endTime }: AbsenceSpan): readonly [from: string, to: string] {
  if (unit === "medio_dia" && halfDayPart) return HALF_DAYS[halfDayPart]
  if (unit === "horas" && startTime && endTime) return [startTime, endTime]
  return ["00:00", "24:00"]
}

/** ¿Chocan dos ausencias de la misma persona? Mañana y tarde del mismo día no chocan. */
export function absencesOverlap(a: AbsenceSpan, b: AbsenceSpan): boolean {
  if (a.endsOn < b.startsOn || b.endsOn < a.startsOn) return false
  if (a.unit === "medio_dia" && b.unit === "medio_dia" && a.halfDayPart && b.halfDayPart) return a.halfDayPart === b.halfDayPart
  const [fromA, toA] = hoursOf(a)
  const [fromB, toB] = hoursOf(b)
  return fromA < toB && fromB < toA
}
