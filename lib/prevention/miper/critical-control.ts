/**
 * «Importantes e Intolerables sin control» (Fase B, ampliado en RIE-03): UNA definición para el KPI del
 * tablero (`getRiskDashboard` → `prevention-section.tsx`) y para la portada
 * MIPER (`listMiperPortfolio`). Así las dos pantallas dicen la misma cifra.
 *
 * - **Crítico:** Importante o Intolerable en el RE-04 (RIE-03) o, en una fila legacy sin
 *   clasificación, marcada `isCritical`.
 * - **Sin control:** le falta una medida implementada o verificada, **o** le
 *   falta una medida con vínculo PDTP activo (`prevention_pdtp_source_links`,
 *   `source_type = 'risk_control'`). Basta que falte una de las dos. Es el
 *   criterio que el tablero ya aplicaba en `prevention-risk-legal.ts`; se
 *   extrae sin cambiarlo.
 *
 * Sólo cuenta en MIPER vigentes. Ese filtro lo pone quien llama, que es quien
 * sabe qué matrices están publicadas.
 */
export type CriticalCandidate = { classification: string | null; isCritical: boolean; controlledStatus?: string | null }
export type CriticalCandidateControl = { id: string; status: string }

const IN_FORCE: ReadonlySet<string> = new Set(["implemented", "verified"])

export function isCriticalRisk(entry: CriticalCandidate): boolean {
  return entry.classification === "intolerable" || (entry.classification === null && entry.isCritical)
}

/**
 * Arts. 7-8 DS 44 (RIE-03): la medida de un riesgo Intolerable, y la de un
 * Importante que no está controlado, debe quedar dentro del programa de trabajo.
 * Un Importante «Sí, controlado» ya tiene su medida en marcha y no lo exige.
 * Es una regla aparte de `isCriticalRisk` (que sigue siendo sólo «Intolerable»):
 * la usan la completitud, el chequeo del riesgo, la compuerta de envío y el KPI
 * «Importantes e Intolerables sin control».
 */
export function requiresProgramLink(entry: { classification: string | null; controlledStatus?: string | null }): boolean {
  if (entry.classification === "intolerable") return true
  return entry.classification === "important" && entry.controlledStatus !== "yes"
}

/** Riesgo que cuenta para el KPI: el crítico de antes más el Importante. */
export function isHighRisk(entry: CriticalCandidate): boolean {
  return isCriticalRisk(entry) || entry.classification === "important"
}

export function isCriticalWithoutControl(
  entry: CriticalCandidate,
  controls: readonly CriticalCandidateControl[],
  pdtpLinkedControlIds: ReadonlySet<string>,
): boolean {
  if (!isHighRisk(entry)) return false
  if (!controls.some((control) => IN_FORCE.has(control.status))) return true
  const needsLink = isCriticalRisk(entry) || requiresProgramLink(entry)
  return needsLink && !controls.some((control) => pdtpLinkedControlIds.has(control.id))
}
