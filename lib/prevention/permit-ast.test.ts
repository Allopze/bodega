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
  it("muestra 5 y entrega TODO el resto aparte (F97): nada del AST que se acusa queda sin poder leerse", () => {
    const many = {
      steps: [{ stepOrder: 1, hazards: Array.from({ length: 7 }, (_, i) => `P${i}`), controls: Array.from({ length: 8 }, (_, i) => `C${i}`) }],
      controls: [],
    }
    const preview = permitAstPreview(many)
    expect(preview.hazards).toEqual(["P0", "P1", "P2", "P3", "P4"])
    expect(preview.moreHazards).toEqual(["P5", "P6"])
    expect(preview.controls).toHaveLength(5)
    expect(preview.moreControls).toEqual(["C5", "C6", "C7"])
    // Lo visible más el resto es exactamente la lista completa que ata el acuse (digest).
    const { hazards, controls } = permitAstLists(many)
    expect([...preview.hazards, ...preview.moreHazards]).toEqual(hazards)
    expect([...preview.controls, ...preview.moreControls]).toEqual(controls)
  })
  it("con 5 o menos no hay resto", () => {
    const preview = permitAstPreview({ steps: [{ stepOrder: 1, hazards: ["A", "B"], controls: ["C", "D", "E", "F", "G"] }], controls: [] })
    expect(preview.moreHazards).toEqual([])
    expect(preview.moreControls).toEqual([])
  })
  it("el resto también se lee con defensa: sin textos vacíos, sin no-textos y sin repetidos", () => {
    const odd = {
      steps: [{
        stepOrder: 1,
        hazards: ["A", "B", "C", "D", "E", " F ", "F", "", "   ", 7, null, { x: 1 }, ["G"], "G"],
        controls: "no es lista",
      }],
      controls: [],
    }
    const preview = permitAstPreview(odd)
    expect(preview.hazards).toEqual(["A", "B", "C", "D", "E"])
    expect(preview.moreHazards).toEqual(["F", "G"])
    expect(preview.controls).toEqual([])
    expect(preview.moreControls).toEqual([])
  })
  it("el digest cambia con el contenido y no con el orden de entrada", () => {
    const reordered = { ...source, steps: [...source.steps].reverse() }
    expect(permitAstDigest(source)).toBe(permitAstDigest(reordered))
    expect(permitAstDigest(source)).not.toBe(permitAstDigest({ ...source, controls: [] }))
    expect(permitAstDigest(source)).toMatch(/^[0-9a-f]{64}$/)
  })
})
