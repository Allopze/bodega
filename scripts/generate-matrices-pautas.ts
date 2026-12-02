/**
 * Genera `lib/services/mantencion/matrices-2026/data.generated.ts` desde las cuatro planillas
 * aprobadas el 2026-12-02 (`docs/mantencion/matrices-2026-12/*.xlsx`).
 *
 * Uso: `npm run mant:generate-matrices`.
 *
 * - Lee con exceljs las hojas «Matriz Mantención» (camiones, maquinaria, grúas, remolques) y
 *   «Pauta Lubricación» (maquinaria, grúas, remolques). Las cabeceras se detectan por su texto
 *   («N°», «Nivel», «Método / cantidad»…), no por posición, así que una columna nueva no rompe la lectura.
 * - Escribe los datos tal como están en la planilla: el texto de cada celda, sin interpretar. La
 *   interpretación (niveles → intervalos, «Solo X» → características, marcas) vive en
 *   `lib/services/mantencion/matrices-2026/specs.ts`, que es puro y se prueba sin Excel.
 * - Determinista: la misma planilla da el mismo archivo byte a byte. Falla (no escribe nada) si la
 *   estructura no es la esperada: cabecera ausente, nivel desconocido o cantidad de puntos distinta de
 *   la aprobada.
 *
 * El archivo generado se versiona para que la carga en prod no dependa de exceljs ni de los xlsx.
 */
import { access, mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import ExcelJS from "exceljs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
export const MATRICES_DIR = path.join(ROOT, "docs/mantencion/matrices-2026-12")
export const GENERATED_PATH = path.join(ROOT, "lib/services/mantencion/matrices-2026/data.generated.ts")

const MATRIX_SHEET = "Matriz Mantención"
const LUBRICATION_SHEET = "Pauta Lubricación"

/** Archivos aprobados, con el nombre sin espacios ni «(1)». */
export const SOURCE_FILES = {
  camiones: "Matriz_Mantencion_Camiones_300h_40000km.xlsx",
  maquinaria: "Matriz_Mantencion_Maquinaria_CAT_Tractores_300h.xlsx",
  gruas: "Matriz_Mantencion_Gruas_Rodantes_300h.xlsx",
  remolques: "Matriz_Mantencion_Ampliroll_Bateas_Carros.xlsx",
} as const

/** Totales de puntos aprobados. Si una planilla cambia, el generador se detiene y hay que revisar. */
const EXPECTED_POINTS = {
  camiones: 83,
  maquinaria: 71,
  gruas: 78,
  remolques: 53,
} as const
const EXPECTED_LUBRICATION_POINTS = {
  maquinaria: 30,
  gruas: 20,
  remolques: 25,
} as const

export interface GeneratedMatrixRow {
  readonly n: string
  readonly system: string
  readonly point: string
  readonly action: string
  readonly level: string
  readonly frequency: string
  /** Valores de las columnas de la hoja, en el orden de `columns`. */
  readonly values: readonly string[]
}

export interface GeneratedLubricationRow {
  readonly n: string
  readonly group: string
  readonly point: string
  readonly lubricant: string
  readonly method: string
  readonly level: string
  readonly frequency: string
  readonly values: readonly string[]
}

export interface GeneratedLegendEntry {
  readonly code: string
  readonly name: string
  readonly use: string
}

export interface GeneratedMatrixSheet {
  readonly file: string
  readonly sheet: string
  readonly columns: readonly string[]
  readonly rows: readonly GeneratedMatrixRow[]
}

export interface GeneratedLubricationSheet {
  readonly file: string
  readonly sheet: string
  readonly columns: readonly string[]
  readonly legend: readonly GeneratedLegendEntry[]
  readonly rows: readonly GeneratedLubricationRow[]
}

export interface GeneratedMatrices {
  readonly camiones: GeneratedMatrixSheet
  readonly maquinaria: GeneratedMatrixSheet
  readonly gruas: GeneratedMatrixSheet
  readonly remolques: GeneratedMatrixSheet
  readonly lubricacionMaquinaria: GeneratedLubricationSheet
  readonly lubricacionGruas: GeneratedLubricationSheet
  readonly lubricacionRemolques: GeneratedLubricationSheet
}

const N_PATTERN = /^\d+(?:\.\d+)*$/
const LEVEL_PATTERN = /^[ABCS]$/
const LUBRICATION_LEVEL_PATTERN = /^L[0-3]$/

/** Colapsa espacios (incluido el no separable) y recorta. Las celdas se citan tal cual. */
export function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

/** Texto de una celda de exceljs: cadenas, texto enriquecido, fórmulas con resultado y enlaces. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return clean(value)
  if (typeof value === "number" || typeof value === "boolean") return clean(String(value))
  if (value instanceof Date) throw new Error("Celda con fecha inesperada en una planilla de mantención")
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return clean(value.richText.map((part: { text?: unknown }) => String(part.text ?? "")).join(""))
    }
    if ("result" in value) return cellText(value.result)
    if ("text" in value) return cellText(value.text)
  }
  throw new Error(`Tipo de celda no soportado: ${JSON.stringify(value)}`)
}

type HeaderKind = "n" | "system" | "point" | "action" | "level" | "lubricant" | "method" | "frequency" | "value" | "ignored"

function classifyHeader(header: string, frequencySeen: boolean): HeaderKind {
  if (header === "N°") return "n"
  if (header === "Sistema" || header === "Grupo") return "system"
  if (header === "Punto de control" || header === "Punto de lubricación") return "point"
  if (header === "Acción") return "action"
  if (header === "Nivel") return "level"
  if (header === "Lubric." || header === "Lubricante") return "lubricant"
  if (header === "Método / cantidad") return "method"
  if (header.startsWith("Frecuencia")) return frequencySeen ? "ignored" : "frequency"
  return "value"
}

interface SheetLayout {
  headerRow: number
  columns: Array<{ index: number; header: string; kind: HeaderKind }>
}

function findLayout(ws: ExcelJS.Worksheet): SheetLayout {
  let headerRow = 0
  for (let r = 1; r <= ws.rowCount && headerRow === 0; r++) {
    if (cellText(ws.getRow(r).getCell(1).value) === "N°") headerRow = r
  }
  if (headerRow === 0) throw new Error(`No hay cabecera «N°» en la hoja «${ws.name}»`)
  const columns: SheetLayout["columns"] = []
  let frequencySeen = false
  for (let c = 1; c <= ws.getRow(headerRow).cellCount; c++) {
    const header = cellText(ws.getRow(headerRow).getCell(c).value)
    if (!header) continue
    const kind = classifyHeader(header, frequencySeen)
    if (kind === "frequency") frequencySeen = true
    columns.push({ index: c, header, kind })
  }
  return { headerRow, columns }
}

function requireKind(layout: SheetLayout, kind: HeaderKind, sheet: string): number {
  const found = layout.columns.find((column) => column.kind === kind)
  if (!found) throw new Error(`Falta la columna de tipo «${kind}» en «${sheet}»`)
  return found.index
}

function readLegend(ws: ExcelJS.Worksheet, headerRow: number): GeneratedLegendEntry[] {
  let codeRow = 0
  for (let r = 1; r < headerRow && codeRow === 0; r++) {
    if (cellText(ws.getRow(r).getCell(1).value) === "Código") codeRow = r
  }
  if (codeRow === 0) throw new Error(`No hay leyenda «Código» en «${ws.name}»`)
  const legend: GeneratedLegendEntry[] = []
  for (let r = codeRow + 1; r < headerRow; r++) {
    const code = cellText(ws.getRow(r).getCell(1).value)
    if (!code) continue
    legend.push({
      code,
      name: cellText(ws.getRow(r).getCell(2).value),
      use: cellText(ws.getRow(r).getCell(3).value),
    })
  }
  return legend
}

/** Filas de datos: las que tienen N° con forma 1.1 / 10.2. El bloque termina en la primera fila sin N°. */
function dataRowNumbers(ws: ExcelJS.Worksheet, headerRow: number): number[] {
  const numbers: number[] = []
  let ended = false
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const raw = ws.getRow(r).getCell(1).value
    if (typeof raw === "number") throw new Error(`N° numérico en «${ws.name}», fila ${r}: debe ser texto`)
    const n = cellText(raw)
    if (N_PATTERN.test(n)) {
      if (ended) throw new Error(`Fila ${r} de «${ws.name}» con N° después del fin del bloque`)
      numbers.push(r)
    } else if (numbers.length > 0) {
      ended = true
    }
  }
  return numbers
}

function cellAt(ws: ExcelJS.Worksheet, row: number, column: number): string {
  return cellText(ws.getRow(row).getCell(column).value)
}

async function loadWorkbook(dir: string, file: string): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path.join(dir, file))
  return wb
}

function sheetOf(wb: ExcelJS.Workbook, name: string, file: string): ExcelJS.Worksheet {
  const ws = wb.getWorksheet(name)
  if (!ws) throw new Error(`Falta la hoja «${name}» en ${file}`)
  return ws
}

function readMatrixSheet(ws: ExcelJS.Worksheet, file: string, expected: number, levels: RegExp): GeneratedMatrixSheet {
  const layout = findLayout(ws)
  const col = {
    system: requireKind(layout, "system", ws.name),
    point: requireKind(layout, "point", ws.name),
    action: requireKind(layout, "action", ws.name),
    level: requireKind(layout, "level", ws.name),
    frequency: layout.columns.some((c) => c.kind === "frequency") ? requireKind(layout, "frequency", ws.name) : 0,
  }
  const valueColumns = layout.columns.filter((c) => c.kind === "value")
  const rows: GeneratedMatrixRow[] = dataRowNumbers(ws, layout.headerRow).map((r) => {
    const level = cellAt(ws, r, col.level)
    if (!levels.test(level)) throw new Error(`Nivel desconocido «${level}» en «${ws.name}», fila ${r}`)
    return {
      n: cellAt(ws, r, 1),
      system: cellAt(ws, r, col.system),
      point: cellAt(ws, r, col.point),
      action: cellAt(ws, r, col.action),
      level,
      frequency: col.frequency ? cellAt(ws, r, col.frequency) : "",
      values: valueColumns.map((c) => cellAt(ws, r, c.index)),
    }
  })
  if (rows.length !== expected) throw new Error(`${file}: ${rows.length} puntos, se esperaban ${expected}`)
  for (const row of rows) {
    if (!row.system || !row.point) throw new Error(`${file}: punto ${row.n} sin sistema o sin texto`)
  }
  return { file, sheet: ws.name, columns: valueColumns.map((c) => c.header), rows }
}

function readLubricationSheet(ws: ExcelJS.Worksheet, file: string, expected: number): GeneratedLubricationSheet {
  const layout = findLayout(ws)
  const col = {
    group: requireKind(layout, "system", ws.name),
    point: requireKind(layout, "point", ws.name),
    lubricant: requireKind(layout, "lubricant", ws.name),
    method: requireKind(layout, "method", ws.name),
    level: requireKind(layout, "level", ws.name),
    frequency: requireKind(layout, "frequency", ws.name),
  }
  const valueColumns = layout.columns.filter((c) => c.kind === "value")
  const rows: GeneratedLubricationRow[] = dataRowNumbers(ws, layout.headerRow).map((r) => {
    const level = cellAt(ws, r, col.level)
    if (!LUBRICATION_LEVEL_PATTERN.test(level)) throw new Error(`Nivel de lubricación desconocido «${level}» en «${ws.name}», fila ${r}`)
    return {
      n: cellAt(ws, r, 1),
      group: cellAt(ws, r, col.group),
      point: cellAt(ws, r, col.point),
      lubricant: cellAt(ws, r, col.lubricant),
      method: cellAt(ws, r, col.method),
      level,
      frequency: cellAt(ws, r, col.frequency),
      values: valueColumns.map((c) => cellAt(ws, r, c.index)),
    }
  })
  if (rows.length !== expected) throw new Error(`${file} (lubricación): ${rows.length} puntos, se esperaban ${expected}`)
  return {
    file,
    sheet: ws.name,
    columns: valueColumns.map((c) => c.header),
    legend: readLegend(ws, layout.headerRow),
    rows,
  }
}

/** Lee las cuatro planillas aprobadas. No escribe nada. */
export async function readMatrices(dir: string = MATRICES_DIR): Promise<GeneratedMatrices> {
  for (const file of Object.values(SOURCE_FILES)) {
    try {
      await access(path.join(dir, file))
    } catch {
      throw new Error(
        `Falta la planilla ${file} en ${dir}. Las planillas están fuera de git (docs/ sólo versiona .md y .svg): ` +
          "cópielas a esa carpeta antes de generar.",
      )
    }
  }
  const camiones = await loadWorkbook(dir, SOURCE_FILES.camiones)
  const maquinaria = await loadWorkbook(dir, SOURCE_FILES.maquinaria)
  const gruas = await loadWorkbook(dir, SOURCE_FILES.gruas)
  const remolques = await loadWorkbook(dir, SOURCE_FILES.remolques)
  return {
    camiones: readMatrixSheet(sheetOf(camiones, MATRIX_SHEET, SOURCE_FILES.camiones), SOURCE_FILES.camiones, EXPECTED_POINTS.camiones, LEVEL_PATTERN),
    maquinaria: readMatrixSheet(sheetOf(maquinaria, MATRIX_SHEET, SOURCE_FILES.maquinaria), SOURCE_FILES.maquinaria, EXPECTED_POINTS.maquinaria, LEVEL_PATTERN),
    gruas: readMatrixSheet(sheetOf(gruas, MATRIX_SHEET, SOURCE_FILES.gruas), SOURCE_FILES.gruas, EXPECTED_POINTS.gruas, LEVEL_PATTERN),
    remolques: readMatrixSheet(sheetOf(remolques, MATRIX_SHEET, SOURCE_FILES.remolques), SOURCE_FILES.remolques, EXPECTED_POINTS.remolques, LEVEL_PATTERN),
    lubricacionMaquinaria: readLubricationSheet(sheetOf(maquinaria, LUBRICATION_SHEET, SOURCE_FILES.maquinaria), SOURCE_FILES.maquinaria, EXPECTED_LUBRICATION_POINTS.maquinaria),
    lubricacionGruas: readLubricationSheet(sheetOf(gruas, LUBRICATION_SHEET, SOURCE_FILES.gruas), SOURCE_FILES.gruas, EXPECTED_LUBRICATION_POINTS.gruas),
    lubricacionRemolques: readLubricationSheet(sheetOf(remolques, LUBRICATION_SHEET, SOURCE_FILES.remolques), SOURCE_FILES.remolques, EXPECTED_LUBRICATION_POINTS.remolques),
  }
}

const q = (text: string) => JSON.stringify(text)
const list = (items: readonly string[]) => `[${items.map(q).join(", ")}]`

function renderMatrixSheet(name: string, sheet: GeneratedMatrixSheet): string {
  const lines = [
    `export const ${name}: GeneratedMatrixSheet = {`,
    `  file: ${q(sheet.file)},`,
    `  sheet: ${q(sheet.sheet)},`,
    `  columns: ${list(sheet.columns)},`,
    "  rows: [",
  ]
  for (const row of sheet.rows) {
    lines.push(
      "    {",
      `      n: ${q(row.n)},`,
      `      system: ${q(row.system)},`,
      `      point: ${q(row.point)},`,
      `      action: ${q(row.action)},`,
      `      level: ${q(row.level)},`,
      `      frequency: ${q(row.frequency)},`,
      `      values: ${list(row.values)},`,
      "    },",
    )
  }
  lines.push("  ],", "}", "")
  return lines.join("\n")
}

function renderLubricationSheet(name: string, sheet: GeneratedLubricationSheet): string {
  const lines = [
    `export const ${name}: GeneratedLubricationSheet = {`,
    `  file: ${q(sheet.file)},`,
    `  sheet: ${q(sheet.sheet)},`,
    `  columns: ${list(sheet.columns)},`,
    "  legend: [",
  ]
  for (const entry of sheet.legend) {
    lines.push(`    { code: ${q(entry.code)}, name: ${q(entry.name)}, use: ${q(entry.use)} },`)
  }
  lines.push("  ],", "  rows: [")
  for (const row of sheet.rows) {
    lines.push(
      "    {",
      `      n: ${q(row.n)},`,
      `      group: ${q(row.group)},`,
      `      point: ${q(row.point)},`,
      `      lubricant: ${q(row.lubricant)},`,
      `      method: ${q(row.method)},`,
      `      level: ${q(row.level)},`,
      `      frequency: ${q(row.frequency)},`,
      `      values: ${list(row.values)},`,
      "    },",
    )
  }
  lines.push("  ],", "}", "")
  return lines.join("\n")
}

const HEADER = `// Generado por scripts/generate-matrices-pautas.ts desde las planillas aprobadas el 2026-12-02
// (docs/mantencion/matrices-2026-12/). NO EDITAR A MANO: para cambiar una pauta, corrija la planilla
// y ejecute \`npm run mant:generate-matrices\`.
//
// Contiene el texto de cada celda sin interpretar. La lectura (niveles, condiciones «Solo X», marcas)
// está en specs.ts y se prueba en specs.test.ts, que fija los totales aprobados.

export interface GeneratedMatrixRow {
  readonly n: string
  readonly system: string
  readonly point: string
  readonly action: string
  readonly level: string
  readonly frequency: string
  readonly values: readonly string[]
}

export interface GeneratedLubricationRow {
  readonly n: string
  readonly group: string
  readonly point: string
  readonly lubricant: string
  readonly method: string
  readonly level: string
  readonly frequency: string
  readonly values: readonly string[]
}

export interface GeneratedLegendEntry {
  readonly code: string
  readonly name: string
  readonly use: string
}

export interface GeneratedMatrixSheet {
  readonly file: string
  readonly sheet: string
  readonly columns: readonly string[]
  readonly rows: readonly GeneratedMatrixRow[]
}

export interface GeneratedLubricationSheet {
  readonly file: string
  readonly sheet: string
  readonly columns: readonly string[]
  readonly legend: readonly GeneratedLegendEntry[]
  readonly rows: readonly GeneratedLubricationRow[]
}
`

/** Código TypeScript del módulo `data.generated.ts`. Determinista: mismo entrada, mismo texto. */
export function renderDataModule(data: GeneratedMatrices): string {
  return [
    HEADER,
    renderMatrixSheet("CAMIONES", data.camiones),
    renderMatrixSheet("MAQUINARIA", data.maquinaria),
    renderMatrixSheet("GRUAS", data.gruas),
    renderMatrixSheet("REMOLQUES", data.remolques),
    renderLubricationSheet("LUBRICACION_MAQUINARIA", data.lubricacionMaquinaria),
    renderLubricationSheet("LUBRICACION_GRUAS", data.lubricacionGruas),
    renderLubricationSheet("LUBRICACION_REMOLQUES", data.lubricacionRemolques),
  ].join("\n")
}

/** Regenera el módulo en memoria desde los xlsx (lo usa la prueba de sincronía). */
export async function renderMatricesModule(dir: string = MATRICES_DIR): Promise<string> {
  return renderDataModule(await readMatrices(dir))
}

function summary(data: GeneratedMatrices): string {
  const levels = (sheet: GeneratedMatrixSheet) => {
    const counts: Record<string, number> = { A: 0, B: 0, C: 0, S: 0 }
    for (const row of sheet.rows) counts[row.level] = (counts[row.level] ?? 0) + 1
    return `${sheet.rows.length} puntos (A ${counts.A}, B ${counts.B}, C ${counts.C}, S ${counts.S})`
  }
  return [
    `camiones: ${levels(data.camiones)}`,
    `maquinaria: ${levels(data.maquinaria)}`,
    `grúas: ${levels(data.gruas)}`,
    `remolques: ${levels(data.remolques)}`,
    `lubricación: maquinaria ${data.lubricacionMaquinaria.rows.length}, grúas ${data.lubricacionGruas.rows.length}, remolques ${data.lubricacionRemolques.rows.length}`,
  ].join("\n")
}

export async function main(): Promise<void> {
  const data = await readMatrices(MATRICES_DIR)
  await mkdir(path.dirname(GENERATED_PATH), { recursive: true })
  await writeFile(GENERATED_PATH, renderDataModule(data), "utf8")
  console.log(`Escrito ${path.relative(ROOT, GENERATED_PATH)}`)
  console.log(summary(data))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
