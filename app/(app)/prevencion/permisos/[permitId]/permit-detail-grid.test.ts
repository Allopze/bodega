/**
 * La rejilla de datos del permiso pinta sus divisiones con el fondo del borde:
 * con el peligro MIPER (9 datos) quedaban tres celdas grises vacías a 1440 px.
 * La última celda ocupa lo que falta de su fila, en 2 columnas y en 4.
 */
import { describe, expect, it, vi } from "vitest"

vi.mock("../actions", () => ({}))

import { lastFactSpan } from "./permit-detail"

function spans(count: number, columns: 2 | 4): number {
  const classes = lastFactSpan(count).split(" ")
  const prefix = columns === 4 ? "md:col-span-" : "col-span-"
  const own = classes.find((c) => c.startsWith(prefix))
  if (own) return Number(own.slice(prefix.length))
  // Sin clase de `md`, la de móvil también rige en 4 columnas.
  const mobile = columns === 4 ? classes.find((c) => c.startsWith("col-span-")) : undefined
  return mobile ? Number(mobile.slice("col-span-".length)) : 1
}

describe("lastFactSpan", () => {
  it.each([8, 9, 10, 11, 12])("con %i datos la última fila queda llena en 2 y en 4 columnas", (count) => {
    for (const columns of [2, 4] as const) {
      const filledBeforeLast = (count - 1) % columns
      expect(filledBeforeLast + spans(count, columns)).toBe(columns)
    }
  })

  it("una fila completa no estira nada", () => {
    expect(lastFactSpan(8)).toBe("")
  })
})
