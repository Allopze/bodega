// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ActionState } from "@/lib/validation/operations"
import { EquipmentPlanForm, type EquipmentPlanFormValues } from "./equipment-plan-form"

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const schedules = [{ id: "s1", name: "Camiones y tractos", unit: "km" as const, intervalCount: 5 }]
const activo: EquipmentPlanFormValues = { scheduleId: "s1", initialReading: "90.000", initialReadingDate: "2026-09-01", retired: false, retiredReason: "" }
const MESSAGE = "Explica el motivo de la baja en al menos 10 caracteres"

afterEach(cleanup)

function renderForm(action = vi.fn(async () => ({ ok: false }) as ActionState)) {
  const onCancel = vi.fn()
  const onSaved = vi.fn()
  render(
    <EquipmentPlanForm
      action={action}
      vehicleId="veh-1"
      code="KA-107"
      unit="km"
      schedules={schedules}
      initial={activo}
      readingLocked={false}
      onCancel={onCancel}
      onSaved={onSaved}
    />,
  )
  return { action }
}

const darDeBaja = () => fireEvent.click(screen.getByRole("radio", { name: "Dado de baja" }))
const motivo = () => screen.getByRole("textbox", { name: /Motivo de la baja/ }) as HTMLTextAreaElement
const guardar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))

describe("UI-FIC-1: dar de baja pide un motivo válido antes de la confirmación", () => {
  it("sin motivo no abre el diálogo: el error va en el campo, el foco llega allí y no se envía nada", () => {
    const { action } = renderForm()
    darDeBaja()
    guardar()
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.getByText(MESSAGE)).toBeDefined()
    expect(motivo().getAttribute("aria-invalid")).toBe("true")
    expect(document.activeElement).toBe(motivo())
    expect(action).not.toHaveBeenCalled()
  })

  it("un motivo que sólo tiene espacios o es más corto que el mínimo cuenta como vacío", () => {
    renderForm()
    darDeBaja()
    fireEvent.change(motivo(), { target: { value: "          " } })
    guardar()
    expect(screen.queryByRole("dialog")).toBeNull()
    fireEvent.change(motivo(), { target: { value: "corto" } })
    guardar()
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.getByText(MESSAGE)).toBeDefined()
  })

  it("al escribir un motivo válido el error se quita y la baja pide confirmación; confirmar envía", async () => {
    const { action } = renderForm()
    darDeBaja()
    guardar()
    expect(screen.getByText(MESSAGE)).toBeDefined()

    fireEvent.change(motivo(), { target: { value: "Vendido a un tercero fuera de faena" } })
    expect(screen.queryByText(MESSAGE)).toBeNull()
    guardar()

    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText("¿Dar de baja KA-107?")).toBeDefined()
    expect(action).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole("button", { name: "Dar de baja" }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
  })
})
