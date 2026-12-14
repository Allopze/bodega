/**
 * Vocabulario de las notas de pedido de repuestos: el texto, el tono y la frase de cada estado de la nota y de cada etapa de
 * una línea. Es la fuente única de la web (bandeja, ficha, equipo, OT), de la app del mecánico («Mis notas»), del impreso y del
 * Excel. Módulo puro (sin React ni base de datos): lo importan componentes de cliente y servicios.
 *
 * Decisiones de producto (auditoría UI de Mantención, 2026-11-29, §2): «Llegó una parte» en la app y en la web; «Anulada» en
 * gris, porque es un estado final y no un error; «En gestión» y «Aceptada» en naranja, porque siguen pendientes de jefatura; «Llegó
 * una parte» también en naranja, porque sigue pendiente lo que falta por llegar. La pestaña de la cola se llama «Pendientes»
 * (`INBOX_TAB_LABELS`) y no como este estado: el nombre de una pestaña no debe coincidir con el de un estado que sólo tienen algunas
 * de sus filas (crítica de UI de Mantención, 2026-12-01). El valor interno `en_gestion` no cambia; sólo su rótulo.
 */
import type { PartsNoteLineStage, PartsNoteStatus } from "./contracts"

/** Tono de un estado: el mismo vocabulario de las insignias (`MetaBadge`) y de la app (`t-<tono>`). */
export type NoteStatusTone = "signal" | "info" | "success" | "danger" | "neutral"

/** El rótulo de cada estado de la nota (pantalla, app, impreso y Excel). */
export const NOTE_STATUS_TEXT: Record<PartsNoteStatus, string> = {
  enviada: "Enviada",
  aceptada: "Aceptada",
  en_espera: "En espera",
  en_gestion: "En gestión",
  en_compra: "En compra",
  recibida_parcial: "Llegó una parte",
  cerrada: "Cerrada",
  rechazada: "Rechazada",
  anulada: "Anulada",
}

/** El tono de cada estado. Naranja (`signal`) es lo que sigue pendiente: lo que espera una decisión de jefatura y lo que aún no llegó completo («Llegó una parte»); azul (`info`), lo que espera a compras o a un proveedor. */
export const NOTE_STATUS_TONE: Record<PartsNoteStatus, NoteStatusTone> = {
  enviada: "signal",
  aceptada: "signal",
  en_espera: "neutral",
  en_gestion: "signal",
  en_compra: "info",
  recibida_parcial: "signal",
  cerrada: "neutral",
  rechazada: "danger",
  anulada: "neutral",
}

/** La frase que la app del mecánico pone bajo el estado de su nota: qué pasa y quién lo tiene. */
export const NOTE_STATUS_DETAIL: Record<PartsNoteStatus, string> = {
  enviada: "Esperando que jefatura la revise.",
  aceptada: "Jefatura la aceptó y la va a resolver.",
  en_espera: "Jefatura la dejó en espera.",
  en_gestion: "Jefatura está resolviendo los repuestos.",
  en_compra: "Se están comprando los repuestos.",
  recibida_parcial: "Ya llegó parte de lo pedido.",
  cerrada: "Todo lo pedido llegó a la faena.",
  rechazada: "Ningún repuesto sigue en pie: revisa el motivo de cada línea.",
  anulada: "La nota se anuló.",
}

/** La etapa de una línea. La clave `en_bodega` es del contrato con el servicio; el rótulo dice «Reservado», porque lo que llega o sale del stock de la faena para una OT queda reservado para ella. */
export const LINE_STAGE_TEXT: Record<PartsNoteLineStage, string> = {
  pedido: "Pedido",
  en_compra: "En compra",
  en_bodega: "Reservado",
  rechazado: "Rechazado",
}

/** El tono de cada etapa de una línea: lo pendiente en naranja; lo ya resuelto, en otro tono. Una etapa nunca es gris. */
export const LINE_STAGE_TONE: Record<PartsNoteLineStage, Exclude<NoteStatusTone, "neutral">> = {
  pedido: "signal",
  en_compra: "info",
  en_bodega: "success",
  rechazado: "danger",
}

/** La etapa de una línea que llegó sólo en parte: se dice qué pasa y no «Reservado». */
export const PARTIAL_ARRIVAL_TEXT = "Llegó una parte"

/** Una línea sin OT: lo que llega entra al stock libre de la faena y no queda reservado para ninguna orden. */
export const IN_FAENA_STAGE_TEXT = "En la faena"
