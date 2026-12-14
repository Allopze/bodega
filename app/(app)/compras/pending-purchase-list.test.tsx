// @vitest-environment jsdom
/**
 * «No se consigue» en la cola de Compras (A7, NP-10, D35): el botón sale sólo en los ítems «Aprobado · sin OC», sólo a quien arma OC, y
 * el diálogo explica qué pasa con la nota de pedido y exige el motivo.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({ markItemUnavailableAction: vi.fn(async (_prev: unknown, _data: FormData) => ({ ok: true, message: "Listo" })) }))
vi.mock("./actions/unavailable-item", () => actions)
const draftActions = vi.hoisted(() => ({ createNoteDraftOrderAction: vi.fn(async (_prev: unknown, _data: FormData) => ({ ok: true, message: "Listo" })) }))
vi.mock("./actions/note-draft-order", () => draftActions)
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/compras",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { PendingPurchaseList } from "./pending-purchase-list"
import type { PendingPurchaseRequest } from "@/lib/services/purchasing"

afterEach(() => { cleanup(); actions.markItemUnavailableAction.mockClear(); draftActions.createNoteDraftOrderAction.mockClear() })

const baseItem = {
  productName: "Filtro de aceite", productSku: null, quantity: 2, unitOfMeasure: "unidad", status: "approved",
  orderCode: null, orderId: null, supplierName: null, vehicleLabel: null, stockAvailable: null,
}
const REQUEST: PendingPurchaseRequest = {
  id: "req-1", code: "REP-2026-0001", status: "approved", urgency: "normal", urgencyReason: null, requestType: "repuestos", worksiteId: "ws-1",
  worksiteName: "Faena Norte", requesterName: "Aprobador", date: "2026-12-10", pendingItemCount: 1, supplierNames: [], noteDraft: null,
  items: [
    { ...baseItem, id: "ri-1", stage: "pending_order", fromNote: true },
    { ...baseItem, id: "ri-2", productName: "Correa", stage: "in_order", orderCode: "OC-2026-0001", orderId: "oc-1", fromNote: false },
  ],
}

function renderList(canCreate: boolean, request: PendingPurchaseRequest = REQUEST) {
  render(<PendingPurchaseList requests={[request]} pendingItemCount={1} requestCount={1} canCreate={canCreate} />)
  // La tabla y la tarjeta móvil comparten la fila abierta: el desglose existe dos veces en el DOM.
  fireEvent.click(screen.getByRole("button", { name: "Ver ítems de REP-2026-0001" }))
}

const unavailableButtons = () => screen.queryAllByRole("button", { name: /^No se consigue/ })
const openDialogOf = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]!)

describe("PendingPurchaseList — «No se consigue»", () => {
  it("ofrece el botón sólo en el ítem aprobado sin OC", () => {
    renderList(true)
    const names = unavailableButtons().map((button) => button.getAttribute("aria-label"))
    expect(names.length).toBeGreaterThan(0)
    expect(new Set(names)).toEqual(new Set(["No se consigue Filtro de aceite de REP-2026-0001"]))
  })

  it("no lo ofrece a quien no arma órdenes de compra", () => {
    renderList(false)
    expect(unavailableButtons()).toHaveLength(0)
  })

  it("el diálogo dice qué pasa con la nota de pedido y envía ítem y motivo", async () => {
    renderList(true)
    openDialogOf("No se consigue Filtro de aceite de REP-2026-0001")

    const dialog = await screen.findByRole("dialog", { name: "¿No se consigue «Filtro de aceite»?" })
    expect(dialog).toHaveTextContent("su línea queda rechazada con el motivo")
    expect(dialog).toHaveTextContent("jefatura puede reabrirla")

    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "El proveedor lo descontinuó y no hay alternativa" } })
    fireEvent.click(screen.getByRole("button", { name: "No se consigue" }))

    await waitFor(() => expect(actions.markItemUnavailableAction).toHaveBeenCalledTimes(1))
    const data = actions.markItemUnavailableAction.mock.calls[0]![1]
    expect(data.get("itemId")).toBe("ri-1")
    expect(data.get("reason")).toBe("El proveedor lo descontinuó y no hay alternativa")
  })

  it("un ítem que no viene de una nota no promete nada sobre notas", async () => {
    renderList(true, { ...REQUEST, items: [{ ...baseItem, id: "ri-3", stage: "pending_order", fromNote: false }] })
    openDialogOf("No se consigue Filtro de aceite de REP-2026-0001")
    const dialog = await screen.findByRole("dialog")
    expect(dialog).not.toHaveTextContent("nota de pedido")
    expect(dialog).toHaveTextContent("Quien pidió recibe el aviso con el motivo")
  })
})

describe("PendingPurchaseList — motivo de la urgencia (F15)", () => {
  it("una solicitud de una nota con el equipo detenido dice el motivo bajo la urgencia, en la tabla y en la tarjeta", () => {
    render(<PendingPurchaseList requests={[{ ...REQUEST, urgency: "critical", urgencyReason: "Equipo detenido" }]} pendingItemCount={1} requestCount={1} canCreate />)
    expect(screen.getByTestId("urgency-reason-req-1").textContent).toBe("Equipo detenido")
    expect(screen.getByText("Crítica · Equipo detenido")).toBeTruthy()
  })

  it("sin motivo (urgencia normal o solicitud que no viene de una nota) no agrega nada", () => {
    render(<PendingPurchaseList requests={[REQUEST]} pendingItemCount={1} requestCount={1} canCreate />)
    expect(screen.queryByTestId("urgency-reason-req-1")).toBeNull()
    expect(screen.queryByText(/Equipo detenido|Urgente/)).toBeNull()
  })
})

describe("PendingPurchaseList — borrador de OC desde una nota sin formulario (NP-7, F17, D32)", () => {
  const renderWith = (noteDraft: PendingPurchaseRequest["noteDraft"], canCreate = true) =>
    render(<PendingPurchaseList requests={[{ ...REQUEST, noteDraft }]} pendingItemCount={1} requestCount={1} canCreate={canCreate} />)

  it("con el atajo listo, el botón principal crea el borrador y «Generar OC» pasa al menú de la fila", () => {
    renderWith({ state: "ready" })
    expect(screen.getAllByRole("button", { name: "Crear OC en borrador de REP-2026-0001" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("link", { name: "Generar OC" })).toBeNull()
    expect(screen.getByRole("button", { name: "Acciones de solicitud REP-2026-0001" })).toBeTruthy()
  })

  it("el botón envía la solicitud al servidor y no emite nada por su cuenta", async () => {
    renderWith({ state: "ready" })
    fireEvent.click(screen.getAllByRole("button", { name: "Crear OC en borrador de REP-2026-0001" })[0]!)
    await waitFor(() => expect(draftActions.createNoteDraftOrderAction).toHaveBeenCalledTimes(1))
    const data = draftActions.createNoteDraftOrderAction.mock.calls[0]![1]
    expect(data.get("requestId")).toBe("req-1")
  })

  it("si falta algo, «Generar OC» sigue como siempre y el desglose dice por qué no hay borrador de un clic", () => {
    renderWith({ state: "blocked", reason: "Falta el proveedor sugerido en 1 línea: elígelo en el formulario." })
    expect(screen.getAllByRole("link", { name: "Generar OC" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: /Crear OC en borrador/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Ver ítems de REP-2026-0001" }))
    expect(screen.getAllByTestId("note-draft-reason-req-1")[0]!.textContent).toContain("Falta el proveedor sugerido en 1 línea")
  })

  it("quien no arma órdenes no ve el atajo ni el motivo; una solicitud que no viene de una nota queda como antes", () => {
    renderWith({ state: "ready" }, false)
    expect(screen.queryByRole("button", { name: /Crear OC en borrador/ })).toBeNull()
    cleanup()
    renderWith(null)
    expect(screen.getAllByRole("link", { name: "Generar OC" }).length).toBeGreaterThan(0)
    expect(screen.queryByTestId("note-draft-reason-req-1")).toBeNull()
  })
})
