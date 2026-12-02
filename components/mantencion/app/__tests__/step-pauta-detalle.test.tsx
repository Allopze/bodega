// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { newDraft, type FlowDraft } from "@/lib/mantencion/client/flow-types"
import { StepPauta } from "../step-pauta"

/*
 * La app del mecánico muestra, bajo el nombre de cada punto, su detalle (segunda línea) y la nota de la marca del equipo como texto
 * secundario (matrices de pautas, 2026-12). Un punto sin detalle ni nota no suma líneas.
 */

afterEach(cleanup)

function draftWith(checklist: FlowDraft["checklist"]): FlowDraft {
  return { ...newDraft({ userId: "u-mec", kind: "P", vehicleId: "veh-1", id: "d-1", now: new Date("2026-12-02T12:00:00Z") }), checklist, openGroup: 0 }
}

describe("App del mecánico: detalle del punto y nota de la marca", () => {
  it("bajo el nombre va el detalle, y la nota de la marca como texto aparte", () => {
    render(<StepPauta dispatch={vi.fn()} draft={draftWith([
      { key: "cam-1.1", name: "Subchasis y bastidor", group: "Chasis", manufacturerWarning: false, detail: "Subchasis y bastidor del equipo", brandNote: null },
      { key: "cam-2.1", name: "Aceite de motor", group: "Chasis", manufacturerWarning: true, detail: "Revisar nivel; cambiar según manual", brandNote: "Aceite 15W-40, norma API CI-4" },
    ])} />)
    expect(screen.getByText("Subchasis y bastidor del equipo")).toBeTruthy()
    expect(screen.getByText("Revisar nivel; cambiar según manual")).toBeTruthy()
    expect(screen.getByText("Para esta marca: Aceite 15W-40, norma API CI-4")).toBeTruthy()
    // La nota sólo aparece en el punto que la tiene.
    expect(screen.getAllByText(/Para esta marca:/)).toHaveLength(1)
  })

  it("un punto sin detalle ni nota muestra sólo su nombre y sus botones", () => {
    render(<StepPauta dispatch={vi.fn()} draft={draftWith([
      { key: "cam-3.1", name: "Filtro de aire", group: "Motor", manufacturerWarning: false, detail: null, brandNote: null },
    ])} />)
    const row = screen.getByRole("group", { name: "Filtro de aire" }).closest(".it")
    expect(row?.querySelectorAll("div")).toHaveLength(2)
    expect(screen.queryByText(/Para esta marca/)).toBeNull()
  })
})
