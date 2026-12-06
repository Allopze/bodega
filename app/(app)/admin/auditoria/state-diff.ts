/**
 * Diff legible de `old_state` / `new_state` de la bitácora (UIUX-68).
 *
 * Vive aparte de los componentes porque lo usan los dos lados: el servidor
 * cuenta los campos distintos para decidir si la fila tiene «algo que ver»
 * —sin enviar el JSON al navegador— y el cliente lo pinta al abrir el detalle.
 */

export interface StateChange {
  field: string
  before: string
  after: string
}

/** Cómo se lee un valor de `old_state`/`new_state`. */
export function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "—"
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) return value.length === 0 ? "—" : value.map((item) => displayValue(item)).join(", ")
  return JSON.stringify(value)
}

function parseState(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : { valor: parsed }
  } catch {
    return { valor: raw }
  }
}

/**
 * Campos que cambiaron, en orden alfabético. Un valor idéntico no se lista: el
 * ruido esconde el cambio que se vino a ver.
 */
export function stateChanges(oldRaw: string | null, newRaw: string | null): StateChange[] {
  const before = parseState(oldRaw) ?? {}
  const after = parseState(newRaw) ?? {}
  const fields = new Set([...Object.keys(before), ...Object.keys(after)])
  const changes: StateChange[] = []
  for (const field of fields) {
    const from = displayValue(before[field])
    const to = displayValue(after[field])
    if (from !== to) changes.push({ field, before: from, after: to })
  }
  return changes.sort((a, b) => a.field.localeCompare(b.field, "es"))
}
