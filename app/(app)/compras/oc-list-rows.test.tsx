// @vitest-environment jsdom
/**
 * TB4 en la lista de OC (revisión UI/UX 2026-12-08): a la vista va sólo la
 * acción del paso («Emitir OC»); eliminar va en el menú de la fila
 * (`RowActions`), al final y en rojo, con su confirmación. Antes cada fila
 * llevaba un tacho suelto al lado del estado.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const push = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("./actions/order-status", () => ({ issueAndSendOrderAction: vi.fn(async () => ({ ok: false })) }))
vi.mock("./actions/order-cancel", () => ({ deleteOrderAction: vi.fn(async () => ({ ok: false })) }))

import { OcMobileCard, OcTableRow } from "./oc-list-rows"
import type { OcRow } from "./oc-list.types"

afterEach(() => {
  cleanup()
  push.mockClear()
})

const DRAFT: OcRow = {
  id: "oc-1", code: "OC-2026-0001", worksiteName: "Biodiversa", supplierName: "Ferretería Sur",
  status: "draft", invoiceReconciliationStatus: "no_invoices", invoiceNeedsWork: false,
  itemCount: 2, totalAmount: 119_000, pendingCostLines: 0, invoiceCount: 0,
  issuedAt: null, sentAt: null, createdAt: "2026-12-01T12:00:00.000Z",
}

function renderRow(props: { canDelete?: boolean; canSend?: boolean; row?: OcRow } = {}) {
  render(
    <table>
      <tbody>
        <OcTableRow row={props.row ?? DRAFT} canDelete={props.canDelete} canSend={props.canSend} />
      </tbody>
    </table>,
  )
}

/** El menú de Radix abre con teclado en jsdom (un `click` sintético no lo abre). */
function openMenu() {
  const trigger = screen.getByRole("button", { name: "Acciones de OC OC-2026-0001" })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
}

describe("OcTableRow — acciones de la fila (TB4)", () => {
  it("deja a la vista sólo «Emitir OC»; eliminar no es un botón suelto", () => {
    renderRow({ canDelete: true, canSend: true })

    expect(screen.getByRole("button", { name: "Emitir OC" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /^Eliminar OC/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Acciones de OC OC-2026-0001" })).toBeInTheDocument()
  })

  it("«Eliminar» del menú pide confirmación antes de borrar", async () => {
    renderRow({ canDelete: true })
    openMenu()

    const item = await screen.findByRole("menuitem", { name: "Eliminar" })
    await act(async () => { fireEvent.click(item) })

    expect(await screen.findByRole("dialog", { name: "¿Eliminar orden de compra?" })).toBeInTheDocument()
  })

  it("sin permiso de eliminar, o con una OC que ya no se puede eliminar, no hay menú", () => {
    renderRow({ canDelete: false, canSend: true })
    expect(screen.queryByRole("button", { name: /^Acciones de/ })).toBeNull()

    cleanup()
    renderRow({ canDelete: true, row: { ...DRAFT, status: "received" } })
    expect(screen.queryByRole("button", { name: /^Acciones de/ })).toBeNull()
  })
})

describe("OcMobileCard — acciones de la tarjeta (TB4)", () => {
  it("la tarjeta usa el mismo menú en vez de un botón «Eliminar OC»", () => {
    render(<OcMobileCard row={DRAFT} canDelete canSend />)

    expect(screen.getByRole("button", { name: "Emitir OC" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Eliminar OC" })).toBeNull()
    expect(screen.getByRole("button", { name: "Acciones de OC OC-2026-0001" })).toBeInTheDocument()
  })
})

describe("OcTableRow — entrada al detalle (DESIGN.md § Motion)", () => {
  it("el clic en la fila abre la OC con la transición «avanzar»", () => {
    renderRow()

    fireEvent.click(screen.getByText("Ferretería Sur"))

    expect(push).toHaveBeenCalledWith("/compras/oc-1", { transitionTypes: ["avanzar"] })
  })
})
