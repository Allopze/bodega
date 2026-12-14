import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))
vi.mock("server-only", () => ({}))

import { evaluateNoteDraft, type NoteDraftLine } from "./note-draft-order"

const line = (overrides: Partial<NoteDraftLine> = {}): NoteDraftLine => ({
  itemId: "it-1", requestId: "req-1", requestCode: "REP-0001", worksiteId: "ws-1", requestType: "repuestos",
  productId: "p-1", name: "Filtro", productNameFree: null, isService: false, quantity: 2, unitOfMeasure: "unidad",
  partsNoteItemId: "npi-1", workOrderId: "ot-1", suggestedSupplierId: "sup-1", supplierName: "Proveedor Uno", supplierIsActive: true,
  supplierPaymentTerms: "30 días", estimatedUnitPrice: 1000, catalogUnitPrice: null, awardedQuotationId: null, sortOrder: 0,
  ...overrides,
})

describe("evaluateNoteDraft (NP-7): cuándo la OC puede nacer sin el formulario", () => {
  it("con catálogo, un solo proveedor activo y precio en cada línea está lista, con las condiciones del proveedor", () => {
    const check = evaluateNoteDraft([line(), line({ itemId: "it-2", estimatedUnitPrice: null, catalogUnitPrice: 450, partsNoteItemId: "npi-2" })])
    expect(check.kind).toBe("ready")
    if (check.kind !== "ready") return
    expect(check.plan).toMatchObject({ supplierId: "sup-1", paymentTerms: "30 días", worksiteId: "ws-1" })
    expect(check.plan.items.map((item) => [item.requestItemId, item.unitPrice, item.discount])).toEqual([["it-1", 1000, 0], ["it-2", 450, 0]])
  })

  it("sin líneas, o con una que no viene de una nota, no hay atajo que ofrecer", () => {
    expect(evaluateNoteDraft([]).kind).toBe("not_applicable")
    expect(evaluateNoteDraft([line(), line({ itemId: "it-2", partsNoteItemId: null })]).kind).toBe("not_applicable")
  })

  it("un precio en 0 no cuenta como precio: el borrador no sale con $0", () => {
    const check = evaluateNoteDraft([line({ estimatedUnitPrice: 0, catalogUnitPrice: 0 })])
    expect(check).toEqual({ kind: "blocked", reason: "Falta el precio de 1 línea: complétalo en el formulario." })
  })

  it("los servicios con costo por definir y las ofertas adjudicadas se resuelven en el formulario", () => {
    expect(evaluateNoteDraft([line({ isService: true })])).toMatchObject({ kind: "blocked", reason: expect.stringContaining("servicios") })
    expect(evaluateNoteDraft([line({ awardedQuotationId: "q-1" })])).toMatchObject({ kind: "blocked", reason: expect.stringContaining("cotización adjudicada") })
  })

  it("el catálogo se dice primero: sin producto no hay precio ni proveedor que valgan", () => {
    const check = evaluateNoteDraft([line({ productId: null, productNameFree: "Abrazadera", suggestedSupplierId: null, estimatedUnitPrice: null })])
    expect(check).toEqual({ kind: "blocked", reason: "Cataloga el repuesto antes de emitir la OC: Abrazadera." })
  })

  it("cuenta las líneas que faltan, en singular y plural", () => {
    const two = evaluateNoteDraft([line({ suggestedSupplierId: null }), line({ itemId: "it-2", suggestedSupplierId: null })])
    expect(two).toEqual({ kind: "blocked", reason: "Falta el proveedor sugerido en 2 líneas: elígelo en el formulario." })
  })
})
