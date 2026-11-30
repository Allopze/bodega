import { describe, expect, it } from "vitest"
import { NO_NEWS, STEP_TITLES, jobSummaryLine, names } from "../flow-text"
import type { FlowJob } from "../flow-types"

const WORK_TYPES = [{ id: "wt-mec", name: "Mecánica" }, { id: "wt-hid", name: "Hidráulica" }]

function job(overrides: Partial<FlowJob> = {}): FlowJob {
  return { workTypeId: "wt-mec", hours: 1.5, noParts: false, parts: [], ...overrides }
}

describe("textos y cálculos del registro compartidos por la app y el PC (UI-TRV-7)", () => {
  it("«Sin novedad» es el texto de la pauta y de las fotos sin novedad", () => {
    expect(NO_NEWS).toBe("Sin novedad")
  })

  it("cada paso tiene su nombre", () => {
    expect(STEP_TITLES).toEqual({
      equipo: "Equipo",
      lectura: "Lectura y fecha",
      pauta: "Pauta",
      trabajo: "Trabajo",
      fotos: "Fotos",
      revisar: "Revisar y firmar",
    })
  })

  it("names devuelve los nombres en el orden dado, y un id que no está en el catálogo se muestra tal cual", () => {
    expect(names(["wt-hid", "wt-mec"], WORK_TYPES)).toEqual(["Hidráulica", "Mecánica"])
    expect(names(["otro"], WORK_TYPES)).toEqual(["otro"])
  })

  it("jobSummaryLine: tipo, horas con dos decimales y repuestos, sin las líneas vacías", () => {
    expect(jobSummaryLine(job({ hours: 1.25, noParts: true }), WORK_TYPES)).toBe("Mecánica · 1,25 h · sin repuestos")
    expect(
      jobSummaryLine(job({ parts: [{ quantity: "2", description: " Filtro de aceite " }, { quantity: "1", description: "   " }] }), WORK_TYPES),
    ).toBe("Mecánica · 1,5 h · 2 × Filtro de aceite")
    expect(jobSummaryLine(job({ workTypeId: "wt-hid", hours: 2, parts: [] }), WORK_TYPES)).toBe("Hidráulica · 2 h · ")
  })
})
