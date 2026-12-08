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
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("./actions", () => ({
  seedTemplatesAction,
  updateTemplateAction: vi.fn(),
  resetTemplateAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { TemplateList } from "./template-list"

const TEMPLATE = {
  id: "t1", key: "invitation", name: "Invitación", subject: "Hola", bodyHtml: "<p>Hola</p>",
  isDefault: true, updatedAt: "2026-12-01T12:00:00.000Z",
}

describe("Restaurar plantillas base", () => {
  beforeEach(() => vi.clearAllMocks())

  it("sin plantillas, un clic restaura y avisa cuántas creó", async () => {
    seedTemplatesAction.mockResolvedValue({ ok: true, message: "Se crearon 2 plantillas base que faltaban." })
    render(<TemplateList templates={[]} missingKeys={["invitation", "notification"]} />)

    fireEvent.click(screen.getByRole("button", { name: "Restaurar plantillas base" }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Se crearon 2 plantillas base que faltaban."))
    expect(seedTemplatesAction).toHaveBeenCalledTimes(1)
    expect(seedTemplatesAction).toHaveBeenCalledWith()
  })

  it("con plantillas, pide confirmación y un error se avisa una sola vez", async () => {
    seedTemplatesAction.mockResolvedValue({ ok: false, message: "No se pudieron restaurar las plantillas base" })
    render(<TemplateList templates={[TEMPLATE]} missingKeys={["notification"]} />)

    fireEvent.click(screen.getByRole("button", { name: "Restaurar plantillas base" }))
    fireEvent.click(await screen.findByRole("button", { name: "Restaurar" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No se pudieron restaurar las plantillas base"))
    expect(seedTemplatesAction).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("alert")).toBeNull()
  })
})
