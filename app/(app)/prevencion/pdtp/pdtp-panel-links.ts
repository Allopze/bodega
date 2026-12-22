import type { PdtpPeriod } from "@/lib/services/pdtp/period"

export function pdtpPanelActivitiesHref(programId: string, year: number, worksiteId: string | undefined, view: "semana" | "anual", status?: string, period?: PdtpPeriod): string {
  const params = new URLSearchParams({ programa: programId, anio: String(year), vista: view })
  if (worksiteId) params.set("faena", worksiteId)
  if (status) params.set("estado", status)
  if (period) {
    params.set("mes", String(period.month))
    params.set("semana", String(period.week))
  }
  return `/prevencion/pdtp/actividades?${params}`
}

/**
 * Destino de cada tarjeta del panel. La regla: la lista que se abre cuadra con el número de la tarjeta o, al menos,
 * no lo contradice.
 */
export function pdtpPanelKpiHrefs({ programId, year, worksiteId, period, zeroActivities }: {
  programId: string
  year: number
  worksiteId: string | undefined
  period: PdtpPeriod
  zeroActivities: number
}) {
  const actions = new URLSearchParams({ programa: programId, anio: String(year) })
  if (worksiteId) actions.set("faena", worksiteId)
  actions.set("estado", "abiertas")
  return {
    // Cuenta el año: en la lista `estado=executed` significa «ejecutada este mes».
    executed: pdtpPanelActivitiesHref(programId, year, worksiteId, "anual"),
    // Anual: la semanal sólo muestra lo de esta semana y lo atrasado.
    pending: pdtpPanelActivitiesHref(programId, year, worksiteId, "anual", zeroActivities > 0 ? "en_cero" : undefined, period),
    // La semanal es la vista de trabajo de una faena; sin faena elegida puede pedir que se elija una.
    overdue: pdtpPanelActivitiesHref(programId, year, worksiteId, worksiteId ? "semana" : "anual", "overdue", period),
    actions: `/prevencion/pdtp/acciones?${actions}`,
  }
}
