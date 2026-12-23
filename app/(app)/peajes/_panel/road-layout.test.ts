import { describe, expect, it } from "vitest"
import { buildCosts, type CostInput } from "@/lib/fleet/tolls/cost-view"
import { layoutRoads, pointOn } from "./road-layout"

const row = (site: string | null, operator: string, amount: number): CostInput => ({
  site: site ? { id: site, name: site } : null,
  vehicleId: "v1",
  plate: "PFVP-52",
  code: "KCH-131",
  detail: "",
  operator,
  point: operator + " TRONCAL",
  day: "2026-11-02",
  amount,
})
const data = buildCosts("2026-11", 30, [
  row("Biodiversa", "Ruta Sur", 6000),
  row("Biodiversa", "Costa Arauco", 2000),
  row("Santa Fe", "Ruta Sur", 1900),
  row(null, "Ruta Sur", 100),
  row("Santa Fe", "Ruta del Maipo", 0),
])

describe("mapa de caminos", () => {
  for (const width of [340, 800, 1500])
    it(`a ${width} px reparte todo el gasto sin encimar rótulos ni salirse`, () => {
      const layout = layoutRoads(data, width)
      // Un camino por par con gasto; el cobro en cero no dibuja nada.
      expect(layout.roads).toHaveLength(4)
      expect(layout.roads.reduce((sum, road) => sum + road.amount, 0)).toBe(10000)
      expect(layout.x0).toBeLessThan(layout.x1)
      for (const stops of [layout.operators, layout.sites]) {
        stops.slice(1).forEach((stop, i) => expect(stop.top).toBeGreaterThanOrEqual(stops[i]!.top + stops[i]!.slot))
        const last = stops.at(-1)!
        expect(last.top + last.slot).toBeLessThanOrEqual(layout.height + 0.01)
      }
      // Los caminos de una faena ocupan juntos el tramo de su dinero.
      for (const stop of layout.sites) {
        const own = layout.roads.filter((road) => road.to === stop.key)
        expect(own.reduce((sum, road) => sum + road.width, 0)).toBeCloseTo(stop.size)
      }
      const [road] = layout.roads
      expect(pointOn(layout, road!, 0)).toMatchObject({ x: layout.x0, y: road!.startY })
      expect(pointOn(layout, road!, 1)).toMatchObject({ x: layout.x1, y: road!.endY })
    })

  it("un mes sin cobros no dibuja caminos", () => {
    const empty = layoutRoads(buildCosts("2026-11", 30, []), 1100)
    expect([empty.roads, empty.sites, empty.operators]).toEqual([[], [], []])
    expect(Number.isFinite(empty.height)).toBe(true)
  })
})
