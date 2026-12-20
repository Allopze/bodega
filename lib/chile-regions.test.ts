import { describe, expect, it } from "vitest"
import { CHILE_REGIONS, isChileRegion } from "./chile-regions"

describe("regiones de Chile", () => {
  it("son las 16, sin repetir, de norte a sur y con el nombre corto", () => {
    expect(CHILE_REGIONS).toHaveLength(16)
    expect(new Set(CHILE_REGIONS).size).toBe(16)
    expect(CHILE_REGIONS[0]).toBe("Arica y Parinacota")
    expect(CHILE_REGIONS.at(-1)).toBe("Magallanes")
    // Metropolitana queda entre Valparaíso y O'Higgins; Ñuble antes de Biobío.
    expect(CHILE_REGIONS.slice(5, 11)).toEqual(["Valparaíso", "Metropolitana", "O'Higgins", "Maule", "Ñuble", "Biobío"])
  })

  it("reconoce sólo el nombre exacto de la lista", () => {
    expect(isChileRegion("Biobío")).toBe(true)
    expect(isChileRegion("Ñuble")).toBe(true)
    expect(isChileRegion("Biobio")).toBe(false)
    expect(isChileRegion("VIII Región")).toBe(false)
    expect(isChileRegion("")).toBe(false)
  })
})
