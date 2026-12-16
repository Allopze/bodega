import { describe, expect, it } from "vitest"
import {
  ONWAY_CRON_INTERVAL_MINUTES,
  ONWAY_EXPECTED_CRON_RUNS_PER_DAY,
  SYNC_COVERAGE_MIN_RATIO,
  minimumCompletedRuns,
  summarizeSyncCoverage,
} from "./sync-coverage"

const DAYS = [
  "2026-12-07",
  "2026-12-08",
  "2026-12-09",
  "2026-12-10",
  "2026-12-11",
  "2026-12-12",
  "2026-12-13",
]

describe("cobertura de sincronización OnWay", () => {
  it("deriva 288 corridas diarias de la cadencia de 5 minutos y un umbral del 50 %", () => {
    expect(ONWAY_CRON_INTERVAL_MINUTES).toBe(5)
    expect(ONWAY_EXPECTED_CRON_RUNS_PER_DAY).toBe(288)
    expect(SYNC_COVERAGE_MIN_RATIO).toBe(0.5)
    expect(minimumCompletedRuns()).toBe(144)
    expect(minimumCompletedRuns(10, 0.5)).toBe(5)
  })

  it("cubre un día completo con al menos 144 corridas y deja fuera el día sin corridas", () => {
    const full = summarizeSyncCoverage(["2026-12-13"], [
      { day: "2026-12-13", completedRuns: 288 },
    ])
    expect(full).toMatchObject({
      coveredDays: ["2026-12-13"],
      excludedDays: [],
      coveredDayCount: 1,
      totalDays: 1,
    })
    expect(full.days[0]).toEqual({
      day: "2026-12-13",
      completedRuns: 288,
      expectedRuns: 288,
      minimumRuns: 144,
      covered: true,
    })

    const empty = summarizeSyncCoverage(["2026-12-12"], [])
    expect(empty).toMatchObject({
      coveredDays: [],
      excludedDays: ["2026-12-12"],
      coveredDayCount: 0,
      totalDays: 1,
    })
    expect(empty.days[0]).toMatchObject({ completedRuns: 0, minimumRuns: 144, covered: false })
  })

  it("exige exactamente el 50 % de cobertura: 144 cubre y 143 no", () => {
    const atThreshold = summarizeSyncCoverage(["2026-12-13"], new Map([["2026-12-13", 144]]))
    expect(atThreshold.days[0]!.covered).toBe(true)
    expect(atThreshold.coveredDays).toEqual(["2026-12-13"])

    const belowThreshold = summarizeSyncCoverage(["2026-12-13"], new Map([["2026-12-13", 143]]))
    expect(belowThreshold.days[0]!.covered).toBe(false)
    expect(belowThreshold.excludedDays).toEqual(["2026-12-13"])
  })

  it("resume varios días mezclando días cubiertos, insuficientes y sin corridas", () => {
    const summary = summarizeSyncCoverage(DAYS, [
      { day: "2026-12-07", completedRuns: 288 },
      { day: "2026-12-08", completedRuns: 144 },
      { day: "2026-12-09", completedRuns: 143 },
      { day: "2026-12-10", completedRuns: 0 },
      // 2026-12-11..13 no vienen en las filas agrupadas.
    ])

    expect(summary.totalDays).toBe(7)
    expect(summary.coveredDayCount).toBe(2)
    expect(summary.coveredDays).toEqual(["2026-12-07", "2026-12-08"])
    expect(summary.excludedDays).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ])
    expect(summary.days.find((day) => day.day === "2026-12-11")?.completedRuns).toBe(0)
  })
})
