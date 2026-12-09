import { describe, expect, it } from "vitest"
import {
  assessDocumentSections,
  documentSectionsFor,
  PTS_DOCUMENT_TYPE_CODE,
  PTS_SECTION_IDS,
  PTS_SECTIONS,
  RIOHS_DOCUMENT_TYPE_CODE,
  sanitizeNotApplicable,
  sanitizeSectionPages,
} from "./document-sections"
import { assessRiohsCompleteness, RIOHS_SECTION_IDS, RIOHS_SECTIONS } from "./riohs"

describe("assessDocumentSections — RIOHS sin regresión", () => {
  it("da lo mismo que assessRiohsCompleteness", () => {
    for (const checked of [[], RIOHS_SECTION_IDS, RIOHS_SECTION_IDS.filter((id) => id !== "sanciones"), [...RIOHS_SECTION_IDS, "inventado"]]) {
      const generic = assessDocumentSections(RIOHS_DOCUMENT_TYPE_CODE, checked)!
      const legacy = assessRiohsCompleteness(checked)
      expect(generic.complete).toBe(legacy.complete)
      expect(generic.percent).toBe(legacy.percent)
      expect(generic.declaredCount).toBe(legacy.declaredCount)
      expect(generic.mandatoryCount).toBe(legacy.mandatoryCount)
      expect(generic.missing.map((section) => section.id)).toEqual(legacy.missing.map((section) => section.id))
      expect(generic.checked).toEqual(legacy.checked)
    }
  })

  it("el catálogo del RIOHS es el mismo que expone riohs.ts", () => {
    expect(documentSectionsFor(RIOHS_DOCUMENT_TYPE_CODE)).toBe(RIOHS_SECTIONS)
  })
})

describe("assessDocumentSections — PTS", () => {
  const manual = (ids: readonly string[]) => assessDocumentSections(PTS_DOCUMENT_TYPE_CODE, { checked: ids })!

  it("un PTS sin nada declarado falta en todas las secciones y cuenta N de M", () => {
    const result = manual([])
    expect(result.complete).toBe(false)
    expect(result.declaredCount).toBe(0)
    expect(result.mandatoryCount).toBe(PTS_SECTIONS.length)
  })

  it("la sección de riesgos sale de los vínculos con la MIPER, no de una casilla", () => {
    const withoutLinks = assessDocumentSections(PTS_DOCUMENT_TYPE_CODE, { checked: PTS_SECTION_IDS.filter((id) => id !== "riesgos_medidas") })!
    expect(withoutLinks.missing.map((section) => section.id)).toEqual(["riesgos_medidas"])

    const withLinks = assessDocumentSections(PTS_DOCUMENT_TYPE_CODE, {
      checked: PTS_SECTION_IDS.filter((id) => id !== "riesgos_medidas"),
      derived: ["riesgos_medidas"],
    })!
    expect(withLinks.complete).toBe(true)
    expect(withLinks.declaredCount).toBe(PTS_SECTIONS.length)
  })

  it("sustancias y manual del fabricante se satisfacen con «No aplica» y un motivo suficiente", () => {
    const base = PTS_SECTION_IDS.filter((id) => !["sustancias_hds", "manual_fabricante"].includes(id))
    const withReasons = assessDocumentSections(PTS_DOCUMENT_TYPE_CODE, {
      checked: base,
      notApplicable: { sustancias_hds: "La tarea no usa sustancias", manual_fabricante: "No opera máquinas" },
    })!
    expect(withReasons.complete).toBe(true)

    const shortReason = assessDocumentSections(PTS_DOCUMENT_TYPE_CODE, { checked: base, notApplicable: { sustancias_hds: "no", manual_fabricante: "No opera máquinas" } })!
    expect(shortReason.missing.map((section) => section.id)).toEqual(["sustancias_hds"])
  })

  it("«No aplica» no vale para una sección que no lo admite", () => {
    const result = assessDocumentSections(PTS_DOCUMENT_TYPE_CODE, { checked: [], notApplicable: { epp: "No usa EPP en esta tarea" } })!
    expect(result.missing.map((section) => section.id)).toContain("epp")
    expect(sanitizeNotApplicable(PTS_SECTIONS, { epp: "No usa EPP en esta tarea", manual_fabricante: "No opera máquinas" })).toEqual({ manual_fabricante: "No opera máquinas" })
  })

  it("ignora ids desconocidos", () => {
    expect(manual(["inventado"]).declaredCount).toBe(0)
  })
})

describe("assessDocumentSections — tipos sin contenido mínimo", () => {
  it("devuelve null", () => {
    expect(assessDocumentSections("IRL-REG", [])).toBeNull()
    expect(assessDocumentSections(null, [])).toBeNull()
  })
})

describe("sanitizeSectionPages", () => {
  it("deja sólo ids del catálogo, recorta y descarta vacíos", () => {
    expect(sanitizeSectionPages(PTS_SECTIONS, { alcance: "  p. 2 ", epp: "   ", inventado: "p. 9" })).toEqual({ alcance: "p. 2" })
  })
})
