/**
 * Geometría de la tabla NORMAL/FALLA del «Reporte de Equipos», ubicada por sus
 * líneas impresas.
 *
 * Por qué no fracciones fijas de la hoja (lo que hacía `reporte-equipos-layout`):
 * CamScanner recorta cada página distinto, la foto de celular llega inclinada y
 * con perspectiva, y medio renglón de desfase da lecturas plausibles y
 * equivocadas. Las líneas de la tabla, en cambio, están en todas las páginas: se
 * buscan, se ajustan como rectas (con su inclinación) y las casillas salen de sus
 * intersecciones.
 *
 * Todo es puro sobre máscaras de bytes, para poder probarlo sin fotografías.
 */

/** Recta casi vertical `x = offset + slope·(y − pivot)` o casi horizontal `y = offset + slope·(x − pivot)`. */
export interface FittedLine {
  offset: number
  slope: number
  pivot: number
  /** Píxeles de línea que la recta cubre. */
  support: number
}

export function lineAt(line: FittedLine, t: number): number {
  return line.offset + line.slope * (t - line.pivot)
}

/**
 * Tinta = más oscuro que el fondo vecino (fondo = la imagen desenfocada). Con
 * contraste local y no un umbral fijo: la iluminación de una foto cambia de una
 * punta a la otra de la hoja.
 */
export function buildInkMask(gray: Uint8Array, background: Uint8Array, ratio = 0.72): Uint8Array {
  const mask = new Uint8Array(gray.length)
  for (let index = 0; index < gray.length; index++) {
    // Piso de 120: en zonas muy oscuras (sombra, borde de la foto) todo sería tinta.
    const bg = Math.max(background[index]!, 120)
    mask[index] = gray[index]! < bg * ratio ? 1 : 0
  }
  return mask
}

/**
 * Píxeles que pertenecen a corridas largas en un eje: las líneas impresas. Un
 * tick o una letra no corre 40 píxeles seguidos en línea recta; una línea de la
 * tabla sí, aunque la tinta del operador la cruce. `gap` tolera cortes chicos
 * del escaneo.
 */
export function longRunMask(
  mask: Uint8Array,
  width: number,
  height: number,
  axis: "horizontal" | "vertical",
  minRun: number,
  gap = 2,
): Uint8Array {
  const out = new Uint8Array(mask.length)
  const lanes = axis === "horizontal" ? height : width
  const length = axis === "horizontal" ? width : height
  const at = axis === "horizontal"
    ? (lane: number, position: number) => lane * width + position
    : (lane: number, position: number) => position * width + lane
  for (let lane = 0; lane < lanes; lane++) {
    let start = -1
    let last = -10
    const flush = () => {
      if (start >= 0 && last - start + 1 >= minRun) {
        for (let position = start; position <= last; position++) out[at(lane, position)] = 1
      }
    }
    for (let position = 0; position < length; position++) {
      if (!mask[at(lane, position)]) continue
      if (start < 0 || position - last > gap + 1) {
        flush()
        start = position
      }
      last = position
    }
    flush()
  }
  return out
}

interface LineSearch {
  /** Eje de la línea buscada. */
  axis: "horizontal" | "vertical"
  /** Tramo a lo largo de la línea que se mira (y para verticales, x para horizontales). */
  alongFrom: number
  alongTo: number
  /** Tramo transversal donde puede estar la línea. */
  acrossFrom: number
  acrossTo: number
  /** Inclinaciones a probar (pendiente máxima absoluta). */
  maxSlope: number
  /** Fracción mínima del tramo `along` que la línea debe cubrir. */
  minCoverage: number
  /** Distancia mínima entre dos líneas. */
  minSeparation: number
}

/**
 * Busca rectas en una máscara de corridas largas: primero la inclinación común
 * (la que más concentra la proyección), después las crestas de esa proyección y,
 * por último, afina pendiente y posición de cada una por separado —con
 * perspectiva, las líneas no son paralelas entre sí—.
 */
export function findLines(lineMask: Uint8Array, width: number, height: number, search: LineSearch): FittedLine[] {
  const vertical = search.axis === "vertical"
  const pivot = (search.alongFrom + search.alongTo) / 2
  const along0 = Math.max(0, Math.floor(search.alongFrom))
  const along1 = Math.min(vertical ? height : width, Math.ceil(search.alongTo))
  const across0 = Math.max(0, Math.floor(search.acrossFrom))
  const across1 = Math.min(vertical ? width : height, Math.ceil(search.acrossTo))
  const pixel = (along: number, across: number) => (vertical ? lineMask[along * width + across]! : lineMask[across * width + along]!)

  // Los puntos de línea dentro de la ventana, una sola vez.
  const points: number[] = []
  for (let along = along0; along < along1; along++) {
    for (let across = across0; across < across1; across++) {
      if (pixel(along, across)) points.push(along, across)
    }
  }
  if (points.length === 0) return []

  const margin = Math.ceil(search.maxSlope * (along1 - along0)) + 2
  const size = across1 - across0 + 2 * margin
  let best: { slope: number; histogram: Float64Array; score: number } | null = null
  const step = 0.0025
  for (let slope = -search.maxSlope; slope <= search.maxSlope + 1e-9; slope += step) {
    const histogram = new Float64Array(size)
    for (let index = 0; index < points.length; index += 2) {
      const bin = Math.round(points[index + 1]! - slope * (points[index]! - pivot)) - across0 + margin
      if (bin >= 0 && bin < size) histogram[bin]!++
    }
    let score = 0
    for (const value of histogram) score += value * value
    if (!best || score > best.score) best = { slope, histogram, score }
  }
  if (!best) return []

  const span = along1 - along0
  const threshold = span * search.minCoverage
  const smoothed = (bin: number) => (best!.histogram[bin - 1] ?? 0) + best!.histogram[bin]! + (best!.histogram[bin + 1] ?? 0)
  const crests: number[] = []
  for (let bin = 1; bin < size - 1; bin++) {
    const value = smoothed(bin)
    if (value < threshold) continue
    if (value < smoothed(bin - 1) || value < smoothed(bin + 1)) continue
    const last = crests[crests.length - 1]
    if (last !== undefined && bin - last < search.minSeparation) {
      if (value > smoothed(last)) crests[crests.length - 1] = bin
      continue
    }
    crests.push(bin)
  }

  // Afinado por línea: pendiente ±0,015 y posición ±3 contando soporte en ±1 px.
  const support = (offset: number, slope: number) => {
    let count = 0
    for (let along = along0; along < along1; along++) {
      const center = Math.round(offset + slope * (along - pivot))
      for (let delta = -1; delta <= 1; delta++) {
        const across = center + delta
        if (across < 0 || across >= (vertical ? width : height)) continue
        if (pixel(along, across)) { count++; break }
      }
    }
    return count
  }
  return crests.map((bin) => {
    const coarse = bin - margin + across0
    let fit = { offset: coarse, slope: best!.slope, support: support(coarse, best!.slope) }
    for (let slope = best!.slope - 0.015; slope <= best!.slope + 0.015 + 1e-9; slope += 0.0015) {
      for (let offset = coarse - 3; offset <= coarse + 3; offset++) {
        const value = support(offset, slope)
        if (value > fit.support) fit = { offset, slope, support: value }
      }
    }
    return { ...fit, pivot }
  })
}

/** Tramo continuo más largo que la recta cubre en la máscara (tolera cortes de `gap`). */
export function lineExtent(
  lineMask: Uint8Array,
  width: number,
  height: number,
  line: FittedLine,
  axis: "horizontal" | "vertical",
  from: number,
  to: number,
  gap: number,
): { start: number; end: number } | null {
  const vertical = axis === "vertical"
  let bestStart = -1, bestEnd = -1, start = -1, last = -1e9
  for (let along = Math.max(0, Math.floor(from)); along < Math.min(vertical ? height : width, Math.ceil(to)); along++) {
    const center = Math.round(lineAt(line, along))
    let on = false
    for (let delta = -1; delta <= 1 && !on; delta++) {
      const across = center + delta
      if (across < 0 || across >= (vertical ? width : height)) continue
      on = vertical ? lineMask[along * width + across]! === 1 : lineMask[across * width + along]! === 1
    }
    if (!on) continue
    if (start < 0 || along - last > gap) start = along
    last = along
    if (last - start > bestEnd - bestStart) { bestStart = start; bestEnd = last }
  }
  return bestStart < 0 ? null : { start: bestStart, end: bestEnd }
}

/**
 * Lo que se acepta como columnas de marca: ancho medio de las tres primeras (fracción de la página), cuánto puede
 * apartarse cada una de ese medio y ancho de la cuarta respecto de él.
 */
const MARK_COLUMNS = { minMean: 0.045, maxMean: 0.1, maxDeviation: 0.15, minNarrow: 0.6, maxNarrow: 0.95 }
/** Holgura en píxeles para que un redondeo no descarte antes de tiempo una combinación justo en el límite. */
const ROUNDING = 1e-6

/**
 * Las cinco verticales de las columnas de marca: camión NORMAL | FALLA, acoplado
 * NORMAL | FALLA. En el talonario las tres primeras columnas tienen el mismo
 * ancho y la cuarta (FALLA del acoplado) es más angosta, ~0,78 de las otras
 * (medido en los escaneos de nov-dic 2026). Ese patrón distingue la tabla del
 * marco exterior de la hoja, que corre paralelo un poco más a la derecha.
 */
export function pickMarkColumns(lines: FittedLine[], pageWidth: number): FittedLine[] | null {
  const sorted = [...lines].sort((a, b) => a.offset - b.offset)
  const gapBetween = (from: number, to: number) => sorted[to]!.offset - sorted[from]!.offset
  const { minMean, maxMean, maxDeviation, minNarrow, maxNarrow } = MARK_COLUMNS
  let best: { columns: FittedLine[]; score: number } | null = null
  for (let index = 0; index + 4 < sorted.length; index++) {
    for (let fifth = index + 4; fifth < sorted.length; fifth++) {
      // El ancho total (tres columnas iguales más la angosta) ya acota el de cada una. Se descarta aquí sólo lo que las
      // condiciones de abajo rechazarían, así que el resultado no cambia. Sin esto, una hoja fotografiada sobre una mesa
      // oscura (una candidata cada 8 px) eran millones de combinaciones: 8 s por página en un Mac, sin atender a nadie más.
      const span = gapBetween(index, fifth)
      if (span > pageWidth * maxMean * (3 + maxNarrow) + ROUNDING) break
      if (span < pageWidth * minMean * (3 + minNarrow) - ROUNDING) continue
      const minGap = (span / (3 + maxNarrow)) * (1 - maxDeviation) - ROUNDING
      const maxGap = (span / (3 + minNarrow)) * (1 + maxDeviation) + ROUNDING
      // Las cuatro primeras deben ser consecutivas entre las candidatas, salvo ruido: se prueban
      // las combinaciones de 4 ordenadas a partir de `index`.
      for (let b = index + 1; b < fifth && gapBetween(index, b) <= maxGap; b++) {
        if (gapBetween(index, b) < minGap) continue
        for (let c = b + 1; c < fifth && gapBetween(b, c) <= maxGap; c++) {
          if (gapBetween(b, c) < minGap) continue
          for (let d = c + 1; d < fifth && gapBetween(c, d) <= maxGap; d++) {
            const columns = [sorted[index]!, sorted[b]!, sorted[c]!, sorted[d]!, sorted[fifth]!]
            const gaps = columns.slice(1).map((line, k) => line.offset - columns[k]!.offset)
            const mean = (gaps[0]! + gaps[1]! + gaps[2]!) / 3
            if (mean < pageWidth * minMean || mean > pageWidth * maxMean) continue
            const deviation = Math.max(...gaps.slice(0, 3).map((gap) => Math.abs(gap - mean))) / mean
            if (deviation > maxDeviation) continue
            const narrow = gaps[3]! / mean
            if (narrow < minNarrow || narrow > maxNarrow) continue
            const score = columns.reduce((sum, line) => sum + line.support, 0) * (1 - deviation) * (1 - Math.abs(narrow - 0.78))
            if (!best || score > best.score) best = { columns, score }
          }
        }
      }
    }
  }
  return best?.columns ?? null
}

/** Intersección de una vertical con una horizontal (resuelve el par de rectas). */
export function intersect(vertical: FittedLine, horizontal: FittedLine): { x: number; y: number } {
  // x = vo + vs·(y − vp) ; y = ho + hs·(x − hp)
  let y = lineAt(horizontal, lineAt(vertical, horizontal.offset))
  for (let iteration = 0; iteration < 4; iteration++) {
    const x = lineAt(vertical, y)
    y = lineAt(horizontal, x)
  }
  return { x: lineAt(vertical, y), y }
}
