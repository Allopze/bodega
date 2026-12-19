// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { currentAnnouncement } from "@/lib/a11y/announce"

const actions = vi.hoisted(() => ({ distribute: vi.fn(), reopen: vi.fn(), sign: vi.fn() }))
vi.mock("../../actions", () => ({ distributePdtpPeriodClosureAction: actions.distribute, reopenPdtpPeriodAction: actions.reopen }))
vi.mock("./actions", () => ({ signPdtpPeriodClosureAsExpertAction: actions.sign }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const { toast } = await import("@/lib/toast")
const { PdtpClosureResendButton } = await import("./closure-row-actions")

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
