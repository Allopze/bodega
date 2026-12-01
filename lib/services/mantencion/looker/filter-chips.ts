import { formatDate } from "@/lib/utils"
import { monthLabel } from "./filters"
import type { FilterChip, LookerFilters, LookerOptions, PlanningState, ResolvedCrossFilters } from "./types"

/** Chips de la barra de filtros del tablero Looker. Módulo PURO. */

/**
 * Chip del Panel. `inBar` (contrato de `ActiveFilterChip`): el valor ya se lee por su nombre en un control visible de la
 * barra, así que «Filtros activos» no lo repite; sigue contando como filtro (activa «Borrar filtros»).
 */
export type PanelFilterChip = FilterChip & { inBar?: boolean }

function unique(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => !!value))]
}

/**
 * Valores que reflejan los controles de faena, equipo y frecuencia de la barra. Un clic en un gráfico (`x_*`) también
 * los mueve: el equipo deriva su faena y su frecuencia, y el control los muestra aunque el filtro viva en su `x_*`.
 * Una sola fuente para la barra y para los chips, de modo que lo que el control muestra y lo que el chip omite coincidan.
 */
export function barControlValues(
  filters: Pick<LookerFilters, "worksiteIds" | "equipmentIds" | "frequencies">,
  cross: ResolvedCrossFilters,
): { worksites: string[]; equipment: string[]; frequencies: string[] } {
  return {
    worksites: unique([
      ...filters.worksiteIds,
      cross.worksite?.id,
      cross.equipment?.worksiteId,
      cross.work?.worksiteId,
      cross.check?.worksiteId,
    ]),
    equipment: unique([...filters.equipmentIds, cross.equipment?.id]),
    frequencies: unique([
      ...filters.frequencies.map(String),
      cross.equipment?.frequency ? String(cross.equipment.frequency) : undefined,
    ]),
  }
}

/**
 * La frecuencia es un control de la barra en Correctivo y Preventivo. En Planificación vive en «Más filtros» (hoja
 * cerrada) y «Hoy» no la usa: allí su chip sigue en «Filtros activos».
 */
export function frequencyInBar(tab: LookerFilters["tab"]): boolean {
  return tab !== "planificacion" && tab !== "hoy"
}

/** «Pacífico (inactiva)»: una faena cerrada con historial se rotula así, como en Hoy (UI-PAN-20). */
export function worksiteLabel(site: { name: string; isActive?: boolean }): string {
  return site.isActive === false ? `${site.name} (inactiva)` : site.name
}

export const PLANNING_STATE_LABEL: Record<PlanningState, string> = {
  vencida: "Vencidas",
  proxima: "Próximas",
  al_dia: "Al día",
  sin_dato: "Sin próxima calculada",
}

/** «Próxima mantención: hasta 27-12-2026», «Última mantención: 01-06-2026 al 30-09-2026». */
export function dateRangeChipValue(filters: Pick<LookerFilters, "dateField" | "dateFrom" | "dateTo">): string | null {
  const { dateFrom, dateTo } = filters
  if (!dateFrom && !dateTo) return null
  const range = dateFrom && dateTo
    ? `${formatDate(dateFrom)} al ${formatDate(dateTo)}`
    : dateFrom ? `desde ${formatDate(dateFrom)}` : `hasta ${formatDate(dateTo!)}`
  return range
}

/**
 * Chips de la barra. Un valor manual y su equivalente cruzado se muestran una sola vez.
 *
 * Marcan `inBar` los filtros manuales de faena, equipo y frecuencia cuyo control los nombra: es el caso cuando el control
 * tiene exactamente ese valor y la opción existe (con varios dice «2 seleccionados» y con un id que ya no está entre las
 * opciones diría el id crudo; ahí los chips son lo que explica el filtro). Los filtros cruzados (un clic en un gráfico), el
 * estado y la fecha de Planificación, que no tienen control a la vista, quedan sin marca.
 */
export function filterChips(filters: LookerFilters, options: LookerOptions, cross: ResolvedCrossFilters): PanelFilterChip[] {
  const chips: PanelFilterChip[] = []
  const seen = new Set<string>()
  const push = (chip: PanelFilterChip, dedupeKey: string) => {
    if (seen.has(dedupeKey)) return
    seen.add(dedupeKey)
    chips.push(chip)
  }
  // Un id que ya no está entre las opciones (faena cerrada, equipo dado de baja) no se muestra crudo: se dice que está
  // inactivo (UI-PAN-25).
  const worksiteName = (id: string) => {
    const site = options.worksites.find((item) => item.id === id)
    return site ? worksiteLabel(site) : "Faena inactiva"
  }
  const equipmentLabel = (id: string) => options.equipment.find((equipment) => equipment.id === id)?.label ?? "Equipo inactivo"

  const shown = barControlValues(filters, cross)
  const named = (values: string[], value: string, known: boolean): { inBar?: true } =>
    known && values.length === 1 && values[0] === value ? { inBar: true } : {}

  for (const id of filters.worksiteIds) {
    const known = options.worksites.some((site) => site.id === id)
    push({ key: `faena:${id}`, label: "Faena", value: id, displayValue: worksiteName(id), param: "faena", ...named(shown.worksites, id, known) }, `faena:${id}`)
  }
  for (const id of filters.equipmentIds) {
    const known = options.equipment.some((equipment) => equipment.id === id)
    push({ key: `equipo:${id}`, label: "Equipo", value: id, displayValue: equipmentLabel(id), param: "equipo", ...named(shown.equipment, id, known) }, `equipo:${id}`)
  }
  for (const value of filters.frequencies) {
    const option = options.frequencies.find((frequency) => frequency.value === value)
    const label = option?.label ?? String(value)
    const inBar = frequencyInBar(filters.tab) ? named(shown.frequencies, String(value), !!option) : {}
    push({ key: `frecuencia:${value}`, label: "Frecuencia", value: String(value), displayValue: label, param: "frecuencia", ...inBar }, `frecuencia:${value}`)
  }
  if (filters.tab === "planificacion") {
    if (filters.planningState) {
      push({ key: `estado:${filters.planningState}`, label: "Estado", value: filters.planningState, displayValue: PLANNING_STATE_LABEL[filters.planningState], param: "estado" }, "estado")
    }
    const range = dateRangeChipValue(filters)
    if (range) {
      push({
        key: "fecha",
        label: filters.dateField === "ultima" ? "Última mantención" : "Próxima mantención",
        value: range,
        displayValue: range,
        // Quitar el chip suelta los dos extremos y `fecha` (ver `removeChipHref`).
        param: filters.dateTo ? "fecha_hasta" : "fecha_desde",
      }, "fecha")
    }
  }
  if (cross.equipment && !cross.equipment.derivedFrom) {
    const shown = cross.equipment.plate && cross.equipment.plate !== cross.equipment.code ? cross.equipment.plate : cross.equipment.code
    push({ key: `x_equipo:${cross.equipment.id}`, label: cross.equipment.plate ? "Patente" : "Código", value: cross.equipment.id, displayValue: shown, param: "x_equipo" }, `equipo:${cross.equipment.id}`)
  }
  if (cross.work) {
    push({ key: `x_ot:${cross.work.id}`, label: cross.work.id.startsWith("ot:") ? "OT" : "Trabajo", value: cross.work.id, displayValue: cross.work.label, param: "x_ot" }, `work:${cross.work.id}`)
  }
  if (cross.check) {
    push({ key: `x_check:${cross.check.id}`, label: "Mantención", value: cross.check.id, displayValue: cross.check.label, param: "x_check" }, `check:${cross.check.id}`)
  }
  if (cross.conductor) {
    push({ key: `x_conductor:${cross.conductor.key}`, label: "Conductor", value: cross.conductor.key, displayValue: cross.conductor.label, param: "x_conductor" }, `conductor:${cross.conductor.key}`)
  }
  if (cross.month) {
    push({ key: `x_mes:${cross.month.key}`, label: "Mes", value: cross.month.key, displayValue: monthLabel(cross.month.key), param: "x_mes" }, `mes:${cross.month.key}`)
  }
  if (cross.worksite) {
    push({ key: `x_faena:${cross.worksite.id}`, label: "Faena", value: cross.worksite.id, displayValue: cross.worksite.name, param: "x_faena" }, `faena:${cross.worksite.id}`)
  }
  if (cross.mechanic) {
    push({ key: `x_mecanico:${cross.mechanic.key}`, label: "Mecánico", value: cross.mechanic.key, displayValue: cross.mechanic.label, param: "x_mecanico" }, `mechanic:${cross.mechanic.key}`)
  }
  return chips
}
