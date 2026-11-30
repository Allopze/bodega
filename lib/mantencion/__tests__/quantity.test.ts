import { describe, expect, it } from "vitest"
import { formatQuantity, parseQuantity, QUANTITY_MAX, quantityIssue, quantityPreview } from "../quantity"

describe("parseQuantity: el parser es-CL único (UI-NP-2)", () => {
  it.each([
    ["1.500", 1500], ["1,5", 1.5], ["1.500,5", 1500.5], ["1.5", 1.5], ["1,50", 1.5],
    ["8.100", 8100], [" 3,25 ", 3.25], ["2", 2], [String(QUANTITY_MAX), QUANTITY_MAX],
  ])("«%s» vale %s", (text, value) => expect(parseQuantity(text)).toBe(value))

  it.each(["", "   ", "0", "-1", "abc", "1,2,3", "100001", "1e3", "1.234.567", "1,555", "2,001", "5400 km"])(
    "«%s» no es una cantidad",
    (text) => expect(parseQuantity(text)).toBeNull(),
  )

  it("el tope es 100.000 (ADR 0001, NP-1)", () => {
    expect(QUANTITY_MAX).toBe(100_000)
  })
})

describe("quantityIssue: la unidad decide si se admiten decimales (UI-NP-26)", () => {
  it.each([["1,5", "litro"], ["0,5", "kg"], ["2,25", "metro"], ["1.500", "metro"], ["3", "unidad"], ["1,50", "litros"]])(
    "«%s» en «%s» no tiene falla",
    (text, unit) => expect(quantityIssue(text, unit)).toBeNull(),
  )

  it.each([["1,5", "unidad"], ["1,5", "par"], ["0,5", "caja"], ["1,5", undefined], ["1,5", null]])(
    "«%s» en «%s» (unidad que se cuenta entera) es «entera»",
    (text, unit) => expect(quantityIssue(text, unit)).toBe("entera"),
  )

  it("dice qué falta: vacía, inválida, con más de dos decimales o fuera del tope", () => {
    expect(quantityIssue("", "litro")).toBe("vacia")
    expect(quantityIssue("   ", "litro")).toBe("vacia")
    expect(quantityIssue("0", "litro")).toBe("invalida")
    expect(quantityIssue("abc", "litro")).toBe("invalida")
    expect(quantityIssue("100001", "litro")).toBe("invalida")
    expect(quantityIssue("1,555", "litro")).toBe("decimales")
    // Más de dos decimales se dice antes que la unidad entera.
    expect(quantityIssue("1,555", "unidad")).toBe("decimales")
  })
})

describe("formatQuantity y quantityPreview: lo que se lee en pantalla", () => {
  it("coma decimal y punto de miles, hasta dos decimales", () => {
    expect(formatQuantity(1.5)).toBe("1,5")
    expect(formatQuantity(1500)).toBe("1.500")
    expect(formatQuantity(1500.5)).toBe("1.500,5")
    expect(formatQuantity(0.25)).toBe("0,25")
  })

  it("la vista previa concuerda la unidad con la cantidad: «1,5 litros», «1 litro», «2 unidades»", () => {
    expect(quantityPreview(1.5, "litro")).toBe("1,5 litros")
    expect(quantityPreview(1, "litro")).toBe("1 litro")
    expect(quantityPreview(2, "unidad")).toBe("2 unidades")
    expect(quantityPreview(0.5, "kg")).toBe("0,5 kg")
    expect(quantityPreview(1.5)).toBe("1,5")
    expect(quantityPreview(3, "  ")).toBe("3")
  })

  it("lo que se escribe se lee igual al volver a parsearlo", () => {
    for (const value of [1.5, 1500, 1500.5, 0.25]) expect(parseQuantity(formatQuantity(value))).toBe(value)
  })
})
