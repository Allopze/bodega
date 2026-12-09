import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = process.cwd()

const PURCHASE_UI_FILES = [
  "app/(app)/compras/[id]/invoices-section.tsx",
  "app/(app)/compras/oc-list-rows.tsx",
]

describe("contrato de tema de Adquisiciones", () => {
  it("usa únicamente tokens semánticos de estado definidos", () => {
    const staleScaleReferences = PURCHASE_UI_FILES.flatMap((file) => {
      const source = readFileSync(join(ROOT, file), "utf8")
      return Array.from(source.matchAll(/--color-(?:danger|warning|success|signal)-\d+/g), (match) => `${file}: ${match[0]}`)
    })

    expect(staleScaleReferences).toEqual([])
  })

  /**
   * Hasta 2026-12 las entregas no pedían firma (sólo comprobante). PER-09 del plan
   * normativo de Prevención (aprobado el 2026-12-09) la reintrodujo sólo para el EPP:
   * la entrega de EPP la firma quien recibe, en pantalla, en papel o con «No pudo
   * firmar». Lo que no lleva EPP y la carga inicial siguen sin firma.
   */
  it("pide firma sólo cuando la entrega lleva EPP, y nunca en la carga inicial", () => {
    const source = readFileSync(join(ROOT, "app/(app)/entregas/delivery-form.tsx"), "utf8")

    expect(source).toContain("Comprobante")
    expect(source).toContain("<SignatureCapture")
    expect(source).toMatch(/!initialLoad && linesIncludeEpp && !signatureReady/)
  })
})
