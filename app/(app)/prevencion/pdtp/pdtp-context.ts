import { codeYear } from "@/lib/utils"
import type { MonthlyTrendData } from "./pdtp-dashboard-charts"

export interface PdtpListQuery {
  hoja?: string
  faena?: string
  vista?: string
  anio?: string
  /** Mes (1-12) con que la ficha abre «Cerrar mes»: lo usa «Volver a cerrar» tras una reapertura. */
  cerrarMes?: number
}

export interface PdtpActivitiesQuery extends PdtpListQuery {
  programa: string
  estado?: string
  mes?: number
  semana?: number
  /** Id de `pdtp_objectives`. Sin objetivos en el programa, este filtro no aplica. */
  objetivo?: string
  /** `"yo"`: sólo las actividades asignadas nominalmente a quien mira. */
  asignado?: string
  /** Id de `pdtp_activities`: la tabla muestra sólo esa actividad. */
  actividad?: string
}

export function resolvePdtpYear(value: string | undefined, currentYear = codeYear()): number {
  const year = Number(value)
  return Number.isInteger(year) && year >= 2024 && year <= 2100 ? year : currentYear
}

/** El mes que pide `?cerrarMes=`, o `null` si no viene o no es un mes. */
export function parsePdtpCloseMonth(value: string | string[] | undefined): number | null {
  const month = Number(Array.isArray(value) ? value[0] : value)
  return Number.isInteger(month) && month >= 1 && month <= 12 ? month : null
}

export function buildPdtpProgramHref(programId: string, query: PdtpListQuery): string {
  const params = new URLSearchParams()
  if (query.hoja) params.set("hoja", query.hoja)
  if (query.faena) params.set("faena", query.faena)
  if (query.vista) params.set("vista", query.vista)
  if (query.cerrarMes) params.set("cerrarMes", String(query.cerrarMes))
  const search = params.toString()
  return `/prevencion/pdtp/${programId}${search ? `?${search}` : ""}`
}

/** Conserva el contexto de trabajo cuando una corrección abre el editor PDTP. */
export function buildPdtpActivitiesHref(query: PdtpActivitiesQuery): string {
  const params = new URLSearchParams({ programa: query.programa })
  if (query.hoja) params.set("hoja", query.hoja)
  if (query.faena) params.set("faena", query.faena)
  if (query.vista) params.set("vista", query.vista)
  if (query.anio) params.set("anio", query.anio)
  if (query.estado && query.estado !== "all") params.set("estado", query.estado)
  if (query.mes) params.set("mes", String(query.mes))
  if (query.semana) params.set("semana", String(query.semana))
  if (query.objetivo) params.set("objetivo", query.objetivo)
  if (query.asignado) params.set("asignado", query.asignado)
  if (query.actividad) params.set("actividad", query.actividad)
  return `/prevencion/pdtp/actividades?${params}`
}

/** Evita redirecciones abiertas al volver desde el editor al visor transversal. */
export function resolvePdtpActivitiesReturnHref(value: string | undefined): string | undefined {
  if (!value) return undefined
  const url = new URL(value, "https://chome.local")
  return url.origin === "https://chome.local" && url.pathname === "/prevencion/pdtp/actividades"
    ? `${url.pathname}${url.search}`
    : undefined
}

export function resolveSelectedWorksiteId(
  requestedWorksiteId: string | undefined,
  worksites: Array<{ id: string }>,
): string | undefined {
  if (requestedWorksiteId && worksites.some((worksite) => worksite.id === requestedWorksiteId)) {
    return requestedWorksiteId
  }
  return worksites.length === 1 ? worksites.at(0)?.id : undefined
}

/**
 * Aviso cuando `?faena=` pide una faena que no se puede mostrar: sin él se veía
 * otra sin saberlo. Nunca nombra la pedida.
 */
export function pdtpWorksiteNotice(
  requested: string | undefined,
  selected: string | undefined,
  worksites: Array<{ id: string; name: string }>,
  scope: string[] | "all",
): string | null {
  if (!requested || worksites.some((worksite) => worksite.id === requested)) return null
  const reason = scope === "all" || scope.includes(requested)
    ? "La faena pedida no está en este programa"
    : "No tienes acceso a la faena pedida"
  const name = worksites.find((worksite) => worksite.id === selected)?.name
  return name ? `${reason}: ves ${name}.` : `${reason}.`
}

/**
 * Faenas elegibles en la ficha del programa: las operativas y, cuando el año
 * está por cerrarse, las dadas de baja que todavía deben meses (decisión
 * 2026-09-26). Sin esto, esos meses no se podrían cerrar desde ninguna parte y
 * el año quedaría bloqueado. Nunca amplía el alcance del usuario.
 */
export function withYearCloseDeactivatedWorksites<T extends { id: string; name: string; code: string }>(
  worksites: T[],
  missing: Array<{ worksiteId: string; worksiteName: string; worksiteCode?: string; deactivated?: true }> | null | undefined,
  scope: string[] | "all",
): Array<T | { id: string; name: string; code: string }> {
  const extra = (missing ?? [])
    .filter((row) => row.deactivated && (scope === "all" || scope.includes(row.worksiteId)))
    .filter((row) => !worksites.some((worksite) => worksite.id === row.worksiteId))
    .map((row) => ({ id: row.worksiteId, name: `${row.worksiteName} (dada de baja)`, code: row.worksiteCode ?? "" }))
  return [...worksites, ...extra]
}

const MONTH_NAMES = [
  "Ene", "Feb", "Mar", "Abr", "May", "Jun",
  "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
]

/** Un mes de `PdtpComplianceIndicators.monthly` (fracción 0–1, `null` sin plan). */
export interface PdtpMonthlyIndicator {
  month: number
  planned: number
  executed: number
  percent: number | null
}

/**
 * Serie mensual del tablero. Un mes sin actividades programadas no tiene
 * cumplimiento que medir: su % es `null` (un hueco, «sin plan»), no 0 %. Un 0 %
 * dice «había plan y no se hizo nada», que es una acusación distinta.
 */
export function buildPdtpMonthlyTrend(monthly: readonly PdtpMonthlyIndicator[]): MonthlyTrendData[] {
  return monthly.map((m) => ({
    monthName: MONTH_NAMES[m.month - 1] ?? `M${m.month}`,
    scheduled: m.planned,
    executed: m.executed,
    compliancePercent: m.percent !== null ? Math.round(m.percent * 100) : null,
  }))
}
