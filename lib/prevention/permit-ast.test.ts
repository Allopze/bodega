import { describe, expect, it } from "vitest"
import { permitAstDigest, permitAstLists, permitAstPreview } from "./permit-ast"

const source = {
  steps: [
    { stepOrder: 2, hazards: ["Caída"], controls: ["Arnés", "Arnés"] },
    { stepOrder: 1, hazards: ["Corte", 5, null], controls: "no es lista" },
  ],
  controls: [{ description: " Línea de vida " }, { description: "" }],
}

describe("permit-ast", () => {
  it("lee defensivamente y sin repetidos", () => {
    expect(permitAstLists(source)).toEqual({ hazards: ["Corte", "Caída"], controls: ["Arnés", "Línea de vida"] })
  })
  it("recorta a 5 y cuenta lo oculto", () => {
    const many = { steps: [{ stepOrder: 1, hazards: Array.from({ length: 7 }, (_, i) => `P${i}`), controls: [] }], controls: [] }
    const preview = permitAstPreview(many)
    expect(preview.hazards).toHaveLength(5)
    expect(preview.hiddenHazards).toBe(2)
  })
  it("el digest cambia con el contenido y no con el orden de entrada", () => {
    const reordered = { ...source, steps: [...source.steps].reverse() }
    expect(permitAstDigest(source)).toBe(permitAstDigest(reordered))
    expect(permitAstDigest(source)).not.toBe(permitAstDigest({ ...source, controls: [] }))
    expect(permitAstDigest(source)).toMatch(/^[0-9a-f]{64}$/)
  })
})
