import { describe, expect, it } from "vitest"
import { computeMapCoverage, computeMapFreshness, isCriticalMapLevel, sortMapEntries } from "./risk-map"

const entries = [
  { id: "e1", hazard: "Caída de carga", riskLevel: "critical" },
  { id: "e2", hazard: "Atrapamiento", riskLevel: "high" },
  { id: "e3", hazard: "Ruido", riskLevel: "medium" },
  { id: "e4", hazard: "Orden", riskLevel: "low" },
]

describe("cobertura del mapa", () => {
  it("sólo exige Importantes e Intolerables", () => {
    expect(isCriticalMapLevel("critical")).toBe(true)
    expect(isCriticalMapLevel("Alto")).toBe(true)
    expect(isCriticalMapLevel("medium")).toBe(false)
    expect(isCriticalMapLevel(null)).toBe(false)
  })

  it("cuenta N de M y lista los que faltan", () => {
    const result = computeMapCoverage(entries, [{ riskEntryId: "e1" }, { riskEntryId: "e3" }])
    expect(result.total).toBe(2)
    expect(result.placed).toBe(1)
    expect(result.missing.map((item) => item.id)).toEqual(["e2"])
  })

  it("un riesgo con dos marcadores cuenta una vez y los marcadores ajenos no suman", () => {
    const result = computeMapCoverage(entries, [{ riskEntryId: "e1" }, { riskEntryId: "e1" }, { riskEntryId: "otro" }])
    expect(result.placed).toBe(1)
  })

  it("sin riesgos críticos no hay nada que cubrir", () => {
    expect(computeMapCoverage([entries[2]!], [])).toEqual({ total: 0, placed: 0, missing: [] })
  })
})

describe("desfase del mapa respecto de la MIPER", () => {
  const current = { id: "v2", number: 2 }
  it("sin matriz publicada", () => {
    expect(computeMapFreshness({ hasPublishedMatrix: false, current: null, layout: { miperVersionId: "v1", number: 1 } }).state).toBe("no_miper")
  })
  it("al día", () => {
    expect(computeMapFreshness({ hasPublishedMatrix: true, current, layout: { miperVersionId: "v2", number: 2 } }).state).toBe("current")
  })
  it("anterior a la MIPER vigente", () => {
    expect(computeMapFreshness({ hasPublishedMatrix: true, current, layout: { miperVersionId: "v1", number: 1 } })).toEqual({ state: "outdated", currentNumber: 2, layoutNumber: 1 })
  })
  it("mapa sin versión registrada, o MIPER sin versión sellada", () => {
    expect(computeMapFreshness({ hasPublishedMatrix: true, current, layout: { miperVersionId: null, number: null } }).state).toBe("unknown")
    expect(computeMapFreshness({ hasPublishedMatrix: true, current: null, layout: { miperVersionId: null, number: null } }).state).toBe("unknown")
  })
})

describe("orden del selector", () => {
  it("agrupa por actividad y ordena por peligro", () => {
    const sorted = sortMapEntries([
      { group: "Izaje", hazard: "b" }, { group: "Álamo", hazard: "z" }, { group: "Izaje", hazard: "a" },
    ])
    expect(sorted.map((item) => `${item.group}/${item.hazard}`)).toEqual(["Álamo/z", "Izaje/a", "Izaje/b"])
  })
})
