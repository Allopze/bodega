// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const mockLinkInvoiceAction = vi.hoisted(() => vi.fn())
const mockUpdateInvoiceInternalDataAction = vi.hoisted(() => vi.fn())
const mockRefresh = vi.hoisted(() => vi.fn())

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn(), replace: vi.fn() }),
}))

vi.mock("../../actions", () => ({
  confirmInvoiceLinkAction: vi.fn(),
  rejectInvoiceLinkAction: vi.fn(),
  linkInvoiceAction: mockLinkInvoiceAction,
  updateInvoiceInternalDataAction: mockUpdateInvoiceInternalDataAction,
}))

import { InvoiceInternalPanel } from "./internal-panel"
import { toast } from "@/lib/toast"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderPanel() {
  return render(
    <InvoiceInternalPanel
      invoiceId="inv-1"
      dueDate={null}
      dueDateSource={null}
      ownerUserId={null}
      collectionStatus="none"
      notes={null}
      clients={[]}
      contracts={[]}
      worksites={[{ id: "ws-1", name: "Faena Norte" }]}
      users={[]}
      links={[]}
    />,
  )
}

/** La capa «✓ Guardado» de `Button` está a la vista (`opacity-100`) sólo durante el aviso. */
function showsDone(name: string) {
  const button = screen.getByRole("button", { name })
  return button.querySelector("span[aria-hidden].opacity-100") !== null
}

describe("InvoiceInternalPanel · aviso de éxito", () => {
  it("agregar un vínculo avisa con un toast: el primer vínculo cierra su bloque y el botón deja de verse", async () => {
    mockLinkInvoiceAction.mockResolvedValue({ ok: true, message: "Vínculo agregado" })
    renderPanel()

    fireEvent.submit(screen.getByRole("button", { name: "Agregar vínculo" }).closest("form")!)

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Vínculo agregado"))
    expect(mockRefresh).toHaveBeenCalled()
    expect(showsDone("Agregar vínculo")).toBe(false)
  })

  it("un vínculo rechazado avisa con un toast de error", async () => {
    mockLinkInvoiceAction.mockResolvedValue({ ok: false, message: "El vínculo tiene que apuntar al menos a un cliente, contrato o faena" })
    renderPanel()

    fireEvent.submit(screen.getByRole("button", { name: "Agregar vínculo" }).closest("form")!)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("El vínculo tiene que apuntar al menos a un cliente, contrato o faena"))
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("guardar los datos internos se queda en la vista: check en el botón y sin toast", async () => {
    mockUpdateInvoiceInternalDataAction.mockResolvedValue({ ok: true, message: "Datos guardados" })
    renderPanel()

    fireEvent.submit(screen.getByRole("button", { name: "Guardar datos internos" }).closest("form")!)

    await waitFor(() => expect(showsDone("Guardar datos internos")).toBe(true))
    expect(toast.success).not.toHaveBeenCalled()
  })
})
