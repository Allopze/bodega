/**
 * PRG-05: medidas de mejora de la evaluación anual firmada que se ofrecen al
 * crear el programa del año siguiente. Funciones puras (las usan la página, el
 * formulario y la acción).
 */

export type EvaluationImprovementSuggestion = {
  /** Posición en `pdtpAnnualEvaluations.improvements`: es lo que viaja de vuelta al confirmar. */
  index: number
  description: string
  ownerName: string | null
  dueOn: string | null
}

export type EvaluationImprovementsOffer = {
  fromProgramId: string
  year: number
  items: EvaluationImprovementSuggestion[]
}

/** Nombre del objetivo que nace de una medida: la descripción, con responsable y plazo si los tiene. */
export function evaluationImprovementObjectiveName(input: { description: string; ownerName: string | null; dueOn: string | null }): string {
  const parts = [input.description.trim()]
  if (input.ownerName?.trim()) parts.push(`responsable: ${input.ownerName.trim()}`)
  if (input.dueOn) parts.push(`plazo: ${input.dueOn}`)
  return parts.join(" · ")
}

/** Lee el jsonb de medidas; ignora lo que no tenga descripción. */
export function readEvaluationImprovements(raw: unknown): EvaluationImprovementSuggestion[] {
  if (!Array.isArray(raw)) return []
  const items: EvaluationImprovementSuggestion[] = []
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") return
    const { description, ownerName, dueOn } = entry as { description?: unknown; ownerName?: unknown; dueOn?: unknown }
    if (typeof description !== "string" || !description.trim()) return
    items.push({
      index,
      description: description.trim(),
      ownerName: typeof ownerName === "string" && ownerName.trim() ? ownerName.trim() : null,
      dueOn: typeof dueOn === "string" && dueOn ? dueOn : null,
    })
  })
  return items
}
