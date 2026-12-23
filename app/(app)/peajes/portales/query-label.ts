import { monthFullLabel } from "@/lib/combustibles/control/view-helpers"
import type { QueryRow } from "@/lib/fleet/tolls/board"
import { NO_LOGIN, operators } from "@/lib/fleet/tolls/options"

export const operatorName = (account: string) => operators[account]?.[0] ?? account
export const isActive = (q: Pick<QueryRow, "status"> | undefined) => q?.status === "pending" || q?.status === "running"
export const queryTarget = (q: Pick<QueryRow, "month">) => (q.month ? monthFullLabel(q.month) : "Prueba de ingreso")

/** Cómo se nombra el estado de una consulta, igual en la grilla de meses, el historial y el detalle. */
export function queryState(q: QueryRow): { label: string; variant: "default" | "info" | "success" | "signal" | "danger" } {
  if (q.status === "pending") return { label: "En cola", variant: "default" }
  if (q.status === "running") return q.stopping ? { label: "Deteniendo", variant: "signal" } : { label: "Consultando", variant: "info" }
  if (q.status === "cancelled") return { label: "Cancelada", variant: "default" }
  if (q.status === "failed") return { label: q.coverage === NO_LOGIN ? "No pudo entrar" : "Falló", variant: "danger" }
  if (q.month === null) return { label: "Ingreso correcto", variant: "success" }
  return q.notices.length ? { label: "Con avisos", variant: "signal" } : { label: "Recibido", variant: "success" }
}
