import sharp, { type OverlayOptions } from "sharp"
import { analyzeReporteEquiposPage, TABLE_ROWS, type PageAnalysis, type Zone } from "./read-reporte-equipos"
import { applyHomography } from "./rectify"
import { strokeInk } from "./header-fields"
import type { DetailInk } from "./detail-read"

/**
 * Recorta lo manuscrito fuera del encabezado del «Reporte de Equipos» y arma el
 * mosaico que lee el modelo en la segunda consulta (`paper-reader-client.ts`,
 * 2026-12-16): el bloque del operador y el área, la tabla «Control de
 * mantención» en dos mitades y los bloques de observaciones y «solucionado
 * durante el turno».
 *
 * A diferencia del encabezado, cada recorte lleva adentro sus rótulos impresos
 * (OPERADOR, ÁREA DE TRABAJO, AC. MOTOR… LITROS, OBSERVACIONES, SOLUCIONADO):
 * en las fotos con la hoja curvada la extrapolación desde la tabla se corre hasta
 * un renglón (medido sobre las 56 páginas reales de nov–dic 2026), y con el
 * rótulo a la vista el modelo sigue sabiendo qué es cada cosa. Nunca salen las
 * firmas ni la página completa.
 */

/** Escala del lienzo rectificado, la misma del encabezado (px por unidad de tabla). */
const PX_U = 520
const PX_V = 34

/** Faena, operador, área y horómetro de inicio, con sus rótulos (u: ancho de las columnas de marca; v: altos de fila). */
const LEFT_BLOCK: Zone = { u0: -2.42, u1: -0.28, v0: -16.9, v1: -9.6 }
/** «Control de mantención»: rótulos de grupo, rótulos de casilla y la fila de valores, partida en dos mitades que se solapan. */
const CONTROL_LEFT: Zone = { u0: -2.26, u1: -0.4, v0: -6.7, v1: -2.8 }
const CONTROL_RIGHT: Zone = { u0: -0.5, u1: 1.06, v0: -6.7, v1: -2.8 }
/** OBSERVACIONES y SOLUCIONADO DURANTE EL TURNO, con sus títulos, hasta antes de las firmas. */
const NOTES_BLOCK: Zone = { u0: -2.42, u1: 1.18, v0: 26.1, v1: 36.8 }

/** Escala de cada recorte en el mosaico: el control va más grande (dígitos chicos en casillas). */
const SCALE = { left: 0.62, control: 0.8, notes: 0.66 } as const

interface GrayPage { data: Buffer; width: number; height: number; channels: number; sx: number; sy: number }
interface Canvas { d: Uint8Array; w: number; h: number }

async function loadGray(image: Buffer, analysis: PageAnalysis): Promise<GrayPage> {
  const { data, info } = await sharp(image, { failOn: "none" }).rotate().greyscale().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height, channels: info.channels, sx: info.width / analysis.width, sy: info.height / analysis.height }
}

/** La zona rectificada con la homografía de la tabla (bilineal, blanco fuera de la foto). */
function rectifyZone(page: GrayPage, analysis: PageAnalysis, zone: Zone): Canvas {
  const w = Math.round((zone.u1 - zone.u0) * PX_U), h = Math.round((zone.v1 - zone.v0) * PX_V)
  const d = new Uint8Array(w * h)
  const at = (index: number) => page.data[index * page.channels]!
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const point = applyHomography(analysis.homography, zone.u0 + x / PX_U, (zone.v0 + y / PX_V) / TABLE_ROWS)
      const px = point.x * page.sx, py = point.y * page.sy
      const ix = Math.floor(px), iy = Math.floor(py)
      if (ix < 0 || iy < 0 || ix >= page.width - 1 || iy >= page.height - 1) { d[y * w + x] = 255; continue }
      const fx = px - ix, fy = py - iy, i = iy * page.width + ix
      d[y * w + x] = Math.round(
        at(i) * (1 - fx) * (1 - fy) + at(i + 1) * fx * (1 - fy) + at(i + page.width) * (1 - fx) * fy + at(i + page.width + 1) * fx * fy,
      )
    }
  }
  return { d, w, h }
}

const toImage = (canvas: Canvas) => sharp(Buffer.from(canvas.d), { raw: { width: canvas.w, height: canvas.h, channels: 1 } })

/* ── Renglones del operador y el área, para medir su tinta ───────────────── */

/**
 * Los cuatro renglones del bloque izquierdo (faena, operador, área, horómetro)
 * están impresos a distancias fijas: se buscan juntos, como un peine, en vez de
 * uno por uno. Medido sobre las 56 páginas: separaciones de 50, 54 y 52 px del
 * lienzo, y la faena entre 47 y 90 px bajo el borde del bloque.
 */
const LINE_OFFSETS: readonly number[] = [0, 50, 104, 156]
const COMB_FROM = 21
const COMB_TO = 108
/** Suma mínima de los cuatro renglones (cada uno, fracción de píxeles oscuros) para creerle al peine. */
const COMB_MIN_SCORE = 1.4
/** Tramo x de los renglones donde se mide (sin rótulos ni la columna de la derecha). */
const LINE_X0 = Math.round((-1.6 - LEFT_BLOCK.u0) * PX_U)
const LINE_X1 = Math.round((-0.5 - LEFT_BLOCK.u0) * PX_U)

function darkRow(canvas: Canvas, y: number): number {
  if (y < 0 || y >= canvas.h) return 0
  let dark = 0
  for (let x = LINE_X0; x < LINE_X1; x++) if (canvas.d[y * canvas.w + x]! < 140) dark++
  return dark / (LINE_X1 - LINE_X0)
}

/** Las y de los cuatro renglones en el lienzo del bloque, o `null` si no se ven con claridad. */
export function findLeftLines(canvas: Canvas): number[] | null {
  const peak = (y: number) => Math.max(darkRow(canvas, y - 2), darkRow(canvas, y - 1), darkRow(canvas, y), darkRow(canvas, y + 1), darkRow(canvas, y + 2))
  let best = { base: COMB_FROM, score: -1 }
  for (let base = COMB_FROM; base <= COMB_TO; base++) {
    const score = LINE_OFFSETS.reduce((sum, offset) => sum + peak(base + offset), 0)
    if (score > best.score) best = { base, score }
  }
  if (best.score < COMB_MIN_SCORE) return null
  return LINE_OFFSETS.map((offset) => {
    let line = { y: best.base + offset, score: -1 }
    for (let y = best.base + offset - 4; y <= best.base + offset + 4; y++) {
      const score = darkRow(canvas, y)
      if (score > line.score) line = { y, score }
    }
    return line.y
  })
}

/**
 * Fracción de trazo desde la cual el operador o el área traen algo escrito. Medido
 * 2026-12-16 sobre las 56 páginas: un renglón vacío mide hasta 0,015 (la «J» de
 * un nombre del renglón de arriba baja hasta él) y el área escrita más corta
 * («CMPC»), 0,031.
 */
export const DETAIL_INK_THRESHOLD = 0.02

/** Lo escrito sobre un renglón: entre el renglón de arriba y el propio, desde `u0` hasta el final del renglón. */
async function lineCrop(canvas: Canvas, above: number, line: number, u0: number): Promise<Buffer | null> {
  const x0 = Math.max(0, Math.round((u0 - LEFT_BLOCK.u0) * PX_U))
  const x1 = Math.min(canvas.w, Math.round((-0.36 - LEFT_BLOCK.u0) * PX_U))
  const y0 = Math.max(0, above + 4), y1 = Math.min(canvas.h, line + 3)
  if (x1 - x0 < 40 || y1 - y0 < 16) return null
  return toImage(canvas).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).png().toBuffer()
}

/** Tinta del operador y del área; `null` en los dos si los renglones no se ubican (entonces no se filtra lo leído). */
async function leftInk(canvas: Canvas): Promise<{ operador: number | null; area: number | null }> {
  const lines = findLeftLines(canvas)
  if (!lines) return { operador: null, area: null }
  const [faena, operador, area] = lines as [number, number, number, number]
  const ink = async (crop: Buffer | null) => (crop ? strokeInk(crop, { leftCut: 0, reach: 0.42 }) : null)
  return {
    operador: await ink(await lineCrop(canvas, faena, operador, -1.86)),
    area: await ink(await lineCrop(canvas, operador, area, -1.64)),
  }
}

/* ── Mosaico ──────────────────────────────────────────────────────────────── */

const GAP = 18

async function buildMosaic(parts: { canvas: Canvas; scale: number }[]): Promise<Buffer> {
  const scaled = parts.map((part) => ({
    canvas: part.canvas,
    w: Math.max(1, Math.round(part.canvas.w * part.scale)),
    h: Math.max(1, Math.round(part.canvas.h * part.scale)),
  }))
  const width = Math.max(...scaled.map((part) => part.w))
  const composites: OverlayOptions[] = []
  let y = 0
  for (const [index, part] of scaled.entries()) {
    if (index > 0) {
      // Una raya gris entre recortes: deja claro que son pedazos distintos de la hoja.
      composites.push({ input: { create: { width, height: 2, channels: 3, background: "#b4b4b4" } }, left: 0, top: y + GAP / 2 - 1 })
      y += GAP
    }
    composites.push({ input: await toImage(part.canvas).resize({ width: part.w, height: part.h, fit: "fill" }).png().toBuffer(), left: 0, top: y })
    y += part.h
  }
  return sharp({ create: { width, height: y, channels: 3, background: "#ffffff" } }).composite(composites).jpeg({ quality: 88 }).toBuffer()
}

/* ── Entrada ──────────────────────────────────────────────────────────────── */

export interface PreparedDetail {
  /** JPEG con los cuatro recortes, de arriba abajo: operador y área, control (dos mitades), observaciones y solucionado. */
  mosaic: Buffer
  /**
   * Tinta del operador y del área (`null` = no se pudo medir). La del control, las
   * observaciones y lo solucionado ya la midió la lectura de la subida
   * (`extraction.ink`) y la agrega quien llama.
   */
  ink: Pick<DetailInk, "operador" | "area">
  /** Fracción de trazo medida, para calibrar. */
  inkRatio: { operador: number | null; area: number | null }
}

/** Recortes, tinta y mosaico del detalle; `null` si no se reconoce la tabla. */
export async function prepareDetail(image: Buffer, analysis?: PageAnalysis | null): Promise<PreparedDetail | null> {
  if (analysis === undefined) analysis = await analyzeReporteEquiposPage(image)
  if (!analysis) return null
  const page = await loadGray(image, analysis)
  const left = rectifyZone(page, analysis, LEFT_BLOCK)
  const ratio = await leftInk(left)
  const mosaic = await buildMosaic([
    { canvas: left, scale: SCALE.left },
    { canvas: rectifyZone(page, analysis, CONTROL_LEFT), scale: SCALE.control },
    { canvas: rectifyZone(page, analysis, CONTROL_RIGHT), scale: SCALE.control },
    { canvas: rectifyZone(page, analysis, NOTES_BLOCK), scale: SCALE.notes },
  ])
  const gate = (value: number | null) => (value == null ? null : value >= DETAIL_INK_THRESHOLD)
  return { mosaic, ink: { operador: gate(ratio.operador), area: gate(ratio.area) }, inkRatio: ratio }
}
