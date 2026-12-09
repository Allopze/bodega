import { describe, expect, it } from "vitest"
import {
  HEAT_ALERT_LEVELS_BY_SOURCE,
  HEAT_OBLIGATION_KEYS,
  emptyHeatObligations,
  heatAlertMissingToday,
  heatObligationsDoneCount,
  heatObligationsWithoutBackup,
  heatSeasonOf,
  isHeatLevelAllowed,
  isHeatSeasonDate,
  normalizeHeatObligations,
  validateHeatAlertInput,
} from "./heat"

describe("reglas de calor (art. 98 bis DS 594)", () => {
  it("las cuatro letras a-d existen y parten sin cumplir", () => {
    expect(HEAT_OBLIGATION_KEYS).toEqual(["a", "b", "c", "d"])
    expect(heatObligationsDoneCount(emptyHeatObligations())).toBe(0)
  })

  it("con alerta las medidas son obligatorias; sin alerta no", () => {
    expect(validateHeatAlertInput({ source: "dmc", level: "sin_alerta", measures: null })).toBeNull()
    expect(validateHeatAlertInput({ source: "dmc", level: "alerta", measures: "  " })).toMatch(/medidas/)
    expect(validateHeatAlertInput({ source: "dmc", level: "alerta", measures: "Pausas" })).toBeNull()
    expect(validateHeatAlertInput({ source: "senapred", level: "roja", measures: "abc" })).toMatch(/medidas/)
  })

  it("el nivel debe ser de la fuente; «otra» admite cualquiera", () => {
    expect(isHeatLevelAllowed("dmc", "roja")).toBe(false)
    expect(isHeatLevelAllowed("senapred", "amarilla")).toBe(true)
    expect(HEAT_ALERT_LEVELS_BY_SOURCE.otra).toContain("alarma")
    expect(validateHeatAlertInput({ source: "dmc", level: "amarilla", measures: "Pausas largas" })).toMatch(/fuente/)
  })

  it("la temporada va de noviembre a marzo y se nombra por el año en que empieza", () => {
    expect(isHeatSeasonDate("2026-11-01")).toBe(true)
    expect(isHeatSeasonDate("2027-03-31")).toBe(true)
    expect(isHeatSeasonDate("2026-07-15")).toBe(false)
    expect(heatSeasonOf("2026-12-09")).toBe(2026)
    expect(heatSeasonOf("2027-02-10")).toBe(2026)
    expect(heatSeasonOf("2026-07-15")).toBe(2026)
  })

  it("falta el registro de hoy sólo en temporada, con plan y sin registro", () => {
    expect(heatAlertMissingToday({ today: "2026-12-09", hasPlan: true, alertDates: [] })).toBe(true)
    expect(heatAlertMissingToday({ today: "2026-12-09", hasPlan: true, alertDates: ["2026-12-09"] })).toBe(false)
    expect(heatAlertMissingToday({ today: "2026-07-09", hasPlan: true, alertDates: [] })).toBe(false)
    expect(heatAlertMissingToday({ today: "2026-12-09", hasPlan: false, alertDates: [] })).toBe(false)
  })

  it("una letra cumplida sin evidencia ni nota no cuenta como respaldada", () => {
    const obligations = normalizeHeatObligations({
      a: { done: true, evidencePath: "storage/heat-evidence/x.pdf" },
      b: { done: true },
      c: { done: true, note: "  Reunión con las personas trabajadoras " },
    })
    expect(heatObligationsWithoutBackup(obligations)).toEqual(["b"])
    expect(obligations.c.note).toBe("Reunión con las personas trabajadoras")
    expect(obligations.d).toEqual({ done: false, evidencePath: null, note: null })
  })
})
