import { describe, expect, it } from "vitest"
import { evaluationImprovementObjectiveName, readEvaluationImprovements } from "./evaluation-improvements"

describe("medidas de mejora de la evaluación anual (PRG-05)", () => {
  it("conserva la posición original de cada medida aunque haya entradas inválidas", () => {
    const items = readEvaluationImprovements([
      { description: "Reforzar el control de alcohol", ownerName: "Prevención", dueOn: "2027-03-31" },
      { description: "   " },
      null,
      { description: "Actualizar los PTS de izaje", ownerName: "", dueOn: null },
    ])
    expect(items.map((item) => item.index)).toEqual([0, 3])
    expect(items[0]).toMatchObject({ description: "Reforzar el control de alcohol", ownerName: "Prevención", dueOn: "2027-03-31" })
    expect(items[1]).toMatchObject({ ownerName: null, dueOn: null })
  })

  it("tolera un jsonb que no es lista", () => {
    expect(readEvaluationImprovements(null)).toEqual([])
    expect(readEvaluationImprovements({})).toEqual([])
  })

  it("arma el nombre del objetivo con responsable y plazo si los hay", () => {
    expect(evaluationImprovementObjectiveName({ description: "Mejorar la difusión", ownerName: null, dueOn: null })).toBe("Mejorar la difusión")
    expect(evaluationImprovementObjectiveName({ description: "Mejorar la difusión", ownerName: "Ana", dueOn: "31-03-2027" }))
      .toBe("Mejorar la difusión · responsable: Ana · plazo: 31-03-2027")
  })
})
