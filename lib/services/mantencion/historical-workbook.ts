import { createHash } from "node:crypto"
import { loadXlsxTolerant } from "@/lib/reports/xlsx-normalize"
import ExcelJS from "exceljs"
import { actionTypeFromText, type ActionTypeOrUnknown } from "@/lib/mantencion/action-type"
import { nameKey, parseLocaleNumber } from "@/lib/mantencion/normalize"
import { resolveWorksiteId, type ResolvableAlias } from "@/lib/worksites/resolve-worksite"
import { parseLegacyDate } from "./legacy-import"

export const HISTORICAL_MAX_BYTES = 5 * 1024 * 1024
const MAX_ROWS = 10_000
const MAX_COLUMNS = 80
const MAX_CELL_LENGTH = 100_000

export interface HistoricalField { header: string; value: string; formula?: string; hyperlink?: string }
export interface HistoricalRow {
  sourceKey: string
  fingerprint: string
  sheet: string
  rowNumber: number
  submittedAt: string
  worksiteText: string
  equipmentText: string
  orderText: string
  kindText: string
  readingText: string
  description: string
  entryDate: string | null
  exitDate: string | null
  hoursText: string
  /** HORAS TRABAJADAS con el parser del consolidado; `null` si la celda está vacía o no es legible (con su aviso). */
  laborHours: number | null
  /** Tipo de acción del texto, con la misma regla que el consolidado: «sin_clasificar» si no se entiende. */
  actionType: ActionTypeOrUnknown
  /** Columna POSIBLE_PRUEBA no vacía, con el criterio del consolidado. Si la planilla no la trae, la fila no es de prueba. */
  isTest: boolean
  /** Avisos de lectura de la fila: un dato que no se entendió queda vacío y se informa. */
  warnings: string[]
  fields: HistoricalField[]
}
/** Fila omitida con su motivo: sin fecha de envío o correo, o con la misma identidad que otra fila de la planilla. */
export interface HistoricalSkipped { sheet: string; rowNumber: number; reason: string }
export type HistoricalParse = { ok: true; rows: HistoricalRow[]; skipped: HistoricalSkipped[] } | { ok: false; message: string }
export interface HistoricalVehicle { id: string; code: string | null; plate: string }
export interface HistoricalWorksite { id: string; name: string }
export type HistoricalMatch = { vehicleId: string | null; state: "linked" | "unmatched" | "conflict" }

const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const compact = (value: string | null) => (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "")
const isPhotoColumn = (header: string) => /FOTO|IMAGEN|PHOTO|IMAGE/.test(compact(header))

/** Excel guarda fechas como números sin zona horaria. Se leen en UTC para conservar el calendario que muestra la celda. */
export function cellField(cell: ExcelJS.Cell, header: string): HistoricalField {
  const raw = cell.value
  let value = ""
  let formula: string | undefined
  let hyperlink: string | undefined
  if (raw instanceof Date) value = raw.toISOString().replace(/\.\d{3}Z$/, "")
  else if (raw !== null && typeof raw === "object") {
    if ("formula" in raw && typeof raw.formula === "string") formula = raw.formula
    if ("hyperlink" in raw && typeof raw.hyperlink === "string") hyperlink = raw.hyperlink
    if ("text" in raw && typeof raw.text === "string") value = raw.text
    else if ("result" in raw && raw.result != null) value = raw.result instanceof Date ? raw.result.toISOString().replace(/\.\d{3}Z$/, "") : String(raw.result)
    else if ("richText" in raw) value = raw.richText.map((part) => part.text).join("")
    else if ("error" in raw) value = raw.error
  } else if (raw !== null && raw !== undefined) value = String(raw)
  return { header, value, ...(formula ? { formula } : {}), ...(hyperlink ? { hyperlink } : {}) }
}

function timestamp(value: string): string | null {
  const date = parseLegacyDate(value)
  if (!date) return null
  const time = /(?:\s|T)(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(value)
  if (!time) return null
  const h = Number(time[1]); const m = Number(time[2]); const s = Number(time[3] ?? 0)
  if (h > 23 || m > 59 || s > 59) return null
  return `${date} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

const REQUIRED: ReadonlyArray<[number, string]> = [
  [1, "MARCATEMPORAL"], [2, "DIRECCIONDECORREOELECTRONICO"], [4, "FAENA"],
  [5, "ORDENDETRABAJO"], [6, "TIPODEACCION"], [12, "EQUIPO"],
  [13, "ODOMETROUHOROMETRO"], [14, "TRABAJOREALIZADO"],
  [16, "FECHAINGRESOEQUIPOTALLER"], [17, "FECHASALIDATALLER"], [18, "HORASTRABAJADAS"],
]

/** El contrato es la exportación de respuestas de Google Forms, no cualquier planilla de mantención. */
export async function parseHistoricalWorkbook(buffer: ArrayBuffer): Promise<HistoricalParse> {
  if (buffer.byteLength > HISTORICAL_MAX_BYTES) return { ok: false, message: "El archivo supera 5 MB." }
  // Tolera planillas con el espacio de nombres prefijado (OpenXML SDK).
  const workbook = await loadXlsxTolerant(buffer)
  if (!workbook) return { ok: false, message: "No se pudo leer el archivo Excel." }
  if (!workbook.worksheets.length) return { ok: false, message: "La planilla no contiene hojas." }
  if (workbook.worksheets.length > 50) return { ok: false, message: "El archivo contiene demasiadas hojas." }
  // El consolidado de Chome (hoja MANTENCIONES) tiene otras columnas y se carga con su propio script.
  if (workbook.worksheets.some((sheet) => compact(sheet.name) === "MANTENCIONES")) {
    return { ok: false, message: "Este archivo es el consolidado de Chome (trae la hoja MANTENCIONES). Se carga con el script del consolidado, no desde esta pantalla; aquí se sube la exportación de respuestas de Google Forms." }
  }
  const rows: HistoricalRow[] = []
  const skipped: HistoricalSkipped[] = []
  // Identidad ya vista → fila que la trajo primero, para nombrarla al omitir la repetida.
  const keys = new Map<string, { sheet: string; rowNumber: number }>()
  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > MAX_ROWS * 2) return { ok: false, message: `La hoja ${sheet.name} declara demasiadas filas.` }
    if (sheet.columnCount > MAX_COLUMNS) return { ok: false, message: `La hoja ${sheet.name} tiene demasiadas columnas.` }
    const first = sheet.getRow(1)
    if (REQUIRED.some(([n, prefix]) => !compact(cellField(first.getCell(n), "").value).startsWith(prefix))) {
      return { ok: false, message: `La hoja ${sheet.name} no tiene las columnas de la exportación de Google Forms (marca temporal, correo, faena, orden de trabajo, equipo, trabajo realizado…).` }
    }
    const headers = Array.from({ length: sheet.columnCount }, (_, index) => cellField(first.getCell(index + 1), "").value.trim() || `Columna ${index + 1}`)
    // La columna POSIBLE_PRUEBA (la marca de prueba del consolidado), si la planilla la trae.
    const testColumn = headers.findIndex((header) => compact(header) === "POSIBLEPRUEBA")
    for (let number = 2; number <= sheet.rowCount; number++) {
      const row = sheet.getRow(number)
      const cells = headers.map((header, index) => isPhotoColumn(header) ? null : cellField(row.getCell(index + 1), header))
      if (!cells.some((field) => field && (field.value || field.formula || field.hyperlink))) continue
      if (cells.some((field) => field && (field.value.length > MAX_CELL_LENGTH || (field.formula?.length ?? 0) > MAX_CELL_LENGTH || (field.hyperlink?.length ?? 0) > MAX_CELL_LENGTH))) {
        return { ok: false, message: `${sheet.name}, fila ${number}: una celda es demasiado extensa.` }
      }
      if (rows.length >= MAX_ROWS) return { ok: false, message: `El archivo supera ${MAX_ROWS} filas de datos.` }
      const value = (index: number) => cells[index - 1]?.value ?? ""
      const submittedAt = parseLegacyDate(value(1))
      const sourceTimestamp = timestamp(value(1))
      const email = value(2).trim().toLowerCase()
      // Sin fecha de envío o sin correo no hay identidad: la fila se omite con su motivo y la planilla sigue (REG-7).
      if (!submittedAt || !email) {
        skipped.push({ sheet: sheet.name, rowNumber: number, reason: "falta una fecha de envío válida o el correo de origen" })
        continue
      }
      // La hora puede distinguir respuestas originales, pero no es un dato de trabajo ni se guarda.
      cells[0] = { header: "Fecha de envío", value: submittedAt }
      const fields = cells.filter((field): field is HistoricalField => field !== null)
      const fingerprint = hash(JSON.stringify(fields))
      const sourceKey = sourceTimestamp
        ? hash(`google-forms\n${sourceTimestamp}\n${email}`)
        : hash(`google-forms-sin-hora\n${submittedAt}\n${email}\n${fingerprint}`)
      // Misma identidad dos veces en la planilla: se importa la primera y la repetida se omite con su aviso (REG-7).
      const first = keys.get(sourceKey)
      if (first) {
        skipped.push({ sheet: sheet.name, rowNumber: number, reason: `misma identidad de origen que la fila ${first.rowNumber} de «${first.sheet}»: posible duplicado, no se importó` })
        continue
      }
      keys.set(sourceKey, { sheet: sheet.name, rowNumber: number })
      const readWarnings: string[] = []
      rows.push({
        sourceKey, fingerprint, sheet: sheet.name, rowNumber: number, submittedAt,
        worksiteText: value(4), orderText: value(5), kindText: value(6), equipmentText: value(12), readingText: value(13),
        description: value(14), entryDate: parseLegacyDate(value(16)), exitDate: parseLegacyDate(value(17)), hoursText: value(18),
        laborHours: storableLaborHours(value(18), readWarnings),
        actionType: actionTypeFromText(value(6)),
        isTest: testColumn >= 0 && value(testColumn + 1).trim() !== "",
        warnings: readWarnings,
        fields,
      })
    }
  }
  if (!rows.length) return { ok: false, message: skipped.length ? `La planilla no tiene respuestas importables: ${skipped.length} filas se omitieron por falta de fecha o correo, o por duplicado.` : "La planilla no contiene respuestas para importar." }
  return { ok: true, rows, skipped }
}

/**
 * Horas hombre con el mismo criterio que el consolidado de Chome: `parseLocaleNumber` («150.000» son 150 000, «8,1» son 8,1),
 * dos decimales y menos de 1 000 000 (lo que cabe en `numeric(8,2)`). Lo que no se entiende o no cabe queda vacío y se avisa.
 */
function storableLaborHours(text: string, warnings: string[]): number | null {
  const raw = text.trim()
  if (!raw) return null
  const hours = parseLocaleNumber(raw)
  if (hours === null) return null
  if (hours === "invalid") {
    warnings.push(`HORAS TRABAJADAS: «${raw}» no es un número legible; queda vacío.`)
    return null
  }
  if (hours < 0 || hours >= 1_000_000) {
    warnings.push(`HORAS TRABAJADAS: «${raw}» está fuera de lo que se guarda; queda vacío.`)
    return null
  }
  return Math.round(hours * 100) / 100
}

/** Código y patente deben señalar al mismo vehículo. Un desacuerdo nunca se corrige eligiendo uno. */
export function resolveHistoricalEquipment(text: string, vehicles: readonly HistoricalVehicle[]): HistoricalMatch {
  const parts = text.split("/").map((part) => compact(part)).filter(Boolean)
  if (!parts.length) return { vehicleId: null, state: "unmatched" }
  if (parts.length > 2) return { vehicleId: null, state: "conflict" }
  const code = vehicles.filter((vehicle) => compact(vehicle.code) === parts[0])
  const plate = vehicles.filter((vehicle) => compact(vehicle.plate) === (parts[1] ?? parts[0]))
  if (code.length > 1 || plate.length > 1) return { vehicleId: null, state: "conflict" }
  if (parts.length === 2) {
    if (!code.length && !plate.length) return { vehicleId: null, state: "unmatched" }
    if (!code[0] || !plate[0] || code[0].id !== plate[0].id) return { vehicleId: null, state: "conflict" }
    return { vehicleId: code[0].id, state: "linked" }
  }
  if (code[0] && plate[0] && code[0].id !== plate[0].id) return { vehicleId: null, state: "conflict" }
  const match = code[0] ?? plate[0]
  return match ? { vehicleId: match.id, state: "linked" } : { vehicleId: null, state: "unmatched" }
}

/**
 * Faena de la fila: nombre exacto y, si no, alias registrado (`worksite_aliases`).
 * `aliases` es opcional para no cambiar la firma que ya usan quienes llaman sin alias.
 * El único alias que antes vivía aquí («Cholguan» → «Cholguan - Arauco») se conserva
 * como último recurso: mientras el alias no esté cargado en la base, no deja de resolverse.
 */
export function resolveHistoricalWorksite(text: string, sites: readonly HistoricalWorksite[], aliases: readonly ResolvableAlias[] = []): string | null {
  const resolved = resolveWorksiteId(text, sites, aliases)
  if (resolved) return resolved
  const key = nameKey(text)
  const exactMatches = sites.filter((site) => nameKey(site.name) === key)
  if (exactMatches.length) return null
  const legacy = key === "cholguan" ? sites.filter((site) => nameKey(site.name) === "cholguan - arauco") : []
  return legacy.length === 1 ? legacy[0]!.id : null
}
