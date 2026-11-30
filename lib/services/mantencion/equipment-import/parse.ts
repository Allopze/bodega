/** Lectura de la planilla de equipos: límites, columnas, filas y fechas. */

import ExcelJS from "exceljs"
import { loadXlsxTolerant } from "@/lib/reports/xlsx-normalize"
import { nameKey } from "@/lib/mantencion/normalize"

export const IMPORT_MAX_ROWS = 2000

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024

export const COLUMNS = [
  { key: "code", header: "Código", width: 14, aliases: ["codigo", "codigo interno"] },
  { key: "plate", header: "Patente", width: 14, aliases: ["patente"] },
  { key: "type", header: "Tipo de equipo", width: 22, aliases: ["tipo de equipo", "tipo"] },
  { key: "brand", header: "Marca", width: 16, aliases: ["marca"] },
  { key: "model", header: "Modelo", width: 18, aliases: ["modelo"] },
  { key: "year", header: "Año", width: 8, aliases: ["ano"] },
  { key: "worksite", header: "Faena", width: 20, aliases: ["faena"] },
  { key: "schedule", header: "Pauta", width: 24, aliases: ["pauta", "pauta de mantencion"] },
  { key: "reading", header: "Lectura inicial", width: 16, aliases: ["lectura inicial", "lectura", "lectura actual"] },
  { key: "readingDate", header: "Fecha de la lectura", width: 19, aliases: ["fecha de la lectura", "fecha lectura", "fecha de la lectura inicial"] },
] as const

type ColumnKey = (typeof COLUMNS)[number]["key"]

export interface RawImportRow extends Record<ColumnKey, string> {
  row: number
  /** La lectura cuando la celda es numérica: evita confundir «1.234» (miles) con 1,234. */
  readingNumber: number | null
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return value.trim()
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if ("richText" in value) return value.richText.map((part) => part.text).join("").trim()
  if ("text" in value) return String(value.text).trim()
  if ("result" in value) return value.result === undefined ? "" : cellText(value.result as ExcelJS.CellValue)
  return ""
}

export async function parseEquipmentWorkbook(buffer: ArrayBuffer): Promise<{ ok: true; rows: RawImportRow[] } | { ok: false; message: string }> {
  if (buffer.byteLength > IMPORT_MAX_BYTES) return { ok: false, message: "El archivo pesa más de 5 MB. Divide la planilla en partes." }
  // Tolera planillas con el espacio de nombres prefijado (OpenXML SDK): la plantilla
  // completada con una de esas herramientas se rechazaba como si no fuera un Excel.
  const workbook = await loadXlsxTolerant(buffer)
  if (!workbook) return { ok: false, message: "No se pudo leer el archivo: sube una planilla de Excel (.xlsx), como la plantilla." }
  const sheet = workbook.getWorksheet("Equipos") ?? workbook.worksheets[0]
  if (!sheet) return { ok: false, message: "La planilla no tiene hojas." }

  const columnOf = new Map<ColumnKey, number>()
  sheet.getRow(1).eachCell((cell, column) => {
    const key = nameKey(cellText(cell.value))
    const match = COLUMNS.find((candidate) => (candidate.aliases as readonly string[]).includes(key))
    if (match && !columnOf.has(match.key)) columnOf.set(match.key, column)
  })
  if (!columnOf.has("code")) return { ok: false, message: "No encontré la columna «Código» en la primera fila. Usa la plantilla para no equivocarte de encabezados." }

  const rows: RawImportRow[] = []
  for (let number = 2; number <= sheet.rowCount; number++) {
    const sheetRow = sheet.getRow(number)
    const row = { row: number, readingNumber: null } as RawImportRow
    for (const column of COLUMNS) {
      const index = columnOf.get(column.key)
      const value = index ? sheetRow.getCell(index).value : null
      row[column.key] = cellText(value)
      if (column.key === "reading" && typeof value === "number") row.readingNumber = value
    }
    if (COLUMNS.every((column) => row[column.key] === "")) continue
    rows.push(row)
    if (rows.length > IMPORT_MAX_ROWS) return { ok: false, message: `La planilla trae más de ${IMPORT_MAX_ROWS.toLocaleString("es-CL")} filas. Divídela en partes.` }
  }
  if (rows.length === 0) return { ok: false, message: "La planilla no trae equipos: llena al menos una fila bajo los encabezados." }
  return { ok: true, rows }
}

/** `dd-mm-aaaa`, `dd/mm/aaaa` o `aaaa-mm-dd` → `aaaa-mm-dd`. */
export function parseDateText(text: string): string | null | "invalid" {
  if (!text) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text)
  return match ? `${match[3]}-${match[2]!.padStart(2, "0")}-${match[1]!.padStart(2, "0")}` : "invalid"
}
