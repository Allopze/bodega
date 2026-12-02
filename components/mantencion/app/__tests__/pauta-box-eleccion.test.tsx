// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { flowReducer } from "@/lib/mantencion/client/flow"
import { newDraft } from "@/lib/mantencion/client/flow-types"
import { analyzeLecture } from "@/lib/mantencion/client/flow-validate"
import { equipment, storedCatalog, SCHEDULE } from "@/lib/mantencion/client/__tests__/fixtures"
import { pautasElegibles } from "@/lib/mantencion/client/pauta-choice"
import type { MantScheduleSnapshot } from "@/lib/mantencion/types"
import { PautaBox } from "../pauta-box"

/*
 * La pauta la elige el mecánico entre las del tipo del equipo, sin motivo (Trinorma 2026-12). La sugerida va marcada y sale
 * preseleccionada; tocar otra la pone en el borrador (la acción `pickSchedule`), y el servicio se recalcula con ella.
 */

afterEach(cleanup)

const GEMELA: MantScheduleSnapshot = { ...SCHEDULE, id: "sch-gemela", name: "Camiones gemelos", version: 2 }

function setup(allowedScheduleIds: string[] | undefined) {
  const stored = storedCatalog("u-1", [equipment(allowedScheduleIds ? { allowedScheduleIds } : {})])
  const catalog = { ...stored.catalog, schedules: [SCHEDULE, GEMELA] }
  const row = buildRows({ ...stored, catalog }, [])[0]!
  const draft = { ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", schedule: row.schedule, workOrderId: "ot-1", now: new Date("2026-10-28T15:00:00Z") }), readingText: "40400" }
  return { row, draft, pautas: pautasElegibles(row, catalog) }
}

describe("PautaBox: elegir la pauta del equipo", () => {
  it("muestra las pautas del tipo, con la sugerida marcada y preseleccionada", () => {
    const { row, draft, pautas } = setup(["sch-km", "sch-gemela"])
    render(<PautaBox draft={draft} dispatch={vi.fn()} row={row} analysis={analyzeLecture(draft, row)} pautas={pautas} />)
    const group = screen.getByRole("group", { name: "Pauta a usar" })
    const sugerida = within(group).getByRole("button", { name: /Camiones y tractos/ })
    expect(sugerida.getAttribute("aria-pressed")).toBe("true")
    expect(within(sugerida).getByText("Sugerida")).toBeTruthy()
    const otra = within(group).getByRole("button", { name: /Camiones gemelos/ })
    expect(otra.getAttribute("aria-pressed")).toBe("false")
    expect(within(otra).queryByText("Sugerida")).toBeNull()
  })

  it("tocar otra pauta la despacha como elección sin motivo: no aparece ningún campo de motivo para la pauta", () => {
    const { row, draft, pautas } = setup(["sch-km", "sch-gemela"])
    const dispatch = vi.fn()
    render(<PautaBox draft={draft} dispatch={dispatch} row={row} analysis={analyzeLecture(draft, row)} pautas={pautas} />)
    fireEvent.click(within(screen.getByRole("group", { name: "Pauta a usar" })).getByRole("button", { name: /Camiones gemelos/ }))
    expect(dispatch).toHaveBeenCalledWith({ type: "pickSchedule", schedule: GEMELA })
    expect(screen.queryByLabelText(/motivo/i)).toBeNull()
  })

  it("con una sola pauta (catálogo anterior) no muestra el selector", () => {
    const { row, draft, pautas } = setup(undefined)
    render(<PautaBox draft={draft} dispatch={vi.fn()} row={row} analysis={analyzeLecture(draft, row)} pautas={pautas} />)
    expect(screen.queryByRole("group", { name: "Pauta a usar" })).toBeNull()
  })

  it("al cambiar de pauta el análisis cambia con la pauta elegida: el servicio sale de sus intervalos", () => {
    const { row, draft, pautas } = setup(["sch-km", "sch-gemela"])
    const picked = flowReducer(draft, { type: "pickSchedule", schedule: { ...GEMELA, intervals: [20_000, 40_000] } })
    expect(analyzeLecture(picked, row).schedule?.id).toBe("sch-gemela")
    expect(pautas.map((schedule) => schedule.id)).toEqual(["sch-km", "sch-gemela"])
  })
})
