import { describe, expect, it } from "vitest"
import { NO_NEWS, STEP_TITLES, jobSummaryLine, names, reviewSections, stepTitle } from "../flow-text"
import { meterLabel } from "@/lib/mantencion/format"
import { newDraft, type FlowJob } from "../flow-types"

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

  it("SIM-APP-10: el paso de fotos se llama «Fotos y notas» sólo en la preventiva, donde las notas son obligatorias", () => {
    expect(stepTitle("P", "fotos")).toBe("Fotos y notas")
    expect(stepTitle("C", "fotos")).toBe("Fotos")
    expect(stepTitle("P", "lectura")).toBe(STEP_TITLES.lectura)
    expect(stepTitle("C", "trabajo")).toBe("Trabajo")
  })

  it("meterLabel: «Odómetro» u «Horómetro» según la unidad", () => {
    expect(meterLabel("km")).toBe("Odómetro")
    expect(meterLabel("h")).toBe("Horómetro")
  })

  it("SIM-APP-6: «Revisar y firmar» se agrupa por el paso donde se ingresó cada dato", () => {
    const ctx = { catalog: null, accountName: "Javier Roa", unit: "km" as const }
    const prev = reviewSections(newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", schedule: null, workOrderId: "ot-1" }), ctx)
    expect(prev.map((section) => section.step)).toEqual([null, "lectura", "fotos"])
    expect(prev.map((section) => section.title)).toEqual(["", "Lectura y fecha", "Fotos y notas"])
    expect(prev[0]!.rows.map((row) => row.label)).toEqual(["Tipo", "Orden de trabajo"])
    expect(prev[2]!.rows.map((row) => row.label)).toEqual(["Fotos", "Notas"])

    const corr = reviewSections(newDraft({ userId: "u-1", kind: "C", vehicleId: "veh-1" }), ctx)
    expect(corr.filter((section) => section.step !== null).map((section) => section.title)).toEqual(["Lectura y fecha", "Trabajo", "Fotos"])
    // Sin OT, «¿sigue en taller?» es un dato del paso «Trabajo»; el total de horas va con los trabajos.
    const trabajo = corr.find((section) => section.step === "trabajo")!
    expect(trabajo.rows.map((row) => row.label)).toEqual(["Hecho por", "Aceite", "Detalle", "Trabajos", "En taller"])
    expect(trabajo.rows.find((row) => row.label === "Trabajos")!.lines.at(-1)).toMatch(/^Total: /)
  })
})
