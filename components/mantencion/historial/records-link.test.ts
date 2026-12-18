import { describe, expect, it } from "vitest"
import { recordsHrefForEquipment } from "./records-link"

describe("recordsHrefForEquipment: Registros busca por texto, no por id de vehículo", () => {
  it("lleva el código del equipo, no su id", () => {
    const href = recordsHrefForEquipment({ code: "KA-124", plate: "ABCD12" })
    expect(href).toBe("/mantencion/registros?equipo=KA-124")
    expect(href).not.toContain("veh-")
  })

  it("sin código usa la patente", () => {
    expect(recordsHrefForEquipment({ code: null, plate: "ABCD12" })).toBe("/mantencion/registros?equipo=ABCD12")
    expect(recordsHrefForEquipment({ code: "  ", plate: "ABCD12" })).toBe("/mantencion/registros?equipo=ABCD12")
  })

  it("codifica los caracteres especiales", () => {
    expect(recordsHrefForEquipment({ code: "KA 124/B", plate: "X" })).toBe("/mantencion/registros?equipo=KA%20124%2FB")
  })

  it("sin equipo (o sin código ni patente) enlaza a la lista completa", () => {
    expect(recordsHrefForEquipment(null)).toBe("/mantencion/registros")
    expect(recordsHrefForEquipment({ code: null, plate: "" })).toBe("/mantencion/registros")
  })
})
