export const PERMIT_QUICK_FILTERS = ["all", "active", "pending", "isolations", "suspended"] as const

export type PermitQuickFilter = typeof PERMIT_QUICK_FILTERS[number]

export interface PermitQuickFilterItem {
  status: string
  openIsolationCount: number
  /** Acuses pendientes de la cuadrilla: es trabajo que alguien debe hacer. */
  acknowledgedCount?: number
  crewCount?: number
}

export const PERMIT_QUICK_FILTER_LABELS: Record<PermitQuickFilter, string> = {
  all: "Todos los permisos",
  active: "Vigentes en terreno",
  pending: "Esperando aprobación",
  isolations: "Con energías bloqueadas",
  suspended: "Suspendidos",
}

export function isPermitQuickFilter(value: string | null | undefined): value is PermitQuickFilter {
  return typeof value === "string" && (PERMIT_QUICK_FILTERS as readonly string[]).includes(value)
}

export function matchesPermitQuickFilter(item: PermitQuickFilterItem, filter: PermitQuickFilter) {
  if (filter === "all") return true
  if (filter === "active") return item.status === "active"
  if (filter === "pending") return item.status === "pending_approval"
  if (filter === "isolations") return item.openIsolationCount > 0
  return item.status === "suspended"
}

/**
 * «Requiere tu atención» (TB5): lo que está esperando una decisión o un acuse.
 * Se calcula sobre el alcance ya resuelto por el servidor, así que el contador y
 * las filas cuadran.
 */
export function permitNeedsAttention(item: PermitQuickFilterItem): boolean {
  if (item.status === "pending_approval" || item.status === "suspended") return true
  if (item.status === "active" && item.openIsolationCount > 0) return true
  if (item.status === "active" && item.crewCount != null && item.acknowledgedCount != null) {
    return item.acknowledgedCount < item.crewCount
  }
  return false
}
