import { describe, expect, it } from "vitest"
import { FLEET_STOPPED_FILTER, FLEET_STOPPED_STATUSES, filterFleetOverviewRows } from "@/lib/fleet-overview-filters"
import { FUEL_VEHICLE_STATUSES } from "@/lib/combustibles/validation"

const dates = { today: "2026-08-22", warningWindowEnd: "2026-09-21" }
const rows = [
  { plate: "AA-BB-11", brand: "Volvo", model: "FH", type: "Camión", worksiteName: "Norte", operationalStatus: "operativo", responsibleName: "Ana", nextExpiryDate: "2026-08-20" },
  { plate: "CC-DD-22", brand: "Komatsu", model: "WA", type: "Cargador", worksiteName: "Centro", operationalStatus: "mantencion", responsibleName: "Bruno", nextExpiryDate: "2026-09-01" },
  { plate: "EE-FF-33", brand: null, model: null, type: "Camioneta", worksiteName: "Sur", operationalStatus: "operativo", responsibleName: null, nextExpiryDate: null },
]

describe("filterFleetOverviewRows", () => {
  it("combina búsqueda y filtros estructurados sin perder acentos ni mayúsculas", () => {
    expect(filterFleetOverviewRows(rows, { operationalStatus: "mantencion", q: "KOMATSU" }, dates))
      .toEqual([rows[1]])
    expect(filterFleetOverviewRows(rows, { responsibleName: "Ana" }, dates)).toEqual([rows[0]])
  })

  // El selector «Faena» de /flota filtra por la faena actual del equipo; la exportación usa el mismo predicado.
  it("filtra por faena actual, combinable con el estado", () => {
    const byWorksite = [
      { ...rows[0]!, worksiteId: "ws-a" },
      { ...rows[1]!, worksiteId: "ws-b" },
      { ...rows[2]!, worksiteId: "ws-a", operationalStatus: "mantencion" },
    ]
    expect(filterFleetOverviewRows(byWorksite, { worksiteId: "ws-a" }, dates)).toEqual([byWorksite[0], byWorksite[2]])
    expect(filterFleetOverviewRows(byWorksite, { worksiteId: "ws-a", operationalStatus: "mantencion" }, dates)).toEqual([byWorksite[2]])
    expect(filterFleetOverviewRows(byWorksite, { worksiteId: "ws-z" }, dates)).toEqual([])
    expect(filterFleetOverviewRows(byWorksite, { worksiteId: undefined }, dates)).toEqual(byWorksite)
  })

  // Quien conoce al equipo por su código interno (KA-63) lo busca así; los carros y bateas no tienen y se hallan por patente.
  it("la búsqueda también encuentra el código interno del equipo", () => {
    const withCode = [{ ...rows[0]!, code: "KA-63" }, { ...rows[1]!, code: null }, rows[2]!]

    expect(filterFleetOverviewRows(withCode, { q: "ka-63" }, dates)).toEqual([withCode[0]])
    expect(filterFleetOverviewRows(withCode, { q: "CC-DD-22" }, dates)).toEqual([withCode[1]])
  })

  it("separa vencidos, próximos y al día con límites inclusivos", () => {
    expect(filterFleetOverviewRows(rows, { expiry: "vencidos" }, dates)).toEqual([rows[0]])
    expect(filterFleetOverviewRows(rows, { expiry: "proximos" }, dates)).toEqual([rows[1]])
    // Un equipo sin fecha no está «al día»: está sin documentar. La tabla lo
    // rotula así, y el deep link del panel lo contaba como vigente.
    expect(filterFleetOverviewRows(rows, { expiry: "al-dia" }, dates)).toEqual([])
    const upToDate = { ...rows[2]!, plate: "ZZ-99", nextExpiryDate: "2027-01-01" }
    expect(filterFleetOverviewRows([...rows, upToDate], { expiry: "al-dia" }, dates)).toEqual([upToDate])
  })

  it("un equipo dado de baja no entra en los filtros de vencimiento", () => {
    const inactive = { ...rows[0]!, plate: "BAJA-01", isActive: false }
    expect(filterFleetOverviewRows([inactive], { expiry: "vencidos" }, dates)).toEqual([])
    expect(filterFleetOverviewRows([inactive], { operationalStatus: "operativo" }, dates)).toEqual([inactive])
  })

  it("filtra los equipos con discrepancia entre ficha e intervalo operacional", () => {
    const mismatch = { ...rows[0]!, plate: "MIS-01", stateMismatch: true }
    const matching = { ...rows[1]!, plate: "OK-02", stateMismatch: false }
    expect(filterFleetOverviewRows([mismatch, matching], { revision: "estado" }, dates)).toEqual([mismatch])
  })

  // `/flota?estado=detenidos`: el Panel operacional enlaza aquí con su cifra de
  // equipos detenidos, así que lista y cifra tienen que coincidir.
  describe("alias estado=detenidos", () => {
    const stopped = { ...rows[0]!, plate: "GG-HH-44", operationalStatus: "reparacion" }
    const all = [...rows, stopped]

    it("agrupa los vehículos en mantención o en reparación y deja fuera a los operativos y a los dados de baja", () => {
      expect(filterFleetOverviewRows(all, { operationalStatus: FLEET_STOPPED_FILTER }, dates))
        .toEqual([rows[1], stopped])
      expect(FLEET_STOPPED_FILTER).toBe("detenidos")
    })

    it("cubre los estados que no producen por una OT (mantención y reparación), no las bajas (2026-12-02)", () => {
      expect([...FLEET_STOPPED_STATUSES].sort()).toEqual(["mantencion", "reparacion"])
      expect(FUEL_VEHICLE_STATUSES.filter((status) => status !== "operativo" && status !== "baja").sort())
        .toEqual([...FLEET_STOPPED_STATUSES].sort())
    })

    it("se combina con los demás filtros", () => {
      expect(filterFleetOverviewRows(all, { operationalStatus: FLEET_STOPPED_FILTER, q: "komatsu" }, dates))
        .toEqual([rows[1]])
      expect(filterFleetOverviewRows(all, { operationalStatus: FLEET_STOPPED_FILTER, expiry: "vencidos" }, dates))
        .toEqual([stopped])
    })

    it("un estado concreto sigue filtrando por igualdad y un valor desconocido no coincide con nada", () => {
      expect(filterFleetOverviewRows(all, { operationalStatus: "reparacion" }, dates)).toEqual([stopped])
      expect(filterFleetOverviewRows(all, { operationalStatus: "operativo" }, dates)).toEqual([rows[0], rows[2]])
      expect(filterFleetOverviewRows(all, { operationalStatus: "inexistente" }, dates)).toEqual([])
      expect(filterFleetOverviewRows(all, { operationalStatus: "" }, dates)).toEqual(all)
    })
  })
  describe("ubicación por confirmar y propietario", () => {
    const pending = { ...rows[0]!, plate: "PP-QQ-55", locationPendingConfirmation: true, ownerName: "Servimar" }
    const all = [...rows, pending]

    it("ubicacion=confirmar deja sólo los equipos marcados y se combina con los demás filtros", () => {
      expect(filterFleetOverviewRows(all, { ubicacion: "confirmar" }, dates)).toEqual([pending])
      expect(filterFleetOverviewRows(all, { ubicacion: "confirmar", q: "no-existe" }, dates)).toEqual([])
      expect(filterFleetOverviewRows(all, {}, dates)).toEqual(all)
    })

    it("la búsqueda de texto también encuentra por empresa propietaria", () => {
      expect(filterFleetOverviewRows(all, { q: "servimar" }, dates)).toEqual([pending])
    })
  })
})
