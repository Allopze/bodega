/**
 * Tipos y utilidades puras de la cobertura de la MIPER del programa (PRG-01 /
 * PRG-07), compartidas por el servicio y la ficha del programa (cliente).
 */
export type MiperUncoveredRisk = {
  entryId: string
  rowNumber: number | null
  hazard: string
  classification: string
  /** Medidas vigentes del riesgo, entre las que se elige la que se vincula. */
  controls: Array<{ id: string; description: string }>
}

export type PdtpMiperWorksiteCoverage = {
  worksiteId: string
  worksiteName: string
  matrixId: string | null
  /** «MIPER 2026 v1» o «Sin MIPER vigente». */
  matrixLabel: string
  matrixVersion: number | null
  /** Fecha desde la que rige la MIPER vigente (sellado), `YYYY-MM-DD`. */
  validFrom: string | null
  required: number
  covered: number
  uncovered: MiperUncoveredRisk[]
}

export type PdtpMiperCoverageTotals = {
  /** Faenas del programa sin MIPER vigente. */
  worksitesWithoutMatrix: number
  required: number
  covered: number
}

export const NO_CURRENT_MIPER_LABEL = "Sin MIPER vigente"

export function matrixLabelOf(matrix: { period: number | null; matrixVersion: number }) {
  return `MIPER ${matrix.period ? `${matrix.period} ` : ""}v${matrix.matrixVersion}`
}

const CLASSIFICATION_LABEL: Record<string, string> = { important: "Importante", intolerable: "Intolerable" }

export function miperClassificationLabel(classification: string): string {
  return CLASSIFICATION_LABEL[classification] ?? classification
}

/** Días corridos entre dos fechas `YYYY-MM-DD` (negativo si `to` ya pasó). */
export function plainDaysUntil(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)))
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)))
  return Math.round((b - a) / 86_400_000)
}

export type PdtpMiperClock = {
  obligationId: string
  worksiteId: string
  worksiteName: string
  matrixId: string
  matrixLabel: string
  /** Fecha límite (`YYYY-MM-DD`): MIPER sellada + 30 días corridos. */
  dueAt: string
  required: number
  covered: number
  status: string
}

