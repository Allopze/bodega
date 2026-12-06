/**
 * lib/feedback-sla.ts — Cómo se lee el SLA de un ticket de Soporte.
 *
 * UIUX-07: la etiqueta se calculaba sólo con `dueAt`, así que un ticket ya
 * resuelto seguía diciendo «Vencido» en rojo y se leía como trabajo pendiente.
 * El estado decide primero: un ticket cerrado no está fuera de plazo; se
 * compara el cierre contra el compromiso y, si no hay con qué, se dice «—».
 *
 * Sin "use client": lo usan la lista y la ficha, ambas en el mismo servidor o
 * hidratadas con los mismos datos.
 */

export type FeedbackSlaTone = "neutral" | "warning" | "danger" | "success" | "muted"

export interface FeedbackSlaLabel {
  label: string
  tone: FeedbackSlaTone
}

const CLOSED = new Set(["resuelto", "descartado"])

/** Texto del compromiso resuelto: compara el cierre real contra `dueAt`. */
function closedLabel(
  verb: "Resuelto" | "Descartado",
  dueAt: string | null,
  resolvedAt: string | null,
  format: (value: string) => string,
): FeedbackSlaLabel {
  if (!dueAt || !resolvedAt) return { label: "—", tone: "muted" }
  const met = new Date(resolvedAt).getTime() <= new Date(dueAt).getTime()
  return met
    ? { label: `${verb} en plazo`, tone: "success" }
    : { label: `${verb} con atraso · ${format(dueAt)}`, tone: "warning" }
}

/**
 * Etiqueta del SLA para una fila de la bandeja.
 *
 * `now` se pasa explícito para que la prueba no dependa del reloj de la máquina.
 */
export function feedbackSlaLabel(
  input: { estado: string | null | undefined; dueAt: string | null; resolvedAt?: string | null },
  format: (value: string) => string,
  now: number = Date.now(),
): FeedbackSlaLabel {
  const estado = input.estado ?? ""
  if (CLOSED.has(estado)) {
    return closedLabel(estado === "descartado" ? "Descartado" : "Resuelto", input.dueAt, input.resolvedAt ?? null, format)
  }
  if (!input.dueAt) return { label: "—", tone: "muted" }
  const due = new Date(input.dueAt).getTime()
  if (due < now) return { label: `Vencido · ${format(input.dueAt)}`, tone: "danger" }
  if (due <= now + 24 * 60 * 60 * 1000) return { label: `Vence pronto · ${format(input.dueAt)}`, tone: "warning" }
  return { label: format(input.dueAt), tone: "muted" }
}

export const FEEDBACK_SLA_TONE_CLASS: Record<FeedbackSlaTone, string> = {
  danger:  "font-medium text-[var(--color-danger)]",
  warning: "font-medium text-[var(--color-warning-ink)]",
  success: "text-[var(--color-text-muted)]",
  neutral: "text-[var(--color-text-subtle)]",
  muted:   "text-[var(--color-text-subtle)]",
}
