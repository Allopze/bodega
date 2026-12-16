/**
 * Qué hace una inspección cerrada con una falla vital o fatal sobre un equipo
 * (T3-10).
 *
 * - `open`: abre el paro «No operar» y avisa (inspección en terreno).
 * - `finding_only`: deja el hallazgo, sin paro ni aviso. Para reportes en papel
 *   cargados tarde: un reporte de hace semanas no describe el estado actual
 *   del equipo, y abrir paros en masa sacaría de servicio equipos ya reparados.
 */
export type EquipmentHoldPolicy = "open" | "finding_only"

export type CompleteInspectionRunOptions = {
  /** Por omisión `open`. */
  holdPolicy?: EquipmentHoldPolicy
  /**
   * Comentario de la revisión cuando la plantilla se cierra al declararse
   * ejecutada (`closesOnCompletion`). Por omisión, que transcribir el reporte
   * firmado es su revisión; el registro automático de un papel limpio dice que
   * no lo transcribió una persona.
   */
  reviewComment?: string
}

/** Un reporte es «reciente» si su fecha de inspección está dentro de estas horas. */
export const RECENT_INSPECTION_HOURS = 48

/**
 * Política para un reporte cargado después (carga en lote): `open` si la
 * inspección ocurrió hace menos de 48 h, `finding_only` si es más antigua o
 * viene sin fecha confiable. Una fecha futura (reloj o tipeo) cuenta como
 * reciente: es preferible un paro de más que uno de menos.
 */
export function holdPolicyForInspectionDate(inspectedAt: Date | string | null | undefined, now: Date = new Date()): EquipmentHoldPolicy {
  if (!inspectedAt) return "finding_only"
  const at = inspectedAt instanceof Date ? inspectedAt : new Date(inspectedAt)
  if (Number.isNaN(at.getTime())) return "finding_only"
  const ageMs = now.getTime() - at.getTime()
  return ageMs <= RECENT_INSPECTION_HOURS * 3_600_000 ? "open" : "finding_only"
}
