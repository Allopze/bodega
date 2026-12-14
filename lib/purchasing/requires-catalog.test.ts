import { describe, expect, it } from "vitest"
import { requiresCatalog } from "./requires-catalog"

describe("requiresCatalog", () => {
  it("un repuesto sin producto para una OT o una línea de nota de pedido hay que catalogarlo", () => {
    expect(requiresCatalog({ requestType: "repuestos", productId: null, workOrderId: "ot-1" })).toBe(true)
    expect(requiresCatalog({ requestType: "repuestos", productId: null, partsNoteItemId: "npi-1" })).toBe(true)
  })
  it("no si ya tiene producto, no es repuesto o no viene de una OT ni de una nota", () => {
    expect(requiresCatalog({ requestType: "repuestos", productId: "p-1", workOrderId: "ot-1" })).toBe(false)
    expect(requiresCatalog({ requestType: "insumos", productId: null, workOrderId: "ot-1" })).toBe(false)
    expect(requiresCatalog({ requestType: "repuestos", productId: null })).toBe(false)
  })
})
