// @vitest-environment jsdom
/**
 * SRE-10 (M23, D40): la cola de Compras dice, en cada ítem que todavía se compra, cuánto hay en la
 * bodega de la faena. Sólo la cantidad; comprar sigue siendo posible (D38).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/compras",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

vi.mock("@/app/(app)/solicitudes/actions", () => ({ askWarehouseDeliveryAction: vi.fn() }))

import { PendingPurchaseList } from "./pending-purchase-list"
import type { PendingPurchaseItem, PendingPurchaseRequest } from "@/lib/services/purchasing"

afterEach(cleanup)

const item = (overrides: Partial<PendingPurchaseItem> = {}): PendingPurchaseItem => ({
  id: "item-1", productName: "Casco", productSku: "EPP-001", quantity: 2, unitOfMeasure: "unidad", status: "approved",
  stage: "pending_order", orderCode: null, orderId: null, supplierName: null, vehicleLabel: null, stockAvailable: null, fromNote: false,
  ...overrides,
})

const request = (items: PendingPurchaseItem[]): PendingPurchaseRequest => ({
  id: "req-1", code: "SOL-0001", status: "approved", urgency: "normal", urgencyReason: null, requestType: "epp", worksiteId: "ws-1",
  worksiteName: "Faena Norte", requesterName: "Marta Pérez", date: "2026-12-01T10:00:00.000Z",
  pendingItemCount: items.filter((candidate) => candidate.stage === "pending_order").length, supplierNames: [], items, noteDraft: null,
})

function renderOpen(items: PendingPurchaseItem[]) {
  render(<PendingPurchaseList requests={[request(items)]} pendingItemCount={items.length} requestCount={1} canCreate />)
  fireEvent.click(screen.getByRole("button", { name: "Ver ítems de SOL-0001" }))
}

describe("PendingPurchaseList — stock a la vista antes de comprar (SRE-10)", () => {
  it("dice cuánto hay en bodega y que alcanza, en el ítem que todavía se compra", () => {
    renderOpen([item({ stockAvailable: 10 })])

    // Tabla y tarjeta móvil conviven en el DOM: el ítem aparece en ambas.
    const [note] = screen.getAllByTestId("pending-stock-item-1")
    expect(note!.textContent).toContain("en bodega: 10 unidades")
    expect(note!.textContent).toContain("alcanza")
  })

  it("dice cuando cubre sólo una parte", () => {
    renderOpen([item({ quantity: 4, stockAvailable: 1 })])
    expect(screen.getAllByTestId("pending-stock-item-1")[0]!.textContent).toContain("cubre una parte")
  })

  it("sin stock, o en un ítem que ya no se compra, no agrega ruido", () => {
    renderOpen([
      item({ id: "item-1", stockAvailable: null }),
      item({ id: "item-2", stockAvailable: 0 }),
      item({ id: "item-3", stage: "in_order", stockAvailable: 5 }),
    ])

    expect(screen.queryAllByTestId("pending-stock-item-1")).toHaveLength(0)
    expect(screen.queryAllByTestId("pending-stock-item-2")).toHaveLength(0)
    expect(screen.queryAllByTestId("pending-stock-item-3")).toHaveLength(0)
    // Generar la OC sigue siendo posible: la cifra informa, no frena.
    expect(screen.getAllByRole("link", { name: "Generar OC" }).length).toBeGreaterThan(0)
  })

  // M23: quien compra ve el stock y puede pedir que lo entreguen, sin dejar de poder generar la OC (D38).
  it("ofrece «Pedir entrega a bodega» sólo si el stock cubre entero el ítem que se compra", () => {
    renderOpen([
      item({ id: "item-1", stockAvailable: 10 }),
      item({ id: "item-2", quantity: 4, stockAvailable: 1, productName: "Guantes" }),
    ])

    // Tabla y tarjeta móvil conviven en el DOM: el botón del ítem aparece en ambas.
    expect(screen.getAllByRole("button", { name: "Pedir entrega a bodega: Casco de SOL-0001" }).length).toBeGreaterThan(0)
    expect(screen.queryAllByRole("button", { name: /Pedir entrega a bodega: Guantes/ })).toHaveLength(0)
    expect(screen.getAllByRole("link", { name: "Generar OC" }).length).toBeGreaterThan(0)
  })

  it("sin permiso para armar OC no lo ofrece", () => {
    render(<PendingPurchaseList requests={[request([item({ stockAvailable: 10 })])]} pendingItemCount={1} requestCount={1} canCreate={false} />)
    fireEvent.click(screen.getByRole("button", { name: "Ver ítems de SOL-0001" }))
    expect(screen.queryAllByRole("button", { name: /Pedir entrega a bodega/ })).toHaveLength(0)
  })
})
