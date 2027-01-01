import { describe, expect, it } from "vitest"
import { looksLikeVehicleCode, searchVehicles, VEHICLE_SEARCH_LIMIT, type VehicleSearchEntry } from "./vehicle-search"

function vehicle(id: string, code: string | null, plate: string | null, retired = false): VehicleSearchEntry {
  return {
    id,
    label: code ?? plate ?? id,
    code,
    plate,
    description: "Camión · Scania P 410 B",
    worksiteName: "Biodiversa",
    retired,
  }
}

const ids = (entries: readonly VehicleSearchEntry[], raw: string) => searchVehicles(entries, raw).map((entry) => entry.id)

describe("looksLikeVehicleCode", () => {
  it("un código o una patente sí; una palabra de menos de 4 letras o algo vacío no", () => {
    for (const texto of ["KA-140", "ka 140", "ka140", "140", "CA-", "RBYD", "RZDR-45", "cargas"]) {
      expect(looksLikeVehicleCode(texto), texto).toBe(true)
    }
    for (const texto of ["ca", "k", "", "  ", "á"]) {
      expect(looksLikeVehicleCode(texto), texto).toBe(false)
    }
  })
})

describe("searchVehicles", () => {
  it("«KA-140», «ka 140» y «ka140» encuentran lo mismo", () => {
    const entries = [vehicle("v1", "KA-140", "RZDR-45"), vehicle("v2", "KA-141", "RZDR-46")]
    expect(ids(entries, "KA-140")).toEqual(["v1"])
    expect(ids(entries, "ka 140")).toEqual(["v1"])
    expect(ids(entries, "ka140")).toEqual(["v1"])
  })

  it("«140» trae KA-140 antes que un equipo cuya patente contiene 140", () => {
    const entries = [vehicle("por-patente", "KA-200", "AB140-CD"), vehicle("por-codigo", "KA-140", "RZDR-45")]
    expect(ids(entries, "140")).toEqual(["por-codigo", "por-patente"])
  })

  it("«KA-1» ordena KA-1, KA-12, KA-100 con orden natural", () => {
    const entries = [vehicle("c", "KA-100", null), vehicle("a", "KA-1", null), vehicle("b", "KA-12", null)]
    expect(ids(entries, "KA-1")).toEqual(["a", "b", "c"])
  })

  it("«ca» y «cargas» no traen equipos CA-…; «CA-» sí", () => {
    const entries = [vehicle("ca", "CA-100", "ABCD-12")]
    expect(searchVehicles(entries, "ca")).toEqual([])
    expect(searchVehicles(entries, "cargas")).toEqual([])
    expect(ids(entries, "CA-")).toEqual(["ca"])
  })

  it("la patente completa y su comienzo encuentran el equipo", () => {
    const entries = [vehicle("v", "KA-140", "RZDR-45")]
    expect(ids(entries, "RZDR-45")).toEqual(["v"])
    expect(ids(entries, "RZDR")).toEqual(["v"])
    expect(ids(entries, "rzdr4")).toEqual(["v"])
  })

  it("un equipo de baja con código exacto sale primero; a igual rango va después de los vigentes", () => {
    const exacto = [vehicle("vigente", "KA-1400", "AAAA-01"), vehicle("baja", "KA-140", "BBBB-02", true)]
    expect(ids(exacto, "KA-140")).toEqual(["baja", "vigente"])

    const mismoRango = [vehicle("baja", "KA-150", "CCCC-03", true), vehicle("vigente", "KA-151", "DDDD-04")]
    expect(ids(mismoRango, "KA-15")).toEqual(["vigente", "baja"])
  })

  it("devuelve a lo más el tope de equipos", () => {
    const entries = Array.from({ length: VEHICLE_SEARCH_LIMIT + 3 }, (_, index) =>
      vehicle(`v${index}`, `KA-${100 + index}`, null))
    expect(searchVehicles(entries, "KA-")).toHaveLength(VEHICLE_SEARCH_LIMIT)
  })
})
