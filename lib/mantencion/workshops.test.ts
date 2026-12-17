import { describe, expect, it } from "vitest"
import {
  defaultOwnWorkshopId, ownWorkshopNotice, UNASSIGNED_OWN_WORKSHOP_NAME, WORKSHOP_KIND_LABELS, workshopDisplayName, workshopSummary,
  type OwnWorkshopOption,
} from "./workshops"

const CHOLGUAN: OwnWorkshopOption = { id: "w-cho", name: "Taller Cholguán", worksiteId: "ws-cho", worksiteName: "Cholguán" }
const BIODIVERSA: OwnWorkshopOption = { id: "w-bio", name: "Taller Biodiversa", worksiteId: "ws-bio", worksiteName: "Biodiversa" }
const SUELTO: OwnWorkshopOption = { id: "w-sue", name: "Taller Central", worksiteId: null }

describe("rótulos", () => {
  it("el tipo interno se dice «Propio»", () => {
    expect(WORKSHOP_KIND_LABELS).toEqual({ interno: "Propio", externo: "Externo" })
  })
})

describe("workshopDisplayName", () => {
  it("nombra el taller propio del catálogo", () => {
    expect(workshopDisplayName({ workshopKind: "interno", workshopId: "w-cho", workshopName: "Taller Cholguán" })).toBe("Taller Cholguán")
  })

  it("un propio sin taller no se nombra, aunque guarde el texto de relleno", () => {
    expect(workshopDisplayName({ workshopKind: "interno", workshopId: null, workshopName: UNASSIGNED_OWN_WORKSHOP_NAME })).toBeNull()
  })

  it("sin el id (la app), el texto de relleno tampoco se nombra, pero un nombre real sí", () => {
    expect(workshopDisplayName({ workshopKind: "interno", workshopName: UNASSIGNED_OWN_WORKSHOP_NAME })).toBeNull()
    expect(workshopDisplayName({ workshopKind: "interno", workshopName: "Taller Cholguán" })).toBe("Taller Cholguán")
    expect(workshopDisplayName({ workshopKind: "interno", workshopName: null })).toBeNull()
  })

  it("nombra el externo, y un externo sin nombre queda en null", () => {
    expect(workshopDisplayName({ workshopKind: "externo", workshopId: "w-ext", workshopName: "Salfa" })).toBe("Salfa")
    expect(workshopDisplayName({ workshopKind: "externo", workshopId: "w-ext", workshopName: "  " })).toBeNull()
  })
})

describe("workshopSummary", () => {
  it("arma el texto de cada caso", () => {
    expect(workshopSummary({ workshopKind: "interno", workshopId: "w-cho", workshopName: "Taller Cholguán" })).toBe("Propio · Taller Cholguán")
    expect(workshopSummary({ workshopKind: "interno", workshopId: null, workshopName: UNASSIGNED_OWN_WORKSHOP_NAME })).toBe("Propio · sin taller asignado")
    expect(workshopSummary({ workshopKind: "externo", workshopId: "w-ext", workshopName: "Salfa" })).toBe("Externo · Salfa")
    expect(workshopSummary({ workshopKind: "externo", workshopName: null })).toBe("Externo")
  })
})

describe("defaultOwnWorkshopId", () => {
  it("elige el único taller de la faena", () => {
    expect(defaultOwnWorkshopId([CHOLGUAN, BIODIVERSA, SUELTO], "ws-cho")).toBe("w-cho")
  })

  it("no elige nada si la faena no tiene taller, tiene varios o no se sabe cuál es", () => {
    expect(defaultOwnWorkshopId([CHOLGUAN, BIODIVERSA, SUELTO], "ws-teno")).toBeNull()
    expect(defaultOwnWorkshopId([CHOLGUAN, { ...CHOLGUAN, id: "w-cho-2", name: "Taller Cholguán 2" }], "ws-cho")).toBeNull()
    expect(defaultOwnWorkshopId([CHOLGUAN], null)).toBeNull()
    expect(defaultOwnWorkshopId([SUELTO], undefined)).toBeNull()
  })
})

describe("ownWorkshopNotice", () => {
  const biodiversa = { id: "ws-bio", name: "Biodiversa" }

  it("avisa cuando el taller es de otra faena", () => {
    expect(ownWorkshopNotice(CHOLGUAN, biodiversa)).toBe(
      "Taller Cholguán es de Cholguán y esta orden se ejecuta en Biodiversa. Los repuestos se siguen recibiendo en Biodiversa; si la faena de ejecución cambia, la corrige la jefatura en la orden.",
    )
  })

  it("no avisa con un taller de la misma faena, un taller suelto o sin taller", () => {
    expect(ownWorkshopNotice(BIODIVERSA, biodiversa)).toBeNull()
    expect(ownWorkshopNotice(SUELTO, biodiversa)).toBeNull()
    expect(ownWorkshopNotice(null, biodiversa)).toBeNull()
    expect(ownWorkshopNotice(CHOLGUAN, null)).toBeNull()
  })

  it("sin el nombre de la faena del taller, dice «otra faena»", () => {
    expect(ownWorkshopNotice({ ...CHOLGUAN, worksiteName: null }, biodiversa)).toMatch(/^Taller Cholguán es de otra faena y esta orden/)
  })
})
