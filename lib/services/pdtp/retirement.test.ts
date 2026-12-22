import { describe, expect, it } from "vitest"
import { listPdtpEffectiveWeeks } from "./retirement"

const active = { status: "active", retiredEffectiveFrom: null }
const retired = (from: string | null) => ({ status: "retired", retiredEffectiveFrom: from })
const label = (weeks: Array<{ month: number; week: number }>) => weeks.map(({ month, week }) => `${month}-${week}`)

describe("listPdtpEffectiveWeeks", () => {
  it("una vigente tiene las 48 semanas; `until` corta en la semana en curso, incluida", () => {
    expect(listPdtpEffectiveWeeks(active, 2026)).toHaveLength(48)
    const weeks = label(listPdtpEffectiveWeeks(active, 2026, { until: { year: 2026, month: 2, week: 2 } }))
    expect(weeks).toEqual(["1-1", "1-2", "1-3", "1-4", "2-1", "2-2"])
  })

  it("la activación sólo recorta en el año del programa", () => {
    const from = (year: number) => ({ year, month: 12, week: 3 })
    expect(label(listPdtpEffectiveWeeks(active, 2026, { effectiveFrom: from(2026) }))).toEqual(["12-3", "12-4"])
    expect(listPdtpEffectiveWeeks(active, 2026, { effectiveFrom: from(2025) })).toHaveLength(48)
  })

  it("de una retirada quedan las semanas que empiezan antes del retiro", () => {
    expect(label(listPdtpEffectiveWeeks(retired("2026-01-15"), 2026))).toEqual(["1-1", "1-2"])
    expect(label(listPdtpEffectiveWeeks(retired("2026-01-16"), 2026))).toEqual(["1-1", "1-2", "1-3"])
    expect(listPdtpEffectiveWeeks(retired("2026-01-01"), 2026)).toEqual([])
    expect(listPdtpEffectiveWeeks(retired(null), 2026)).toEqual([])
    // Retirada antes de que el programa se activara: nunca se exigió.
    expect(listPdtpEffectiveWeeks(retired("2026-03-01"), 2026, { effectiveFrom: { year: 2026, month: 3, week: 1 } })).toEqual([])
  })
})
