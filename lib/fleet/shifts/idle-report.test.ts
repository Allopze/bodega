import { describe, expect, it } from "vitest"
import type { VehicleTelemetry } from "./calc"
import { buildIdleReport } from "./idle-report"
import { hourKeyId } from "./hours"

const d1 = "2026-12-01"
const d2 = "2026-12-02"
const d3 = "2026-12-03"
const fetched = "2026-12-04T12:00:00.000Z"
const shift = (shiftDate: string, startHour = 6, endHour = 14) => ({
  vehicleId: "a", shiftDate, startHour, endHour, operatorWorkerId: "op", operatorName: "Alicia",
})

function example() {
  const tele: VehicleTelemetry = {
    linked: true, lastReportDay: d2, signalLost: false, hours: new Map(),
    segmentsFetchedAt: new Map([d1, d2, d3].map(day => [day, fetched])),
  }
  const record = (day: string, hour: number, idle: number, working: number, running = 0) =>
    tele.hours.set(hourKeyId({ day, hour }), { idle, working, running })
  const input: Parameters<typeof buildIdleReport>[0] = {
    day: d2, target: 0.25, vehicles: [{ id: "a", code: "A-1", plate: "AA" }],
    telemetry: new Map([["a", tele]]), shifts: [shift(d1), shift(d2)],
    siteNames: new Map([["s", "Sur"], ["n", "Norte"]]),
    daily: [
      { vehicleId: "a", day: d1, idleHours: 0.25, operatingHours: 1, litersIdle: 1 },
      { vehicleId: "a", day: d2, idleHours: 1, operatingHours: 2, litersIdle: 4 },
    ],
    siteOnDay: () => "n", personal: () => false, outOfService: () => false,
  }
  record(d1, 6, 900, 2700)
  record(d2, 6, 3600, 0)
  record(d2, 7, 0, 3600)
  return { input, record, tele }
}

describe("Ralentí del informe diario", () => {
  it("pondera por horas, respeta la meta configurada y suma excesos de cada turno", () => {
    const { input, record } = example()
    record(d2, 8, 0, 0, 1800)
    const site = buildIdleReport(input).sites[0]!
    expect(site.shiftTotal).toMatchObject({ engineHours: 2.5, offHours: 5.5, idlePct: 0.5, liters: 4 })
    expect(site.operatorTotal.idlePct).toBeCloseTo(1.25 / 3)
    expect(site.operatorTotal.excess).toBeCloseTo(4 * (1 - 0.25 / 0.75))
    expect(site.hourly[1]?.cumulative).toBeCloseTo(1.25 / 3)
    expect(site.usage[1]?.cumulative).toBeCloseTo(1.25 / 3)
    input.target = 0.5
    expect(buildIdleReport(input).sites[0]).toMatchObject({ inTarget: 1, shiftTotal: { excess: 0 } })
  })

  it("usa los dos días de una noche, sin adjudicar el combustible de horas sin turno", () => {
    const { input, record } = example()
    input.shifts = [shift(d1, 22, 6)]
    record(d1, 22, 900, 2700)
    record(d2, 1, 3600, 0)
    const site = buildIdleReport(input).sites[0]!
    expect(site.shifts).toHaveLength(0)
    expect(site.operators[0]).toMatchObject({ count: 1, engineHours: 2, offHours: 6, liters: 2.5, partial: false })
    expect(site.gaps).toEqual([{ code: "A-1", hours: 2, ranges: "06–08" }])
    expect(site.equipmentTotal.liters).toBe(5)
  })

  it("corta el mes por fecha de inicio y cubre la madrugada del primer día", () => {
    const { input, record } = example()
    input.day = d1
    input.shifts.unshift(shift("2026-11-30", 22, 6))
    record(d1, 3, 0, 3600)
    const site = buildIdleReport(input).sites[0]!
    expect(site.operators[0]?.count).toBe(1)
    expect(site.gaps).toEqual([])
    expect(site.equipmentTotal.engineHours).toBe(2)
    expect(site.usage).toHaveLength(1)
  })

  it("no interpreta una noche sin cierre como cero ni asigna un día personal", () => {
    const { input, record, tele } = example()
    input.shifts = [shift(d2, 22, 6)]
    record(d3, 2, 3600, 0)
    tele.segmentsFetchedAt.delete(d3)
    expect(buildIdleReport(input).sites[0]!.excluded[0]?.reason).toBe("Pendiente de datos")
    tele.segmentsFetchedAt.set(d3, fetched)
    const site = buildIdleReport(input).sites[0]!
    expect(site.shifts[0]).toMatchObject({ liters: null, excess: null, partial: true })
    expect(site.missingFuel).toEqual(["A-1 · 03-12-2026"])
    input.personal = (_, day) => day === d3
    expect(buildIdleReport(input).sites[0]!.operators).toEqual([])
  })

  it("separa estadías, ignora días personales y omite el aviso durante una reparación", () => {
    const { input } = example()
    input.shifts = []
    input.siteOnDay = (_, day) => day === d1 ? "n" : "s"
    input.outOfService = (_, day) => day === d2
    const sites = buildIdleReport(input).sites
    expect(sites).toHaveLength(2)
    expect(sites.find(s => s.name === "Sur")).toMatchObject({ gaps: [], equipment: [{ stopped: 1, engineHours: 2 }] })
    input.personal = (_, day) => day === d2
    const only = buildIdleReport(input).sites
    expect(only).toHaveLength(1)
    expect(only[0]).toMatchObject({ name: "Norte", dailyPct: null, equipmentTotal: { engineHours: 1 } })
  })

  it("distingue combustible faltante, cero medido y tiempo sin uso", () => {
    const { input, tele } = example()
    input.daily[1]!.litersIdle = null
    const site = buildIdleReport(input).sites[0]!
    expect(site.shiftTotal).toMatchObject({ liters: null, excess: null, partial: true })
    expect(site.operatorTotal).toMatchObject({ liters: 1, excess: 0, partial: true })
    input.daily[1]!.litersIdle = 0
    expect(buildIdleReport(input).sites[0]!.shiftTotal).toMatchObject({ liters: 0, excess: 0, partial: false })
    tele.hours.clear()
    input.daily = []
    const stopped = buildIdleReport(input).sites[0]!
    expect(stopped.hourly[1]).toMatchObject({ daily: null, cumulative: null, stopped: true })
    expect(stopped.usage[1]).toMatchObject({ daily: null, cumulative: null, stopped: false })
  })
})
