import { describe, expect, it } from "vitest"
import { CATEGORY_CODE_FORMAT, suggestCategoryCode } from "./labels"

describe("suggestCategoryCode", () => {
  it("quita tildes y une las palabras con guion bajo", () => {
    expect(suggestCategoryCode("Gestión preventiva")).toBe("gestion_preventiva")
    expect(suggestCategoryCode("  Equipos, vehículos y maquinaria ")).toBe("equipos_vehiculos_y_maquinaria")
  })

  it("antepone una letra cuando el nombre parte con número", () => {
    expect(suggestCategoryCode("5S y orden")).toBe("c_5s_y_orden")
  })

  it("devuelve vacío si el nombre no trae letras ni números", () => {
    expect(suggestCategoryCode("¡¡¡")).toBe("")
    expect(suggestCategoryCode("")).toBe("")
  })

  it("siempre cumple el formato que exige el servidor y no pasa de 60 caracteres", () => {
    for (const name of ["Gestión preventiva", "5S", "Ñandú & Co.", "x".repeat(200)]) {
      const code = suggestCategoryCode(name)
      expect(code).toMatch(CATEGORY_CODE_FORMAT)
      expect(code.length).toBeLessThanOrEqual(60)
    }
  })
})
