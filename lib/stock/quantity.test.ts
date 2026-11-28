import { describe, expect, it } from "vitest"
import { assertCentesimas, isWholeCents, normalizeStockQuantity, roundQty, toCents } from "./quantity"

describe("cantidades de stock en centésimas (ADR 0001, NP-2)", () => {
  it("convierte a centésimas enteras sin deriva de punto flotante", () => {
    expect(toCents(0.1 + 0.2)).toBe(30)
    expect(toCents(0.7)).toBe(70)
    expect(toCents("0.70")).toBe(70)
    expect(toCents(null)).toBe(0)
    expect(toCents(undefined)).toBe(0)
  })

  it("redondea a centésimas y acepta el texto que devuelve numeric", () => {
    expect(roundQty(0.30000000000000004)).toBe(0.3)
    expect(normalizeStockQuantity("0.70")).toBe(0.7)
    expect(normalizeStockQuantity("12345.67")).toBe(12345.67)
    expect(normalizeStockQuantity(null)).toBe(0)
    expect(normalizeStockQuantity(3)).toBe(3)
  })

  it("una cantidad sin centésimas válidas no se normaliza en silencio", () => {
    expect(() => normalizeStockQuantity("abc")).toThrow()
    expect(() => normalizeStockQuantity(Number.NaN)).toThrow()
  })

  it("distingue cantidades de hasta dos decimales", () => {
    expect(isWholeCents(0.7)).toBe(true)
    expect(isWholeCents(12)).toBe(true)
    expect(isWholeCents(0.1 + 0.2)).toBe(true)
    expect(isWholeCents(0.333)).toBe(false)
    expect(isWholeCents(1.005)).toBe(false)
    expect(() => assertCentesimas(0.333, "La cantidad")).toThrow("La cantidad admite como máximo dos decimales.")
    expect(() => assertCentesimas(0.33, "La cantidad")).not.toThrow()
  })
})
