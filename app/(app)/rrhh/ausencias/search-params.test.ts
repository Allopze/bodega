import { describe, expect, it } from "vitest"
import { parseAbsenceParams } from "./search-params"

const parse = (raw: Record<string, string | string[]>, canSeeHealth = false) =>
  parseAbsenceParams(raw, { canSeeHealth, today: "2026-12-27" })

describe("parseAbsenceParams", () => {
  it("parte en «por resolver», en el mes de hoy y en la primera página", () => {
    expect(parse({})).toMatchObject({ view: "por-resolver", month: "2026-12", page: 1 })
    expect(parse({ vista: "otra", mes: "2027-13", page: "-2" })).toMatchObject({ view: "por-resolver", month: "2026-12", page: 1 })
  })

  it("quien no ve datos de salud no puede filtrar por licencia", () => {
    expect(parse({ tipo: "licencia_medica" }).type).toBeUndefined()
    expect(parse({ tipo: "licencia_medica" }, true).type).toBe("licencia_medica")
    expect(parse({ tipo: "vacaciones" }).type).toBe("vacaciones")
  })

  it("descarta fechas imposibles y un rango al revés", () => {
    expect(parse({ desde: "2027-02-30" }).from).toBeUndefined()
    expect(parse({ desde: "2027-02-10", hasta: "2027-02-01" })).toMatchObject({ from: "2027-02-10", to: undefined })
  })

  it("toma el primero de un parámetro repetido y ignora estados que no existen", () => {
    expect(parse({ estado: ["aprobada", "anulada"], q: "  Soto " })).toMatchObject({ status: "aprobada", q: "Soto" })
    expect(parse({ estado: "lista" }).status).toBeUndefined()
  })
})
