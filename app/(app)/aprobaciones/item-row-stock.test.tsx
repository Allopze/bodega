// @vitest-environment jsdom
/**
 * SRE-10 (M23, D40): la fila de aprobación dice cuánto hay en la bodega de la faena. Sólo informa:
 * aprobar la compra sigue permitido, y la fila no cambia sus acciones por tener stock.
 */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("./actions", () => ({
  approveItemAction: vi.fn(),
  rejectItemAction: vi.fn(),
}))
vi.mock("@/app/(app)/solicitudes/actions", () => ({ askWarehouseDeliveryAction: vi.fn() }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/aprobaciones",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

import { ItemRow } from "./item-row"
import type { ApprovalItem } from "./types"

afterEach(cleanup)

const item: ApprovalItem = {
  id: "item-1", productName: "Casco", productSku: "EPP-001", quantity: 2, unitOfMeasure: "unidad", urgency: "normal",
  requiredDate: null, notes: null, status: "requested", attributes: [],
  amountClp: null, highAmount: null,
}

describe("ItemRow — stock a la vista (SRE-10)", () => {
  it("dice cuánto hay en bodega y que alcanza para lo que se pide", () => {
    render(<ul><ItemRow item={{ ...item, stockAvailable: 10 }} /></ul>)

    const note = screen.getByTestId("approval-stock-item-1")
    expect(note).toHaveTextContent("Hay 10 unidades en la bodega de la faena")
    expect(note).toHaveTextContent("alcanza para lo que se pide")
  })

  it("dice cuando cubre sólo una parte", () => {
    render(<ul><ItemRow item={{ ...item, quantity: 4, stockAvailable: 1 }} /></ul>)
    expect(screen.getByTestId("approval-stock-item-1")).toHaveTextContent("cubre una parte de lo que se pide")
  })

  it("sin stock, o sin dato, no agrega ruido", () => {
    render(<ul><ItemRow item={{ ...item, stockAvailable: null }} /></ul>)
    expect(screen.queryByTestId("approval-stock-item-1")).toBeNull()
    cleanup()
    render(<ul><ItemRow item={{ ...item, stockAvailable: 0 }} /></ul>)
    expect(screen.queryByTestId("approval-stock-item-1")).toBeNull()
    cleanup()
    render(<ul><ItemRow item={item} /></ul>)
    expect(screen.queryByTestId("approval-stock-item-1")).toBeNull()
  })

  it("aprobar y rechazar siguen disponibles aunque haya stock: informa, no frena (D38)", () => {
    render(<ul><ItemRow item={{ ...item, stockAvailable: 10 }} /></ul>)
    expect(screen.getByRole("button", { name: "Aprobar" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeEnabled()
  })

  // M23: quien aprueba ve el stock pero no tenía cómo pedir que lo entreguen.
  it("ofrece «Pedir entrega a bodega» cuando el stock cubre entera la línea, y sigue pudiendo aprobar (D38)", () => {
    render(<ul><ItemRow item={{ ...item, stockAvailable: 10 }} requestId="req-1" requestCode="SOL-0001" /></ul>)

    expect(screen.getByRole("button", { name: "Pedir entrega a bodega: Casco de SOL-0001" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Aprobar" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeEnabled()
  })

  it("con cobertura parcial, sin stock o sin la solicitud no hay nada que pedir", () => {
    render(<ul><ItemRow item={{ ...item, quantity: 4, stockAvailable: 1 }} requestId="req-1" requestCode="SOL-0001" /></ul>)
    expect(screen.queryByRole("button", { name: /Pedir entrega a bodega/ })).toBeNull()
    cleanup()
    render(<ul><ItemRow item={{ ...item, stockAvailable: null }} requestId="req-1" requestCode="SOL-0001" /></ul>)
    expect(screen.queryByRole("button", { name: /Pedir entrega a bodega/ })).toBeNull()
    cleanup()
    render(<ul><ItemRow item={{ ...item, stockAvailable: 10 }} /></ul>)
    expect(screen.queryByRole("button", { name: /Pedir entrega a bodega/ })).toBeNull()
  })
})
