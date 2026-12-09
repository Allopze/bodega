/**
 * Topes de la carga manual (RIE-06). Valores de la skill de Prevención §6.4,
 * sin interpretación propia: máximo 25 kg (art. 211-H CT), 20 kg para menores de
 * 18 años y mujeres (art. 211-J CT) y carga y descarga manual PROHIBIDA para la
 * mujer embarazada (art. 211-I CT). Los factores agravantes salen del DS 63/2005
 * y de la Guía Técnica de manejo manual de carga (Res. Ex. 22/2018).
 */
export const MANUAL_LOAD_LIMITS = [
  { key: "general", text: "Máximo 25 kg por persona trabajadora", article: "art. 211-H del Código del Trabajo" },
  { key: "menores_mujeres", text: "Máximo 20 kg para menores de 18 años y mujeres", article: "art. 211-J del Código del Trabajo" },
  { key: "embarazo", text: "Prohibida la carga y descarga manual para la mujer embarazada", article: "art. 211-I del Código del Trabajo" },
] as const

export const MANUAL_LOAD_HELPER = `Manejo manual de carga: ${MANUAL_LOAD_LIMITS.map((limit) => `${limit.text} (${limit.article})`).join("; ")}. Los factores agravantes se evalúan según el DS 63/2005 y la Guía Técnica de manejo manual de carga (Res. Ex. 22/2018).`

const MANUAL_LOAD_WORDS = /\b(carga manual|manejo manual|manipulaci[oó]n manual|levant\w*|cargar|descargar|acarre\w*|transporte manual|sobreesfuerzo\w*|esfuerzo f[ií]sico)\b/i

/**
 * ¿El peligro es de manejo manual de carga? Sólo se sugiere para el factor
 * Ergonómico y cuando el texto del peligro, riesgo, daño o tarea lo menciona: es
 * una ayuda para quien evalúa, no una conclusión.
 */
export function isManualLoadRisk(entry: { riskFactor: string | null; hazard: string | null; risk: string | null; probableDamage: string | null; task: string | null }): boolean {
  if (!/ergon[oó]mic/i.test(entry.riskFactor ?? "")) return false
  return [entry.hazard, entry.risk, entry.probableDamage, entry.task].some((text) => text !== null && MANUAL_LOAD_WORDS.test(text))
}
