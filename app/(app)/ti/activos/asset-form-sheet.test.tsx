// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Revisión UI/UX 2026-12-06 · hojas con `keep`: el estado de la acción vivía junto al `open` de la hoja, que no se
 * desmonta al cerrarla. Al reabrir «Editar» se veían el código rechazado y su error en vez de los datos del activo.
 */

// El formulario navega con `useHighlightSaved` (router.replace) al guardar; aquí no hay App Router montado.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
const actions = vi.hoisted(() => ({ createAssetAction: vi.fn(), updateAssetAction: vi.fn() }))
vi.mock("./actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { EditAssetCta, NewAssetCta } from "./asset-form-sheet"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const EDIT_ASSET = {
  id: "asset-1",
  code: "TI-NB-0042",
  assetTypeId: "type-nb",
  brand: "Lenovo",
  model: "T14",
  serialNumber: "",
  status: "disponible" as const,
  worksiteId: "",
  location: "",
  purchaseDate: "",
  supplierId: "",
  purchaseDocType: "" as const,
  purchaseDocRef: "",
  cost: null,
  warrantyEndDate: "",
  processor: "",
  ram: "",
  storage: "",
  os: "",
  observations: "",
}

function renderEdit() {
  return render(
    <EditAssetCta
      assetTypes={[{ id: "type-nb", name: "Notebook", category: "computo", hasSpecs: false }]}
      suppliers={[]}
      worksites={[]}
      editAsset={EDIT_ASSET as never}
    />,
  )
}

describe("Editar activo · la hoja reabre con el registro, no con lo rechazado", () => {
  it("tras un rechazo, cerrar y reabrir muestra el código guardado y ningún error", async () => {
    actions.updateAssetAction.mockResolvedValue({ ok: false, message: "Revisa los datos", fieldErrors: { code: ["Ya existe un activo con ese código"] } })
    renderEdit()

    fireEvent.click(screen.getByRole("button", { name: /Editar/ }))
    const code = screen.getByLabelText(/Código interno/) as HTMLInputElement
    expect(code.value).toBe("TI-NB-0042")
    fireEvent.change(code, { target: { value: "TI-NB-0001" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))

    // El rechazo conserva lo tecleado mientras la hoja sigue abierta: eso es lo que hace `keep`.
    expect(await screen.findByText("Ya existe un activo con ese código")).toBeDefined()
    expect((screen.getByLabelText(/Código interno/) as HTMLInputElement).value).toBe("TI-NB-0001")

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    fireEvent.click(screen.getByRole("button", { name: /Editar/ }))
    expect((screen.getByLabelText(/Código interno/) as HTMLInputElement).value).toBe("TI-NB-0042")
    expect(screen.queryByText("Ya existe un activo con ese código")).toBeNull()
  })
})

describe("Nuevo activo · código interno automático", () => {
  it("no pide código interno y muestra que se genera automáticamente", () => {
    render(
      <NewAssetCta
        assetTypes={[{ id: "type-ta", name: "Telefono Android", category: "telefonia", hasSpecs: false, codePrefix: "TA" }]}
        suppliers={[]}
        worksites={[]}
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: /Nuevo activo/ }))
    expect(screen.queryByRole("textbox", { name: /Código interno/ })).toBeNull()
    expect(screen.getByText("Automático")).toBeDefined()
  })
})
