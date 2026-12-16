import sharp, { type OverlayOptions } from "sharp"
import { analyzeReporteEquiposPage, TABLE_ROWS, type PageAnalysis } from "./read-reporte-equipos"
import { applyHomography } from "./rectify"
import { HEADER_LABEL_TEMPLATES, MOSAIC_ROW_LABELS } from "./header-assets"
import { HEADER_FIELDS, type HeaderField } from "./header-read"

/**
 * Recorta lo manuscrito del encabezado del «Reporte de Equipos» y arma el
 * mosaico que lee el modelo (`paper-reader-client.ts`).
 *
 * Es el mismo procedimiento que se midió contra 56 páginas reales el
 * 2026-12-09/10, sin cambiar constantes:
 *
 *   1. La tabla NORMAL/FALLA ya ubicada (`analyzeReporteEquiposPage`) da una
 *      homografía; con ella se rectifica la franja del encabezado a un lienzo
 *      fijo (1872 × 816 px).
 *   2. En ese lienzo, cada campo se ubica por su rótulo impreso (calce por
 *      correlación normalizada en dos escalas, contra la plantilla de
 *      `header-assets.ts`) y se alinea a su renglón; la extrapolación desde la
 *      tabla sola se desvía en hojas curvas o fotos con perspectiva.
 *   3. Se mide la tinta de cada recorte sin renglones ni texto vecino: un campo
 *      sin trazo es blanco aunque el modelo transcriba algo.
 *   4. Los cinco recortes van en un mosaico con su etiqueta numerada.
 */

/* ── 1. Rectificación del encabezado ──────────────────────────────────────── */

/** Franja del encabezado en unidades de la tabla (u: ancho de las columnas de marca; v: altos de fila). */
const U0 = -2.4, U1 = 1.2, V0 = -27, V1 = -3
const PX_U = 520
const PX_V = 34

/** Lienzo del encabezado en gris, como JPEG (la medición trabajó sobre ese JPEG, con su compresión). */
async function rectifyHeader(image: Buffer, analysis: PageAnalysis): Promise<Buffer> {
  const { data, info } = await sharp(image, { failOn: "none" }).rotate().greyscale().raw().toBuffer({ resolveWithObject: true })
  const channels = info.channels
  const sx = info.width / analysis.width, sy = info.height / analysis.height
  const width = Math.round((U1 - U0) * PX_U), height = Math.round((V1 - V0) * PX_V)
  const out = Buffer.alloc(width * height)
  const at = (index: number) => data[index * channels]!
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const point = applyHomography(analysis.homography, U0 + x / PX_U, (V0 + y / PX_V) / TABLE_ROWS)
      const px = point.x * sx, py = point.y * sy
      const ix = Math.floor(px), iy = Math.floor(py)
      if (ix < 0 || iy < 0 || ix >= info.width - 1 || iy >= info.height - 1) { out[y * width + x] = 255; continue }
      const fx = px - ix, fy = py - iy, i = iy * info.width + ix
      out[y * width + x] = Math.round(
        at(i) * (1 - fx) * (1 - fy) + at(i + 1) * fx * (1 - fy) + at(i + info.width) * (1 - fx) * fy + at(i + info.width + 1) * fx * fy,
      )
    }
  }
  return sharp(out, { raw: { width, height, channels: 1 } }).jpeg({ quality: 90 }).toBuffer()
}

/* ── 2. Ubicación de cada campo por su rótulo ─────────────────────────────── */

type Box = [x: number, y: number, width: number, height: number]

/**
 * En el lienzo de referencia: `label`, la caja del rótulo impreso; `crop`, la del
 * campo como [x0, x1, y0, y1]; `line`, la y del renglón (o el borde inferior del
 * recuadro de la fecha); `lx`, el tramo x donde se busca ese renglón.
 */
const FIELD_GEOMETRY: Record<HeaderField, { label: Box; crop: [number, number, number, number]; line: number; lx: [number, number] }> = {
  fecha: { label: [1120, 310, 100, 44], crop: [1320, 1710, 282, 392], line: 368, lx: [1340, 1670] },
  equipo: { label: [1120, 420, 220, 48], crop: [1338, 1760, 377, 473], line: 461, lx: [1350, 1740] },
  turno: { label: [1120, 474, 105, 44], crop: [1338, 1760, 451, 527], line: 515, lx: [1350, 1740] },
  inicio: { label: [56, 526, 255, 48], crop: [276, 645, 502, 582], line: 570, lx: [320, 630] },
  termino: { label: [646, 532, 118, 46], crop: [745, 1035, 502, 582], line: 570, lx: [770, 1020] },
}
/** Radio de búsqueda del rótulo (px del lienzo) y escalas probadas. */
const SEARCH_RADIUS = 150
const SCALES = [0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25]
/** Calce mínimo para creerle al rótulo; si no, se usa la posición de referencia. */
const MIN_LABEL_SCORE = 0.45

interface GrayImage { d: Uint8Array; w: number; h: number }
interface Template { z: Float32Array; w: number; h: number; norm: number }

async function grayAt(jpeg: Buffer, width: number, factor: number): Promise<GrayImage> {
  const { data, info } = await sharp(jpeg).greyscale().resize({ width: Math.round(width / factor) }).raw().toBuffer({ resolveWithObject: true })
  return { d: data, w: info.width, h: info.height }
}

const templateCache = new Map<string, Promise<Template>>()

function templateAt(field: HeaderField, factor: number, scale: number): Promise<Template> {
  const key = `${field}:${factor}:${scale}`
  let cached = templateCache.get(key)
  if (!cached) {
    const [, , w, h] = FIELD_GEOMETRY[field].label
    const tw = Math.max(4, Math.round((w * scale) / factor)), th = Math.max(4, Math.round((h * scale) / factor))
    cached = sharp(Buffer.from(HEADER_LABEL_TEMPLATES[field], "base64"))
      .greyscale().resize({ width: tw, height: th, fit: "fill" }).raw().toBuffer({ resolveWithObject: true })
      .then(({ data }) => {
        let mean = 0
        for (const value of data) mean += value
        mean /= data.length
        const z = new Float32Array(data.length)
        let sumSquares = 0
        for (let i = 0; i < data.length; i++) { z[i] = data[i]! - mean; sumSquares += z[i]! * z[i]! }
        return { z, w: tw, h: th, norm: Math.sqrt(sumSquares) }
      })
    templateCache.set(key, cached)
  }
  return cached
}

/** Correlación normalizada de la plantilla con la imagen en (ox, oy); -1 fuera de la imagen. */
function ncc(image: GrayImage, template: Template, ox: number, oy: number): number {
  if (ox < 0 || oy < 0 || ox + template.w > image.w || oy + template.h > image.h) return -1
  let sum = 0, sumSquares = 0, cross = 0
  const n = template.w * template.h
  for (let y = 0; y < template.h; y++) {
    const row = (oy + y) * image.w + ox, templateRow = y * template.w
    for (let x = 0; x < template.w; x++) {
      const value = image.d[row + x]!
      sum += value; sumSquares += value * value; cross += value * template.z[templateRow + x]!
    }
  }
  const variance = sumSquares - (sum * sum) / n
  if (variance <= 1e-6 || template.norm === 0) return -1
  return cross / (Math.sqrt(variance) * template.norm)
}

interface LabelMatch { score: number; x: number; y: number; s: number }

/** Grueso a 1/4 en todas las escalas, fino a 1/2 alrededor del mejor. */
async function locateLabel(quarter: GrayImage, half: GrayImage, field: HeaderField): Promise<LabelMatch> {
  const [lx, ly] = FIELD_GEOMETRY[field].label
  let best: LabelMatch = { score: -2, x: lx, y: ly, s: 1 }
  for (const scale of SCALES) {
    const template = await templateAt(field, 4, scale)
    const cx = lx / 4, cy = ly / 4, r = SEARCH_RADIUS / 4
    for (let oy = Math.round(cy - r); oy <= cy + r; oy++) {
      for (let ox = Math.round(cx - r); ox <= cx + r; ox++) {
        const score = ncc(quarter, template, ox, oy)
        if (score > best.score) best = { score, x: ox * 4, y: oy * 4, s: scale }
      }
    }
  }
  let fine = { ...best }
  for (const scale of [best.s - 0.025, best.s, best.s + 0.025]) {
    const template = await templateAt(field, 2, scale)
    for (let oy = best.y / 2 - 4; oy <= best.y / 2 + 4; oy++) {
      for (let ox = best.x / 2 - 4; ox <= best.x / 2 + 4; ox++) {
        const score = ncc(half, template, ox, oy)
        if (score > fine.score) fine = { score, x: ox * 2, y: oy * 2, s: scale }
      }
    }
  }
  return fine
}

/** La fila más oscura (renglón impreso) cerca de `expected`, prefiriendo la más cercana ante un empate. */
function findLine(image: GrayImage, x0: number, x1: number, expected: number, radius: number): { y: number; score: number } {
  let best = expected, bestScore = -1
  for (let y = Math.round(expected - radius); y <= expected + radius; y++) {
    if (y < 0 || y >= image.h) continue
    let dark = 0
    for (let x = Math.max(0, x0); x < Math.min(image.w, x1); x++) if (image.d[y * image.w + x]! < 140) dark++
    const score = dark / (x1 - x0)
    if (score > bestScore + 0.02 || (Math.abs(score - bestScore) <= 0.02 && Math.abs(y - expected) < Math.abs(best - expected))) {
      best = y
      bestScore = Math.max(score, bestScore)
    }
  }
  return { y: best, score: bestScore }
}

async function cropFields(rect: Buffer): Promise<Record<HeaderField, Buffer | null>> {
  const { width } = await sharp(rect).metadata()
  const quarter = await grayAt(rect, width!, 4)
  const half = await grayAt(rect, width!, 2)
  const full = await grayAt(rect, width!, 1)
  const matches = {} as Record<HeaderField, LabelMatch>
  for (const field of HEADER_FIELDS) matches[field] = await locateLabel(quarter, half, field)

  const crops = {} as Record<HeaderField, Buffer | null>
  for (const field of HEADER_FIELDS) {
    const geometry = FIELD_GEOMETRY[field]
    let label = geometry.label
    let match = matches[field]
    // El rótulo de INICIO queda al borde de la hoja: si calza mal, se ancla con el de TÉRMINO (mismo renglón).
    if (field === "inicio" && match.score < 0.8 && matches.termino.score > match.score) {
      label = FIELD_GEOMETRY.termino.label
      match = matches.termino
    }
    const ok = match.score >= MIN_LABEL_SCORE
    const s = ok ? match.s : 1, ax = ok ? match.x : label[0], ay = ok ? match.y : label[1]
    const map = (cx: number, cy: number) => [ax + (cx - label[0]) * s, ay + (cy - label[1]) * s] as const
    const [lineX0] = map(geometry.lx[0], 0), [lineX1] = map(geometry.lx[1], 0), [, lineY] = map(0, geometry.line)
    const line = findLine(full, Math.round(lineX0), Math.round(lineX1), Math.round(lineY), 10)
    const dy = line.score > 0.3 ? line.y - lineY : 0
    let [x0, y0] = map(geometry.crop[0], geometry.crop[2])
    let [x1, y1] = map(geometry.crop[1], geometry.crop[3])
    y0 += dy; y1 += dy
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0))
    x1 = Math.min(full.w, Math.round(x1)); y1 = Math.min(full.h, Math.round(y1))
    crops[field] = x1 - x0 >= 8 && y1 - y0 >= 8
      ? await sharp(rect).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).png().toBuffer()
      : null
  }
  return crops
}

/* ── 3. Tinta de cada campo ───────────────────────────────────────────────── */

/** Fracción de trazo desde la cual un campo trae algo escrito (medido: vacíos < 0,005). */
export const FIELD_INK_THRESHOLD = 0.005

/**
 * Trazo manuscrito de un recorte, sin renglones ni bordes impresos, sin la cola
 * del rótulo a la izquierda de los horómetros y sin lo que asoma del renglón de
 * arriba (componentes que no bajan al renglón). Fracción del área.
 */
export async function fieldInk(crop: Buffer, field: HeaderField): Promise<number> {
  return strokeInk(crop, {
    leftCut: field === "inicio" ? 30 : field === "termino" ? 22 : 0,
    reach: field === "fecha" ? 0 : 0.42,
  })
}

/**
 * La medición de `fieldInk` con sus dos perillas a la vista, para otros recortes
 * (el operador y el área del detalle, `detail-fields.ts`). `leftCut`: columnas
 * que se blanquean a la izquierda (cola del rótulo); `reach`: fracción del alto
 * a la que debe bajar un trazo para contar (0 = todos).
 */
export async function strokeInk(crop: Buffer, options: { leftCut: number; reach: number }): Promise<number> {
  const { data, info } = await sharp(crop).greyscale().normalise().raw().toBuffer({ resolveWithObject: true })
  const W = info.width, H = info.height, channels = info.channels
  const d = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) d[i] = data[i * channels]!
  const dark = (index: number) => d[index]! < 150

  // Renglones y bordes: tramos horizontales largos y verticales que cruzan casi todo el alto.
  const kill = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) {
    let x = 0
    while (x < W) {
      if (!dark(y * W + x)) { x++; continue }
      let end = x
      while (end < W && dark(y * W + end)) end++
      if (end - x >= 60) {
        for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++) for (let xx = x; xx < end; xx++) kill[yy * W + xx] = 1
      }
      x = end
    }
  }
  for (let x = 0; x < W; x++) {
    let y = 0
    while (y < H) {
      if (!dark(y * W + x)) { y++; continue }
      let end = y
      while (end < H && dark(end * W + x)) end++
      if (end - y >= H * 0.55) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) for (let yy = y; yy < end; yy++) kill[yy * W + xx] = 1
      }
      y = end
    }
  }
  for (let i = 0; i < W * H; i++) if (kill[i]) d[i] = 255
  const leftCut = options.leftCut
  for (let y = 0; y < H; y++) for (let x = 0; x < leftCut && x < W; x++) d[y * W + x] = 255

  // Componentes conexas: fuera las motas y las que no bajan al renglón (texto del renglón de arriba).
  const labels = new Int32Array(W * H)
  const components: { maxY: number; size: number }[] = [{ maxY: 0, size: 0 }]
  for (let i = 0; i < W * H; i++) {
    if (d[i]! >= 150 || labels[i]) continue
    const id = components.length
    const stack = [i]
    labels[i] = id
    let maxY = 0, size = 0
    while (stack.length) {
      const j = stack.pop()!
      size++
      const y = (j / W) | 0, x = j - y * W
      if (y > maxY) maxY = y
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy, xx = x + dx
          if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue
          const k = yy * W + xx
          if (!labels[k] && d[k]! < 150) { labels[k] = id; stack.push(k) }
        }
      }
    }
    components.push({ maxY, size })
  }
  const reach = options.reach * H
  let ink = 0
  for (let i = 0; i < W * H; i++) {
    const component = labels[i] ? components[labels[i]!] : undefined
    if (component && (component.size < 8 || component.maxY < reach)) continue
    if (d[i]! < 120) ink++
  }
  return ink / (W * H)
}

/* ── 4. Mosaico ───────────────────────────────────────────────────────────── */

const ROW_H = 56
const LABEL_W = 210
const ROW_GAP = 6

async function buildMosaic(crops: Record<HeaderField, Buffer | null>): Promise<Buffer> {
  const composites: OverlayOptions[] = []
  let y = 0, maxWidth = LABEL_W
  for (const field of HEADER_FIELDS) {
    composites.push({ input: Buffer.from(MOSAIC_ROW_LABELS[field], "base64"), left: 0, top: y })
    const crop = crops[field]
    if (crop) {
      const meta = await sharp(crop).metadata()
      const width = Math.max(1, Math.round((meta.width! * ROW_H) / meta.height!))
      composites.push({ input: await sharp(crop).resize({ height: ROW_H, width, fit: "fill" }).toBuffer(), left: LABEL_W, top: y })
      maxWidth = Math.max(maxWidth, LABEL_W + width)
    }
    y += ROW_H + ROW_GAP
  }
  return sharp({ create: { width: maxWidth, height: y, channels: 3, background: "#ffffff" } })
    .composite(composites).jpeg({ quality: 90 }).toBuffer()
}

/* ── Entrada ──────────────────────────────────────────────────────────────── */

export interface PreparedHeader {
  /** JPEG con los cinco renglones etiquetados: lo que ve el modelo. */
  mosaic: Buffer
  /** Fracción de trazo por campo. */
  ink: Record<HeaderField, number>
}

/**
 * Recortes, tinta y mosaico de una página; `null` si no se reconoce la tabla (sin ella no hay encabezado que ubicar).
 * `analysis`: la tabla ya ubicada, si quien llama también arma el detalle (se ubica una sola vez).
 */
export async function prepareHeader(image: Buffer, analysis?: PageAnalysis | null): Promise<PreparedHeader | null> {
  if (analysis === undefined) analysis = await analyzeReporteEquiposPage(image)
  if (!analysis) return null
  const rect = await rectifyHeader(image, analysis)
  const crops = await cropFields(rect)
  const ink = {} as Record<HeaderField, number>
  for (const field of HEADER_FIELDS) {
    const crop = crops[field]
    ink[field] = crop ? await fieldInk(crop, field) : 0
  }
  return { mosaic: await buildMosaic(crops), ink }
}
