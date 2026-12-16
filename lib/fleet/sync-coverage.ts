/**
 * Cobertura de las corridas automáticas de OnWay para el promedio histórico de
 * excesos del informe diario de flota.
 *
 * La cadencia real viene del scheduler del repo: `docker-compose.yml` ejecuta
 * `scripts/cron-runner.mjs fleet-onway-sync` cada cinco minutos mediante cron.
 * Eso da 12 corridas por hora y 288 por día civil (`24 * 60 / 5`). Un día se
 * considera cubierto cuando completó al menos el 50 % de esas corridas (144);
 * las filas `failed` y `running` no cuentan como completadas, solo `success`
 * y `partial`.
 */

export const ONWAY_CRON_INTERVAL_MINUTES = 5
export const ONWAY_EXPECTED_CRON_RUNS_PER_DAY = (24 * 60) / ONWAY_CRON_INTERVAL_MINUTES
export const SYNC_COVERAGE_MIN_RATIO = 0.5

export interface SyncCoverageDayCount {
  /** Día civil chileno en formato YYYY-MM-DD. */
  day: string
  /** Corridas cron completadas (`status IN ('success','partial')`). */
  completedRuns: number
}

export type SyncCoverageInput =
  | ReadonlyMap<string, number>
  | readonly SyncCoverageDayCount[]

export interface SyncCoverageOptions {
  expectedRunsPerDay?: number
  minRatio?: number
}

export interface SyncCoverageDay {
  day: string
  completedRuns: number
  expectedRuns: number
  minimumRuns: number
  covered: boolean
}

export interface SyncCoverageSummary {
  days: SyncCoverageDay[]
  coveredDays: string[]
  excludedDays: string[]
  coveredDayCount: number
  totalDays: number
}

/** Corridas mínimas para cubrir un día (50 % exacto de la cadencia esperada). */
export function minimumCompletedRuns(
  expectedRunsPerDay: number = ONWAY_EXPECTED_CRON_RUNS_PER_DAY,
  minRatio: number = SYNC_COVERAGE_MIN_RATIO,
): number {
  return Math.ceil(expectedRunsPerDay * minRatio)
}

export function isSyncDayCovered(
  completedRuns: number,
  options: SyncCoverageOptions = {},
): boolean {
  const minimum = minimumCompletedRuns(options.expectedRunsPerDay, options.minRatio)
  return Number.isFinite(completedRuns) && completedRuns >= minimum
}

function normalizeCounts(input: SyncCoverageInput): Map<string, number> {
  const counts = new Map<string, number>()
  if (Array.isArray(input)) {
    for (const row of input as readonly SyncCoverageDayCount[]) {
      counts.set(row.day, (counts.get(row.day) ?? 0) + row.completedRuns)
    }
    return counts
  }
  for (const [day, completedRuns] of input as ReadonlyMap<string, number>) counts.set(day, completedRuns)
  return counts
}

/**
 * Resume la cobertura de una ventana de días civiles a partir de conteos ya
 * agrupados por día. Los días sin filas completadas quedan excluidos.
 */
export function summarizeSyncCoverage(
  days: readonly string[],
  input: SyncCoverageInput,
  options: SyncCoverageOptions = {},
): SyncCoverageSummary {
  const expectedRuns = options.expectedRunsPerDay ?? ONWAY_EXPECTED_CRON_RUNS_PER_DAY
  const minRatio = options.minRatio ?? SYNC_COVERAGE_MIN_RATIO
  const minimumRuns = minimumCompletedRuns(expectedRuns, minRatio)
  const counts = normalizeCounts(input)
  const uniqueDays = [...new Set(days)]

  const summaryDays: SyncCoverageDay[] = uniqueDays.map((day) => {
    const raw = counts.get(day)
    const completedRuns = typeof raw === "number" && Number.isFinite(raw) && raw > 0
      ? Math.floor(raw)
      : 0
    return {
      day,
      completedRuns,
      expectedRuns,
      minimumRuns,
      covered: completedRuns >= minimumRuns,
    }
  })

  const coveredDays = summaryDays.filter((day) => day.covered).map((day) => day.day)
  const excludedDays = summaryDays.filter((day) => !day.covered).map((day) => day.day)

  return {
    days: summaryDays,
    coveredDays,
    excludedDays,
    coveredDayCount: coveredDays.length,
    totalDays: summaryDays.length,
  }
}
