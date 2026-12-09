import { describe, expect, it } from "vitest"
import { RE08_COMPLEMENT_DOCUMENTS, RE08_DOCUMENTS } from "@/lib/services/prevention-documents/master-list-2026"
import { DEFAULT_CATEGORIES, DEFAULT_DOCUMENT_TYPES } from "@/lib/services/prevention-documents/taxonomy"

describe("GOB-11: política de SST y RIOHS en el inventario documental", () => {
  it("el tipo «Política de SST» exige acuse de toda la dotación, revisión anual y no acredita nada del PDTP", () => {
    const type = DEFAULT_DOCUMENT_TYPES.find((item) => item.code === "POL-SST")
    expect(type).toBeDefined()
    expect(type).toMatchObject({ categorySlug: "gestion_preventiva", requiresAcknowledgment: true, defaultValidityMonths: 12 })
    expect(type!.requiresApproval ?? true).toBe(true)
    expect(type!.pdtpActivityNumbers).toBeUndefined()
    expect(type!.pdtpAcknowledgmentActivityNumbers).toBeUndefined()
    // El código es la clave del catálogo junto con la categoría: no puede repetirse.
    const keys = DEFAULT_DOCUMENT_TYPES.map((item) => `${item.categorySlug}/${item.code}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("el RIOHS figura en el listado como documento, junto a su formato RE-27", () => {
    const riohs = RE08_COMPLEMENT_DOCUMENTS.find((item) => item.typeCode === "RIOHS")
    expect(riohs?.name).toContain("Reglamento Interno de Higiene y Seguridad")
    expect(RE08_DOCUMENTS.some((item) => item.code === "RE-27")).toBe(true)
  })

  it("el complemento no pisa la identidad de las 99 filas del RE-08 y apunta a un tipo y categoría que existen", () => {
    const listed = new Set(RE08_DOCUMENTS.map((item) => item.n))
    const typeCodes = new Set(DEFAULT_DOCUMENT_TYPES.map((item) => item.code))
    const categories = new Set(DEFAULT_CATEGORIES.map((item) => item.slug))
    for (const item of RE08_COMPLEMENT_DOCUMENTS) {
      expect(listed.has(item.n), `n=${item.n}`).toBe(false)
      expect(typeCodes.has(item.typeCode), item.typeCode).toBe(true)
      expect(categories.has(item.categorySlug), item.categorySlug).toBe(true)
      // Sin versión inventada: el RE-08 no la declara.
      expect(item.version).toBeNull()
    }
    expect(RE08_DOCUMENTS).toHaveLength(99)
  })
})
