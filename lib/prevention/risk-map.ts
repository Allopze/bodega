/**
 * Lógica pura del mapa de riesgos (art. 62 DS 44; Res. Ex. 129/2025 [GUÍA],
 * vigente desde el 01-03-2025): cobertura de los riesgos que exigen estar en el
 * plano y desfase del mapa respecto de la MIPER vigente.
 */
import { normalizeRiskLevel, type RiskLevel } from "@/lib/prevention/risk-levels"

/** Niveles que el mapa debe mostrar sí o sí: Importante e Intolerable. */
export function isCriticalMapLevel(level: string | null | undefined): boolean {
  const normalized: RiskLevel | null = normalizeRiskLevel(level)
  return normalized === "high" || normalized === "critical"
}

export interface MapCoverageEntry { id: string; hazard: string; riskLevel: string; group?: string }

export interface MapCoverage<T extends MapCoverageEntry = MapCoverageEntry> {
  /** M: riesgos Importantes e Intolerables de la MIPER vigente. */
  total: number
  /** N: los que tienen al menos un marcador en el plano. */
  placed: number
  /** Los que faltan por ubicar. */
  missing: T[]
}

/** Un riesgo con varios marcadores cuenta una sola vez; los marcadores de riesgos fuera de la lista se ignoran. */
export function computeMapCoverage<T extends MapCoverageEntry>(
  entries: readonly T[],
  markers: readonly { riskEntryId: string }[],
): MapCoverage<T> {
  const placedIds = new Set(markers.map((marker) => marker.riskEntryId))
  const critical = entries.filter((entry) => isCriticalMapLevel(entry.riskLevel))
  const missing = critical.filter((entry) => !placedIds.has(entry.id))
  return { total: critical.length, placed: critical.length - missing.length, missing }
}

export type MapFreshnessState =
  /** La faena no tiene MIPER vigente: no hay contra qué ubicar riesgos. */
  | "no_miper"
  /** Hay MIPER vigente pero sin versión sellada, o el mapa no registra la versión usada (mapas anteriores a 0419). */
  | "unknown"
  | "current"
  | "outdated"

export interface MapFreshness {
  state: MapFreshnessState
  currentNumber: number | null
  layoutNumber: number | null
}

export function computeMapFreshness(input: {
  hasPublishedMatrix: boolean
  current: { id: string; number: number } | null
  layout: { miperVersionId: string | null; number: number | null }
}): MapFreshness {
  const currentNumber = input.current?.number ?? null
  const layoutNumber = input.layout.number
  if (!input.hasPublishedMatrix) return { state: "no_miper", currentNumber, layoutNumber }
  if (!input.current || !input.layout.miperVersionId) return { state: "unknown", currentNumber, layoutNumber }
  if (input.layout.miperVersionId === input.current.id) return { state: "current", currentNumber, layoutNumber }
  // Una versión distinta de la vigente: sólo hay una vigente, así que el mapa quedó atrás.
  return { state: "outdated", currentNumber, layoutNumber }
}

/** Ordena para el selector: por actividad y luego por peligro, sin distinguir tildes ni mayúsculas. */
export function sortMapEntries<T extends { group?: string; hazard: string }>(entries: readonly T[]): T[] {
  const collator = new Intl.Collator("es-CL", { sensitivity: "base" })
  return [...entries].sort((a, b) => collator.compare(a.group ?? "", b.group ?? "") || collator.compare(a.hazard, b.hazard))
}
