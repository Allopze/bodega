import { describe, expect, it } from "vitest"
import { suggestWorksiteCode } from "./catalog-contract"

describe("suggestWorksiteCode", () => {
  it("propone el código del nombre: mayúsculas, sin tildes y con guiones", () => {
    expect(suggestWorksiteCode("Faena Norte")).toBe("FAENA-NORTE")
    expect(suggestWorksiteCode("  Cholguán - Arauco ")).toBe("CHOLGUAN-ARAUCO")
  })

  // El esquema admite 20 caracteres: un nombre largo no puede proponer un código que el servidor rechazaría.
  it("no pasa de 20 caracteres ni deja un guion colgando al cortar", () => {
    const code = suggestWorksiteCode("Planta de Procesamiento Santa Fe Sur")
    expect(code.length).toBeLessThanOrEqual(20)
    expect(code.endsWith("-")).toBe(false)
  })

  it("un nombre sin letras ni números no propone nada", () => {
    expect(suggestWorksiteCode("---")).toBe("")
  })
})
