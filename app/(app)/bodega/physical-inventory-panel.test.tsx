// @vitest-environment jsdom
/**
 * Cerrar un conteo físico sin red: la acción lanza antes de devolver un
 * resultado. El diálogo de confirmación tiene que cerrarse igual, para que el
 * aviso del panel quede a la vista; antes seguía abierto, sin mensaje, y el botón
 * se rehabilitaba sin decir si el conteo se había cerrado.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { currentAnnouncement } from "@/lib/a11y/announce"
import { toast } from "@/lib/toast"

const mockClose = vi.hoisted(() => vi.fn())
const mockDraft = vi.hoisted(() => vi.fn())
vi.mock("./actions", () => ({
  closePhysicalInventoryCountAction: mockClose,
  savePhysicalInventoryDraftAction: mockDraft,
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { PhysicalInventoryPanel } from "./physical-inventory-panel"

const products = [{
  productId: "prod-1",
  productName: "Guante nitrilo",
  productSku: "GN-1",
  unitOfMeasure: "par",
  quantity: 10,
  hasMovements: true,
}]

describe("PhysicalInventoryPanel", () => {
  afterEach(() => {
    document.getElementById("chome-live-announcer")?.remove()
    vi.clearAllMocks()
  })

  it("guardar el borrador lo confirma con el check del botón, sin toast de éxito, y deja escrito su folio", async () => {
    mockDraft.mockResolvedValue({ ok: true, message: "Borrador CON-2026-0007 guardado con 1 producto" })
    render(<PhysicalInventoryPanel worksiteId="ws-1" products={products} />)

    fireEvent.change(screen.getByLabelText("Cantidad contada Guante nitrilo"), { target: { value: "8" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }))

    await waitFor(() => expect(mockDraft).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(currentAnnouncement()).toBe("Guardado"))
    expect(toast.success).not.toHaveBeenCalled()
    // El folio no cabe en el check: queda en la cabecera del conteo, donde se nombra al retomarlo.
    expect(screen.getByText("Borrador CON-2026-0007 guardado con 1 producto. Puedes cerrarlo ahora o retomarlo después.")).toBeInTheDocument()
  })

  it("sin red, cierra la confirmación y deja el aviso a la vista", async () => {
    mockClose.mockRejectedValue(new TypeError("Failed to fetch"))
    render(<PhysicalInventoryPanel worksiteId="ws-1" products={products} />)

    fireEvent.change(screen.getByLabelText("Cantidad contada Guante nitrilo"), { target: { value: "8" } })
    fireEvent.click(screen.getByRole("button", { name: "Cerrar conteo" }))
    const dialog = await screen.findByRole("dialog", { name: "Cerrar conteo" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cerrar conteo" }))

    await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(await screen.findByRole("alert")).toHaveTextContent(/sin conexión/i)
  })
})
