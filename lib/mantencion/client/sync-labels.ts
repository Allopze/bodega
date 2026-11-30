/**
 * Vocabulario del envío en la app del mecánico (auditoría UI de Mantención, UI-APP-5 y UI-APP-6; C6 del plan). Es la única
 * fuente de lo que el teléfono dice de un registro, una OT, una nota o una novedad que todavía no llegó a la plataforma.
 *
 * Decisiones de producto (§2): lo pendiente se llama «Por enviar» en todas partes (el resumen del inicio, «Mis notas», la OT y
 * el aviso de cierre). «Rechazado» es el envío que la plataforma NO aceptó; la jefatura rechaza una nota con «Rechazada», que
 * es otra cosa. La frase de detalle dice la causa. Módulo puro, sin React ni IndexedDB.
 */

/** Rótulo corto de cada estado de un envío. */
export const SYNC_LABEL = {
  pending: "Por enviar",
  sending: "Enviando…",
  sent: "Enviado",
  retrying: "Reintentando",
  needsLogin: "Falta entrar",
  rejected: "Rechazado",
} as const

/** La frase que acompaña a un estado de envío: qué pasa y qué hace la persona, sin jerga. */
export const SYNC_DETAIL = {
  pending: "Guardado en el teléfono. Se envía solo cuando haya señal.",
  retrying: "La plataforma no responde. Se reintenta sola.",
  needsLogin: "Entra de nuevo para enviarlo.",
  rejected: "La plataforma no aceptó el envío. Sigue guardado en el teléfono.",
} as const
