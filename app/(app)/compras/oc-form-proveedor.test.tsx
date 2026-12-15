// @vitest-environment jsdom
/**
 * F17: «Crear OC» no se habilita mientras a una línea elegida le falte el proveedor: antes quedaba activo y fallaba recién al tocarlo con
 * «Cada ítem debe tener un proveedor asignado». Dice cuántas líneas faltan, y el proveedor habitual del catálogo del producto se precarga.
 */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("./actions", () => ({
  createOrderAction: vi.fn(),
  searchSparePartsForOcAction: vi.fn(async () => ({ ok: true, parts: [], total: 0, suggestion: null })),
  linkSparePartForOcAction: vi.fn(),
  createSparePartForOcAction: vi.fn(),
  unlinkSparePartForOcAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { OcForm } from "./oc-form"
import type { PendingItemOption } from "./oc-form.types"

afterEach(cleanup)

const SUPPLIERS = [{ id: "sup-1", name: "Repuestos del Sur", paymentTerms: null }]
const WORKSITES = [{ id: "ws-1", name: "Faena Norte" }]

const line = (id: string, overrides: Partial<PendingItemOption> = {}): PendingItemOption => ({
  id, requestId: `req-${id}`, requestCode: `SOL-${id}`, worksiteId: "ws-1", worksiteName: "Faena Norte",
  productName: `Filtro ${id}`, productSku: null, productId: "prod-1", productNameFree: null, quantity: 2, unitOfMeasure: "unidad",
  urgency: "normal", notes: null, supplierPrices: {}, deliveryMode: "via_oficina", isService: false, ...overrides,
})

function renderForm(items: PendingItemOption[]) {
  return render(
    <OcForm
      suppliers={SUPPLIERS}
      worksites={WORKSITES}
      pendingItems={items}
      initialWorksiteId="ws-1"
      initialItemIds={items.map((item) => item.id)}
    />,
  )
}

const createButton = () => screen.getByRole("button", { name: /^Crear OC/ })

describe("«Crear OC» con líneas sin proveedor (F17)", () => {
  it("queda deshabilitado y dice cuántas líneas no tienen proveedor", () => {
    renderForm([line("a"), line("b")])
    expect((createButton() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/Falta: proveedor en 2 líneas/)).toBeTruthy()
  })

  it("el proveedor habitual del catálogo cubre sólo la línea de ese producto: queda la otra", () => {
    renderForm([line("a", { preferredSupplierId: "sup-1" }), line("b")])
    expect((createButton() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/Falta: proveedor en 1 línea\b/)).toBeTruthy()
  })

  it("con proveedor en todas las líneas se habilita y no queda aviso de faltante", () => {
    renderForm([line("a", { preferredSupplierId: "sup-1" }), line("b", { suggestedSupplierId: "sup-1" })])
    expect((createButton() as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByText(/Falta: proveedor/)).toBeNull()
  })
})
