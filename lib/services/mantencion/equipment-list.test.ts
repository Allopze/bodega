import { describe, expect, it } from "vitest"
import { hasEquipmentListFilters, matchesEquipmentSearch, parseEquipmentListFilters, type EquipmentListRow } from "./equipment-list"

const row = { code: "KA-107", plate: "KJ-88-12", typeName: "Camión", brandName: "Volvo", model: "FH 540", worksiteName: "Santa Fe", scheduleName: "Camiones y tractos" } as EquipmentListRow

describe("búsqueda de la lista de equipos en la URL (?q=)", () => {
  it("lee el término sin espacios sobrantes y cuenta como filtro activo", () => {
    const filters = parseEquipmentListFilters({ q: "  ka-107 " })
    expect(filters.q).toBe("ka-107")
    expect(hasEquipmentListFilters(filters)).toBe(true)
  })

  it("sin término no hay búsqueda ni filtro", () => {
    expect(parseEquipmentListFilters({}).q).toBeUndefined()
    expect(hasEquipmentListFilters(parseEquipmentListFilters({}))).toBe(false)
  })

  it("busca por código, patente, marca, faena y pauta, sin tildes ni mayúsculas, con todas las palabras", () => {
    expect(matchesEquipmentSearch(row, "ka-107")).toBe(true)
    expect(matchesEquipmentSearch(row, "kj-88")).toBe(true)
    expect(matchesEquipmentSearch(row, "VOLVO fh")).toBe(true)
    expect(matchesEquipmentSearch(row, "santa fé")).toBe(true)
    expect(matchesEquipmentSearch(row, "tractos")).toBe(true)
    expect(matchesEquipmentSearch(row, "volvo scania")).toBe(false)
  })
})
