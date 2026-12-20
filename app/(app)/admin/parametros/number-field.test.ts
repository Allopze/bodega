import { describe, expect, it } from "vitest"
import { formatInt, parseNumberText, readNumberField, rangeHelp, settingHelp, type FieldErrors } from "./number-field"

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

describe("parseNumberText", () => {
  it("acepta el separador de miles con que se muestra el valor y la coma decimal", () => {
    expect(parseNumberText("5.000.000")).toBe(5_000_000)
    expect(parseNumberText("10000")).toBe(10_000)
    expect(parseNumberText(" 3.650 ")).toBe(3_650)
    expect(parseNumberText("1,5")).toBe(1.5)
  })

  it("devuelve NaN con lo que no es un número", () => {
    expect(parseNumberText("")).toBeNaN()
    expect(parseNumberText("abc")).toBeNaN()
    expect(parseNumberText("12x")).toBeNaN()
  })
})

describe("readNumberField", () => {
  it("un campo vacío o ausente es un error en ese campo, no un «no se tocó»", () => {
    const errors: FieldErrors = {}
    expect(readNumberField(form({ days: "  " }), "days", { min: 1, max: 90 }, errors)).toBeUndefined()
    expect(readNumberField(form({}), "other", { min: 1, max: 90 }, errors)).toBeUndefined()
    expect(errors).toEqual({ days: ["Completa este campo"], other: ["Completa este campo"] })
  })

  it("acepta cualquier entero del rango, sin pasos mínimos (el monto de Analítica no es múltiplo de 100.000)", () => {
    const errors: FieldErrors = {}
    expect(readNumberField(form({ amount: "5000001" }), "amount", { min: 0 }, errors)).toBe(5_000_001)
    expect(readNumberField(form({ amount: "7.500.000" }), "amount", { min: 0 }, errors)).toBe(7_500_000)
    expect(errors).toEqual({})
  })

  it("dice el rango con separador de miles y la unidad", () => {
    const errors: FieldErrors = {}
    readNumberField(form({ rows: "5" }), "rows", { min: 100, max: 100_000 }, errors, "filas")
    readNumberField(form({ amount: "-1" }), "amount", { min: 0 }, errors)
    expect(errors.rows).toEqual(["Debe estar entre 100 y 100.000 filas"])
    expect(errors.amount).toEqual(["Debe ser mayor o igual a 0"])
  })

  it("rechaza lo que no es un entero", () => {
    const errors: FieldErrors = {}
    readNumberField(form({ a: "abc", b: "2,5" }), "a", { min: 1 }, errors)
    readNumberField(form({ a: "abc", b: "2,5" }), "b", { min: 1 }, errors)
    expect(errors).toEqual({ a: ["Escribe un número"], b: ["Escribe un número entero"] })
  })
})

describe("ayudas", () => {
  it("todas las pantallas dicen igual el predeterminado y el rango", () => {
    expect(settingHelp({ defaultText: "3 días", range: { min: 1, max: 365 }, unit: "días" }))
      .toBe("Predeterminado: 3 días. Rango permitido: 1 a 365 días.")
    expect(settingHelp({ defaultText: "$5.000.000", range: { min: 0 }, extra: "0 desactiva el filtro." }))
      .toBe("Predeterminado: $5.000.000. Mínimo: 0. 0 desactiva el filtro.")
    expect(rangeHelp({ min: 0.5, max: 20 }, "km")).toBe("Rango permitido: 0,5 a 20 km.")
    expect(formatInt(10_000)).toBe("10.000")
  })
})
