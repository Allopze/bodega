import { describe, expect, it } from "vitest"
import { PREVENTION_GLOSSARY, preventionTerm } from "./glossary"

describe("glosario de Prevención", () => {
  it("define todos los términos pedidos", () => {
    for (const term of ["N°", "RE-36", "JDPR", "PRF", "GES", "PREXOR", "PLANESI", "LOTO", "AST", "JSA", "DO-48", "TGBH", "CPHS", "MIPER", "Acuse"]) {
      expect(preventionTerm(term), term).not.toBeNull()
    }
    for (const entry of Object.values(PREVENTION_GLOSSARY)) {
      expect(entry.definition.length).toBeGreaterThan(20)
      expect(entry.expansion.length).toBeGreaterThan(3)
    }
  })

  it("N° aclara que no es un artículo", () => {
    expect(preventionTerm("N°")?.definition).toMatch(/no es un artículo/i)
  })

  it("un término desconocido devuelve null", () => {
    expect(preventionTerm("XYZ")).toBeNull()
  })
})
