import { describe, expect, it } from "vitest"
import type { AbsenceView } from "@/lib/hr/types"
import { absenceDayStatus, buildAbsenceMonth, shiftMonth } from "./calendar-month"

function absence(over: Partial<AbsenceView>): AbsenceView {
  return {
    id: "a1", workerId: "w1", workerName: "Ana Soto", worksiteId: "f", worksiteName: "Faena A", positionName: null,
    type: "vacaciones", label: "Vacaciones", status: "aprobada", unit: "dias", halfDayPart: null, startTime: null, endTime: null,
    startsOn: "2027-01-04", endsOn: "2027-01-05", ...over,
  } as AbsenceView
}

function cellsOf(absences: AbsenceView[], holidays: string[] = []) {
  return buildAbsenceMonth("2027-01", [{ workerId: "w1", workerName: "Ana Soto", positionName: null, worksiteName: "Faena A", absences }], holidays, "2027-01-05")
}

describe("buildAbsenceMonth", () => {
  it("recorta al mes los rangos que empiezan antes o terminan después", () => {
    const grid = cellsOf([
      absence({ id: "antes", startsOn: "2026-12-28", endsOn: "2027-01-02" }),
      absence({ id: "despues", startsOn: "2027-01-30", endsOn: "2027-02-03" }),
    ])
    const marked = grid.rows[0]!.cells.map((cell, index) => (cell.status === "libre" ? 0 : index + 1)).filter(Boolean)
    expect(grid.columns).toHaveLength(31)
    expect(marked).toEqual([1, 2, 30, 31])
  })

  it("dos ausencias el mismo día llevan a la lista de ese día, no a una de las dos", () => {
    const grid = cellsOf([
      absence({ id: "am", unit: "medio_dia", halfDayPart: "manana", startsOn: "2027-01-04", endsOn: "2027-01-04" }),
      absence({ id: "pm", unit: "medio_dia", halfDayPart: "tarde", startsOn: "2027-01-04", endsOn: "2027-01-04" }),
    ])
    expect(grid.rows[0]!.cells[3]).toMatchObject({
      status: "varias", mark: "2", href: "/rrhh/ausencias?vista=todas&persona=w1&desde=2027-01-04&hasta=2027-01-04",
    })
  })

  it("el medio día se distingue del día completo y dice cuál mitad", () => {
    const grid = cellsOf([absence({ unit: "medio_dia", halfDayPart: "tarde", endsOn: "2027-01-04" })])
    expect(grid.rows[0]!.cells[3]).toMatchObject({ status: "vacaciones", mark: "½", half: "bottom" })
    expect(cellsOf([absence({})]).rows[0]!.cells[3]).not.toHaveProperty("half")
  })

  it("sombrea fines de semana y feriados", () => {
    const { columns } = cellsOf([], ["2027-01-01"])
    expect(columns.slice(0, 4).map((column) => column.shaded)).toEqual([true, true, true, false])
    expect(columns[0]!.title).toContain("feriado")
  })

  it("marca el día de hoy, y ninguno cuando se mira otro mes", () => {
    expect(cellsOf([]).columns.filter((column) => column.current).map((column) => column.label)).toEqual(["5"])
    expect(buildAbsenceMonth("2027-02", [], [], "2027-01-05").columns.some((column) => column.current)).toBe(false)
  })

  it("no dibuja lo rechazado ni lo anulado", () => {
    const grid = cellsOf([absence({ status: "rechazada" }), absence({ status: "anulada" })])
    expect(grid.present.size).toBe(0)
  })

  it("sin tipo (salud que no puede ver) es «ausente»; lo sin resolver es «por resolver»", () => {
    expect(absenceDayStatus({ status: "aprobada", type: null })).toBe("ausente")
    expect(absenceDayStatus({ status: "solicitada", type: null })).toBe("por_resolver")
    expect(absenceDayStatus({ status: "aprobada", type: "licencia_medica" })).toBe("licencia")
    expect(absenceDayStatus({ status: "aprobada", type: "permiso_sin_goce" })).toBe("permiso")
  })

  it("cambia de año al pasar de diciembre a enero", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01")
    expect(shiftMonth("2027-01", -1)).toBe("2026-12")
  })
})
