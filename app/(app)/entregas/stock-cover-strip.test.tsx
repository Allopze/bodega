// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { StockCoverStrip, type StockCoverRow } from "./stock-cover-strip"

afterEach(cleanup)

const item: StockCoverRow = {
  requestItemId: "item-1",
  requestId: "req-1",
  requestCode: "SOL-2026-0001",
  worksiteId: "ws-1",
  worksiteName: "Faena Santa Fe",
  status: "approved",
  productId: "prod-1",
  productName: "Casco dieléctrico",
  productSku: "EPP-001",
  quantity: 2,
  unitOfMeasure: "unidad",
  workerId: null,
  workerName: null,
  requesterName: "Marta Pérez",
  urgency: "normal",
  stockQuantity: 10,
}

describe("StockCoverStrip (SRE-3)", () => {
  it("no pinta nada cuando el stock no cubre ningún pedido", () => {
    const { container } = render(<StockCoverStrip items={[]} canCreate />)
    expect(container).toBeEmptyDOMElement()
  })

  it("lista el producto, la solicitud, quién la pidió, lo pedido y lo que hay, y enlaza Entregar al formulario precargado", () => {
    render(<StockCoverStrip items={[item]} canCreate />)

    expect(screen.getByRole("heading", { name: /Pedidos que el stock cubre/ })).toBeDefined()
    expect(screen.getByText("Casco dieléctrico")).toBeDefined()
    expect(screen.getByText("SOL-2026-0001")).toBeDefined()
    expect(screen.getByText(/pedida por Marta Pérez/)).toBeDefined()
    expect(screen.getByText("Aprobado")).toBeDefined()
    expect(screen.getByText((_, el) => el?.tagName === "P" && /^\s*2 unidades\s*pedidas/.test(el.textContent ?? "") && /en bodega 10/.test(el.textContent ?? ""))).toBeDefined()

    const link = screen.getByRole("link", { name: /Entregar contra SOL-2026-0001: Casco dieléctrico/ })
    const url = new URL(link.getAttribute("href")!, "http://localhost")
    expect(url.pathname).toBe("/entregas")
    expect(url.searchParams.get("faena")).toBe("ws-1")
    expect(url.searchParams.get("item")).toBe("item-1")
    expect(url.searchParams.get("nueva")).toBe("1")
  })

  it("nombra al trabajador cuando la solicitud se pidió para uno", () => {
    render(<StockCoverStrip items={[{ ...item, workerName: "Andrea Rojas", workerId: "w-1" }]} canCreate />)
    expect(screen.getByText(/para Andrea Rojas/)).toBeDefined()
  })

  it("sin permiso de crear entregas no ofrece Entregar", () => {
    render(<StockCoverStrip items={[item]} canCreate={false} />)
    expect(screen.queryByRole("link", { name: /Entregar/ })).toBeNull()
  })

  it("pliega las filas sobre el límite visible", () => {
    const many = Array.from({ length: 8 }, (_, index) => ({ ...item, requestItemId: `item-${index}` }))
    render(<StockCoverStrip items={many} canCreate />)
    expect(screen.getByText("Ver 3 más")).toBeDefined()
  })
})
