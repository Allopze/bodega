import { describe, expect, it } from "vitest"
import { buildRows } from "../fleet-view"
import { pautasElegibles } from "../pauta-choice"
import { SCHEDULE, equipment, storedCatalog } from "./fixtures"
import type { MantScheduleSnapshot } from "../../types"

/** Una pauta del mismo tipo (otro camión), con su propio id: la misma unidad, otros intervalos. */
const GEMELA: MantScheduleSnapshot = { ...SCHEDULE, id: "sch-gemela", name: "Camiones gemelos", version: 2, intervals: [20_000, 40_000] }
/** Una pauta de OTRO tipo que el catálogo no marca como permitida para este equipo. */
const AJENA: MantScheduleSnapshot = { ...SCHEDULE, id: "sch-ajena", name: "Pauta ajena" }

function rowWith(eqOverrides: Parameters<typeof equipment>[0], schedules: MantScheduleSnapshot[]) {
  const stored = storedCatalog("u-1", [equipment(eqOverrides)])
  return { row: buildRows({ ...stored, catalog: { ...stored.catalog, schedules } }, [])[0]!, catalog: { ...stored.catalog, schedules } }
}

describe("pautasElegibles: qué pautas puede elegir el mecánico para un equipo", () => {
  it("la propia va primero (la sugerida) y luego las del tipo que el catálogo permite", () => {
    const { row, catalog } = rowWith({ allowedScheduleIds: ["sch-km", "sch-gemela"] }, [SCHEDULE, GEMELA, AJENA])
    expect(pautasElegibles(row, catalog).map((schedule) => schedule.id)).toEqual(["sch-km", "sch-gemela"])
  })

  it("una pauta que el catálogo no marca como permitida no aparece, aunque esté en el catálogo", () => {
    const { row, catalog } = rowWith({ allowedScheduleIds: ["sch-km"] }, [SCHEDULE, AJENA])
    expect(pautasElegibles(row, catalog).map((schedule) => schedule.id)).toEqual(["sch-km"])
  })

  it("la propia siempre queda primera aunque la lista del catálogo no la traiga", () => {
    const { row, catalog } = rowWith({ allowedScheduleIds: ["sch-gemela"] }, [SCHEDULE, GEMELA])
    expect(pautasElegibles(row, catalog).map((schedule) => schedule.id)).toEqual(["sch-km", "sch-gemela"])
  })

  it("un catálogo anterior al formato 12 (sin la lista) sólo ofrece la pauta propia", () => {
    const { row, catalog } = rowWith({}, [SCHEDULE, GEMELA])
    expect(pautasElegibles(row, catalog).map((schedule) => schedule.id)).toEqual(["sch-km"])
  })

  it("un equipo sin pauta propia no ofrece ninguna: el paso de Lectura ya dice que no hay preventiva", () => {
    const { row, catalog } = rowWith({ scheduleId: null, allowedScheduleIds: ["sch-gemela"] }, [GEMELA])
    expect(pautasElegibles(row, catalog)).toEqual([])
  })
})
