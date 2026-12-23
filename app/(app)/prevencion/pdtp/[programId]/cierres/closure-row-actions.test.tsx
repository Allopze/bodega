// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { currentAnnouncement } from "@/lib/a11y/announce"

const actions = vi.hoisted(() => ({ distribute: vi.fn(), reopen: vi.fn(), sign: vi.fn() }))
vi.mock("../../actions", () => ({ distributePdtpPeriodClosureAction: actions.distribute, reopenPdtpPeriodAction: actions.reopen }))
vi.mock("./actions", () => ({ signPdtpPeriodClosureAsExpertAction: actions.sign }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const { toast } = await import("@/lib/toast")
const { PdtpClosureResendButton, PdtpClosureReopenButton } = await import("./closure-row-actions")

beforeEach(() => { vi.clearAllMocks() })
afterEach(() => {
  cleanup()
  document.getElementById("chome-live-announcer")?.remove()
})

describe("PdtpClosureResendButton", () => {
  it("el botón sigue ahí tras reenviar: confirma con el check «Enviado» y no con un toast", async () => {
    actions.distribute.mockResolvedValue({ ok: true })
    render(<PdtpClosureResendButton closureId="c-1" />)

    fireEvent.click(screen.getByRole("button", { name: "Reenviar" }))

    await waitFor(() => expect(actions.distribute).toHaveBeenCalledWith({ closureId: "c-1" }))
    await waitFor(() => expect(currentAnnouncement()).toBe("Enviado"))
    expect(toast.success).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Reenviar" })).toBeEnabled()
  })

  it("si el servidor rechaza, el error sigue yendo a toast y no hay check", async () => {
    actions.distribute.mockResolvedValue({ ok: false, message: "El cierre no está firmado." })
    render(<PdtpClosureResendButton closureId="c-1" />)

    fireEvent.click(screen.getByRole("button", { name: "Reenviar" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("El cierre no está firmado."))
    expect(currentAnnouncement()).toBe("")
  })
})

describe("PdtpClosureReopenButton", () => {
  it("al reabrir, el botón desaparece y el foco queda en la fila, no perdido en el body", async () => {
    actions.reopen.mockResolvedValue({ ok: true })
    const table = (reopened: boolean) => (
      <table><tbody><tr tabIndex={-1} data-testid="fila">
        <td>{!reopened && <PdtpClosureReopenButton closureId="c-1" monthLabel="May 2026" />}</td>
      </tr></tbody></table>
    )
    const view = render(table(false))

    fireEvent.click(screen.getByRole("button", { name: "Reabrir" }))
    fireEvent.change(screen.getByLabelText("Motivo de la reapertura"), { target: { value: "Faltaba cargar la evidencia." } })
    fireEvent.click(screen.getByRole("button", { name: "Reabrir mes" }))
    await waitFor(() => expect(actions.reopen).toHaveBeenCalled())
    view.rerender(table(true))

    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("fila")))
  })
})
