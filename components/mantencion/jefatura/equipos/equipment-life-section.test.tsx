// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { LifeWorkOrders } from "@/lib/services/mantencion/equipment-life"
import type { EquipmentTimeline, MaintenanceHistoryRow } from "@/lib/services/mantencion/maintenance-work"
import { EquipmentLifeSection, timelineWithoutListedOrders, type EquipmentLifeData } from "./equipment-life-section"

afterEach(cleanup)

function row(id: string, source: MaintenanceHistoryRow["source"], date: string, description: string): MaintenanceHistoryRow {
  return {
    id, source, reference: id, date, vehicleId: "veh-1", equipmentLabel: "AB-12", worksiteId: null, worksiteName: null, actionType: "preventiva",
    laborHours: null, workshopDays: null, inWorkshop: false, external: null,
    detail: { description, href: `/mantencion/x/${id}`, reading: null },
  } as unknown as MaintenanceHistoryRow
}

function orders(ids: string[]): LifeWorkOrders {
  return {
    total: ids.length, openTotal: 0, closedTotal: ids.length,
    rows: ids.map((id) => ({
      id, folio: `OT-${id}`, status: "cerrada", repair: true, maintenance: false, requestDate: "2026-10-01", workshopEntryAt: null, workshopExitAt: null,
      daysInWorkshop: null, entryOdometer: null, entryHourmeter: null,
    })),
  } as unknown as LifeWorkOrders
}

const TIMELINE: EquipmentTimeline = {
  rows: [
    row("ot:o1", "ot", "2026-11-10", "Cambio de bomba"),
    row("r:r1", "registro", "2026-11-05", "Preventiva firmada"),
    row("ot:o-viejo", "ot", "2025-01-10", "Reparación antigua"),
    row("h:f1", "historial", "2024-06-01", "Formulario de 2024"),
  ],
  total: 4,
  includesOrders: true,
}

describe("SIM-FIC-1 · la misma OT no aparece dos veces en la ficha", () => {
  it("saca de la línea de tiempo las OT que la tarjeta «Órdenes de trabajo» ya lista y ajusta el total", () => {
    const result = timelineWithoutListedOrders(TIMELINE, orders(["o1"]), 10)
    expect(result.hiddenOrders).toBe(1)
    expect(result.timeline.rows.map((item) => item.id)).toEqual(["r:r1", "ot:o-viejo", "h:f1"])
    expect(result.timeline.total).toBe(3)
  })

  it("una OT que la tarjeta no lista (más antigua que su tope) se queda en la línea de tiempo: no se pierde ninguna", () => {
    const result = timelineWithoutListedOrders(TIMELINE, orders(["o1"]), 10)
    expect(result.timeline.rows.some((item) => item.id === "ot:o-viejo")).toBe(true)
  })

  it("sin tarjeta de OT (sin permiso) la línea de tiempo queda como está", () => {
    const result = timelineWithoutListedOrders(TIMELINE, null, 10)
    expect(result.hiddenOrders).toBe(0)
    expect(result.timeline.rows).toHaveLength(4)
    expect(result.timeline.total).toBe(4)
  })

  it("el tope de la tarjeta se aplica después de sacar las OT", () => {
    const result = timelineWithoutListedOrders(TIMELINE, orders(["o1"]), 2)
    expect(result.timeline.rows.map((item) => item.id)).toEqual(["r:r1", "ot:o-viejo"])
    expect(result.timeline.total).toBe(3)
  })

  const life = (hidden: number): EquipmentLifeData => {
    const { timeline } = timelineWithoutListedOrders(TIMELINE, orders(["o1"]), 10)
    return {
      rows: [], totals: { active: 0, activeCorrective: 0, activePreventive: 0, activeHours: 0, voided: 0 }, hasMore: false, limit: 20,
      workOrders: orders(["o1"]), timeline: { ...timeline, vehicleId: "veh-1" }, timelineOrdersHidden: hidden,
    }
  }

  it("la leyenda dice dónde están las OT cuando se sacaron algunas", () => {
    render(<EquipmentLifeSection life={life(1)} code="AB-12" vehicleId="veh-1" />)
    expect(screen.getByText("Formularios y registros firmados; las órdenes de trabajo están debajo.")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Órdenes de trabajo" })).toBeTruthy()
    // La OT se ve una vez: en su tarjeta, no en la línea de tiempo.
    expect(screen.getAllByRole("link", { name: "OT-o1" }).length).toBeGreaterThan(0)
    expect(screen.queryByText("Cambio de bomba")).toBeNull()
  })

  it("si todo su historial son OT ya listadas, no dice que el equipo no tiene trabajos y deja el enlace al historial", () => {
    const onlyOrders: EquipmentTimeline = { rows: [row("ot:o1", "ot", "2026-11-10", "Cambio de bomba")], total: 1, includesOrders: true }
    const { timeline, hiddenOrders } = timelineWithoutListedOrders(onlyOrders, orders(["o1"]), 10)
    render(<EquipmentLifeSection life={{ ...life(hiddenOrders), timeline: { ...timeline, vehicleId: "veh-1" } }} code="AB-12" vehicleId="veh-1" />)
    expect(screen.queryByText("Este equipo aún no tiene trabajos en el historial")).toBeNull()
    expect(screen.getByText("Sin formularios ni registros firmados aparte de sus órdenes de trabajo, que están debajo.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver todo el historial de este equipo" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Mes pasado" })).toBeTruthy()
    // Una sola explicación: la leyenda de abajo no se repite.
    expect(screen.queryByText("Formularios y registros firmados; las órdenes de trabajo están debajo.")).toBeNull()
  })

  it("la tarjeta de OT dice qué se hizo y las horas hombre, lo que antes traía la línea de tiempo", () => {
    const withWork = orders(["o1"])
    withWork.rows[0] = { ...withWork.rows[0]!, description: "Cambio de bomba hidráulica", laborHours: 6 }
    render(<EquipmentLifeSection life={{ ...life(1), workOrders: withWork }} code="AB-12" vehicleId="veh-1" />)
    expect(screen.getAllByText("Cambio de bomba hidráulica").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/^6 h hombre$/).length).toBeGreaterThan(0)
  })

  it("sin OT sacadas no hay leyenda", () => {
    render(<EquipmentLifeSection life={life(0)} code="AB-12" vehicleId="veh-1" />)
    expect(screen.queryByText(/las órdenes de trabajo están debajo/)).toBeNull()
  })
})
