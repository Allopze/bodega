/** Fechas y días de una ausencia en palabras, iguales en avisos, teléfono y escritorio. */
import { formatDate, formatQty, pluralize } from "@/lib/utils"
import { LEGAL_KIND_RULES } from "./catalog"
import type { AbsenceSpan, LegalKind } from "./types"

/** «12,5», con hasta dos decimales. */
export function formatDays(days: number): string {
  return formatQty(days, undefined, { maximumFractionDigits: 2 })
}

/** «12,5 días», «1 día». */
export function daysText(days: number): string {
  return `${formatDays(days)} ${pluralize(days, "día")}`
}

/** «04-01-2027 al 08-01-2027», «04-01-2027 en la tarde», «04-01-2027 de 09:00 a 11:30». */
export function absencePeriod(absence: AbsenceSpan): string {
  const day = formatDate(absence.startsOn)
  if (absence.unit === "medio_dia") {
    return absence.halfDayPart ? `${day} en la ${absence.halfDayPart === "manana" ? "mañana" : "tarde"}` : day
  }
  if (absence.unit === "horas") {
    return absence.startTime && absence.endTime ? `${day} de ${absence.startTime} a ${absence.endTime}` : day
  }
  return absence.endsOn === absence.startsOn ? day : `${day} al ${formatDate(absence.endsOn)}`
}

/** Se cuentan en días corridos: las licencias y los permisos que la ley da así. */
function countsCalendarDays({ type, legalKind }: { type?: string | null; legalKind?: string | null }): boolean {
  if (type === "licencia_medica" || type === "licencia_maternal") return true
  return !!legalKind && LEGAL_KIND_RULES[legalKind as LegalKind].length?.counting === "corridos"
}

/**
 * Cuánto dura: «5 días hábiles», «10 días corridos», «Medio día», «Por horas». Sin `type` ni `legalKind` va en días
 * hábiles, que es como se muestra a quien no puede saber de qué es: «corridos» se lo diría.
 */
export function absenceLength(
  absence: Pick<AbsenceSpan, "unit"> & { businessDays: number; calendarDays: number; type?: string | null; legalKind?: string | null },
): string {
  if (absence.unit === "medio_dia") return "Medio día"
  if (absence.unit === "horas") return "Por horas"
  if (countsCalendarDays(absence)) return `${daysText(absence.calendarDays)} ${pluralize(absence.calendarDays, "corrido")}`
  return `${daysText(absence.businessDays)} ${absence.businessDays === 1 ? "hábil" : "hábiles"}`
}
