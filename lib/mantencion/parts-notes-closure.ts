/**
 * Lo que impide cerrar una OT por sus notas de pedido (ADR 0001, D36; F36, MEC-CIE-1). Módulo PURO, sin base de datos ni React: el
 * servicio que rechaza el cierre (`assertNoPendingPartsNotesTx`) y la ficha que se lo dice a quien da la conformidad usan LAS
 * MISMAS frases, así que lo que la pantalla anuncia y lo que el servidor rechaza no pueden contarse distinto.
 *
 * Una línea pendiente de recepción es la de una nota ABIERTA de esa OT que todavía no llegó a la faena: `pendiente` (nadie la ha
 * resuelto) o `en_compra` (hay una compra viva). La consulta que las encuentra es una sola (`pendingPartsNotesBlockers`).
 */

export interface PendingNoteLine {
  /** Código de la nota («NP-2026-0003»). */
  code: string
  description: string
  /** `pendiente` o `en_compra`. */
  resolution: string
}

/** Hasta cuántas líneas se nombran en una frase; el resto se cuenta. */
export const NAMED_PENDING_LINES = 5

const RESOLUTION_WORD: Record<string, string> = { pendiente: "sin resolver", en_compra: "en compra" }

/** «NP-2026-0003 «Filtro hidráulico», sin resolver». */
export function pendingNoteLineText(line: PendingNoteLine): string {
  return `${line.code} «${line.description}», ${RESOLUTION_WORD[line.resolution] ?? line.resolution}`
}

/** «1 línea de nota de pedido sin recibir» / «3 líneas de notas de pedido sin recibir». */
export function pendingNotesCountText(count: number): string {
  return count === 1 ? "1 línea de nota de pedido sin recibir" : `${count} líneas de notas de pedido sin recibir`
}

/** Las primeras líneas por su nombre y, si hay más, «y N más». */
export function pendingNotesListText(lines: readonly PendingNoteLine[]): string {
  const named = lines.slice(0, NAMED_PENDING_LINES).map(pendingNoteLineText)
  const rest = lines.length - named.length
  return rest > 0 ? `${named.join("; ")}; y ${rest} más` : named.join("; ")
}

/** Quién las resuelve: quien tiene `mant:np:manage` en la faena (administrador de contrato o supervisión). */
export const PENDING_NOTES_OWNER = "el administrador de contrato"

/** Qué hay que hacer con ellas antes de cerrar. */
export const PENDING_NOTES_FIX = "Rechaza esas líneas o anula sus notas, con motivo, y luego cierra la orden."

/** El rechazo del servidor al cerrar una OT con líneas sin recibir. */
export function closeRefusalMessage(folio: string, lines: readonly PendingNoteLine[]): string {
  return `No se puede cerrar la orden ${folio}: tiene ${pendingNotesCountText(lines.length)} (${pendingNotesListText(lines)}). ${PENDING_NOTES_FIX}`
}

/** Lo que falta para cerrar, con quién lo resuelve: lo que la ficha le dice a quien da la conformidad. */
export interface ClosureBlockerItem {
  text: string
  /** Quien lo resuelve, para leerse tras «Lo resuelve»: «el mecánico Javier Roa», «el administrador de contrato». */
  owner: string
}

/** «Falta el diagnóstico de la falla. Lo resuelve el mecánico Javier Roa.» */
export function closureBlockerLine(item: ClosureBlockerItem): string {
  return `${item.text} Lo resuelve ${item.owner}.`
}

/**
 * Las frases de lo que falta, cada una con quien la resuelve. Los faltantes del trabajo (falla, diagnóstico, trabajo realizado,
 * checklist, fotos) los completa el mecánico que ejecutó la orden; las líneas de notas de pedido, quien las resuelve
 * (`PENDING_NOTES_OWNER`). Lo que quien da la conformidad no puede resolver se dice, no se le deja descubrirlo al cerrar.
 */
export function closureBlockerItems(input: {
  /** `closureBlockers` de la ficha: lo que falta del trabajo (reglas Trinorma). */
  work: readonly string[]
  /** El mecánico asignado, si lo hay. */
  mechanicName: string | null
  /** Las líneas de notas de pedido sin recibir, con su detalle. Vacío si quien mira no ve las notas (`notesCount` las cuenta). */
  notes: readonly PendingNoteLine[]
  /** Cuántas son, sin detalle: lo que se dice a quien no tiene permiso de ver las notas. */
  notesCount?: number
}): ClosureBlockerItem[] {
  const mechanic = input.mechanicName ? `el mecánico ${input.mechanicName}` : "el mecánico"
  const items: ClosureBlockerItem[] = input.work.map((text) => ({ text, owner: mechanic }))
  const total = Math.max(input.notes.length, input.notesCount ?? 0)
  if (total > 0) {
    // Con detalle sólo para quien ve las notas: a los demás se les dice cuántas, sin códigos ni descripciones.
    const detail = input.notes.length > 0 ? `: ${pendingNotesListText(input.notes)}` : ""
    items.push({ text: `Tiene ${pendingNotesCountText(total)}${detail}.`, owner: PENDING_NOTES_OWNER })
  }
  return items
}
