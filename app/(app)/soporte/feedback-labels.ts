import type { FeedbackPrioridad } from "@/lib/validation/feedback"

/**
 * UIUX-181 — Un solo nombre por prioridad de soporte.
 *
 * La lista decía «Critica» (sin tilde, el enum en crudo), el filtro «Crítica» y
 * el formulario «Crítico»: tres nombres para el mismo valor, en pantallas que
 * se leen seguidas. El mapa vive aquí y lo consumen las cuatro (lista, ficha,
 * filtros y formulario de alta).
 */
export const FEEDBACK_PRIORIDAD_LABELS: Record<FeedbackPrioridad, string> = {
  baja:
  "Baja",
  normal:  "Normal",
  alta:
  "Alta",
  critica: "Crítica",
}
