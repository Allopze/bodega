/** Lectura de celdas: texto, fechas, marcas temporales, números y cuentas. */

import { createHash } from "node:crypto"
import ExcelJS from "exceljs"
import { parseLocaleNumber } from "@/lib/mantencion/normalize"

export const hash = (value: string) => createHash("sha256").update(value).digest("hex")

export const compactKey = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "")

/* ── Lectura de celdas ───────────────────────────────────────────────────── */

export type Raw = Date | number | string | boolean | null

/** Valor de la celda sin envoltorios: resultado de fórmula, texto con formato o enlace. Vacío = `null`. */
export function rawValue(cell: ExcelJS.Cell): Raw {
  let value: unknown = cell.value
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const wrapped = value as { result?: unknown; text?: unknown; richText?: Array<{ text: string }>; error?: unknown }
    if ("result" in wrapped && wrapped.result != null) value = wrapped.result
    else if ("richText" in wrapped && Array.isArray(wrapped.richText)) value = wrapped.richText.map((part) => part.text).join("")
    else if (typeof wrapped.text === "string") value = wrapped.text
    else value = null
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "boolean") return value
  if (typeof value === "string") return value.trim() === "" ? null : value
  return null
}

export const text = (value: Raw): string => {
  if (value === null) return ""
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).trim()
}

/** `YYYY-MM-DD`. Excel guarda fechas sin zona horaria; se leen en UTC para conservar el calendario de la celda. */
export function toDate(value: Raw): string | null {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value !== "string") return null
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\D.*)?$/.exec(value.trim())
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:\D.*)?$/.exec(value.trim())
  const parts = dmy ? [dmy[3], dmy[2], dmy[1]] : iso ? [iso[1], iso[2], iso[3]] : null
  if (!parts) return null
  const [year, month, day] = parts.map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

/** `YYYY-MM-DD HH:MM:SS`, truncada al segundo. Sin hora no hay marca temporal: `null`. */
export function toTimestamp(value: Raw): string | null {
  if (value instanceof Date) return value.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "")
  if (typeof value !== "string") return null
  const date = toDate(value)
  const time = /(?:\s|T)(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(value)
  if (!date || !time) return null
  const h = Number(time[1]); const m = Number(time[2]); const s = Number(time[3] ?? 0)
  if (h > 23 || m > 59 || s > 59) return null
  return `${date} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

/**
 * Número de una celda. Los números de Excel tal cual; el texto, con el parser único de la plataforma
 * (`parseLocaleNumber`): «150.000» son 150 000, «8,1» son 8,1 y lo que no se entiende es `"invalid"`.
 * Antes «150.000» se leía como 150 y «8.100» como 8,1: horas y días quedaban mil veces más bajos.
 */
export function toNumber(value: Raw): number | null | "invalid" {
  if (typeof value === "number") return value
  if (typeof value === "string") return parseLocaleNumber(value.trim())
  return null
}

/** Número que cabe en `numeric(precision, scale)` y no es negativo; si no, `null` con su aviso. */
export function storableNumber(value: Raw, label: string, scale: number, max: number, warnings: string[]): number | null {
  if (value === null) return null
  const number = toNumber(value)
  if (number === null || number === "invalid") {
    warnings.push(`${label}: «${text(value)}» no es un número legible; queda vacío.`)
    return null
  }
  if (number < 0 || number >= max) {
    warnings.push(`${label}: «${text(value)}» está fuera de lo que se guarda; queda vacío.`)
    return null
  }
  const factor = 10 ** scale
  return Math.round(number * factor) / factor
}

/** Cuenta de una celda: entero no negativo. La celda vacía cuenta 0 sin aviso; lo que no se entiende se avisa y cuenta 0. */
export function count(value: Raw, label: string, warnings: string[]): number {
  if (value === null) return 0
  const number = toNumber(value)
  if (number === null || number === "invalid" || number < 0) {
    warnings.push(`${label}: «${text(value)}» no es una cuenta válida; se guarda como 0.`)
    return 0
  }
  return Math.round(number)
}
