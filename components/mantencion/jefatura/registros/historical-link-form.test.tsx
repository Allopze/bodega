// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { linkHistoricalAction } = vi.hoisted(() => ({ linkHistoricalAction: vi.fn() }))

vi.mock("@/app/(app)/mantencion/registros/historicos/actions", () => ({ linkHistoricalAction }))

import { HistoricalLinkForm } from "./historical-link-form"

const VEHICLES = [{ value: "veh-1", label: "KA-91 / ABCD12" }, { value: "veh-2", label: "KA-92 / EFGH34" }]
const SITES = [{ value: "ws-1", label: "Faena Santa Fe" }, { value: "ws-2", label: "Faena Cholguán" }]
const AVISO = "Una vez guardado, no se puede cambiar desde la plataforma."

function renderForm(needs: { vehicle?: boolean; worksite?: boolean } = { vehicle: true, worksite: true }) {
  return render(
    <HistoricalLinkForm
      sourceKey="hx-1"
      needsVehicle={needs.vehicle ?? false}
      needsWorksite={needs.worksite ?? false}
      vehicles={VEHICLES}
      sites={SITES}
    />,
  )
}

/** Elige una opción del `Combobox` con el mismo gesto que el puntero: abrir el campo y pulsar la fila. */
function choose(inputId: string, option: string) {
  const input = document.getElementById(inputId) as HTMLInputElement
  fireEvent.focus(input)
  fireEvent.mouseDown(screen.getByRole("option", { name: option }))
}

beforeEach(() => {
  linkHistoricalAction.mockReset()
  linkHistoricalAction.mockResolvedValue({ ok: true, message: "Trabajo identificado." })
})
afterEach(cleanup)

describe("identificar equipo y faena de una respuesta de formulario (UI-HIS-6)", () => {
  it("el aviso dice que es definitivo, y «Identificar» no se activa hasta elegir algo", () => {
    renderForm()
    expect(screen.getByText(AVISO, { exact: false })).toBeDefined()
    expect(screen.getByRole("button", { name: "Identificar" })).toBeDisabled()
  })

  it("al enviar no guarda: abre un diálogo con lo elegido y el aviso de que es definitivo", () => {
    renderForm()
    choose("historical-vehicle", "KA-91 / ABCD12")
    choose("historical-worksite", "Faena Santa Fe")
    fireEvent.click(screen.getByRole("button", { name: "Identificar" }))

    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByRole("heading", { name: "¿Identificar este trabajo?" })).toBeDefined()
    expect(within(dialog).getByText(AVISO)).toBeDefined()
    expect(within(dialog).getByText("KA-91 / ABCD12")).toBeDefined()
    expect(within(dialog).getByText("Faena Santa Fe")).toBeDefined()
    expect(linkHistoricalAction).not.toHaveBeenCalled()
  })

  it("confirmar en el diálogo guarda la identificación con la respuesta y los ids elegidos, y cierra el diálogo", async () => {
    renderForm()
    choose("historical-vehicle", "KA-91 / ABCD12")
    fireEvent.click(screen.getByRole("button", { name: "Identificar" }))
    const dialog = screen.getByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "Identificar" }))

    await waitFor(() => expect(linkHistoricalAction).toHaveBeenCalledWith({ sourceKey: "hx-1", vehicleId: "veh-1", worksiteId: undefined }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("cancelar el diálogo no guarda nada", () => {
    renderForm()
    choose("historical-vehicle", "KA-92 / EFGH34")
    fireEvent.click(screen.getByRole("button", { name: "Identificar" }))
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(linkHistoricalAction).not.toHaveBeenCalled()
  })

  it("sólo pide la faena cuando el equipo ya está identificado: el diálogo muestra esa faena y no un equipo", () => {
    renderForm({ vehicle: false, worksite: true })
    expect(document.getElementById("historical-vehicle")).toBeNull()
    choose("historical-worksite", "Faena Cholguán")
    fireEvent.click(screen.getByRole("button", { name: "Identificar" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("Faena Cholguán")).toBeDefined()
    expect(within(dialog).queryByText(/^Equipo:/)).toBeNull()
  })

  it("si el servidor rechaza, el diálogo se queda abierto y muestra el motivo en su alerta, y al reabrirlo no reaparece", async () => {
    const motivo = "El equipo o la faena ya estaba identificado. Recarga la página para revisarlo."
    linkHistoricalAction.mockResolvedValue({ ok: false, message: motivo })
    renderForm()
    choose("historical-vehicle", "KA-91 / ABCD12")
    fireEvent.click(screen.getByRole("button", { name: "Identificar" }))
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Identificar" }))

    await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("alert").textContent).toBe(motivo))
    expect(linkHistoricalAction).toHaveBeenCalledTimes(1)

    // Cerrar y volver a abrir: el motivo del intento anterior no se arrastra.
    // «Cancelar» sigue deshabilitado mientras la operación está pendiente (`loading` del ConfirmDialog): la alerta ya se ve, pero
    // el estado pendiente se apaga un render después. Con la CPU saturada (el CI) el clic caía sobre el botón todavía
    // deshabilitado, no cerraba nada y el diálogo viejo, con su alerta, seguía abierto («expected <p role="alert"> to be null»).
    const cancelar = within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" })
    await waitFor(() => expect(cancelar).toBeEnabled(), { timeout: 5_000 })
    fireEvent.click(cancelar)
    // Y se desmonta de forma asíncrona: reabrir antes devolvería el diálogo viejo.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5_000 })
    fireEvent.click(screen.getByRole("button", { name: "Identificar" }))
    const reabierto = await screen.findByRole("dialog")
    expect(within(reabierto).queryByRole("alert")).toBeNull()
  })
})
