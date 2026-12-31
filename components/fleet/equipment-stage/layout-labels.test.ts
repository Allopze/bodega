import { describe, expect, it } from "vitest"
import { spreadLabels } from "./layout-labels"

const right = (left: number[], widths: number[]) => left.map((x, i) => x + widths[i]!)

describe("rótulos del camión", () => {
  it("cada uno queda sobre su pieza cuando hay espacio", () => {
    const [x] = spreadLabels([{ anchor: 600, width: 100 }], 1000, 10, 6)
    expect(x).toBe(550)
  })

  it("no se pisan ni se salen aunque sus piezas estén juntas o contra el borde", () => {
    const widths = [120, 140, 130]
    const left = spreadLabels([{ anchor: 20, width: 120 }, { anchor: 60, width: 140 }, { anchor: 480, width: 130 }], 500, 10, 6)
    expect(left[0]).toBeGreaterThanOrEqual(10)
    const ends = right(left, widths)
    expect(left[1]).toBeGreaterThanOrEqual(ends[0]! + 6)
    expect(left[2]).toBeGreaterThanOrEqual(ends[1]! + 6)
    expect(ends[2]).toBeLessThanOrEqual(490)
  })
})
