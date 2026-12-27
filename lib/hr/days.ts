/**
 * Días de una ausencia. El sábado no es hábil para el feriado (art. 69) y los feriados salen de la regla legal
 * (`lib/prevention/miper/business-days.ts`). Este conteo coincide con el de Talana en 639 de las 641 vacaciones
 * de la empresa; las otras dos son medios días de un sábado.
 */
import { addBusinessDays, businessDaysBetween, isBusinessDay } from "@/lib/prevention/miper/business-days"
import { addDaysToPlainDate } from "@/lib/utils"
import { LEGAL_KIND_RULES } from "./catalog"
import type { AbsenceDays, AbsenceSpan, LegalKind } from "./types"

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

/**
 * ¿Chocan dos ausencias de la misma persona? Mañana y tarde del mismo día no chocan, y dos permisos por horas
 * sólo si se cruzan sus horas (o si no se sabe cuáles son).
 */
export function absencesOverlap(a: AbsenceSpan, b: AbsenceSpan): boolean {
  if (a.endsOn < b.startsOn || b.endsOn < a.startsOn) return false
  if (a.unit === "dias" || b.unit === "dias") return true
  if (a.unit === "medio_dia" && b.unit === "medio_dia") {
    return !a.halfDayPart || !b.halfDayPart || a.halfDayPart === b.halfDayPart
  }
  if (a.unit === "horas" && b.unit === "horas" && a.startTime && a.endTime && b.startTime && b.endTime) {
    return a.startTime < b.endTime && b.startTime < a.endTime
  }
  return true
}
