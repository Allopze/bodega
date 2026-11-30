import { parseLocaleNumber } from "@/lib/mantencion/normalize"
import { hasAtMostDecimals, OT_LABOR_HOURS_MAX } from "@/lib/mantencion/work-order-states"

/**
 * Horas hombre tecleadas (OT-8): el mismo parser numérico de la app. «1.250» son 1250 horas y «1,5» son 1,5; lo
 * ambiguo no se adivina. `null` = vacío, `"invalid"` = no se entiende.
 */
function parseLaborHours(text: string): number | null | "invalid" {
  return parseLocaleNumber(text.trim())
}

/** Dentro del tope de la columna y con como máximo dos decimales (`numeric(8,2)`, OT-9). */
function laborHoursInRange(value: number): boolean {
  return value >= 0 && value <= OT_LABOR_HOURS_MAX && hasAtMostDecimals(value, 2)
}

function laborHoursMessage(value: number | null | "invalid"): string {
  if (value === "invalid") return "Indica las horas como número, por ejemplo 8 o 1,5."
  if (value !== null && value > OT_LABOR_HOURS_MAX) return `Indica horas entre 0 y ${OT_LABOR_HOURS_MAX.toLocaleString("es-CL")}.`
  return "Usa como máximo dos decimales en las horas hombre."
}

export { parseLaborHours, laborHoursInRange, laborHoursMessage }
