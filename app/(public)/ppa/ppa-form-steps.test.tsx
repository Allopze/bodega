// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PpaRiskControlsStep } from "./ppa-form-steps"

const noop = () => {}

function renderStep(over: Partial<React.ComponentProps<typeof PpaRiskControlsStep>> = {}) {
  return render(
    <PpaRiskControlsStep
      cambioPlanificado="no" setCambioPlanificado={noop}
      cambioDescripcion="" setCambioDescripcion={noop}
      peligroNoControlado="no" setPeligroNoControlado={noop}
      peligroDescripcion="" setPeligroDescripcion={noop}
      controles={[]} toggleControl={noop}
      comp={{}} setComp={noop}
      controlOptions={[{ value: "epp", label: "EPP" }, { value: "herramientas", label: "Herramientas" }]}
      complementarias={[]} isCriticalTask={false} err={() => undefined}
      {...over}
    />,
  )
}

describe("PpaRiskControlsStep (lenguaje de terreno)", () => {
  it("pide marcar lo que sí se tiene y avisa que se puede continuar", () => {
    renderStep()
    expect(screen.getByText("Marca lo que sí tienes hoy")).toBeTruthy()
    expect(screen.getByText(/igual puedes continuar/)).toBeTruthy()
    expect(screen.queryByText(/Tengo todos los controles/)).toBeNull()
  })
  it("las preguntas de riesgo no usan «peligro no controlado»", () => {
    renderStep()
    expect(screen.getByText("¿Hay algo peligroso que todavía no está resuelto?")).toBeTruthy()
    expect(screen.getByText("¿Cambió algo respecto a lo planificado?")).toBeTruthy()
  })
})
