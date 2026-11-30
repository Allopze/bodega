import { describe, expect, it } from "vitest"
import { layoutChartGrid, layoutPresentSlots, unusedColumns, type ChartColumns, type SlotKind, type SlotSpan } from "./chart-layout"

const WIDTHS: Record<SlotSpan, readonly [number, number]> = { one: [1, 1], wide: [2, 2], fillXl: [2, 1], full: [2, 3] }

/** Columnas sobrantes de un reparto en ambos cortes (xl = 2 columnas; 2xl = las que elija el reparto). */
function gaps(kinds: SlotKind[]) {
  const { spans, columns } = layoutChartGrid(kinds)
  // En la grilla de 2 columnas `2xl` repite `xl` (`charts2` lleva `full`/`fillXl` a la fila de 2).
  const xxl = (span: SlotSpan) => (columns === 3 ? WIDTHS[span][1] : WIDTHS[span][0])
  return {
    spans,
    columns,
    xl: unusedColumns(spans.map((span) => WIDTHS[span][0]), 2),
    wide: unusedColumns(spans.map(xxl), columns),
  }
}

/** Todas las secuencias de hasta `max` celdas con los tipos dados. */
function sequences(max: number): SlotKind[][] {
  const kinds: SlotKind[] = ["one", "wide", "full"]
  const out: SlotKind[][] = []
  const walk = (current: SlotKind[]) => {
    if (current.length > 0) out.push([...current])
    if (current.length === max) return
    for (const kind of kinds) walk([...current, kind])
  }
  walk([])
  return out
}

describe("unusedColumns", () => {
  it("cuenta las columnas que quedan vacías", () => {
    expect(unusedColumns([1], 2)).toBe(1)
    expect(unusedColumns([2, 1], 3)).toBe(0)
    expect(unusedColumns([1, 2], 3)).toBe(0)
    expect(unusedColumns([1, 2], 2)).toBe(1) // el 2 no cabe junto al 1: deja una columna vacía
    expect(unusedColumns([2, 2, 1, 1], 3)).toBe(3)
  })
})

describe("layoutChartGrid", () => {
  it("sin celdas no hay reparto", () => {
    expect(layoutChartGrid([])).toEqual({ spans: [], columns: 3 })
  })

  it("no deja una columna vacía en ningún corte, con cualquier combinación de hasta 6 celdas", () => {
    for (const kinds of sequences(6)) {
      const result = gaps(kinds)
      expect(result.xl, `${kinds.join(",")} xl`).toBe(0)
      expect(result.wide, `${kinds.join(",")} 2xl (${result.columns} columnas)`).toBe(0)
    }
  })

  it("dos gráficos van de a dos también en 2xl: en una grilla de 3 la tercera columna quedaba vacía (Planificación, 2026-11-30)", () => {
    expect(layoutChartGrid(["one", "one"])).toEqual({ spans: ["one", "one"], columns: 2 })
  })

  it("cuatro van de a dos en todos los cortes, sin ensanchar ninguno a fila completa", () => {
    expect(layoutChartGrid(["one", "one", "one", "one"])).toEqual({ spans: ["one", "one", "one", "one"], columns: 2 })
  })

  it("tres y seis van de a tres en 2xl", () => {
    expect(layoutChartGrid(["one", "one", "one"])).toEqual({ spans: ["one", "one", "fillXl"], columns: 3 })
    expect(layoutChartGrid(["one", "one", "one", "one", "one", "one"]).columns).toBe(3)
  })

  it("uno solo ocupa todo el ancho", () => {
    const { spans, columns } = layoutChartGrid(["one"])
    expect(spans).toHaveLength(1)
    expect(gaps(["one"]).wide).toBe(0)
    expect(columns === 2 ? spans[0] === "wide" : spans[0] === "full").toBe(true)
  })

  it("una celda ancha seguida de una simple: 2 + 1 en 2xl y la simple abre la fila en xl", () => {
    expect(layoutChartGrid(["wide", "one"])).toEqual({ spans: ["wide", "fillXl"], columns: 3 })
  })

  it("una celda ancha sola no deja la tercera columna vacía", () => {
    expect(layoutChartGrid(["wide"])).toEqual({ spans: ["wide"], columns: 2 })
  })

  it("en la grilla de 2 columnas no usa anchos con variante de 2xl", () => {
    for (const kinds of sequences(5)) {
      const { spans, columns } = layoutChartGrid(kinds)
      if (columns === 2) expect(spans.every((span) => span === "one" || span === "wide"), kinds.join(",")).toBe(true)
    }
  })
})

describe("layoutPresentSlots", () => {
  it("las celdas ausentes no cuentan y devuelven null en su lugar", () => {
    const result = layoutPresentSlots([
      { kind: "one", present: true },
      { kind: "one", present: false },
      { kind: "one", present: true },
    ])
    expect(result).toEqual({ spans: ["one", null, "one"], columns: 2 satisfies ChartColumns })
  })
})
