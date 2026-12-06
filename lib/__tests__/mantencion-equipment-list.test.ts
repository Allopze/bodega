import { describe, expect, it } from "vitest"
import {
  NO_SCHEDULE, dueWithinLabel, filterFleet, hasEquipmentListFilters, matchesEquipmentSearch, offersWorkOrderAction, parseEquipmentListFilters,
  sortFleetByState, toEquipmentListRow,
} from "@/lib/services/mantencion/equipment-list"
import type { FleetRow } from "@/lib/services/mantencion/fleet"
import type { MantEquipmentState } from "@/lib/mantencion/types"

/**
 * La lista de equipos (§10) es una función pura de la flota: filtros de la URL,
 * orden por estado y la búsqueda de la barra superior. Se prueba sin base de datos.
 */

function row(code: string, state: MantEquipmentState, overrides: Partial<FleetRow> & { remaining?: number | null } = {}): FleetRow {
  const { remaining = null, ...rest } = overrides
  return {
    vehicleId: `v-${code}`, code, plate: `PL-${code}`, noPlate: false, typeId: "t-camion", typeName: "Camión", unit: "km",
    brandId: "b-scania", brandName: "Scania", model: "R450", year: 2021, worksiteId: "ws-1", worksiteName: "Cholguán",
    scheduleId: "s-1", scheduleName: "Camiones y tractos", features: [], intervals: [10000, 20000], cyclic: false, retired: state === "baja", retiredReason: null,
    initialReading: null, readings: [], recentPreventives: [],
    milestone: { covered: null, unresolved: false, toConfirm: 0, declaredToConfirm: false },
    status: { state, currentReading: null, nextReading: null, remaining, nextIntervalValue: null, lastPreventive: null },
    gpsStatus: null,
    gpsReading: null,
    gpsReadingAt: null,
    gpsReadingSource: null,
    workshop: null,
    ...rest,
  }
}

describe("parseEquipmentListFilters", () => {
  it("lee la URL y descarta lo que no es de la lista", () => {
    expect(parseEquipmentListFilters({ estado: "vencida", faena: "ws-1", pauta: NO_SCHEDULE, bajas: "1" }))
      .toEqual({ state: "vencida", worksiteId: "ws-1", scheduleId: NO_SCHEDULE, typeId: undefined, includeRetired: true })
    expect(parseEquipmentListFilters({ estado: "inventado" }).state).toBeUndefined()
    expect(parseEquipmentListFilters({ faena: ["a", "b"] }).worksiteId).toBe("a")
  })

  it("pedir «Dado de baja» muestra las bajas aunque la casilla no esté marcada", () => {
    expect(parseEquipmentListFilters({ estado: "baja" }).includeRetired).toBe(true)
    expect(hasEquipmentListFilters(parseEquipmentListFilters({}))).toBe(false)
    expect(hasEquipmentListFilters(parseEquipmentListFilters({ bajas: "1" }))).toBe(true)
  })
})

describe("filterFleet y sortFleetByState", () => {
  const fleet = [
    row("A-1", "al_dia", { remaining: 8000 }),
    row("A-2", "vencida", { remaining: -300 }),
    row("A-3", "proxima", { remaining: 900 }),
    row("A-4", "proxima", { remaining: 100 }),
    row("A-5", "sin_pauta", { scheduleId: null, scheduleName: null, intervals: [] }),
    row("A-6", "baja", { worksiteId: "ws-2", worksiteName: "Teno" }),
    row("A-7", "sin_lecturas"),
  ]

  it("ordena vencida → próxima → al día → sin lecturas → sin pauta → baja, y dentro del estado el más urgente primero", () => {
    expect(sortFleetByState(fleet).map((item) => item.code)).toEqual(["A-2", "A-4", "A-3", "A-1", "A-7", "A-5", "A-6"])
  })

  it("las bajas no salen salvo que se pidan", () => {
    expect(filterFleet(fleet, { includeRetired: false }).map((item) => item.code)).not.toContain("A-6")
    expect(filterFleet(fleet, { includeRetired: true }).map((item) => item.code)).toContain("A-6")
  })

  it("filtra por estado, faena y pauta (incluida «sin pauta»)", () => {
    expect(filterFleet(fleet, { includeRetired: false, state: "proxima" }).map((item) => item.code)).toEqual(["A-3", "A-4"])
    expect(filterFleet(fleet, { includeRetired: true, worksiteId: "ws-2" }).map((item) => item.code)).toEqual(["A-6"])
    expect(filterFleet(fleet, { includeRetired: false, scheduleId: NO_SCHEDULE }).map((item) => item.code)).toEqual(["A-5"])
    expect(filterFleet(fleet, { includeRetired: false, scheduleId: "s-1" })).toHaveLength(5)
  })

  it("«taller=1» deja sólo los equipos detenidos en taller, sea cual sea el estado de su pauta", () => {
    const workshop = { inWorkshop: true, stale: false, lastActivityDate: "2026-11-01", exitDate: null, daysStopped: 3, recordId: "r-1", folio: null, entryDate: "2026-11-01", hours: 0 } as FleetRow["workshop"]
    const withShop = [row("T-1", "vencida", { workshop }), row("T-2", "al_dia", { workshop }), row("T-3", "al_dia")]
    expect(parseEquipmentListFilters({ taller: "1" }).inWorkshop).toBe(true)
    expect(parseEquipmentListFilters({ taller: "0" }).inWorkshop).toBeUndefined()
    expect(hasEquipmentListFilters(parseEquipmentListFilters({ taller: "1" }))).toBe(true)
    expect(filterFleet(withShop, { includeRetired: false, inWorkshop: true }).map((item) => item.code)).toEqual(["T-1", "T-2"])
    // Se combina con los demás filtros, que sólo achican.
    expect(filterFleet(withShop, { includeRetired: false, inWorkshop: true, state: "vencida" }).map((item) => item.code)).toEqual(["T-1"])
  })

  it("«atencion=1» deja sólo los vencidos y próximos (la misma condición de la OT de la fila) — UIUX-229", () => {
    expect(parseEquipmentListFilters({ atencion: "1" }).attention).toBe(true)
    expect(parseEquipmentListFilters({ atencion: "0" }).attention).toBeUndefined()
    expect(hasEquipmentListFilters(parseEquipmentListFilters({ atencion: "1" }))).toBe(true)
    const attention = filterFleet(fleet, { includeRetired: false, attention: true }).map((item) => item.code)
    expect(attention).toEqual(fleet.filter((item) => !item.retired && offersWorkOrderAction({ state: item.status.state })).map((item) => item.code))
    expect(attention).toEqual(["A-2", "A-3", "A-4"])
  })

  // P1 (crítica 2026-12-01): la cifra «Vencen en 7 días» del Panel enlaza aquí con `?vence=7`; la lista es su conjunto.
  it("«vence=7» deja sólo los equipos del conjunto calculado, en km y horas, y se combina con los demás filtros", () => {
    const fleet = [row("K-1", "vencida"), row("H-1", "al_dia", { unit: "h" }), row("K-2", "al_dia"), row("H-2", "proxima", { unit: "h", worksiteId: "ws-2" })]
    expect(parseEquipmentListFilters({ vence: "7" }).dueWithinDays).toBe(7)
    expect(parseEquipmentListFilters({ vence: "0" }).dueWithinDays).toBe(0)
    for (const bad of ["siete", "-1", "91", "7.5", ""]) expect(parseEquipmentListFilters({ vence: bad }).dueWithinDays).toBeUndefined()
    expect(hasEquipmentListFilters(parseEquipmentListFilters({ vence: "7" }))).toBe(true)
    const due = new Set(["v-K-1", "v-H-1", "v-H-2"])
    expect(filterFleet(fleet, { includeRetired: false, dueWithinDays: 7 }, { dueVehicleIds: due }).map((item) => item.code)).toEqual(["K-1", "H-1", "H-2"])
    expect(filterFleet(fleet, { includeRetired: false, dueWithinDays: 7, worksiteId: "ws-2" }, { dueVehicleIds: due }).map((item) => item.code)).toEqual(["H-2"])
    // Sin el conjunto no se muestra la flota entera bajo un chip que dice otra cosa.
    expect(filterFleet(fleet, { includeRetired: false, dueWithinDays: 7 })).toEqual([])
    expect(dueWithinLabel(7)).toBe("Vencidos o en 7 días")
    expect(dueWithinLabel(1)).toBe("Vencidos o en 1 día")
  })

  // Telemetría Cat: la celda «Equipos Cat» del Panel enlaza aquí con `?telemetria=alerta`; la lista es su conjunto.
  it("«telemetria=alerta» deja sólo los equipos del conjunto en alerta y se combina con los demás filtros", () => {
    const fleet = [row("K-1", "vencida"), row("K-2", "al_dia"), row("K-3", "proxima", { worksiteId: "ws-2" }), row("K-4", "al_dia", { worksiteId: "ws-2" })]
    expect(parseEquipmentListFilters({ telemetria: "alerta" }).telematicsAlert).toBe(true)
    for (const bad of ["1", "si", "Alerta", "", "true"]) expect(parseEquipmentListFilters({ telemetria: bad }).telematicsAlert).toBeUndefined()
    expect(parseEquipmentListFilters({}).telematicsAlert).toBeUndefined()
    expect(hasEquipmentListFilters(parseEquipmentListFilters({ telemetria: "alerta" }))).toBe(true)

    const alerting = new Set(["v-K-1", "v-K-3"])
    expect(filterFleet(fleet, { includeRetired: false, telematicsAlert: true }, { telematicsAlertVehicleIds: alerting }).map((item) => item.code)).toEqual(["K-1", "K-3"])
    expect(filterFleet(fleet, { includeRetired: false, telematicsAlert: true, worksiteId: "ws-2" }, { telematicsAlertVehicleIds: alerting }).map((item) => item.code)).toEqual(["K-3"])
    expect(filterFleet(fleet, { includeRetired: false, telematicsAlert: true, state: "vencida" }, { telematicsAlertVehicleIds: alerting }).map((item) => item.code)).toEqual(["K-1"])
    // Sin el filtro, el conjunto no recorta nada.
    expect(filterFleet(fleet, { includeRetired: false }, { telematicsAlertVehicleIds: alerting })).toHaveLength(4)
    // Sin el conjunto no se muestra la flota entera bajo un chip que dice otra cosa.
    expect(filterFleet(fleet, { includeRetired: false, telematicsAlert: true })).toEqual([])
    // Un conjunto vacío (nadie en alerta) deja la lista vacía, no la flota entera.
    expect(filterFleet(fleet, { includeRetired: false, telematicsAlert: true }, { telematicsAlertVehicleIds: new Set() })).toEqual([])
  })

  it("la fracción de urgencia usa el intervalo base para no mezclar kilómetros con horas", () => {
    const km = toEquipmentListRow(row("K", "proxima", { remaining: 1000, intervals: [10000] }))
    const hours = toEquipmentListRow(row("H", "proxima", { remaining: 30, unit: "h", intervals: [300] }))
    expect(km.urgency).toBeCloseTo(0.1)
    expect(hours.urgency).toBeCloseTo(0.1)
    expect(toEquipmentListRow(row("N", "sin_lecturas")).urgency).toBeNull()
  })
})

describe("toEquipmentListRow y matchesEquipmentSearch", () => {
  it("muestra la patente aparte sólo si es distinta del código", () => {
    expect(toEquipmentListRow(row("KA-1", "al_dia")).showPlate).toBe(true)
    expect(toEquipmentListRow(row("TO-37", "al_dia", { plate: "TO-37", noPlate: true })).showPlate).toBe(false)
    expect(toEquipmentListRow(row("TO-38", "al_dia", { plate: "TO-38" })).showPlate).toBe(false)
  })

  it("lleva los días en taller y si la correctiva está sin actualizar; sin taller, ni uno ni otro", () => {
    const state = (daysStopped: number | null, stale: boolean) => ({
      inWorkshop: true, stale, lastActivityDate: "2026-10-27", exitDate: null, daysStopped,
      recordId: "r1", folio: "MC-SAN-9103", entryDate: "2026-10-14", hours: 3.5,
    })
    expect(toEquipmentListRow(row("KA-110", "al_dia", { workshop: state(15, true) }))).toMatchObject({ inWorkshop: true, workshopDays: 15, workshopStale: true })
    expect(toEquipmentListRow(row("KA-107", "al_dia", { workshop: state(null, false) }))).toMatchObject({ inWorkshop: true, workshopDays: null, workshopStale: false })
    expect(toEquipmentListRow(row("KA-106", "al_dia"))).toMatchObject({ inWorkshop: false, workshopDays: null, workshopStale: false })
  })

  it("la búsqueda ignora tildes y mayúsculas y exige todas las palabras", () => {
    const item = toEquipmentListRow(row("KA-135", "al_dia", { plate: "RBYD-98", worksiteName: "Cholguán" }))
    expect(matchesEquipmentSearch(item, "cholguan")).toBe(true)
    expect(matchesEquipmentSearch(item, "ka-135 scania")).toBe(true)
    expect(matchesEquipmentSearch(item, "rbyd")).toBe(true)
    expect(matchesEquipmentSearch(item, "ka-135 volvo")).toBe(false)
    expect(matchesEquipmentSearch(item, "   ")).toBe(true)
  })
})

describe("offersWorkOrderAction", () => {
  it("sólo los equipos vencidos o próximos llevan «Crear OT» / «Ver OT» en la fila", () => {
    const offered = (["vencida", "proxima", "al_dia", "sin_preventiva", "sin_lecturas", "sin_pauta", "baja"] as const)
      .filter((state) => offersWorkOrderAction(toEquipmentListRow(row("KA-1", state))))
    expect(offered).toEqual(["vencida", "proxima"])
  })
})
