// @vitest-environment jsdom
/**
 * M25 (revisión UI/UX 2026-12-08): «Restaurar plantillas base» despachaba
 * `useActionState` desde el `onConfirm` de un diálogo, fuera de un `<form>`, y
 * avisaba dos veces un error (toast y alerta). Ahora es un handler imperativo
 * con `useOperation`: una llamada, un aviso con lo que contestó el servidor.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const seedTemplatesAction = vi.hoisted(() => vi.fn())
const updateTemplateAction = vi.hoisted(() => vi.fn())
const resetTemplateAction = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("./actions", () => ({
  seedTemplatesAction,
  updateTemplateAction,
  resetTemplateAction,
}))
vi.mock("@/lib/toast", () => ({ toast }))

import { TemplateList } from "./template-list"

const TEMPLATE = {
  id: "t1", key: "invitation", name: "Invitación", subject: "Hola", bodyHtml: "<p>Hola</p>",
  isDefault: true, updatedAt: "2026-12-01T12:00:00.000Z",
}

describe("Restaurar plantillas base", () => {
  beforeEach(() => vi.clearAllMocks())

  it("sin plantillas, un clic restaura y avisa cuántas creó", async () => {
    seedTemplatesAction.mockResolvedValue({ ok: true, message: "Se crearon 2 plantillas base que faltaban." })
    render(<TemplateList templates={[]} missingNames={["Invitación", "Notificación"]} />)

    fireEvent.click(screen.getByRole("button", { name: "Restaurar plantillas base" }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Se crearon 2 plantillas base que faltaban."))
    expect(seedTemplatesAction).toHaveBeenCalledTimes(1)
    expect(seedTemplatesAction).toHaveBeenCalledWith()
  })

  it("con plantillas, pide confirmación y un error se avisa una sola vez", async () => {
    seedTemplatesAction.mockResolvedValue({ ok: false, message: "No se pudieron restaurar las plantillas base" })
    render(<TemplateList templates={[TEMPLATE]} missingNames={["Notificación"]} />)

    fireEvent.click(screen.getByRole("button", { name: "Restaurar plantillas base" }))
    fireEvent.click(await screen.findByRole("button", { name: "Restaurar" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No se pudieron restaurar las plantillas base"))
    expect(seedTemplatesAction).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("alert")).toBeNull()
  })
})

describe("Plantillas base que faltan", () => {
  it("las nombra y dice que su correo sale igual: `renderTemplate` usa el texto original", () => {
    const { rerender } = render(<TemplateList templates={[TEMPLATE]} missingNames={["Invitación a un mandante"]} />)
    expect(screen.getByText("Falta la plantilla «Invitación a un mandante». Ese correo sale con el texto original; restáurala para poder editarlo.")).toBeInTheDocument()

    rerender(<TemplateList templates={[TEMPLATE]} missingNames={["Invitación a un mandante", "Notificación"]} />)
    expect(screen.getByText(/^Faltan 2 plantillas: Invitación a un mandante, Notificación\./)).toBeInTheDocument()
  })
})

describe("Editar y restaurar una plantilla", () => {
  beforeEach(() => vi.clearAllMocks())

  it("si la red falla al guardar, el formulario sigue montado con lo escrito y avisa", async () => {
    updateTemplateAction.mockRejectedValue(new TypeError("Failed to fetch"))
    render(<TemplateList templates={[TEMPLATE]} missingNames={[]} />)

    fireEvent.click(screen.getByRole("button", { name: "Editar" }))
    const body = await screen.findByLabelText(/Contenido del correo/)
    fireEvent.change(body, { target: { value: "<p>Texto largo que no se puede perder</p>" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión")
    expect(screen.getByLabelText(/Contenido del correo/)).toHaveValue("<p>Texto largo que no se puede perder</p>")
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("si la red falla al restaurar, avisa con un toast y la pantalla sigue en pie", async () => {
    resetTemplateAction.mockRejectedValue(new TypeError("Failed to fetch"))
    render(<TemplateList templates={[{ ...TEMPLATE, isDefault: false }]} missingNames={[]} />)

    fireEvent.click(screen.getByRole("button", { name: "Restaurar texto original" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Sin conexión")))
    expect(screen.getByRole("button", { name: "Editar" })).toBeTruthy()
  })

  it("con el texto original, restaurar queda deshabilitado", () => {
    render(<TemplateList templates={[TEMPLATE]} missingNames={[]} />)
    expect(screen.getByRole("button", { name: "Restaurar texto original" })).toBeDisabled()
  })
})
