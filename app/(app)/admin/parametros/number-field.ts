import { formatQty } from "@/lib/utils"
import { REQUIRED_FIELD_MESSAGE } from "@/lib/validation/zod-locale"

/**
 * Lectura de un campo numérico de los formularios de ajustes de Administración (Parámetros y
 * Parámetros operativos). Un campo vacío es un error EN ESE CAMPO, nunca «no se tocó»: antes el
 * lector devolvía `undefined`, la acción decía «Guardado» y el valor anterior seguía igual sin avisar.
 *
 * No es un archivo `"use server"`: lo importan las acciones y los formularios (sólo para dar formato).
 */

export type FieldErrors = Record<string, string[]>

export interface NumberRange {
  /** Sin mínimo = 0. */
  min?: number
  /** Sin tope = `null`/`undefined`. */
  max?: number | null
}

/** Un número entero con separador de miles es-CL: `10000` → «10.000». Para ayudas y para el valor del campo. */
export function formatInt(value: number): string {
  return formatQty(value, undefined, { maximumFractionDigits: 0 })
}

/**
 * Lo escrito en el campo como número. Acepta el separador de miles es-CL («10.000») y la coma
 * decimal; un `<input type="number">` manda el punto decimal. Devuelve `NaN` si no es un número.
 */
export function parseNumberText(raw: string): number {
  let text = raw.trim().replace(/\s/g, "")
  if (text === "") return Number.NaN
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) text = text.replace(/\./g, "")
  text = text.replace(",", ".")
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : Number.NaN
}

/** Un número con separador de miles y coma decimal es-CL, sin ceros de más: `0.5` → «0,5», `10000` → «10.000». */
function formatLimit(value: number): string {
  return formatQty(value)
}

/** «Debe estar entre 100 y 100.000 filas» / «Debe ser mayor o igual a 0». */
export function outOfRangeMessage(range: NumberRange, unit?: string): string {
  const suffix = unit ? ` ${unit}` : ""
  const min = range.min ?? 0
  return range.max === null || range.max === undefined
    ? `Debe ser mayor o igual a ${formatLimit(min)}${suffix}`
    : `Debe estar entre ${formatLimit(min)} y ${formatLimit(range.max)}${suffix}`
}

/** «Rango permitido: 100 a 100.000 filas.» para la ayuda del campo. */
export function rangeHelp(range: NumberRange, unit?: string): string {
  const suffix = unit ? ` ${unit}` : ""
  const min = range.min ?? 0
  return range.max === null || range.max === undefined
    ? `Mínimo: ${formatLimit(min)}${suffix}.`
    : `Rango permitido: ${formatLimit(min)} a ${formatLimit(range.max)}${suffix}.`
}

/**
 * Ayuda de un campo numérico, igual en todas las pantallas de ajustes:
 * «Predeterminado: 3 días. Rango permitido: 1 a 365 días.» y, si hace falta, lo que el campo significa.
 */
export function settingHelp({
  defaultText,
  range,
  unit,
  extra,
}: {
  defaultText: string
  range: NumberRange
  unit?: string
  extra?: string
}): string {
  return [`Predeterminado: ${defaultText}.`, rangeHelp(range, unit), extra].filter(Boolean).join(" ")
}

/**
 * Lee `name` del formulario como entero y lo valida contra `range`. Si falla, deja el mensaje en
 * `errors[name]` y devuelve `undefined`; la acción junta los errores de todos los campos y responde
 * una sola vez, para que se vean a la vez bajo cada campo.
 */
export function readNumberField(
  form: FormData,
  name: string,
  range: NumberRange,
  errors: FieldErrors,
  unit?: string,
): number | undefined {
  const raw = form.get(name)
  const text = typeof raw === "string" ? raw.trim() : ""
  if (!text) {
    errors[name] = [REQUIRED_FIELD_MESSAGE]
    return undefined
  }
  const value = parseNumberText(text)
  if (!Number.isFinite(value)) {
    errors[name] = ["Escribe un número"]
    return undefined
  }
  if (!Number.isInteger(value)) {
    errors[name] = ["Escribe un número entero"]
    return undefined
  }
  if (value < (range.min ?? 0) || (range.max !== null && range.max !== undefined && value > range.max)) {
    errors[name] = [outOfRangeMessage(range, unit)]
    return undefined
  }
  return value
}
