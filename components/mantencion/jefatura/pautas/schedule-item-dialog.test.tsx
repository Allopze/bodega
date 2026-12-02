// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MANT_EQUIPMENT_FEATURES } from "@/lib/mantencion/features"
import type { EditorItem } from "@/lib/services/mantencion/schedules"
import { setScheduleItemDetailAction, setScheduleItemRequiresAction } from "@/app/(app)/mantencion/pautas/[id]/actions"
import { ScheduleItemDialog } from "./schedule-item-dialog"

/*
 * Editor de pautas, «Editar detalle y condición» de un punto (matrices de pautas, 2026-12). La condición se elige con las mismas
 * casillas que las características de la ficha (agrupadas, dos columnas), no con fichas en fuente de código: «Tracto (quinta rueda)»
 * ocupa una línea y el texto no se corta.
 */

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/app/(app)/mantencion/pautas/[id]/actions", () => ({
  setScheduleItemDetailAction: vi.fn(async () => ({ ok: true, message: "Detalle guardado en el borrador." })),
  setScheduleItemRequiresAction: vi.fn(async () => ({ ok: true, message: "Condición guardada en el borrador." })),
}))

const item: EditorItem = {
  id: "item-1", key: "amp", name: "Revisar cadena del ampliroll", note: null, applies: { i1: true },
  detail: "Subchasis y bastidor del equipo", requires: ["pluma", "ampliroll"],
}

afterEach(cleanup)
beforeEach(() => {
  vi.mocked(setScheduleItemDetailAction).mockClear()
  vi.mocked(setScheduleItemRequiresAction).mockClear()
})

function renderDialog(overrides: Partial<EditorItem> = {}) {
  const onClose = vi.fn()
  render(<ScheduleItemDialog scheduleId="sch-1" item={{ ...item, ...overrides }} onClose={onClose} />)
  return { onClose }
}

describe("editor de pautas: condición del punto", () => {
  it("ofrece cada característica del catálogo como casilla, agrupada, y no como fichas en fuente de código", () => {
    renderDialog()
    expect(screen.getByRole("group", { name: "Aplica si el equipo tiene" })).toBeInTheDocument()
    expect(screen.getAllByRole("checkbox")).toHaveLength(MANT_EQUIPMENT_FEATURES.length)
    // Una casilla de la plataforma: su texto va en un `span` normal, sin la fuente monoespaciada de las fichas de código.
    const tracto = screen.getByRole("checkbox", { name: "Tracto (quinta rueda)" })
    expect(tracto.closest("label")?.querySelector("span")?.className).not.toMatch(/font-mono/)
  })

  it("muestra marcadas las características que ya tiene el punto", () => {
    renderDialog()
    expect(screen.getByRole("checkbox", { name: "Ampliroll" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Pluma" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Gas" })).not.toBeChecked()
  })

  it("guarda la condición en el orden del catálogo y sólo si cambió", async () => {
    renderDialog()
    fireEvent.click(screen.getByRole("checkbox", { name: "Gas" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Pluma" }))
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(setScheduleItemRequiresAction).toHaveBeenCalledTimes(1))
    expect(setScheduleItemRequiresAction).toHaveBeenCalledWith({ scheduleId: "sch-1", itemId: "item-1", requires: ["ampliroll", "gas"] })
    // El detalle no cambió: no se envía.
    expect(setScheduleItemDetailAction).not.toHaveBeenCalled()
  })

  it("quitar todas las casillas deja el punto para todos los equipos (condición vacía)", async () => {
    renderDialog()
    fireEvent.click(screen.getByRole("checkbox", { name: "Ampliroll" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Pluma" }))
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(setScheduleItemRequiresAction).toHaveBeenCalledWith({ scheduleId: "sch-1", itemId: "item-1", requires: [] }))
  })

  it("un punto sin condición muestra todas las casillas sin marcar, incluidas Tracto y Batea", () => {
    renderDialog({ requires: [] })
    expect(screen.getByRole("checkbox", { name: "Tracto (quinta rueda)" })).not.toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Batea" })).not.toBeChecked()
    expect(screen.getAllByRole("checkbox").filter((box) => (box as HTMLInputElement).checked)).toHaveLength(0)
  })
})
