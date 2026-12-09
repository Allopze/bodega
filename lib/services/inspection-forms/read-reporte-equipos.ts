import sharp from "sharp"
import { createWorker, PSM } from "tesseract.js"
import { REPORTE_EQUIPOS_FILAS } from "@/lib/sst/definitions/reporte-equipos-sections"
import { decideCell, EMPTY_READ, READER_VERSION, type PaperReadResult, type PaperRowRead, type PaperBox } from "./paper-read"
import { acquireOcrSlot, releaseOcrSlot, resolveLocalTessdata } from "@/lib/services/purchasing-module/invoice-ocr"
import { logger } from "@/lib/logger"
import { applyHomography, solve } from "./rectify"
import {
  buildInkMask,
  findLines,
  intersect,
  lineAt,
  lineExtent,
  longRunMask,
  pickMarkColumns,
  type FittedLine,
} from "./table-grid"

/**
 * Lectura local de una página del «Reporte de Equipos» en papel.
 *
 * Sin servicios externos (decisión del usuario, 2026-12-09): todo corre en el
 * servidor con `sharp` y el OCR local. Lo que se lee:
 *
 *   - las 25 filas × {camión, acoplado} de la tabla NORMAL/FALLA, ubicando las
 *     líneas impresas de la tabla en cada página (`table-grid.ts`), no con
 *     fracciones fijas de la hoja: CamScanner recorta distinto cada vez y la foto
 *     de celular llega con perspectiva;
 *   - si hay tinta en observaciones, «solucionado durante el turno», control de
 *     mantención, horómetro de término y en cada una de las tres firmas;
 *   - el N° impreso del talonario.
 *
 * Lo manuscrito del encabezado (equipo, fecha, operador, horómetros) NO se lee:
 * lo teclea la persona, con la foto al lado.
 *
 * Todo lo que devuelve es una PROPUESTA que la persona confirma con la foto a la
 * vista. `proposedResult` sólo propone lo que la medición contra papeles reales
 * respalda; lo dudoso queda sin responder para que se decida mirando.
 */

export * from "./paper-read"

/* ── Constantes del talonario ─────────────────────────────────────────────
 * Medidas sobre los escaneos reales de nov-dic 2026 (`reports/`, fuera del
 * repo), en unidades del propio formulario para que valgan igual con cualquier
 * resolución: `u` es la fracción del ancho de las cuatro columnas de marca
 * (0 = borde izquierdo de NORMAL del camión, 1 = borde derecho de FALLA del
 * acoplado) y `v` se cuenta en altos de fila desde el borde superior de LUCES.
 */

/** Ancho de trabajo: las mediciones y umbrales están hechos a esta escala. */
const WORK_WIDTH = 1400
/** Filas regulares (LUCES … ESTADO BALDE). La 25.ª (AMPLIROLL) es más alta. */
const REGULAR_ROWS = 24
/** Alto de la fila de AMPLIROLL en altos de fila. */
const AMPLIROLL_ROW = 1.65
/** Altura total de la tabla de datos en altos de fila (24 regulares + ampliroll). */
export const TABLE_ROWS = REGULAR_ROWS + AMPLIROLL_ROW

/** Margen que se descarta en cada casilla antes de medir tinta (fracción del lado). */
const CELL_INSET_X = 0.12
const CELL_INSET_Y = 0.18

export type Zone = { u0: number; u1: number; v0: number; v1: number }

export const ZONES = {
  observaciones: { u0: -1.9, u1: 1.1, v0: 27.0, v1: 31.9 },
  solucionado: { u0: -2.1, u1: 1.1, v0: 33.2, v1: 36.3 },
  controlMantencion: { u0: -2.15, u1: 0.98, v0: -4.5, v1: -3.4 },
  horometroTermino: { u0: -0.85, u1: -0.42, v0: -12.0, v1: -10.3 },
  firmaEntrante: { u0: -2.2, u1: -1.25, v0: 36.8, v1: 39.7 },
  firmaSaliente: { u0: -1.12, u1: -0.3, v0: 36.8, v1: 39.7 },
  firmaSupervisor: { u0: -0.15, u1: 1.08, v0: 36.8, v1: 39.7 },
} satisfies Record<string, Zone>

/** Fracción de trazo desde la cual una zona «trae algo escrito». */
/* Medido 2026-12-09 sobre las 56 páginas: con renglones impresos dentro
 * (observaciones, solucionado) el umbral sube porque los restos de línea suman;
 * una firma vacía mide < 0,002 y la más tenue ~0,01. */
const ZONE_THRESHOLD: Record<keyof typeof ZONES, number> = {
  observaciones: 0.01,
  solucionado: 0.025,
  controlMantencion: 0.007,
  horometroTermino: 0.025,
  firmaEntrante: 0.006,
  firmaSaliente: 0.006,
  firmaSupervisor: 0.006,
}

export const REGION_ZONES = {
  header: { u0: -2.35, u1: 1.16, v0: -18.5, v1: -6.8 },
  table: { u0: -2.35, u1: 1.16, v0: -1.8, v1: TABLE_ROWS + 0.4 },
  observaciones: { u0: -2.35, u1: 1.16, v0: 26.2, v1: 36.6 },
  firmas: { u0: -2.35, u1: 1.16, v0: 36.4, v1: 41.2 },
} satisfies Record<string, Zone>

export const FOLIO_ZONE: Zone = { u0: 0.3, u1: 1.1, v0: -26.5, v1: -19.0 }

/* ── Análisis geométrico ──────────────────────────────────────────────── */

export interface PageAnalysis {
  width: number
  height: number
  /** Las cinco verticales de las columnas de marca. */
  columns: FittedLine[]
  /** 26 bordes horizontales: 0 = arriba de LUCES … 24 = abajo de BALDE, 25 = abajo de AMPLIROLL. */
  rowLines: FittedLine[]
  /** Cada borde, reajustado tramo por tramo entre columnas: [borde][columna]. Absorbe la hoja curvada. */
  segments: FittedLine[][]
  /** Alto de fila en píxeles de trabajo. */
  pitch: number
  /** Fracción de trazo por casilla: [fila][camión NORMAL, camión FALLA, acoplado NORMAL, acoplado FALLA]. */
  cellInk: number[][]
  /** Fracción de trazo por zona. */
  zoneInk: Record<keyof typeof ZONES, number>
  /** Homografía del cuadrado unitario (u, v/TABLE_ROWS) a la imagen de trabajo. */
  homography: number[]
}

interface WorkImage {
  width: number
  height: number
  /** Trazo manuscrito: tinta menos las líneas impresas. */
  strokes: Uint8Array
}

async function loadWorkImage(image: Buffer): Promise<{ work: WorkImage; vRuns: Uint8Array; hRuns: Uint8Array } | null> {
  const base = sharp(image, { failOn: "none" }).rotate()
  const { data, info } = await base.clone().grayscale().resize({ width: WORK_WIDTH }).raw().toBuffer({ resolveWithObject: true })
  const width = info.width, height = info.height
  if (height < width) return null
  const gray = new Uint8Array(data)
  const background = new Uint8Array(await sharp(Buffer.from(gray), { raw: { width, height, channels: 1 } }).blur(20).raw().toBuffer())
  const ink = buildInkMask(gray, background)
  const vRuns = longRunMask(ink, width, height, "vertical", 40)
  const hRuns = longRunMask(ink, width, height, "horizontal", 40)
  const strokes = new Uint8Array(ink.length)
  for (let index = 0; index < ink.length; index++) strokes[index] = ink[index]! && !vRuns[index] && !hRuns[index] ? 1 : 0
  return { work: { width, height, strokes }, vRuns, hRuns }
}

/**
 * Bordes horizontales de las 25 filas. Se anclan desde ABAJO: el borde inferior
 * de AMPLIROLL es donde terminan las verticales de la tabla y se encuentra en
 * todas las páginas, mientras que arriba el encabezado NORMAL/FALLA y los
 * cortes del escaneo confunden. Desde ahí se ajusta el alto de fila con las
 * líneas detectadas y cada borde se «pega» a la línea real más cercana, para
 * absorber la curvatura del papel.
 */
function fitRowLines(detected: FittedLine[], centerX: number, bottomGuess: number, columnPitch: number): { lines: FittedLine[]; pitch: number } | null {
  const ys = detected.map((line) => ({ line, y: lineAt(line, centerX) })).sort((a, b) => a.y - b.y)
  if (ys.length < 8) return null
  // Alto de fila inicial: mediana de las separaciones plausibles (≈ 0,245 del ancho de columna).
  const gaps = ys.slice(1).map((item, index) => item.y - ys[index]!.y).filter((gap) => gap > columnPitch * 0.17 && gap < columnPitch * 0.33)
  if (gaps.length < 6) return null
  gaps.sort((a, b) => a - b)
  const initialPitch = gaps[Math.floor(gaps.length / 2)]!

  // Borde inferior: la línea detectada más cercana al fin de las verticales.
  const bottom = ys.reduce((best, item) => (Math.abs(item.y - bottomGuess) < Math.abs(best.y - bottomGuess) ? item : best))
  if (Math.abs(bottom.y - bottomGuess) > initialPitch) return null

  const slope = median(detected.map((line) => line.slope))
  const predict = (pitch: number) => {
    const positions: number[] = []
    for (let index = 0; index <= REGULAR_ROWS; index++) positions.push(bottom.y - (AMPLIROLL_ROW + REGULAR_ROWS - index) * pitch)
    positions.push(bottom.y)
    return positions
  }
  const nearest = (y: number) => ys.reduce((best, item) => (Math.abs(item.y - y) < Math.abs(best.y - y) ? item : best))

  // Ajuste fino del alto de fila: el que más bordes predichos hace coincidir con líneas reales.
  let best = { pitch: initialPitch, score: -Infinity }
  for (let pitch = initialPitch * 0.9; pitch <= initialPitch * 1.1; pitch += initialPitch * 0.005) {
    let score = 0
    for (const y of predict(pitch)) score -= Math.min(Math.abs(nearest(y).y - y), pitch * 0.4)
    if (score > best.score) best = { pitch, score }
  }
  const pitch = best.pitch
  const lines = predict(pitch).map((y) => {
    const candidate = nearest(y)
    if (Math.abs(candidate.y - y) <= pitch * 0.35) return candidate.line
    return { offset: y, slope, pivot: centerX, support: 0 }
  })
  return { lines, pitch }
}

/**
 * Reajusta cada borde de fila columna por columna. Una recta por borde basta en
 * un escaneo plano, pero en una foto la hoja se curva y hacia el borde derecho
 * la línea impresa se corre hasta media fila: queda dentro de la casilla y se
 * mide como marca. Cada tramo busca, cerca de la recta, el corrimiento con más
 * línea impresa debajo; sin evidencia suficiente se queda con la recta.
 */
function refineSegments(
  hRuns: Uint8Array, width: number, height: number, columns: FittedLine[], rowLines: FittedLine[], pitch: number,
): FittedLine[][] {
  const reach = Math.max(2, Math.round(pitch * 0.3))
  return rowLines.map((line) => columns.slice(0, 4).map((column, index) => {
    const x0 = Math.ceil(intersect(column, line).x) + 2
    const x1 = Math.floor(intersect(columns[index + 1]!, line).x) - 2
    if (x1 - x0 < 10) return line
    let best = { shift: 0, hits: -1 }
    for (let shift = -reach; shift <= reach; shift++) {
      let hits = 0
      for (let x = x0; x <= x1; x++) {
        const y = Math.round(lineAt(line, x)) + shift
        if (y < 1 || y >= height - 1) continue
        if (hRuns[y * width + x] || hRuns[(y - 1) * width + x] || hRuns[(y + 1) * width + x]) hits++
      }
      // Empate: el menor corrimiento, para no saltar a la línea vecina sin motivo.
      if (hits > best.hits || (hits === best.hits && Math.abs(shift) < Math.abs(best.shift))) best = { shift, hits }
    }
    if (best.hits < (x1 - x0 + 1) * 0.4) return line
    return { ...line, offset: line.offset + best.shift }
  }))
}

/**
 * Homografía de (u, v/TABLE_ROWS) a la imagen, ajustada por mínimos cuadrados
 * a los 130 cruces de la grilla y no a sus cuatro esquinas: las zonas (firmas,
 * horómetro, observaciones) quedan a dos y tres anchos de tabla de distancia y
 * con cuatro puntos cualquier error de una esquina se amplifica ahí. Medido
 * sobre las 56 páginas, separa mejor que la de cuatro esquinas y que un mapa
 * afín (que pierde la perspectiva de las fotos).
 */
function fitGridMap(columns: FittedLine[], rowLines: FittedLine[], midY: number): number[] | null {
  const x0 = lineAt(columns[0]!, midY)
  const span = lineAt(columns[4]!, midY) - x0
  if (span <= 0) return null
  const us = columns.map((column) => (lineAt(column, midY) - x0) / span)
  const vs = rowLines.map((_, index) => (index <= REGULAR_ROWS ? index : TABLE_ROWS) / TABLE_ROWS)
  const points: { u: number; v: number; x: number; y: number }[] = []
  rowLines.forEach((line, row) => columns.forEach((column, index) => {
    const { x, y } = intersect(column, line)
    points.push({ u: us[index]!, v: vs[row]!, x, y })
  }))
  const rows: number[][] = [], targets: number[] = []
  for (const p of points) {
    rows.push([p.u, p.v, 1, 0, 0, 0, -p.u * p.x, -p.v * p.x]); targets.push(p.x)
    rows.push([0, 0, 0, p.u, p.v, 1, -p.u * p.y, -p.v * p.y]); targets.push(p.y)
  }
  const h = leastSquares(rows, targets)
  return h ? [...h, 1] : null
}

/** Mínimos cuadrados por ecuaciones normales: sistemas chicos y bien condicionados. */
function leastSquares(rows: number[][], targets: number[]): number[] | null {
  const size = rows[0]!.length
  const normal = Array.from({ length: size }, () => new Array<number>(size).fill(0))
  const rhs = new Array<number>(size).fill(0)
  rows.forEach((row, index) => {
    for (let i = 0; i < size; i++) {
      rhs[i]! += row[i]! * targets[index]!
      for (let j = 0; j < size; j++) normal[i]![j]! += row[i]! * row[j]!
    }
  })
  return solve(normal, rhs)
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0
}

/** Fracción de trazo dentro de un cuadrilátero dado por sus cuatro esquinas, con margen interior. */
function quadInk(
  work: WorkImage,
  corners: { tl: { x: number; y: number }; tr: { x: number; y: number }; bl: { x: number; y: number }; br: { x: number; y: number } },
  insetX: number,
  insetY: number,
): number {
  const widthPx = Math.hypot(corners.tr.x - corners.tl.x, corners.tr.y - corners.tl.y)
  const heightPx = Math.hypot(corners.bl.x - corners.tl.x, corners.bl.y - corners.tl.y)
  const nx = Math.max(4, Math.round(widthPx * (1 - 2 * insetX)))
  const ny = Math.max(3, Math.round(heightPx * (1 - 2 * insetY)))
  let hits = 0, total = 0
  for (let j = 0; j < ny; j++) {
    const t = insetY + ((j + 0.5) / ny) * (1 - 2 * insetY)
    for (let i = 0; i < nx; i++) {
      const s = insetX + ((i + 0.5) / nx) * (1 - 2 * insetX)
      const x = Math.round((1 - t) * ((1 - s) * corners.tl.x + s * corners.tr.x) + t * ((1 - s) * corners.bl.x + s * corners.br.x))
      const y = Math.round((1 - t) * ((1 - s) * corners.tl.y + s * corners.tr.y) + t * ((1 - s) * corners.bl.y + s * corners.br.y))
      if (x < 0 || y < 0 || x >= work.width || y >= work.height) continue
      total++
      if (work.strokes[y * work.width + x]) hits++
    }
  }
  return total ? hits / total : 0
}

function zoneCorners(homography: number[], zone: Zone) {
  const map = (u: number, v: number) => applyHomography(homography, u, v / TABLE_ROWS)
  return { tl: map(zone.u0, zone.v0), tr: map(zone.u1, zone.v0), bl: map(zone.u0, zone.v1), br: map(zone.u1, zone.v1) }
}

/** Ubica la tabla y mide la tinta. `null` si no se reconoce. Exportada para la medición y las pruebas. */
export async function analyzeReporteEquiposPage(image: Buffer): Promise<PageAnalysis | null> {
  const loaded = await loadWorkImage(image)
  if (!loaded) return null
  const { work, vRuns, hRuns } = loaded
  const { width, height } = work

  const verticals = findLines(vRuns, width, height, {
    axis: "vertical", alongFrom: height * 0.2, alongTo: height * 0.9, acrossFrom: width * 0.35, acrossTo: width,
    maxSlope: 0.06, minCoverage: 0.12, minSeparation: 8,
  })
  const columns = pickMarkColumns(verticals, width)
  if (!columns) return null

  // Fin de la tabla: donde terminan las verticales de las columnas (mediana de las cinco).
  const extents = columns.map((line) => lineExtent(vRuns, width, height, line, "vertical", height * 0.1, height * 0.97, 10))
  const ends = extents.flatMap((extent) => (extent ? [extent.end] : []))
  const starts = extents.flatMap((extent) => (extent ? [extent.start] : []))
  if (ends.length < 3) return null
  const bottomGuess = median(ends)
  const topGuess = Math.min(median(starts), bottomGuess - 200)
  const midY = (topGuess + bottomGuess) / 2
  const left = lineAt(columns[0]!, midY)
  const right = lineAt(columns[4]!, midY)
  const columnPitch = (lineAt(columns[3]!, midY) - left) / 3

  const horizontals = findLines(hRuns, width, height, {
    axis: "horizontal", alongFrom: left + 4, alongTo: right - 4,
    acrossFrom: Math.max(0, bottomGuess - columnPitch * 8.5), acrossTo: bottomGuess + columnPitch * 0.3,
    maxSlope: 0.06, minCoverage: 0.45, minSeparation: Math.max(6, Math.round(columnPitch * 0.08)),
  })
  const rows = fitRowLines(horizontals, (left + right) / 2, bottomGuess, columnPitch)
  if (!rows) return null
  const { lines: rowLines, pitch } = rows

  const segments = refineSegments(hRuns, width, height, columns, rowLines, pitch)
  const cellInk: number[][] = []
  for (let row = 0; row < 25; row++) {
    const ratios: number[] = []
    for (let column = 0; column < 4; column++) {
      const corners = {
        tl: intersect(columns[column]!, segments[row]![column]!),
        tr: intersect(columns[column + 1]!, segments[row]![column]!),
        bl: intersect(columns[column]!, segments[row + 1]![column]!),
        br: intersect(columns[column + 1]!, segments[row + 1]![column]!),
      }
      ratios.push(quadInk(work, corners, CELL_INSET_X, CELL_INSET_Y))
    }
    cellInk.push(ratios)
  }

  const homography = fitGridMap(columns, rowLines, midY)
  if (!homography) return null
  const zoneInk = Object.fromEntries(
    (Object.keys(ZONES) as (keyof typeof ZONES)[]).map((name) => [name, quadInk(work, zoneCorners(homography, ZONES[name]), 0, 0)]),
  ) as Record<keyof typeof ZONES, number>

  return { width, height, columns, rowLines, segments, pitch, cellInk, zoneInk, homography }
}

/* ── Decisión ─────────────────────────────────────────────────────────── */

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function zoneBox(analysis: PageAnalysis, zone: Zone): PaperBox {
  const corners = zoneCorners(analysis.homography, zone)
  const xs = [corners.tl.x, corners.tr.x, corners.bl.x, corners.br.x]
  const ys = [corners.tl.y, corners.tr.y, corners.bl.y, corners.br.y]
  return {
    x0: clamp(Math.min(...xs) / analysis.width),
    y0: clamp(Math.min(...ys) / analysis.height),
    x1: clamp(Math.max(...xs) / analysis.width),
    y1: clamp(Math.max(...ys) / analysis.height),
  }
}

/**
 * N° impreso del talonario. Es tipografía, no manuscrito: el OCR local lo lee
 * bien si se le da sólo el recuadro y sólo dígitos. Se acepta una corrida de 5
 * a 7 dígitos; cualquier otra cosa es `null` (mejor tecleado que inventado).
 */
async function readFolio(image: Buffer, analysis: PageAnalysis): Promise<string | null> {
  const box = zoneBox(analysis, FOLIO_ZONE)
  const meta = await sharp(image, { failOn: "none" }).rotate().toBuffer({ resolveWithObject: true })
  const fullWidth = meta.info.width, fullHeight = meta.info.height
  const left = Math.floor(box.x0 * fullWidth), top = Math.floor(box.y0 * fullHeight)
  const cropWidth = Math.floor((box.x1 - box.x0) * fullWidth), cropHeight = Math.floor((box.y1 - box.y0) * fullHeight)
  if (cropWidth < 40 || cropHeight < 20) return null
  const crop = await sharp(meta.data)
    .extract({ left, top, width: Math.min(cropWidth, fullWidth - left), height: Math.min(cropHeight, fullHeight - top) })
    .grayscale()
    .resize({ width: 900 })
    .normalize()
    .png()
    .toBuffer()

  await acquireOcrSlot()
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null
  try {
    const tessdata = resolveLocalTessdata()
    worker = await createWorker(tessdata.languages, 1, {
      logger: () => {}, errorHandler: () => {}, langPath: tessdata.path, cacheMethod: "none", gzip: true,
    })
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: "0123456789" })
    const result = await worker.recognize(crop)
    const runs = (result.data.text.match(/\d{5,7}/g) ?? [])
    return runs.length === 1 ? runs[0]! : null
  } catch (error) {
    logger.warn("[reporte-equipos] OCR del folio", error)
    return null
  } finally {
    if (worker) { try { await worker.terminate() } catch { /* nada */ } }
    releaseOcrSlot()
  }
}

/**
 * Lee una página ya separada (JPEG/PNG). Nunca lanza por una página ilegible:
 * devuelve `EMPTY_READ` con el aviso.
 */
export async function readReporteEquiposPage(image: Buffer, options: { folio?: boolean } = {}): Promise<PaperReadResult> {
  let analysis: PageAnalysis | null
  try {
    analysis = await analyzeReporteEquiposPage(image)
  } catch (error) {
    logger.warn("[reporte-equipos] lectura de la página", error)
    return EMPTY_READ
  }
  if (!analysis) return EMPTY_READ

  const rows: PaperRowRead[] = REPORTE_EQUIPOS_FILAS.map((item, rowIndex) => {
    const [camionNormal, camionFalla, acopladoNormal, acopladoFalla] = analysis.cellInk[rowIndex]!
    return {
      rowIndex,
      itemId: item.id,
      camion: decideCell(camionNormal!, camionFalla!),
      acoplado: decideCell(acopladoNormal!, acopladoFalla!),
    }
  })
  const zone = (name: keyof typeof ZONES) => analysis.zoneInk[name] >= ZONE_THRESHOLD[name]
  const folio = options.folio === false ? null : await readFolio(image, analysis)

  return {
    readerVersion: READER_VERSION,
    tableFound: true,
    rows,
    ink: {
      observaciones: zone("observaciones"),
      solucionado: zone("solucionado"),
      controlMantencion: zone("controlMantencion"),
      horometroTermino: zone("horometroTermino"),
      firmas: { entrante: zone("firmaEntrante"), saliente: zone("firmaSaliente"), supervisor: zone("firmaSupervisor") },
    },
    folio,
    regions: {
      header: zoneBox(analysis, REGION_ZONES.header),
      table: zoneBox(analysis, REGION_ZONES.table),
      observaciones: zoneBox(analysis, REGION_ZONES.observaciones),
      firmas: zoneBox(analysis, REGION_ZONES.firmas),
    },
    warning: null,
  }
}
