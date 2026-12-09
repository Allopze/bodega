import { describe, expect, it } from "vitest"
import { assessRiohsCompleteness, RIOHS_SECTION_IDS, RIOHS_SECTIONS, sanitizeRiohsPages } from "./riohs"

describe("assessRiohsCompleteness — contenido mínimo del DS 44 art. 58", () => {
  it("un reglamento sin capítulos declarados no cumple nada", () => {
    const result = assessRiohsCompleteness([])

    expect(result.complete).toBe(false)
    expect(result.percent).toBe(0)
    expect(result.missing).toHaveLength(RIOHS_SECTIONS.filter((s) => s.mandatory).length)
  })

  it("cumple sólo con todos los capítulos obligatorios", () => {
    const result = assessRiohsCompleteness(RIOHS_SECTION_IDS)

    expect(result.complete).toBe(true)
    expect(result.percent).toBe(100)
    expect(result.missing).toEqual([])
  })

  it("nombra exactamente lo que falta, con su base legal", () => {
    const result = assessRiohsCompleteness(RIOHS_SECTION_IDS.filter((id) => id !== "sanciones"))

    expect(result.complete).toBe(false)
    expect(result.missing.map((section) => section.id)).toEqual(["sanciones"])
    expect(result.missing[0]?.legalBasis).toContain("art. 61")
  })

  it("ignora ids desconocidos en vez de inflar el porcentaje", () => {
    const result = assessRiohsCompleteness([...RIOHS_SECTION_IDS, "capitulo_inventado", "otro"])

    expect(result.checked).toEqual(RIOHS_SECTION_IDS)
    expect(result.percent).toBe(100)
  })

  it("tolera null y undefined", () => {
    expect(assessRiohsCompleteness(null).complete).toBe(false)
    expect(assessRiohsCompleteness(undefined).percent).toBe(0)
  })
})

describe("catálogo RIOHS", () => {
  it("no tiene ids repetidos", () => {
    expect(new Set(RIOHS_SECTION_IDS).size).toBe(RIOHS_SECTION_IDS.length)
  })

  it("cubre los tres artículos que fijan el contenido", () => {
    const bases = RIOHS_SECTIONS.map((section) => section.legalBasis).join(" ")
    expect(bases).toContain("art. 58")
    expect(bases).toContain("art. 59")
    expect(bases).toContain("art. 60")
    expect(bases).toContain("art. 61")
  })
})

describe("RIOHS: acoso y violencia, colaboración y alcohol y drogas (GOB-01)", () => {
  const mandatoryIds = RIOHS_SECTIONS.filter((section) => section.mandatory).map((section) => section.id)

  it("exige 2 i) y 2 j) y el art. 154 del Código del Trabajo", () => {
    expect(mandatoryIds).toContain("colaboracion_reconocimiento")
    expect(mandatoryIds).toContain("protocolos_acoso_violencia")
    const j = RIOHS_SECTIONS.find((section) => section.id === "protocolos_acoso_violencia")
    expect(j?.legalBasis).toContain("letra j)")
    expect(j?.legalBasis).toContain("154")
    expect(RIOHS_SECTIONS.find((section) => section.id === "preambulo")?.title).toContain("art. 154")
  })

  it("sin el protocolo de acoso y violencia no está completo", () => {
    const result = assessRiohsCompleteness(mandatoryIds.filter((id) => id !== "protocolos_acoso_violencia"))
    expect(result.complete).toBe(false)
    expect(result.missing.map((section) => section.id)).toEqual(["protocolos_acoso_violencia"])
  })

  it("alcohol y drogas es recomendado: no bloquea", () => {
    expect(mandatoryIds).not.toContain("alcohol_drogas")
    expect(assessRiohsCompleteness(mandatoryIds).complete).toBe(true)
  })

  it("informa «N de M» sobre los obligatorios", () => {
    const result = assessRiohsCompleteness(mandatoryIds.slice(0, 4))
    expect(result.declaredCount).toBe(4)
    expect(result.mandatoryCount).toBe(mandatoryIds.length)
  })

  it("limpia las referencias de página", () => {
    expect(sanitizeRiohsPages({ epp: "  cap. 4, p. 12 ", falso: "x", obligaciones: "   " })).toEqual({ epp: "cap. 4, p. 12" })
  })
})
