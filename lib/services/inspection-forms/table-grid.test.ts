import { describe, expect, it } from "vitest"
import { pickMarkColumns, type FittedLine } from "./table-grid"

const PAGE_WIDTH = 1400
const line = (offset: number, support = 500): FittedLine => ({ offset, slope: 0, pivot: 0, support })
const offsets = (lines: FittedLine[] | null) => lines?.map((item) => item.offset) ?? null

describe("pickMarkColumns", () => {
  it("elige las cinco columnas de marca entre el marco de la hoja y otras líneas", () => {
    // Tres columnas de 100 px y la última de 78; 640, 755 y 1130 no son de la tabla.
    const columns = [700, 800, 900, 1000, 1078]
    const picked = pickMarkColumns([line(1130), line(755, 90), ...columns.map((offset) => line(offset)), line(640)], PAGE_WIDTH)
    expect(offsets(picked)).toEqual(columns)
  })

  it("sin cinco líneas con ese patrón no hay tabla", () => {
    expect(pickMarkColumns([700, 800, 900, 1000].map((offset) => line(offset)), PAGE_WIDTH)).toBeNull()
    expect(pickMarkColumns([700, 730, 900, 1000, 1078].map((offset) => line(offset)), PAGE_WIDTH)).toBeNull()
  })

  // La mesa oscura alrededor de la hoja, o una foto con poca luz, deja una línea candidata cada 8 px. Probar todas las
  // combinaciones de estas 113 son 140 millones; mientras tanto el servidor no atendía a nadie más.
  it("con una candidata cada 8 px (hoja sobre una mesa oscura) responde sin probar todas las combinaciones", () => {
    const candidates = Array.from({ length: 113 }, (_, index) => line(PAGE_WIDTH * 0.35 + index * 8, 100 + ((index * 37) % 90)))
    const startedAt = performance.now()
    expect(pickMarkColumns(candidates, PAGE_WIDTH)).toHaveLength(5)
    expect(performance.now() - startedAt).toBeLessThan(5_000)
  })
})
