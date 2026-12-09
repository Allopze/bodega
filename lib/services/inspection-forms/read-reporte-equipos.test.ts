import { describe, expect, it } from "vitest"
import sharp from "sharp"
import {
  analyzeReporteEquiposPage,
  decideCell,
  proposedResult,
  readReporteEquiposPage,
} from "./read-reporte-equipos"

/* Una hoja sintética con la geometría del talonario: cuatro columnas de marca
 * (la cuarta, FALLA del acoplado, más angosta), 24 filas regulares y la de
 * AMPLIROLL más alta, más el encabezado NORMAL/FALLA. Las medidas imitan los
 * escaneos reales a 1400 px de ancho. */
const WIDTH = 1400
const HEIGHT = 1800
const COLUMN = 95
const COLUMNS = [930, 930 + COLUMN, 930 + 2 * COLUMN, 930 + 3 * COLUMN, 930 + 3 * COLUMN + Math.round(COLUMN * 0.78)]
const PITCH = 24
const BOTTOM = 1262
const TOP = BOTTOM - 1.65 * PITCH - 24 * PITCH
const HEADER_TOP = TOP - 1.27 * PITCH

function rowTop(row: number) {
  return TOP + row * PITCH
}

/** `marks`: [fila, columna 0..3] con un trazo diagonal dentro de la casilla. */
async function syntheticPage(marks: [number, number][], options: { rotate?: number } = {}) {
  const lines: string[] = []
  // Marco de la tabla completa (el rótulo de cada fila vive a la izquierda).
  lines.push(`<rect x="110" y="${HEADER_TOP}" width="${COLUMNS[4]! - 110}" height="${BOTTOM - HEADER_TOP}" fill="none" stroke="black" stroke-width="2"/>`)
  for (const x of COLUMNS) lines.push(`<line x1="${x}" y1="${HEADER_TOP}" x2="${x}" y2="${BOTTOM}" stroke="black" stroke-width="2"/>`)
  for (let row = 0; row <= 24; row++) lines.push(`<line x1="110" y1="${rowTop(row)}" x2="${COLUMNS[4]}" y2="${rowTop(row)}" stroke="black" stroke-width="2"/>`)
  for (const [row, column] of marks) {
    const x0 = COLUMNS[column]! + COLUMN * 0.3, y0 = rowTop(row) + PITCH * 0.75
    lines.push(`<path d="M ${x0} ${y0 - 4} L ${x0 + 10} ${y0} L ${x0 + 34} ${y0 - 14}" fill="none" stroke="#1a237e" stroke-width="3"/>`)
  }
  // Algo de texto manuscrito fuera de la tabla, como en el papel real.
  lines.push(`<path d="M 300 300 q 40 -40 80 0 t 80 0 t 80 0" fill="none" stroke="#1a237e" stroke-width="3"/>`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="100%" height="100%" fill="white"/>${lines.join("")}</svg>`
  let image = sharp(Buffer.from(svg)).flatten({ background: "white" })
  if (options.rotate) image = image.rotate(options.rotate, { background: "white" })
  return image.jpeg({ quality: 90 }).toBuffer()
}

describe("decideCell", () => {
  it("lectura limpia: una casilla marcada y la otra vacía", () => {
    expect(decideCell(0.05, 0)).toEqual({ mark: "normal", confidence: 1 })
    expect(decideCell(0, 0.05)).toEqual({ mark: "falla", confidence: 1 })
    expect(decideCell(0, 0.002)).toEqual({ mark: "blank", confidence: 1 })
    expect(decideCell(0.05, 0.04)).toEqual({ mark: "both", confidence: 1 })
  })

  it("tinta tenue no se decide sola", () => {
    expect(decideCell(0.011, 0)).toEqual({ mark: "normal", confidence: 0.5 })
    expect(decideCell(0.05, 0.011)).toEqual({ mark: "normal", confidence: 0.5 })
    expect(decideCell(0.01, 0.012).confidence).toBe(0)
  })
})

describe("proposedResult", () => {
  it("propone sólo lecturas limpias de una sola casilla", () => {
    expect(proposedResult({ mark: "normal", confidence: 1 })).toBe("conforming")
    expect(proposedResult({ mark: "falla", confidence: 1 })).toBe("non_conforming")
    expect(proposedResult({ mark: "normal", confidence: 0.5 })).toBeNull()
    expect(proposedResult({ mark: "both", confidence: 1 })).toBeNull()
    expect(proposedResult({ mark: "blank", confidence: 1 })).toBeNull()
    expect(proposedResult(undefined)).toBeNull()
  })
})

describe("analyzeReporteEquiposPage", () => {
  it("ubica la grilla y lee las marcas de cada casilla", async () => {
    const marks: [number, number][] = [[0, 0], [1, 0], [2, 1], [10, 0], [18, 1], [24, 0], [5, 2], [6, 3]]
    const analysis = await analyzeReporteEquiposPage(await syntheticPage(marks))
    expect(analysis).not.toBeNull()
    expect(analysis!.pitch).toBeGreaterThan(PITCH - 1.5)
    expect(analysis!.pitch).toBeLessThan(PITCH + 1.5)
    for (let row = 0; row < 25; row++) {
      for (let column = 0; column < 4; column++) {
        const marked = marks.some(([r, c]) => r === row && c === column)
        const ink = analysis!.cellInk[row]![column]!
        if (marked) expect(ink, `fila ${row + 1} columna ${column}`).toBeGreaterThanOrEqual(0.015)
        else expect(ink, `fila ${row + 1} columna ${column}`).toBeLessThan(0.008)
      }
    }
  })

  it("tolera la hoja levemente girada", async () => {
    const analysis = await analyzeReporteEquiposPage(await syntheticPage([[3, 0], [20, 1]], { rotate: 1.2 }))
    expect(analysis).not.toBeNull()
    expect(analysis!.cellInk[3]![0]!).toBeGreaterThanOrEqual(0.015)
    expect(analysis!.cellInk[20]![1]!).toBeGreaterThanOrEqual(0.015)
    expect(analysis!.cellInk[3]![1]!).toBeLessThan(0.008)
  })
})

describe("readReporteEquiposPage", () => {
  it("una imagen sin tabla devuelve la lectura vacía con aviso, sin lanzar", async () => {
    const blank = await sharp({ create: { width: 1000, height: 1400, channels: 3, background: "white" } }).jpeg().toBuffer()
    const read = await readReporteEquiposPage(blank, { folio: false })
    expect(read.tableFound).toBe(false)
    expect(read.rows).toEqual([])
    expect(read.warning).toMatch(/tabla/)
  })

  it("un archivo que no es imagen tampoco lanza", async () => {
    const read = await readReporteEquiposPage(Buffer.from("no es una imagen"), { folio: false })
    expect(read.tableFound).toBe(false)
  })

  it("propone las filas marcadas y deja en blanco las vacías", async () => {
    const read = await readReporteEquiposPage(await syntheticPage([[0, 0], [1, 1]]), { folio: false })
    expect(read.tableFound).toBe(true)
    expect(read.rows).toHaveLength(25)
    expect(proposedResult(read.rows[0]!.camion)).toBe("conforming")
    expect(proposedResult(read.rows[1]!.camion)).toBe("non_conforming")
    expect(read.rows[2]!.camion.mark).toBe("blank")
    expect(read.rows[0]!.acoplado.mark).toBe("blank")
  })
})
