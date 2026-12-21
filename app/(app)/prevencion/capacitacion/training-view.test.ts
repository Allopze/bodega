import { describe, expect, it } from "vitest"
import {
  courseLinkSummary,
  courseOriginLabel,
  parseCourseParam,
  parseTrainingTypeParam,
  parseTrainingViewParam,
  safeReturnHref,
  splitCharlasByCatalog,
  trainingViewHref,
  withTrainingParams,
} from "./training-view"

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

describe("vistas de la página (?vista=)", () => {
  it("sin parámetro o con uno desconocido es el control anual; «cursos» es la otra vista", () => {
    expect(parseTrainingViewParam(undefined)).toBe("control")
    expect(parseTrainingViewParam("control")).toBe("control")
    expect(parseTrainingViewParam("otra")).toBe("control")
    expect(parseTrainingViewParam("cursos")).toBe("cursos")
    expect(parseTrainingViewParam(["cursos", "control"])).toBe("cursos")
  })

  it("el enlace de cada vista conserva el año y suelta los filtros de la otra", () => {
    expect(trainingViewHref("control", 2026)).toBe("/prevencion/capacitacion?year=2026")
    expect(trainingViewHref("cursos", 2026)).toBe("/prevencion/capacitacion?vista=cursos&year=2026")
  })
})

describe("?curso= y ?volver=", () => {
  it("?curso= abre la ficha, salvo «vencen», que en el control anual significa otra cosa", () => {
    expect(parseCourseParam("ptci-abc")).toBe("ptci-abc")
    expect(parseCourseParam(" ptci-abc ")).toBe("ptci-abc")
    expect(parseCourseParam("vencen")).toBeNull()
    expect(parseCourseParam("")).toBeNull()
    expect(parseCourseParam(undefined)).toBeNull()
    expect(parseCourseParam(null)).toBeNull()
  })

  it("?volver= sólo acepta rutas internas de la plataforma", () => {
    expect(safeReturnHref("/prevencion/pdtp/p-1/habilitacion?pestana=actividades&actividad=a-1")).toBe("/prevencion/pdtp/p-1/habilitacion?pestana=actividades&actividad=a-1")
    expect(safeReturnHref("/prevencion/pdtp/p-1/editar")).toBe("/prevencion/pdtp/p-1/editar")
    expect(safeReturnHref("https://ejemplo.cl/robo")).toBeNull()
    expect(safeReturnHref("//ejemplo.cl/robo")).toBeNull()
    expect(safeReturnHref("/\\ejemplo.cl")).toBeNull()
    expect(safeReturnHref("javascript:alert(1)")).toBeNull()
    expect(safeReturnHref("/api/prevencion/capacitacion/export")).toBeNull()
    expect(safeReturnHref("/prevencion/pdtp/\u0000x")).toBeNull()
    expect(safeReturnHref("/" + "a".repeat(700))).toBeNull()
    expect(safeReturnHref(undefined)).toBeNull()
  })
})

describe("withTrainingParams", () => {
  it("fija y borra parámetros sobre la URL actual y suelta la página salvo que se pida conservarla", () => {
    expect(withTrainingParams("vista=cursos&year=2026&page=3", { curso: "c-1" })).toBe("/prevencion/capacitacion?vista=cursos&year=2026&curso=c-1")
    expect(withTrainingParams("vista=cursos&year=2026&page=3", { curso: "c-1" }, { keepPage: true })).toBe("/prevencion/capacitacion?vista=cursos&year=2026&page=3&curso=c-1")
    expect(withTrainingParams(new URLSearchParams("vista=cursos&nuevo=1&volver=%2Fprevencion%2Fpdtp%2Fp-1"), { nuevo: null, curso: "c-9" }, { keepPage: true }))
      .toBe("/prevencion/capacitacion?vista=cursos&volver=%2Fprevencion%2Fpdtp%2Fp-1&curso=c-9")
    expect(withTrainingParams("", {})).toBe("/prevencion/capacitacion")
  })
})

describe("cursos: rótulos de la lista", () => {
  it("dice de dónde vino cada curso y cómo cuenta en el programa preventivo", () => {
    expect(courseOriginLabel("catalog")).toBe("Del programa anual")
    expect(courseOriginLabel("user")).toBe("Creado en la plataforma")
    expect(courseLinkSummary(0)).toBe("Sin vincular")
    expect(courseLinkSummary(1)).toBe("1 actividad vinculada")
    expect(courseLinkSummary(3)).toBe("3 actividades vinculadas")
  })
})
