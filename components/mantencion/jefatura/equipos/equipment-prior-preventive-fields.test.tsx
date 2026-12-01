// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { EMPTY_PRIOR_PREVENTIVE, EquipmentPriorPreventiveFields } from "./equipment-prior-preventive-fields"

afterEach(cleanup)

/** Pauta de 80.000 km: sus hitos son 80.000, 160.000, 240.000… (no cíclica). */
function renderFields(values: Partial<typeof EMPTY_PRIOR_PREVENTIVE>) {
  render(
    <EquipmentPriorPreventiveFields
      unit="km"
      intervals={[80000]}
      hasSchedule
      initial={{ ...EMPTY_PRIOR_PREVENTIVE, ...values }}
      error={() => undefined}
    />,
  )
}

describe("«Hito que cubrió» se lee como hito, no como una cifra pelada", () => {
  it("muestra «Hito de los 240.000 km» con su distancia a la lectura, y no «240.000 km» solo", () => {
    renderFields({ reading: "245.000", interval: "80000", milestone: "240000" })
    const trigger = screen.getByRole("combobox", { name: "Hito que cubrió" })
    expect(trigger.textContent).toContain("Hito de los 240.000 km")
    expect(trigger.textContent).toContain("5.000 km de la lectura")
    expect(trigger.textContent).toContain("la más cercana")
  })
})
