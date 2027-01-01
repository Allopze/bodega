import { describe, expect, it } from "vitest"
import type { EquipmentOpenOrder } from "@/lib/services/mantencion/equipment-open-orders"
import { createOrderLabel, marksOf, orderTiming, returnToWork, workingLegend } from "./overview-model"

const order = (over: Partial<EquipmentOpenOrder> = {}): EquipmentOpenOrder => ({
  id: "ot", folio: "OT-1", status: "asignada", repair: true, problem: "Falla", systems: ["frenos"], canKeepWorking: null,
  requestDate: "2026-12-11", inWorkshopSince: null, estimatedDelivery: null, mechanicName: null, ...over,
})

describe("qué se pinta sobre el camión", () => {
  it("rojo si la falla deja el equipo detenido, ámbar si no o si nadie lo respondió", () => {
    expect([...marksOf([order({ systems: ["motor"], canKeepWorking: false }), order({ systems: ["frenos"], canKeepWorking: true }), order({ systems: ["electrico"] })])])
      .toEqual([["motor", "stopped"], ["frenos", "working"], ["electrico", "working"]])
  })

  it("si dos órdenes tocan la misma parte manda la que lo detiene, en cualquier orden", () => {
    const stops = order({ canKeepWorking: false })
    const runs = order({ canKeepWorking: true })
    expect(marksOf([stops, runs]).get("frenos")).toBe("stopped")
    expect(marksOf([runs, stops]).get("frenos")).toBe("stopped")
  })

  it("una reparación terminada que espera recepción ya no falla", () => {
    for (const status of ["trabajo_terminado", "recepcionada"] as const) {
      expect(marksOf([order({ status, canKeepWorking: false })]).size).toBe(0)
      expect(workingLegend([order({ canKeepWorking: true }), order({ status })])).toBe("Puede seguir trabajando")
    }
  })

  it("una mantención pedida no es una falla", () => {
    expect(marksOf([order({ repair: false })]).size).toBe(0)
  })

  it("la leyenda sólo promete que puede seguir si todas esas órdenes lo dicen", () => {
    expect(workingLegend([order({ canKeepWorking: true }), order({ canKeepWorking: false })])).toBe("Puede seguir trabajando")
    expect(workingLegend([order({ canKeepWorking: true }), order()])).toBe("Con falla")
    // Una orden sin parte no se pinta: no decide la leyenda de lo pintado.
    expect(workingLegend([order({ canKeepWorking: true }), order({ systems: [] })])).toBe("Puede seguir trabajando")
  })
})

describe("cuándo vuelve a trabajar", () => {
  const inWorkshop = (date: string) => order({ inWorkshopSince: "2026-12-14", estimatedDelivery: date })
  it("la entrega más lejana de las órdenes que lo tienen en taller", () => {
    expect(returnToWork([inWorkshop("2027-01-05"), inWorkshop("2027-01-02"), order()], "2026-12-31")).toEqual({ date: "2027-01-05", overdue: false })
  })
  it("una fecha pasada se dice atrasada; el mismo día, no", () => {
    expect(returnToWork([inWorkshop("2026-12-30")], "2026-12-31")).toEqual({ date: "2026-12-30", overdue: true })
    expect(returnToWork([inWorkshop("2026-12-31")], "2026-12-31")?.overdue).toBe(false)
  })
  it("no se promete si otra falla que lo detiene todavía no entra a taller", () => {
    expect(returnToWork([inWorkshop("2027-01-02"), order({ canKeepWorking: false })], "2026-12-31")).toBeNull()
    expect(returnToWork([inWorkshop("2027-01-02"), order({ canKeepWorking: true })], "2026-12-31")).not.toBeNull()
  })
  it("fuera de taller no se promete nada", () => {
    expect(returnToWork([order()], "2026-12-31")).toBeNull()
  })
})

it("los textos de una orden y de su botón", () => {
  expect(orderTiming(order({ inWorkshopSince: "2026-12-14" }))).toBe("en taller desde el 14-12-2026")
  expect(orderTiming(order())).toBe("pedida el 11-12-2026")
  expect(createOrderLabel("electrico", false)).toBe("Crear orden de electricidad")
  expect(createOrderLabel("neumaticos", true)).toBe("Crear orden de orugas")
})
