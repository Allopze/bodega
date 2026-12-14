// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("./actions", () => ({
  bulkApproveRequestAction: vi.fn(),
  updateDeliveryModeAction: vi.fn(),
  approveItemAction: vi.fn(),
  rejectItemAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  usePathname: () => "/aprobaciones",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

import { ItemRow } from "./item-row"
import { RequestGroup } from "./request-group"
import { QuotationPendingSection } from "./quotation-pending-section"
import type { ApprovalItem, ApprovalRequest, QuotationPendingRequest } from "./types"

afterEach(() => cleanup())

function makeItem(overrides: Partial<ApprovalItem> = {}): ApprovalItem {
  return {
    id: "it-1",
    productName: "Guantes de cabritilla",
    productSku: "EPP-010",
    quantity: 10,
    unitOfMeasure: "par",
    urgency: "normal",
    requiredDate: null,
    notes: null,
    status: "requested",
    attributes: [],
    amountClp: 763_610,
    highAmount: null,
    ...overrides,
  }
}

function makeRequest(overrides: Partial<ApprovalRequest> = {}): ApprovalRequest {
  return {
    id: "req-1",
    code: "SOL-0001",
    requestType: "epp",
    worksiteId: "w1",
    worksiteName: "Faena Norte",
    requesterName: "Ana",
    requestUrgency: "normal",
    submittedAt: "2026-10-01T10:00:00.000Z",
    ageDays: 3,
    deliveryMode: "via_oficina",
    pendingItems: [makeItem()],
    pendingCount: 1,
    totalClp: 763_610,
    unpricedCount: 0,
    ...overrides,
  }
}

describe("cola de aprobaciones: el monto a la vista (F35)", () => {
  it("el ítem muestra su monto sin abrir la solicitud", () => {
    render(<ul><ItemRow item={makeItem()} /></ul>)
    expect(screen.getByText("$763.610")).toBeTruthy()
    expect(screen.queryByText("Monto alto")).toBeNull()
  })

  it("un ítem sin precio estimado lo dice en vez de inventar un monto", () => {
    render(<ul><ItemRow item={makeItem({ amountClp: null })} /></ul>)
    expect(screen.getByText("Sin precio estimado")).toBeTruthy()
  })

  it("marca «Monto alto» y avisa a quien no tiene el permiso del tramo", () => {
    render(<ul><ItemRow item={makeItem({ highAmount: { rangeLabel: "$500.000 – $5.000.000", allowed: false } })} /></ul>)
    expect(screen.getByText("Monto alto")).toBeTruthy()
    expect(screen.getByText(/Tu perfil no aprueba este monto/)).toBeTruthy()
    expect(screen.getByTitle("Tramo configurado: $500.000 – $5.000.000")).toBeTruthy()
  })

  it("quien sí tiene el permiso ve la marca sin el aviso", () => {
    render(<ul><ItemRow item={makeItem({ highAmount: { rangeLabel: "$500.000 – $5.000.000", allowed: true } })} /></ul>)
    expect(screen.getByText("Monto alto")).toBeTruthy()
    expect(screen.queryByText(/Tu perfil no aprueba este monto/)).toBeNull()
  })

  it("la solicitud muestra el total y cuántos ítems no suman por no tener precio", () => {
    render(<RequestGroup request={makeRequest({ totalClp: 120_000, unpricedCount: 2, pendingItems: [], pendingCount: 3 })} canApproveEpp canSetDispatch={false} />)
    expect(screen.getByText(/\$120\.000/)).toBeTruthy()
    expect(screen.getByText(/\+ 2 sin precio/)).toBeTruthy()
  })

  it("una solicitud sin ningún precio no muestra total", () => {
    render(<RequestGroup request={makeRequest({ totalClp: null, unpricedCount: 1, pendingItems: [] })} canApproveEpp canSetDispatch={false} />)
    expect(screen.queryByText(/sin precio/)).toBeNull()
  })

  it("«Por elegir cotización» muestra el monto de las cotizaciones y la marca de monto alto", () => {
    const quotation: QuotationPendingRequest = {
      id: "req-2", code: "SOL-0002", requestType: "repuestos", worksiteName: "Faena Sur", itemCount: 1, ageDays: 3,
      quotationCount: 2, minAmountClp: 600_000, maxAmountClp: 763_610,
      highAmount: { rangeLabel: "$500.000 – $5.000.000", allowed: true },
    }
    const withoutQuotes: QuotationPendingRequest = {
      ...quotation, id: "req-3", code: "SOL-0003", quotationCount: 0, minAmountClp: null, maxAmountClp: null, highAmount: null,
    }
    render(<QuotationPendingSection requests={[quotation, withoutQuotes]} total={2} />)
    expect(screen.getByText(/\$600\.000 – \$763\.610/)).toBeTruthy()
    expect(screen.getByText(/2 cotizaciones/)).toBeTruthy()
    expect(screen.getAllByText("Monto alto")).toHaveLength(1)
    expect(screen.getByText("Sin cotizaciones cargadas")).toBeTruthy()
  })
})
