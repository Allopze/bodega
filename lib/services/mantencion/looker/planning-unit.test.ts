import { describe, expect, it } from "vitest"
import { countPlanningUnits, hasExplicitUnit, pickPlanningUnit, unitSegmentLabel, withUnitHref, type PlanningUnitCounts } from "./planning-unit"

const counts = (km: [number, number], h: [number, number]): PlanningUnitCounts => ({ km: { total: km[0], overdue: km[1] }, h: { total: h[0], overdue: h[1] } })

describe("pickPlanningUnit: con qué unidad abre Planificación cuando la URL no trae `unidad`", () => {
  // El caso que motivó el cambio (crítica 2026-12-01): 14 equipos por km sin vencidas y 114 por horas con 7.
  it("abre en la unidad que tiene vencidas, aunque tenga menos equipos", () => {
    expect(pickPlanningUnit(counts([14, 0], [114, 7]))).toBe("h")
    expect(pickPlanningUnit(counts([114, 7], [14, 0]))).toBe("km")
    expect(pickPlanningUnit(counts([3, 1], [100, 0]))).toBe("km")
  })

  it("si las dos tienen vencidas o ninguna, abre en la que tiene más equipos", () => {
    expect(pickPlanningUnit(counts([14, 2], [114, 7]))).toBe("h")
    expect(pickPlanningUnit(counts([114, 2], [14, 7]))).toBe("km")
    expect(pickPlanningUnit(counts([14, 0], [114, 0]))).toBe("h")
    expect(pickPlanningUnit(counts([114, 0], [14, 0]))).toBe("km")
  })

  it("un empate queda en kilómetros, lo de siempre, y una flota sin equipos también", () => {
    expect(pickPlanningUnit(counts([10, 0], [10, 0]))).toBe("km")
    expect(pickPlanningUnit(counts([10, 3], [10, 3]))).toBe("km")
    expect(pickPlanningUnit(counts([0, 0], [0, 0]))).toBe("km")
  })

  it("una unidad sin equipos no gana por el empate de vencidas", () => {
    expect(pickPlanningUnit(counts([0, 0], [8, 0]))).toBe("h")
    expect(pickPlanningUnit(counts([8, 0], [0, 0]))).toBe("km")
  })
})

describe("hasExplicitUnit: respeta la unidad que pide la URL", () => {
  it("`km` y `h` son una elección; ausente, vacío o inválido dejan que la pestaña elija", () => {
    expect(hasExplicitUnit({ unidad: "km" })).toBe(true)
    expect(hasExplicitUnit({ unidad: "h" })).toBe(true)
    expect(hasExplicitUnit({ unidad: ["h", "km"] })).toBe(true)
    expect(hasExplicitUnit({})).toBe(false)
    expect(hasExplicitUnit({ unidad: "" })).toBe(false)
    expect(hasExplicitUnit({ unidad: "  " })).toBe(false)
    expect(hasExplicitUnit({ unidad: "horas" })).toBe(false)
  })
})

describe("withUnitHref: la URL a la que redirige la página", () => {
  it("escribe la unidad y conserva el resto de los parámetros, incluidos los repetidos", () => {
    expect(withUnitHref("/mantencion/panel", { pestana: "planificacion", faena: ["ws-1", "ws-2"], estado: "vencida" }, "h"))
      .toBe("/mantencion/panel?pestana=planificacion&faena=ws-1&faena=ws-2&estado=vencida&unidad=h")
  })

  it("reemplaza una unidad inválida en vez de duplicarla", () => {
    expect(withUnitHref("/mantencion/panel", { pestana: "planificacion", unidad: "horas" }, "km")).toBe("/mantencion/panel?pestana=planificacion&unidad=km")
  })
})

describe("countPlanningUnits y unitSegmentLabel", () => {
  const row = (unit: "km" | "h" | null, remaining: number | null) => ({ unit, status: { remaining } })

  it("cuenta los equipos de cada unidad y los vencidos (`remaining ≤ 0`); sin unidad o sin cálculo no hay vencida", () => {
    const result = countPlanningUnits([row("km", 500), row("km", 0), row("h", -20), row("h", -1), row("h", 300), row("h", null), row(null, -5)])
    expect(result).toEqual({ km: { total: 2, overdue: 1 }, h: { total: 4, overdue: 2 } })
    expect(countPlanningUnits([])).toEqual({ km: { total: 0, overdue: 0 }, h: { total: 0, overdue: 0 } })
  })

  it("el segmento lleva los equipos y, sólo si las hay, las vencidas en palabras", () => {
    expect(unitSegmentLabel("Kilómetros", { total: 14, overdue: 0 })).toBe("Kilómetros · 14")
    expect(unitSegmentLabel("Horas", { total: 114, overdue: 7 })).toBe("Horas · 114 · 7 vencidas")
    expect(unitSegmentLabel("Horas", { total: 2, overdue: 1 })).toBe("Horas · 2 · 1 vencida")
    expect(unitSegmentLabel("Horas", { total: 1234, overdue: 0 })).toBe("Horas · 1.234")
  })

  it("sin cifras (otra pestaña o la consulta falló) queda sólo el nombre", () => {
    expect(unitSegmentLabel("Horas", undefined)).toBe("Horas")
  })
})
