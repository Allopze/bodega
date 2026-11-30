/** Lectura de las tablas por encabezado y del bloque de detalle por ítem. */

import ExcelJS from "exceljs"
import { cellField, type HistoricalField } from "../historical-workbook"
import { type Raw, compactKey, rawValue, text } from "./cells"

const MAX_ROWS_PER_SHEET = 50_000

const MAX_CELL_LENGTH = 100_000

/* ── Hojas ───────────────────────────────────────────────────────────────── */

interface SheetRow { rowNumber: number; get(header: string): Raw; fields(exclude: (header: string) => boolean): HistoricalField[] }

type Table = { ok: true; rows: SheetRow[]; stoppedAt: number | null; skippedAfter: number } | { ok: false; message: string }

/**
 * Lee la tabla que empieza en la fila 1. `stopAtBlank`: la hoja PAUTAS_PREVENTIVAS trae, bajo
 * la tabla de pautas, otra tabla («Detalle por ítem») separada por filas en blanco; ésa no es
 * una pauta y no se importa.
 */
export function readTable(sheet: ExcelJS.Worksheet, required: readonly string[], options: { stopAtBlank?: boolean } = {}): Table {
  if (sheet.rowCount > MAX_ROWS_PER_SHEET || sheet.columnCount > 120) return { ok: false, message: `La hoja ${sheet.name} es demasiado grande.` }
  const headerRow = sheet.getRow(1)
  const headers: string[] = []
  const index = new Map<string, number>()
  for (let column = 1; column <= sheet.columnCount; column++) {
    const header = text(rawValue(headerRow.getCell(column)))
    headers.push(header)
    const key = compactKey(header)
    if (key && !index.has(key)) index.set(key, column)
  }
  const missing = required.filter((header) => !index.has(compactKey(header)))
  if (missing.length) return { ok: false, message: `La hoja ${sheet.name} no tiene las columnas esperadas del consolidado: falta ${missing.join(", ")}.` }
  const rows: SheetRow[] = []
  let stoppedAt: number | null = null
  let skippedAfter = 0
  for (let number = 2; number <= sheet.rowCount; number++) {
    const row = sheet.getRow(number)
    const empty = headers.every((_, i) => rawValue(row.getCell(i + 1)) === null)
    if (stoppedAt !== null) {
      // Filas que quedaron sin leer tras la fila en blanco, para informarlas.
      if (!empty) skippedAfter++
      continue
    }
    if (empty) {
      if (options.stopAtBlank && rows.length) { stoppedAt = number; continue }
      continue
    }
    rows.push({
      rowNumber: number,
      get: (header) => {
        const column = index.get(compactKey(header))
        return column ? rawValue(row.getCell(column)) : null
      },
      fields: (exclude) => headers.flatMap((header, i) => {
        if (!header || exclude(header)) return []
        return [cellField(row.getCell(i + 1), header)]
      }),
    })
  }
  return { ok: true, rows, stoppedAt, skippedAfter }
}

/**
 * Bloque «Detalle por ítem» de PAUTAS_PREVENTIVAS. Empieza después de la fila en blanco que
 * detiene la tabla resumen; puede traer un título antes del encabezado. No aborta la lectura del
 * archivo si falta o está incompleto: se informa y las pautas quedan sin detalle.
 */
export function readScheduleDetail(sheet: ExcelJS.Worksheet, startRow: number): { ok: true; rows: SheetRow[] } | { ok: false; message: string } {
  const required = ["FORMULARIO", "FECHA", "PAUTA", "ITEM", "RESULTADO"]
  let headerRow = -1
  const index = new Map<string, number>()
  const headers: string[] = []
  for (let number = startRow; number <= Math.min(sheet.rowCount, startRow + 20); number++) {
    const row = sheet.getRow(number)
    const candidate: string[] = []
    for (let column = 1; column <= sheet.columnCount; column++) candidate.push(text(rawValue(row.getCell(column))))
    if (!candidate.some((header) => compactKey(header) === "ITEM")) continue
    headerRow = number
    headers.push(...candidate)
    candidate.forEach((header, i) => {
      const key = compactKey(header)
      if (key && !index.has(key)) index.set(key, i + 1)
    })
    break
  }
  if (headerRow < 0) return { ok: false, message: "no se encontró el encabezado del detalle por ítem" }
  const missing = required.filter((header) => !index.has(compactKey(header)))
  if (missing.length) return { ok: false, message: `el detalle por ítem no tiene las columnas ${missing.join(", ")}` }
  const rows: SheetRow[] = []
  for (let number = headerRow + 1; number <= sheet.rowCount; number++) {
    const row = sheet.getRow(number)
    const empty = headers.every((_, i) => rawValue(row.getCell(i + 1)) === null)
    if (empty) continue
    rows.push({
      rowNumber: number,
      get: (header) => {
        const column = index.get(compactKey(header))
        return column ? rawValue(row.getCell(column)) : null
      },
      fields: (exclude) => headers.flatMap((header, i) => {
        if (!header || exclude(header)) return []
        return [cellField(row.getCell(i + 1), header)]
      }),
    })
  }
  return { ok: true, rows }
}

/** Las fotos, imágenes y respaldos son enlaces a archivos de terceros: no se guardan. */
export const isEvidenceColumn = (header: string) => /FOTO|IMAGEN|^IMG_|RESPALDO/.test(header.toUpperCase())

export function oversize(fields: HistoricalField[]): boolean {
  return fields.some((field) => field.value.length > MAX_CELL_LENGTH || (field.formula?.length ?? 0) > MAX_CELL_LENGTH || (field.hyperlink?.length ?? 0) > MAX_CELL_LENGTH)
}
