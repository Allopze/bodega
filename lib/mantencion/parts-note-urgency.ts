/**
 * De la nota de pedido a la urgencia de la compra (F15, Oleada 4). Módulo PURO: lo lee el servidor (la solicitud que arma «Aceptar
 * y enviar a compra», la precarga de `?np=` y la cola de `/compras`) y la pantalla (el motivo que se le dice a Compras).
 *
 * Antes todo lo que el mecánico marcaba se fundía en «Crítica»: Compras no distinguía un camión detenido de una urgencia de
 * rutina. Ahora el equipo detenido es crítica, lo urgente es alta y lo demás es normal; y la fila de `/compras` dice el motivo.
 */

/** Las tres urgencias que admite una solicitud de compra (`purchase_requests.urgency`). */
export type PartsNotePurchaseUrgency = "normal" | "high" | "critical"

/** Lo que marcó quien pidió la nota: «urgente» incluye el equipo detenido (B1), así que el detenido manda sobre él. */
export type PartsNoteUrgencyFlags = { equipmentStopped: boolean; urgent: boolean }

export type PartsNoteUrgency = {
  urgency: PartsNotePurchaseUrgency
  /** Por qué sube la urgencia; `null` si nadie marcó nada. */
  reason: "Equipo detenido" | "Urgente" | null
}

export function partsNoteUrgency(note: PartsNoteUrgencyFlags): PartsNoteUrgency {
  if (note.equipmentStopped) return { urgency: "critical", reason: "Equipo detenido" }
  if (note.urgent) return { urgency: "high", reason: "Urgente" }
  return { urgency: "normal", reason: null }
}

/**
 * El motivo de varias notas juntas (una solicitud puede comprar líneas de más de una): el más grave. `null` si ninguna marcó nada.
 */
export function strongestPartsNoteReason(notes: ReadonlyArray<PartsNoteUrgencyFlags>): PartsNoteUrgency["reason"] {
  if (notes.some((note) => note.equipmentStopped)) return "Equipo detenido"
  if (notes.some((note) => note.urgent)) return "Urgente"
  return null
}
