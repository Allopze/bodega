import type { PpaStats } from "@/lib/services/ppa"

/**
 * Una sola dimensión en la tira del PPA: el estado del flujo. «Detenidos» es un
 * resultado y se solapaba con Por revisar, Autorizados y Cerrados, así que las
 * pestañas sumaban 221 contra un «Todos» de 211 (UIUX-112). Vive aparte, como
 * filtro propio («Sólo trabajos detenidos»). Los cuatro subconjuntos son
 * excluyentes, todos llevan contador y suman «Todos».
 */
export type PpaFlowTab = "abiertos" | "autorizado" | "rechazado" | "cerrado" | "todos"

export const PPA_FLOW_TABS: Array<{ value: PpaFlowTab; label: string; title: string }> = [
  { value: "abiertos", label: "Trabajo abierto", title: "PPA detenidos, en corrección o con la corrección pendiente de verificar." },
  { value: "autorizado", label: "Autorizados", title: "Autorizados por un responsable o aprobados automáticamente." },
  { value: "rechazado", label: "Rechazados", title: "Rechazados por un responsable tras la revisión." },
  { value: "cerrado", label: "Cerrados", title: "PPA cerrados o cancelados: ya no esperan ninguna decisión." },
  { value: "todos", label: "Todos", title: "Todo el historial: los cuatro estados del flujo juntos." },
]

/** Valor de `?estado=` que corresponde a cada pestaña; `null` en «Todos». */
export const PPA_FLOW_STATE_PARAM: Record<PpaFlowTab, string | null> = {
  abiertos: "pendientes",
  autorizado: "autorizado",
  rechazado: "rechazado",
  cerrado: "cerrados",
  todos: null,
}

/** Estado del flujo del PPA a partir del valor de `?estado=` de la tira. */
export function ppaFlowState(estado: string): PpaFlowTab {
  if (estado === "autorizado") return "autorizado"
  if (estado === "rechazado") return "rechazado"
  if (estado === "cerrados" || estado === "cerrado" || estado === "cancelado") return "cerrado"
  if (estado === "") return "todos"
  return "abiertos"
}

/**
 * Contadores de la tira sobre la misma base de la lista, de modo que las
 * pestañas suman «Todos» (UIUX-112). Los cuatro subconjuntos son excluyentes:
 * `aprobadosAuto` va con «Autorizados» porque es el mismo desenlace, y
 * «Cerrados» toma el resto del total (cerrados y cancelados), que es
 * exactamente lo que devuelve el filtro `cerrados` de la consulta.
 */
export function ppaFlowCounts(stats: PpaStats | undefined): Record<PpaFlowTab, number | null> {
  if (!stats) return { abiertos: null, autorizado: null, rechazado: null, cerrado: null, todos: null }
  const abiertos = stats.pendientes
  const autorizado = stats.autorizados + stats.aprobadosAuto
  const rechazado = stats.rechazados
  const cerrado = Math.max(0, stats.total - abiertos - autorizado - rechazado)
  return { abiertos, autorizado, rechazado, cerrado, todos: abiertos + autorizado + rechazado + cerrado }
}
