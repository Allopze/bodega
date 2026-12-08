// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Revisión UI/UX 2026-12-06 · formularios de acción dentro de un diálogo: el estado de la acción vivía junto al
 * `open`, que no se desmonta al cerrar. Tras un rechazo, cerrar y volver a abrir «Nueva pauta» mostraba el nombre
 * rechazado y su error. Lo escrito se conserva sólo mientras el diálogo sigue abierto (UI-PAU-1).
 */

const pautasActions = vi.hoisted(() => ({
  createScheduleAction: vi.fn(async (_prev: unknown, _formData: FormData) => ({
    ok: false, message: "Ya existe una pauta con ese nombre.", fieldErrors: { name: ["Ya existe una pauta llamada «Camiones»."] },
  })),
}))
vi.mock("@/app/(app)/mantencion/pautas/actions", () => pautasActions)
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { NewScheduleDialog } from "./new-schedule-dialog"

afterEach(cleanup)

describe("«Nueva pauta» reabre en blanco", () => {
  it("tras un rechazo, cerrar y reabrir no trae el nombre ni el error de la vez anterior", async () => {
    render(<NewScheduleDialog schedules={[]} />)
    fireEvent.click(screen.getByRole("button", { name: "Nueva pauta" }))
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: "Camiones" } })
    fireEvent.change(screen.getByLabelText(/^Intervalos/), { target: { value: "10000" } })
    fireEvent.click(screen.getByRole("button", { name: "Crear pauta" }))
    expect(await screen.findByText("Ya existe una pauta llamada «Camiones».")).toBeDefined()

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Nueva pauta" }))

    expect((screen.getByLabelText(/^Nombre/) as HTMLInputElement).value).toBe("")
    expect((screen.getByLabelText(/^Intervalos/) as HTMLInputElement).value).toBe("")
    expect(screen.queryByText("Ya existe una pauta llamada «Camiones».")).toBeNull()
  })
})
