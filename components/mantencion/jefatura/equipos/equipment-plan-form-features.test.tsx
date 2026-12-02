// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { MantEquipmentFeature } from "@/lib/mantencion/features"
import type { ActionState } from "@/lib/validation/operations"
import { EquipmentPlanForm, type EquipmentPlanFormValues } from "./equipment-plan-form"

/*
 * Características en «Editar plan de mantención» (matrices de pautas, 2026-12): la sección sólo muestra las que usa la pauta
 * elegida, y el formulario envía la lista completa (las visibles marcadas y las que no se muestran tal como están), así que no
 * se pierde ninguna al guardar.
 */

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const schedules = [
  { id: "s1", name: "Camión pluma", unit: "km" as const, intervalCount: 5 },
  { id: "s2", name: "Cargador", unit: "h" as const, intervalCount: 4 },
  { id: "s3", name: "Pauta sin condiciones", unit: "km" as const, intervalCount: 2 },
]
const scheduleFeatures: Record<string, MantEquipmentFeature[]> = {
  s1: ["ampliroll", "pluma", "tracto"],
  s2: ["gas", "orugas"],
  s3: [],
}

afterEach(cleanup)

function renderForm(scheduleId: string, features: MantEquipmentFeature[] | undefined) {
  const action = vi.fn(async (_prev: ActionState, _data: FormData) => ({ ok: false }) as ActionState)
  const initial: EquipmentPlanFormValues = { scheduleId, initialReading: "", initialReadingDate: "", retired: false, retiredReason: "" }
  render(
    <EquipmentPlanForm
      action={action}
      vehicleId="veh-1"
      code="KA-91"
      unit="km"
      schedules={schedules}
      initial={initial}
      readingLocked={false}
      features={features}
      scheduleFeatures={scheduleFeatures}
      onCancel={vi.fn()}
      onSaved={vi.fn()}
    />,
  )
  return { action }
}

const guardar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
/** Lo que el formulario manda al servidor en su primer envío. */
const enviado = (action: { mock: { calls: unknown[][] } }) => action.mock.calls[0]![1] as FormData

describe("Editar plan: características según la pauta", () => {
  it("muestra sólo las que usa la pauta elegida, agrupadas como el catálogo", () => {
    renderForm("s1", ["gas"])
    expect(screen.getByRole("group", { name: "Equipo montado" })).toBeTruthy()
    expect(screen.getByRole("checkbox", { name: "Ampliroll" })).toBeTruthy()
    expect(within(screen.getByRole("group", { name: "Camión" })).getByRole("checkbox", { name: "Tracto (quinta rueda)" })).toBeTruthy()
    // Gas no la usa esta pauta: no se ofrece, aunque el equipo la tenga guardada.
    expect(screen.queryByRole("checkbox", { name: "Gas" })).toBeNull()
  })

  it("una pauta sin condiciones no muestra la sección; lo guardado se conserva al enviar", async () => {
    const { action } = renderForm("s3", ["gas", "pluma"])
    expect(screen.queryByRole("group", { name: "Equipo montado" })).toBeNull()
    guardar()
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(enviado(action).get("featuresForm")).toBe("1")
    expect(enviado(action).getAll("features")).toEqual(["pluma", "gas"])
  })

  it("envía las marcadas de la sección y las que no se muestran tal como estaban", async () => {
    const { action } = renderForm("s1", ["gas", "pluma"])
    expect((screen.getByRole("checkbox", { name: "Pluma" }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole("checkbox", { name: "Pluma" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Tracto (quinta rueda)" }))
    guardar()
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(enviado(action).getAll("features").sort()).toEqual(["gas", "tracto"])
  })

  it("sin la prop de características el formulario no envía la sección ni la marca: no toca nada", async () => {
    const { action } = renderForm("s1", undefined)
    expect(screen.queryByRole("checkbox", { name: "Ampliroll" })).toBeNull()
    guardar()
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(enviado(action).get("featuresForm")).toBeNull()
    expect(enviado(action).getAll("features")).toEqual([])
  })

  it("marcar una característica cuenta como cambio: cancelar pide descartar", async () => {
    renderForm("s1", ["gas"])
    fireEvent.click(screen.getByRole("checkbox", { name: "Pluma" }))
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText("Se pierden 1 cambio sin guardar.")).toBeTruthy()
  })
})
