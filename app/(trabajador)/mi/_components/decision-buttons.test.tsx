// @vitest-environment jsdom
import * as React from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))
const actions = vi.hoisted(() => ({ approveAbsenceAction: vi.fn(), cancelTeamAbsenceAction: vi.fn(), rejectAbsenceAction: vi.fn() }))
vi.mock("../actions", () => actions)

import { CancelButton } from "./decision-buttons"

beforeEach(() => vi.clearAllMocks())

/** Al guardar, la pantalla nueva ya no trae el botón: el formulario se va en el mismo cambio. */
function Screen() {
  const [offered, setOffered] = React.useState(true)
  actions.cancelTeamAbsenceAction.mockImplementation(async (_prev: unknown, data: FormData) => {
    if (!data.get("reason")) return { ok: false, message: "Escribe el motivo.", fieldErrors: { reason: ["Escribe el motivo."] } }
    React.startTransition(() => setOffered(false))
    return { ok: true, message: "Quedó anulada. Le avisamos." }
  })
  return offered ? <CancelButton absenceId="a-1" version={3} /> : <p>Anulada</p>
}

describe("anular desde el teléfono", () => {
  it("sin motivo lo pide en el campo; con motivo avisa aunque el formulario ya no esté", async () => {
    render(<Screen />)
    fireEvent.click(screen.getByRole("button", { name: "Anular" }))
    fireEvent.click(screen.getByRole("button", { name: "Anular" }))
    expect(await screen.findByText("Escribe el motivo.")).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/Por qué se anula/), { target: { value: "Cambio de turno" } })
    fireEvent.click(screen.getByRole("button", { name: "Anular" }))
    expect(await screen.findByText("Anulada")).toBeInTheDocument()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Quedó anulada. Le avisamos."))
    const [, sent] = actions.cancelTeamAbsenceAction.mock.lastCall as [unknown, FormData]
    expect(Object.fromEntries(sent)).toEqual({ absenceId: "a-1", expectedVersion: "3", reason: "Cambio de turno" })
  })

  it("si no se pudo, lo dice ahí mismo y conserva el motivo; si otra persona la resolvió antes, además avisa", async () => {
    render(<CancelButton absenceId="a-1" version={3} />)
    fireEvent.click(screen.getByRole("button", { name: "Anular" }))
    fireEvent.change(screen.getByLabelText(/Por qué se anula/), { target: { value: "Cambio de turno" } })
    actions.cancelTeamAbsenceAction.mockReset().mockResolvedValueOnce({ ok: false, message: "No te toca anular esta ausencia." })
    fireEvent.click(screen.getByRole("button", { name: "Anular" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("No te toca anular esta ausencia.")
    expect(screen.getByLabelText(/Por qué se anula/)).toHaveValue("Cambio de turno")
    expect(toast.error).not.toHaveBeenCalled()

    actions.cancelTeamAbsenceAction.mockResolvedValueOnce({ ok: false, message: "Ya no está por resolver.", data: { refreshed: true } })
    fireEvent.click(screen.getByRole("button", { name: "Anular" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Ya no está por resolver."))
  })
})
