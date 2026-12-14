import { describe, expect, it } from "vitest"
import { omittedGuideLinesNotice } from "./guide-omitted-lines"

describe("omittedGuideLinesNotice (F67)", () => {
  it("sin líneas no dice nada", () => {
    expect(omittedGuideLinesNotice([])).toBe("")
  })

  it("una línea: la nombra con su cantidad, dice por qué no viaja y cómo se recibe", () => {
    const text = omittedGuideLinesNotice([{ name: "Bolsa de basura industrial", quantity: 10, unitOfMeasure: "unidad" }])
    expect(text).toContain("«Bolsa de basura industrial» (10 unidades) no viaja en una guía")
    expect(text).toContain("texto libre")
    expect(text).toContain("«Recepción en faena»")
  })

  it("varias: nombra las tres primeras y resume el resto", () => {
    const lines = ["A", "B", "C", "D", "E"].map((name) => ({ name, quantity: 1, unitOfMeasure: "unidad" }))
    const text = omittedGuideLinesNotice(lines)
    expect(text).toContain("«A» (1 unidad), «B» (1 unidad), «C» (1 unidad) y 2 más no viajan en una guía")
    expect(text).not.toContain("«D»")
  })
})
