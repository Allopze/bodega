// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const submitPublicIncidentReportAction = vi.hoisted(() => vi.fn())

vi.mock("./actions", () => ({ submitPublicIncidentReportAction }))

import { IncidentReportForm } from "./report-form"

const WORKSITES = [
  { id: "w1", name: "Faena Norte" },
  { id: "w2", name: "Faena Sur" },
]
const NARRATIVE = "vi un casi accidente con la grúa horquilla en el patio norte"

function renderForm(initialWorksiteId = "w1") {
  const view = render(<IncidentReportForm worksites={WORKSITES} initialWorksiteId={initialWorksiteId} />)
  fireEvent.change(screen.getByLabelText(/Dónde ocurrió/), { target: { value: "Patio norte" } })
  fireEvent.change(screen.getByLabelText(/Qué pasó/), { target: { value: NARRATIVE } })
  return view
}

function submit(view: ReturnType<typeof render>) {
  fireEvent.submit(view.container.querySelector("form")!)
}

describe("IncidentReportForm (canal público)", () => {
  beforeEach(() => {
    submitPublicIncidentReportAction.mockReset()
    localStorage.clear()
  })
  it("sin red rehabilita el botón, avisa con role=alert y conserva lo tecleado", async () => {
    // UIUX-13: `submit()` sin try/catch dejaba `pending` en true y el botón
    // deshabilitado para siempre, sin ningún mensaje.
    submitPublicIncidentReportAction.mockRejectedValue(new TypeError("Failed to fetch"))
    const view = renderForm()

    submit(view)

    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toContain("Sin conexión: tu reporte no se envió. Revisa la señal y vuelve a intentarlo.")
    const button = screen.getByRole("button", { name: /Enviar reporte|Enviando/ }) as HTMLButtonElement
    await waitFor(() => expect(button.disabled).toBe(false))
    expect((screen.getByLabelText(/Qué pasó/) as HTMLTextAreaElement).value).toBe(NARRATIVE)
    expect((screen.getByLabelText(/Dónde ocurrió/) as HTMLInputElement).value).toBe("Patio norte")
    expect(localStorage.getItem("chome:reportar-incidente:borrador")).toContain(NARRATIVE)
  })
  it("un rechazo del servidor se anuncia igual y no borra el relato", async () => {
    submitPublicIncidentReportAction.mockResolvedValue({ ok: false, message: "La faena seleccionada no existe o está inactiva." })
    const view = renderForm()

    submit(view)

    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toBe("La faena seleccionada no existe o está inactiva.")
    expect((screen.getByLabelText(/Qué pasó/) as HTMLTextAreaElement).value).toBe(NARRATIVE)
  })
  it("con la faena sin elegir el botón explica por qué está deshabilitado", () => {
    renderForm("")
    const button = screen.getByRole("button", { name: /Enviar reporte/ }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.getAttribute("aria-describedby")).toBe("enviar-reporte-requisito")
    expect(screen.getByText("Para enviar, elige primero la faena donde ocurrió.")).toBeTruthy()
  })
  it("al aceptarse destaca el folio y permite copiarlo", async () => {
    submitPublicIncidentReportAction.mockResolvedValue({ ok: true, message: "Reporte recibido. Tu folio es RPT-2026-0007.", code: "RPT-2026-0007" })
    const view = renderForm()

    submit(view)

    const folio = await screen.findByText("RPT-2026-0007")
    expect(folio.className).toContain("font-mono")
    expect(screen.getByRole("button", { name: /Copiar folio/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Reportar otro" })).toBeTruthy()
    expect(localStorage.getItem("chome:reportar-incidente:borrador")).toBeNull()
  })
  it("la fecha de ocurrencia no admite días futuros", () => {
    renderForm()
    const date = screen.getByLabelText(/Cuándo ocurrió/) as HTMLInputElement
    expect(date.getAttribute("max")).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})
