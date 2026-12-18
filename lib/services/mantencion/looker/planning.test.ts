import { describe, expect, it } from "vitest"
import type { FleetRow } from "../fleet"
import { buildPlanningData, countUndatedPlanning, matchesDateRange, otherUnitInState, planningStateOf, remainingTone, toPlanningRow } from "./planning"
import { dateShortcutHref } from "./filter-hrefs"
import { parseLookerFilters } from "./filters"
import { isOnTime, remainingText, timingDetail, timingText, timingTone } from "./planning-rules"
import type { PlanningRow } from "./types"

const period = { from: "2026-10-01", to: "2026-10-31" }
const TODAY = "2026-11-27"

function row(overrides: Partial<FleetRow> = {}): FleetRow {
  return {
    vehicleId: "v-1",
    code: "KA-143",
    plate: "SJFC-66",
    noPlate: false,
    typeId: "t-1",
    typeName: "Camión",
    unit: "km",
    brandId: "b-1",
    brandName: "Scania",
    model: "R450",
    year: 2021,
    worksiteId: "ws-1",
    worksiteName: "Teno",
    scheduleId: "s-1",
    scheduleName: "Camiones",
    features: [],
    intervals: [10_000, 40_000],
    cyclic: false,
    retired: false,
    retiredReason: null,
    initialReading: null,
    readings: [],
    recentPreventives: [{
      id: "p-1", folio: "P-0001", reading: 339_990, date: "2026-10-15", intervalValue: 40_000,
      suggestedIntervalValue: 40_000, manualScheduleReason: null,
      milestone: 340_000, dueMilestone: 340_000, milestoneBasis: "pendiente", milestoneReason: null,
    }],
    milestone: { covered: 340_000, unresolved: false, toConfirm: 0, declaredToConfirm: false },
    status: {
      state: "proxima",
      currentReading: { value: 345_000, date: "2026-11-01", source: "P-0002" },
      nextReading: 350_000,
      remaining: 5_000,
      nextIntervalValue: 10_000,
      lastPreventive: { reading: 339_990, date: "2026-10-15", intervalValue: 40_000, origin: "firmada", evidence: "P-0001" },
    },
    gpsStatus: null,
    gpsReading: null,
    gpsReadingAt: null,
    gpsReadingSource: null,
    workshop: null,
    ...overrides,
  }
}

describe("Planificación · A, B, delta y faltantes", () => {
  it("A es el punto programado, B la lectura real y el delta su resta", () => {
    const planned = toPlanningRow(row(), period)
    expect(planned.programmed).toBe(340_000)
    expect(planned.real).toBe(339_990)
    expect(planned.delta).toBe(10)
    expect(planned.next).toBe(350_000)
    expect(planned.remaining).toBe(5_000)
    expect(planned.frequency).toBe(40_000)
    expect(planned.outOfRange).toBe(false)
    expect(planned.manual).toBe(false)
  })

  it("marca el salto de jefatura con su motivo: tocaba el 340.000 y se hizo el 350.000", () => {
    const planned = toPlanningRow(row({
      recentPreventives: [{
        id: "p-1", folio: "P-0001", reading: 349_000, date: "2026-10-15", intervalValue: 10_000,
        suggestedIntervalValue: 40_000, manualScheduleReason: "El jefe adelantó el servicio",
        milestone: 350_000, dueMilestone: 340_000, milestoneBasis: "salto", milestoneReason: "El jefe adelantó el servicio",
      }],
      status: {
        state: "al_dia", currentReading: { value: 349_500, date: "2026-11-01", source: "P-0002" }, nextReading: 360_000, remaining: 10_500, nextIntervalValue: 10_000,
        lastPreventive: { reading: 349_000, date: "2026-10-15", intervalValue: 10_000, milestone: 350_000, origin: "firmada", evidence: "P-0001" },
      },
    }), period)
    expect(planned.manual).toBe(true)
    expect(planned.manualReason).toBe("El jefe adelantó el servicio")
    // Se mide contra lo que tocaba (decisión 1A), no contra el hito elegido.
    expect(planned.programmed).toBe(340_000)
    expect(planned.covered).toBe(350_000)
    expect(planned.delta).toBe(-9_000)
    expect(planned.milestoneBasis).toBe("salto")
  })

  it("una mantención atrasada más de medio intervalo sale TARDE (antes salía «antes» en verde): tocaba el 80.000, se hizo a los 101.000", () => {
    const planned = toPlanningRow(row({
      intervals: [40_000, 80_000, 120_000], cyclic: true,
      recentPreventives: [{
        id: "p-1", folio: "P-0001", reading: 101_000, date: "2026-10-15", intervalValue: 80_000, suggestedIntervalValue: 80_000, manualScheduleReason: null,
        milestone: 80_000, dueMilestone: 80_000, milestoneBasis: "pendiente", milestoneReason: null,
      }],
      status: {
        state: "al_dia", currentReading: { value: 102_000, date: "2026-11-01", source: "P-0002" }, nextReading: 120_000, remaining: 18_000, nextIntervalValue: 120_000,
        lastPreventive: { reading: 101_000, date: "2026-10-15", intervalValue: 80_000, milestone: 80_000, origin: "firmada", evidence: "P-0001" },
      },
    }), period)
    expect(planned).toMatchObject({ programmed: 80_000, real: 101_000, delta: -21_000, next: 120_000, base: 40_000 })
    expect(timingText(planned, "km")).toBe("21.000 km tarde")
    expect(timingTone(planned)).toBe("danger")
  })

  it("con el hito por confirmar no hay «Tocaba a los» ni diferencia: ningún número calculado con la regla vieja", () => {
    const planned = toPlanningRow(row({
      recentPreventives: [{
        id: "p-1", folio: "P-0001", reading: 339_990, date: "2026-10-15", intervalValue: 40_000, suggestedIntervalValue: 40_000, manualScheduleReason: null,
        milestone: null, dueMilestone: 340_000, milestoneBasis: "por_confirmar", milestoneReason: null,
      }],
      status: {
        state: "proxima", currentReading: { value: 345_000, date: "2026-11-01", source: "P-0002" }, nextReading: 350_000, remaining: 5_000, nextIntervalValue: 10_000,
        lastPreventive: { reading: 339_990, date: "2026-10-15", intervalValue: 40_000, milestone: null, origin: "firmada", evidence: "P-0001" }, milestoneUnresolved: true,
      },
    }), period)
    expect(planned).toMatchObject({ programmed: null, delta: null, covered: null, milestoneToConfirm: true, milestoneBasis: "por_confirmar", real: 339_990 })
    // El estado y la próxima siguen (con la regla vieja marcada): el equipo no desaparece de la lista.
    expect(planned).toMatchObject({ next: 350_000, remaining: 5_000, state: "proxima" })
  })

  it("la declarada se mide contra su propio hito; sin hito queda por confirmar", () => {
    const status = (milestone: number | null) => ({
      state: "al_dia" as const, currentReading: { value: 1_000, date: "2026-11-01", source: "x" }, nextReading: 1_200, remaining: 200, nextIntervalValue: 300,
      lastPreventive: { reading: 910, date: "2026-09-01", intervalValue: 300, milestone, origin: "declarada" as const, evidence: "Factura 123" },
    })
    const withMilestone = toPlanningRow(row({ recentPreventives: [], status: status(900) }), period)
    expect(withMilestone).toMatchObject({ programmed: 900, covered: 900, delta: -10, milestoneToConfirm: false, declared: true, milestoneBasis: null })
    const without = toPlanningRow(row({ recentPreventives: [], status: status(null) }), period)
    expect(without).toMatchObject({ programmed: null, delta: null, milestoneToConfirm: true })
  })

  it("rotula la preventiva declarada y su respaldo", () => {
    const planned = toPlanningRow(row({
      status: {
        state: "al_dia",
        currentReading: { value: 100, date: "2026-11-01", source: "x" },
        nextReading: 1_000,
        remaining: 900,
        nextIntervalValue: 100,
        lastPreventive: { reading: 900, date: "2026-09-01", intervalValue: 100, origin: "declarada", evidence: "Factura 123" },
      },
    }), period)
    expect(planned.declared).toBe(true)
    expect(planned.evidence).toBe("Factura 123")
    expect(planned.outOfRange).toBe(true)
  })

  it("sin pauta ni lectura no inventa ceros", () => {
    const planned = toPlanningRow(row({
      intervals: [],
      status: { state: "sin_pauta", currentReading: null, nextReading: null, remaining: null, nextIntervalValue: null, lastPreventive: null },
      recentPreventives: [],
    }), period)
    expect(planned.programmed).toBeNull()
    expect(planned.delta).toBeNull()
    expect(planned.remaining).toBeNull()
    expect(planned.frequency).toBeNull()
  })

  it("semáforo de faltantes", () => {
    expect(remainingTone({ remaining: null, base: 10_000 })).toBe("muted")
    expect(remainingTone({ remaining: 0, base: 10_000 })).toBe("danger")
    expect(remainingTone({ remaining: 1_000, base: 10_000 })).toBe("warn")
    expect(remainingTone({ remaining: 5_000, base: 10_000 })).toBe("ok")
  })

  it("calcula el uso diario y la fecha estimada desde las lecturas de la flota", () => {
    const planned = toPlanningRow(row({
      readings: [
        { value: 345_000, date: "2026-11-27", source: "P-2" },
        { value: 342_600, date: "2026-11-17", source: "P-1" },
      ],
      status: {
        state: "proxima",
        currentReading: { value: 345_000, date: "2026-11-27", source: "P-2" },
        nextReading: 347_400,
        remaining: 2_400,
        nextIntervalValue: 10_000,
        lastPreventive: { reading: 339_990, date: "2026-10-15", intervalValue: 40_000, origin: "firmada", evidence: "P-0001" },
      },
    }), period, TODAY)
    expect(planned.dailyUsage).toBe(240)
    expect(planned.estimatedDate).toBe("2026-12-07")
    expect(planned.estimateNote).toBeNull()
    // La estimación no toca el estado.
    expect(planned.state).toBe("proxima")
  })

  it("sin lecturas recientes deja la razón en `estimateNote`", () => {
    const planned = toPlanningRow(row(), period, TODAY)
    expect(planned.estimatedDate).toBeNull()
    expect(planned.dailyUsage).toBeNull()
    expect(planned.estimateNote).toMatch(/Sin lecturas suficientes/)
  })
})

describe("Planificación · ¿se hizo a tiempo?", () => {
  it("dice cuánto tarde o antes, y «A tiempo» dentro del 1 % del intervalo", () => {
    expect(timingText({ delta: -14_394, base: 40_000 }, "km")).toBe("14.394 km tarde")
    expect(timingText({ delta: 360, base: 10_000 }, "km")).toBe("360 km antes")
    expect(timingText({ delta: -12.5, base: 250 }, "h")).toBe("12,5 h tarde")
    expect(timingText({ delta: 0, base: 40_000 }, "km")).toBe("A tiempo")
    expect(timingText({ delta: null, base: 40_000 }, "km")).toBe("Sin dato")
  })

  it("el 1 % exacto es a tiempo; un poco más ya es tarde o antes", () => {
    expect(isOnTime({ delta: -400, base: 40_000 })).toBe(true)
    expect(isOnTime({ delta: 400, base: 40_000 })).toBe(true)
    expect(timingText({ delta: -400, base: 40_000 }, "km")).toBe("A tiempo")
    expect(timingText({ delta: -401, base: 40_000 }, "km")).toBe("401 km tarde")
    expect(timingText({ delta: 401, base: 40_000 }, "km")).toBe("401 km antes")
    // Sin intervalo base no hay margen: sólo el cero exacto.
    expect(isOnTime({ delta: 1, base: null })).toBe(false)
    expect(isOnTime({ delta: 0, base: null })).toBe(true)
  })

  it("tono: a tiempo y antes en verde, poco tarde ámbar, muy tarde rojo", () => {
    expect(timingTone({ delta: 10, base: 10_000 })).toBe("ok")
    expect(timingTone({ delta: -100, base: 10_000 })).toBe("ok")
    expect(timingTone({ delta: -300, base: 10_000 })).toBe("warn")
    expect(timingTone({ delta: -600, base: 10_000 })).toBe("danger")
    expect(timingTone({ delta: null, base: 10_000 })).toBe("muted")
  })

  it("el detalle nombra los dos puntos", () => {
    expect(timingDetail({ programmed: 400_000, real: 414_394 }, "km")).toBe("Tocaba a los 400.000 km y se hizo a los 414.394 km")
    expect(timingDetail({ programmed: null, real: 10 }, "km")).toBeNull()
  })

  it("«Faltan», «pasada por» y «ya corresponde», el mismo texto que la ficha (UI-TRV-5)", () => {
    expect(remainingText(3_144, "km")).toBe("faltan 3.144 km")
    expect(remainingText(-11_801, "km")).toBe("pasada por 11.801 km")
    expect(remainingText(0, "h")).toBe("ya corresponde")
    expect(remainingText(null, "km")).toBeNull()
  })
})

function planned(overrides: Partial<PlanningRow>): PlanningRow {
  return { ...toPlanningRow(row(), period, TODAY), ...overrides }
}

const NO_FILTER = { dateField: "proxima" as const, dateFrom: null, dateTo: null, planningState: null }

describe("Planificación · rango de fechas y cifras", () => {
  const rows = [
    planned({ vehicleId: "a", code: "A", remaining: -500, base: 10_000, estimatedDate: "2026-11-10", lastDate: "2026-01-10" }),
    planned({ vehicleId: "b", code: "B", remaining: 1_000, base: 10_000, estimatedDate: "2026-12-05", lastDate: "2026-06-10" }),
    planned({ vehicleId: "c", code: "C", remaining: 9_000, base: 10_000, estimatedDate: "2027-03-01", lastDate: "2026-09-10" }),
    planned({ vehicleId: "d", code: "D", remaining: 9_000, base: 10_000, estimatedDate: null, lastDate: null }),
    planned({ vehicleId: "e", code: "E", remaining: null, base: null, estimatedDate: null, lastDate: null }),
  ]

  it("sin rango no filtra por fecha: las filas sin fecha entran", () => {
    const data = buildPlanningData(rows, NO_FILTER, null)
    expect(data.rows.map((r) => r.code)).toEqual(["A", "B", "C", "D", "E"])
    expect(data.counts).toEqual({ total: 5, vencida: 1, proxima: 1, al_dia: 2, sin_dato: 1 })
  })

  it("con `hasta` (atajo) entran las vencidas y las que caen antes del término", () => {
    const data = buildPlanningData(rows, { ...NO_FILTER, dateTo: "2026-12-27" }, null)
    expect(data.rows.map((r) => r.code)).toEqual(["A", "B"])
    expect(data.counts).toEqual({ total: 2, vencida: 1, proxima: 1, al_dia: 0, sin_dato: 0 })
  })

  it("la otra unidad: cuántas están en el estado elegido, con las mismas fechas; sin estado o sin ninguna, nada", () => {
    expect(otherUnitInState(rows, { ...NO_FILTER, unit: "h", planningState: "al_dia" })).toEqual({ unit: "km", count: 2 })
    expect(otherUnitInState(rows, { ...NO_FILTER, unit: "km", planningState: "vencida" })).toEqual({ unit: "h", count: 1 })
    expect(otherUnitInState(rows, { ...NO_FILTER, unit: "h", planningState: "al_dia", dateTo: "2026-12-27" })).toBeNull()
    expect(otherUnitInState(rows, { ...NO_FILTER, unit: "h" })).toBeNull()
  })

  it("con un rango, una fila sin fecha estimada queda fuera", () => {
    const data = buildPlanningData(rows, { ...NO_FILTER, dateFrom: "2026-11-01", dateTo: "2027-12-31" }, null)
    expect(data.rows.map((r) => r.code)).toEqual(["A", "B", "C"])
  })

  it("`ultima` filtra por la fecha de la última mantención", () => {
    const filters = { ...NO_FILTER, dateField: "ultima" as const, dateFrom: "2026-06-01", dateTo: "2026-09-30" }
    expect(buildPlanningData(rows, filters, null).rows.map((r) => r.code)).toEqual(["B", "C"])
    expect(matchesDateRange(rows[3]!, filters)).toBe(false)
    expect(matchesDateRange(rows[1]!, { ...filters, dateFrom: "2026-06-10", dateTo: "2026-06-10" })).toBe(true)
  })

  it("el estado filtra la tabla pero no las cifras, que sí llevan el rango", () => {
    const data = buildPlanningData(rows, { ...NO_FILTER, dateTo: "2026-12-27", planningState: "vencida" }, "a")
    expect(data.rows.map((r) => r.code)).toEqual(["A"])
    expect(data.counts).toEqual({ total: 2, vencida: 1, proxima: 1, al_dia: 0, sin_dato: 0 })
    expect(data.selectedId).toBe("a")
  })

  it("ordena por faltantes: lo vencido primero y sin dato al final", () => {
    const data = buildPlanningData([...rows].reverse(), NO_FILTER, null)
    expect(data.rows.map((r) => r.code)).toEqual(["A", "B", "C", "D", "E"])
    expect(planningStateOf(data.rows[4]!)).toBe("sin_dato")
  })
})

describe("Planificación · vencidas y próximas sin fecha (UI-PAN-1)", () => {
  // Una vencida sin fecha estimada (sin lecturas en 30 días) no sale de los atajos ni del rango de fechas de la próxima.
  const overdueNoDate = planned({ vehicleId: "f", code: "F", remaining: -500, base: 10_000, estimatedDate: null, lastDate: null })
  const upcomingNoDate = planned({ vehicleId: "d", code: "D", remaining: 9_000, base: 10_000, estimatedDate: null, lastDate: null })
  const noCalc = planned({ vehicleId: "e", code: "E", remaining: null, base: null, estimatedDate: null, lastDate: null })
  const rows = [overdueNoDate, upcomingNoDate, noCalc]

  it("con un atajo (`hasta`) la vencida sin fecha entra y cuenta en «Vencidas»", () => {
    const data = buildPlanningData(rows, { ...NO_FILTER, dateTo: "2026-12-27" }, null)
    expect(data.rows.map((r) => r.code)).toEqual(["F"])
    expect(data.counts.vencida).toBe(1)
  })

  it("con un rango explícito la vencida sin fecha también entra; la próxima sin fecha no", () => {
    const data = buildPlanningData(rows, { ...NO_FILTER, dateFrom: "2026-11-01", dateTo: "2027-12-31" }, null)
    expect(data.rows.map((r) => r.code)).toEqual(["F"])
  })

  it("con `ultima` la regla no aplica: la vencida sin fecha de última mantención queda fuera", () => {
    const filters = { ...NO_FILTER, dateField: "ultima" as const, dateTo: "2026-12-27" }
    expect(matchesDateRange(overdueNoDate, filters)).toBe(false)
  })

  it("cuenta las próximas sin fecha que el rango deja fuera, sin las vencidas ni las sin cálculo", () => {
    expect(countUndatedPlanning(rows, { ...NO_FILTER, dateTo: "2026-12-27" })).toBe(1)
    expect(countUndatedPlanning(rows, NO_FILTER)).toBe(0)
    expect(countUndatedPlanning(rows, { ...NO_FILTER, dateField: "ultima", dateTo: "2026-12-27" })).toBe(0)
  })

  it("con `estado` el conteo sólo cuenta las de ese estado", () => {
    expect(countUndatedPlanning(rows, { ...NO_FILTER, dateTo: "2026-12-27", planningState: "vencida" })).toBe(0)
    expect(countUndatedPlanning(rows, { ...NO_FILTER, dateTo: "2026-12-27", planningState: "al_dia" })).toBe(1)
  })
})

describe("Planificación · «Próximos 7 días» produce el filtro que enlaza Hoy (UI-PAN-5)", () => {
  it("fecha_hasta = hoy chileno + 7, sin fecha desde y con la faena elegida; una vencida sin fecha entra", () => {
    const today = "2026-11-29"
    const href = dateShortcutHref("/mantencion/panel", new URLSearchParams("pestana=planificacion&faena=ws-1"), today, 7)
    const params = Object.fromEntries(new URL(href, "http://panel.test").searchParams)
    const filters = parseLookerFilters(params, today)
    expect(filters.dateField).toBe("proxima")
    expect(filters.dateTo).toBe("2026-12-06")
    expect(filters.dateFrom).toBeFalsy()
    expect(filters.worksiteIds).toEqual(["ws-1"])
    const overdue = planned({ vehicleId: "v", code: "V", remaining: -300, base: 10_000, estimatedDate: null, lastDate: null })
    expect(buildPlanningData([overdue], filters, null).rows.map((r) => r.code)).toEqual(["V"])
  })
})

