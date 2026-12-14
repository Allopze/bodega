// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { schedule, toast } = vi.hoisted(() => ({
  schedule: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock("../actions", () => ({ scheduleCommitteeMeetingAction: schedule }))
vi.mock("@/lib/toast", () => ({ toast }))

import { conveningSentence, readConvening } from "./committee-convening"
import { ConveningResultHost } from "./committee-convening-host"
import { ScheduleMeetingDialog } from "./committee-schedule-dialog"

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe("lo que dice la pantalla al convocar (PV-9b)", () => {
  it("lee el resultado de la acción sin confiar en su forma", () => {
    expect(readConvening({ notified: 2, withoutAccount: ["Rojas, Beto", 7], noticeFailed: true })).toEqual({ notified: 2, withoutAccount: ["Rojas, Beto"], noticeFailed: true })
    expect(readConvening(undefined)).toEqual({ notified: 0, withoutAccount: [], noticeFailed: false })
    expect(readConvening({ notified: "dos" })).toEqual({ notified: 0, withoutAccount: [], noticeFailed: false })
  })

  it("nunca promete un aviso que no salió", () => {
    expect(conveningSentence({ notified: 1, withoutAccount: [], noticeFailed: false })).toBe("Se avisó a 1 integrante desde la plataforma.")
    expect(conveningSentence({ notified: 3, withoutAccount: ["A, B"], noticeFailed: false })).toBe("Se avisó a 3 integrantes desde la plataforma. A los de la lista no les llegó: avísales por tu medio.")
    expect(conveningSentence({ notified: 0, withoutAccount: ["A, B"], noticeFailed: false })).toMatch(/ningún integrante tiene cuenta con acceso al comité/)
    expect(conveningSentence({ notified: 0, withoutAccount: [], noticeFailed: true })).toMatch(/no se pudo avisar/)
    expect(conveningSentence({ notified: 0, withoutAccount: [], noticeFailed: false })).toMatch(/No hay otros integrantes con cuenta/)
  })
})

describe("«Convocar sesión» dice a quién se avisó y a quiénes avisar por fuera", () => {
  async function convene() {
    fireEvent.click(screen.getByRole("button", { name: "Convocar sesión" }))
    const dialog = await screen.findByRole("dialog", { name: "Convocar sesión" })
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Tabla/ }), { target: { value: "Revisión de los accidentes del mes" } })
    fireEvent.submit(dialog.querySelector("form")!)
  }

  it("con el anfitrión de la ficha, el resultado sobrevive al cuadro y lista a quienes no tienen cuenta", async () => {
    schedule.mockResolvedValue({ ok: true, data: { notified: 2, withoutAccount: ["Rojas, Beto", "Soto, Eva"] } })
    render(<ConveningResultHost><ScheduleMeetingDialog committeeId="c-1" /></ConveningResultHost>)
    await convene()

    const result = await screen.findByRole("dialog", { name: "Sesión convocada" })
    expect(within(result).getByText(/Se avisó a 2 integrantes desde la plataforma/)).toBeTruthy()
    expect(within(result).getByText("Sin cuenta o sin acceso al comité (2)")).toBeTruthy()
    expect(within(result).getByText("Rojas, Beto")).toBeTruthy()
    expect(within(result).getByText("Soto, Eva")).toBeTruthy()
    expect(toast.success).not.toHaveBeenCalled()

    fireEvent.click(within(result).getByRole("button", { name: "Listo" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("sin anfitrión cae a un aviso, para que el resultado no se pierda", async () => {
    schedule.mockResolvedValue({ ok: true, data: { notified: 1, withoutAccount: [] } })
    render(<ScheduleMeetingDialog committeeId="c-1" />)
    await convene()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Se avisó a 1 integrante desde la plataforma."))
  })

  it("una convocatoria rechazada no anuncia nada", async () => {
    schedule.mockResolvedValue({ ok: false, message: "Un comité disuelto o vencido no puede convocar sesiones." })
    render(<ConveningResultHost><ScheduleMeetingDialog committeeId="c-1" /></ConveningResultHost>)
    await convene()
    expect(await screen.findByText("Un comité disuelto o vencido no puede convocar sesiones.")).toBeTruthy()
    expect(screen.queryByRole("dialog", { name: "Sesión convocada" })).toBeNull()
  })
})
