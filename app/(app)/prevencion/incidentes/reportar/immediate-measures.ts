/**
 * FR-25: casillas rápidas de medidas inmediatas. Marcarlas escribe la frase en
 * el texto, de modo que el mínimo de 10 caracteres de un evento grave se cumple
 * sin tipear (el validador del servicio no cambia). El texto manda: una casilla
 * está marcada si su frase está en él, y desmarcarla la quita.
 */
export const IMMEDIATE_MEASURE_OPTIONS = [
  { key: "isolated", label: "Área aislada", phrase: "Área aislada." },
  { key: "first_aid", label: "Primeros auxilios", phrase: "Se prestaron primeros auxilios." },
  { key: "transfer", label: "Traslado", phrase: "Se trasladó al afectado a un centro asistencial." },
  { key: "equipment_stopped", label: "Equipo detenido", phrase: "Equipo detenido." },
  { key: "worksite_suspended", label: "Faena suspendida", phrase: "Faena suspendida." },
] as const

export type ImmediateMeasureKey = (typeof IMMEDIATE_MEASURE_OPTIONS)[number]["key"]

function phraseOf(key: ImmediateMeasureKey) {
  return IMMEDIATE_MEASURE_OPTIONS.find((option) => option.key === key)!.phrase
}

export function isImmediateMeasureChecked(text: string, key: ImmediateMeasureKey): boolean {
  return text.includes(phraseOf(key))
}

export function toggleImmediateMeasure(text: string, key: ImmediateMeasureKey, checked: boolean): string {
  const phrase = phraseOf(key)
  if (checked) {
    if (text.includes(phrase)) return text
    const base = text.trimEnd()
    return base ? `${base} ${phrase}` : phrase
  }
  return text.replace(phrase, "").replace(/[ \t]{2,}/g, " ").replace(/^[ \t]+|[ \t]+$/gm, "").trim()
}
