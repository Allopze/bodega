import { describe, expect, it } from "vitest"
import { responsibleText, showCutoverNotice, workshopText } from "./history-format"

describe("workshopText: días en taller", () => {
  it("dice «1 día» en singular y «N días» en plural, también para cero", () => {
    expect(workshopText({ workshopDays: 1, inWorkshop: false })).toBe("1 día")
    expect(workshopText({ workshopDays: 3, inWorkshop: false })).toBe("3 días")
    expect(workshopText({ workshopDays: 0, inWorkshop: false })).toBe("0 días")
  })

  it("agrega «sigue en taller» sólo cuando el equipo todavía está en el taller", () => {
    expect(workshopText({ workshopDays: 3, inWorkshop: true })).toBe("3 días · sigue en taller")
    expect(workshopText({ workshopDays: 1, inWorkshop: true })).toBe("1 día · sigue en taller")
  })

  it("sin días calculables, dice «En taller» si sigue ahí y «—» si no, sin inventar un cero", () => {
    expect(workshopText({ workshopDays: null, inWorkshop: true })).toBe("En taller")
    expect(workshopText({ workshopDays: null, inWorkshop: false })).toBe("—")
  })
})

describe("responsibleText: responsable del trabajo", () => {
  it("dice «—» cuando el trabajo no informa si fue interno o externo, aunque traiga un nombre", () => {
    expect(responsibleText({ external: null, detail: { responsible: "Taller de prueba" } })).toBe("—")
  })

  it("dice «Propio» cuando el taller es propio y el trabajo no informa cuál (formularios, registros y OT sin taller asignado)", () => {
    expect(responsibleText({ external: false, detail: { responsible: null } })).toBe("Propio")
  })

  it("dice «Propio · nombre» cuando la OT entró a un taller propio del catálogo", () => {
    expect(responsibleText({ external: false, detail: { responsible: "Taller de prueba" } })).toBe("Propio · Taller de prueba")
  })

  it("nunca dice «Interno»: ese es el valor de la base, no el rótulo", () => {
    for (const external of [false, true, null]) {
      expect(responsibleText({ external, detail: { responsible: "Taller de prueba" } })).not.toMatch(/Interno/)
    }
  })

  it("dice «Externo · nombre» cuando el taller externo informa su nombre", () => {
    expect(responsibleText({ external: true, detail: { responsible: "Taller de prueba" } })).toBe("Externo · Taller de prueba")
  })

  it("dice sólo «Externo» cuando el taller externo no informa nombre", () => {
    expect(responsibleText({ external: true, detail: { responsible: null } })).toBe("Externo")
  })
})

describe("showCutoverNotice: el aviso del corte del 01-12 (SIM-HIS-2)", () => {
  const base = { view: "historial" as const, from: "2026-01-01", period: "12m" as const, vehicleId: "" }

  it("no se dice en la vista por defecto (últimos 12 meses, sin equipo): ahí el aviso era ruido fijo", () => {
    expect(showCutoverNotice(base)).toBe(false)
  })

  it("se dice con un equipo filtrado o con un período elegido a mano, si el período empieza antes del corte", () => {
    expect(showCutoverNotice({ ...base, vehicleId: "veh-1" })).toBe(true)
    expect(showCutoverNotice({ ...base, period: "personalizado" })).toBe(true)
    expect(showCutoverNotice({ ...base, period: "todo" })).toBe(true)
  })

  it("no se dice si el período ya empieza en el corte o después, ni en la vista de formularios", () => {
    expect(showCutoverNotice({ ...base, from: "2026-12-01", vehicleId: "veh-1" })).toBe(false)
    expect(showCutoverNotice({ ...base, view: "formularios", vehicleId: "veh-1" })).toBe(false)
  })
})
