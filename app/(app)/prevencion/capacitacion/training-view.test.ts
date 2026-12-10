import { describe, expect, it } from "vitest"
import { parseTrainingTypeParam, splitCharlasByCatalog } from "./training-view"

describe("parseTrainingTypeParam (PER-17)", () => {
  it("traduce ?tipo= y deja pasar lo desconocido sin filtrar", () => {
    expect(parseTrainingTypeParam("curso")).toBe("course")
    expect(parseTrainingTypeParam(["campana"])).toBe("campaign")
    expect(parseTrainingTypeParam("otro")).toBeUndefined()
    expect(parseTrainingTypeParam(undefined)).toBeUndefined()
  })
})

describe("splitCharlasByCatalog (PER-17)", () => {
  const row = (code: string, title: string, n: number[]) => ({ code, title, pdtpActivityNumbers: n })
  it("agrupa las charlas N°38 por código y deja el resto en su orden", () => {
    const rows = [
      row("CAP-23", "Charlas (charla 2 de 5)", [38]),
      row("CAP-03", "EPP", [63]),
      row("CAP-22", "Charlas (charla 1 de 5)", [38]),
      row("CAP-23", "Charlas (charla 2 de 5)", [38]),
    ]
    const { others, charlas } = splitCharlasByCatalog(rows)
    expect(others.map((r) => r.code)).toEqual(["CAP-03"])
    expect(charlas.map((g) => [g.code, g.label, g.rows.length])).toEqual([["CAP-22", "Charla 1 de 5", 1], ["CAP-23", "Charla 2 de 5", 2]])
  })
})
