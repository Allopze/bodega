// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Revisión UI/UX 2026-12-06 · diálogos con `keep`: el motivo rechazado y su error sobrevivían al cierre porque el
 * estado de la acción vivía junto al `open`. «Anular» abre ahora un formulario nuevo cada vez.
 */

const actions = vi.hoisted(() => ({ voidMaintenanceAction: vi.fn() }))
vi.mock("./actions", () => actions)
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { VoidMaintenanceDialog } from "./void-maintenance-dialog"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("Anular mantención · el diálogo reabre sin el intento anterior", () => {
  it("tras un rechazo, cerrar y reabrir deja el motivo vacío y sin error", async () => {
    actions.voidMaintenanceAction.mockResolvedValue({ ok: false, message: "Revisa el motivo", fieldErrors: { reason: ["Mínimo 10 caracteres"] } })
    render(<VoidMaintenanceDialog maintenanceId="m-1" assetCode="TI-NB-0042" date="01-12-2026" cost={1000} />)

    fireEvent.click(screen.getByRole("button", { name: "Anular mantención de TI-NB-0042" }))
    fireEvent.change(screen.getByLabelText(/^Motivo/), { target: { value: "corto" } })
    fireEvent.click(screen.getByRole("button", { name: "Anular mantención" }))
    expect(await screen.findByText("Mínimo 10 caracteres")).toBeDefined()
    expect((screen.getByLabelText(/^Motivo/) as HTMLTextAreaElement).value).toBe("corto")

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Anular mantención de TI-NB-0042" }))

    expect((screen.getByLabelText(/^Motivo/) as HTMLTextAreaElement).value).toBe("")
    expect(screen.queryByText("Mínimo 10 caracteres")).toBeNull()
  })
})
