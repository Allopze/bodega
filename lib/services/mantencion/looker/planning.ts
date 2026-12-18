import { equipmentText } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import { todayInChile } from "@/lib/utils"
import type { MantViewer } from "../access"
import { loadFleet, type FleetRow } from "../fleet"
import { queryFilters } from "./filters"
import { effectiveWorksiteIds } from "./resolve"
import { estimateNextDate } from "./planning-estimate"
import { planningStateOf } from "./planning-rules"
import { PLANNING_STATES, type CrossDimension, type LookerFilters, type PlanningData, type PlanningRow, type ResolvedCrossFilters } from "./types"

/**
 * Datos de la pestaña Planificación. `loadFleet` es la única fuente del estado de un equipo:
 * lecturas, última preventiva, intervalos y la próxima que calcula `equipmentStatus`.
 *
 * A = hito que tocaba al firmar la última mantención (guardado en `mant_record_milestones`, «tocaba a los»; el de la
 * declarada se mide contra sí misma), B = lectura real de esa mantención («se hizo a los»). El delta es A − B y los
 * faltantes son `status.remaining` (próxima − lectura actual). La próxima es el hito siguiente al cubierto (UI-PAN-6:
 * la pendiente se hace siempre). Con el hito por confirmar, A y el delta quedan vacíos —nunca un número calculado con la
 * regla vieja— y la fila lo dice; el estado sigue con la regla vieja marcada para que el equipo no desaparezca de la
 * lista. La fecha estimada (`planning-estimate.ts`) es una referencia y nunca cambia el estado.
 */

export { planningStateOf, remainingTone, timingText, timingTone, type PlanningTone } from "./planning-rules"

/** Lo que dibuja la pestaña, más las próximas sin fecha que el rango deja fuera (UI-PAN-1). */
/**
 * Con un estado elegido, cuántos equipos de la OTRA unidad están en ese mismo estado (con los mismos filtros). «Hoy»
 * cuenta las dos unidades juntas y su barra trae aquí sólo una: sin esto la lista se ve más corta que la cifra.
 */
export interface PlanningOtherUnit {
  unit: MantUnit
  count: number
}

export type PlanningTabData = PlanningData & { undated: number; otherUnit?: PlanningOtherUnit | null }

function signedPreventive(row: FleetRow) {
  if (row.status.lastPreventive?.origin !== "firmada") return undefined
  const last = row.status.lastPreventive
  return row.recentPreventives.find((item) => item.date === last.date && item.reading === last.reading) ?? row.recentPreventives[0]
}

export function toPlanningRow(row: FleetRow, period: { from: string; to: string }, today: string = todayInChile()): PlanningRow {
  const last = row.status.lastPreventive
  const signed = signedPreventive(row)
  const base = row.intervals.length ? row.intervals[0]! : null
  // El hito de la última mantención: el de la firmada (su `due`), o el de la declarada. Sin hito conocido = por confirmar.
  const covered = last ? (last.origin === "declarada" ? last.milestone ?? null : signed?.milestone ?? null) : null
  const programmed = last && covered !== null ? (last.origin === "declarada" ? covered : signed?.dueMilestone ?? covered) : null
  const milestoneToConfirm = !!last && covered === null
  const real = last?.reading ?? null
  const current = row.status.currentReading?.value ?? null
  const frequency = last?.intervalValue && last.intervalValue > 0 ? last.intervalValue : null
  const manual = signed?.milestoneBasis === "salto"
  const estimate = estimateNextDate({
    unit: row.unit,
    readings: row.readings,
    gps: row.gpsReading != null && row.gpsReadingAt ? { value: row.gpsReading, at: row.gpsReadingAt } : null,
    current: row.status.currentReading ? { value: row.status.currentReading.value, date: row.status.currentReading.date } : null,
    remaining: row.status.remaining,
    today,
  })
  return {
    vehicleId: row.vehicleId,
    code: row.code,
    plate: row.plate,
    label: equipmentText(row.code, row.plate),
    typeName: row.typeName,
    worksiteId: row.worksiteId,
    worksiteName: row.worksiteName,
    unit: row.unit,
    scheduleName: row.scheduleName,
    intervals: row.intervals,
    frequency,
    lastDate: last?.date ?? null,
    programmed,
    real,
    current,
    next: row.status.nextReading,
    delta: programmed != null && real != null ? programmed - real : null,
    remaining: row.status.remaining,
    base,
    state: row.status.state,
    declared: last?.origin === "declarada",
    evidence: last?.origin === "declarada" ? last.evidence?.trim() || null : null,
    manual,
    manualReason: manual ? signed?.milestoneReason?.trim() || signed?.manualScheduleReason?.trim() || null : null,
    covered,
    milestoneBasis: last?.origin === "declarada" ? null : signed?.milestoneBasis ?? null,
    milestoneToConfirm,
    outOfRange: !!last && (last.date < period.from || last.date > period.to),
    dailyUsage: estimate.dailyUsage,
    estimatedDate: estimate.estimatedDate,
    estimateNote: estimate.note,
  }
}

function sortPlanning(rows: PlanningRow[]): PlanningRow[] {
  return [...rows].sort((a, b) => {
    const left = a.remaining == null ? Number.POSITIVE_INFINITY : a.remaining
    const right = b.remaining == null ? Number.POSITIVE_INFINITY : b.remaining
    if (left !== right) return left - right
    return a.code.localeCompare(b.code, "es", { numeric: true })
  })
}

/** Vencida = ya superó la próxima mantención (`remaining ≤ 0`), la misma regla de la tira de cifras. */
export function isVencidaRow(row: Pick<PlanningRow, "remaining">): boolean {
  return row.remaining != null && row.remaining <= 0
}

/**
 * Rango de fechas de la URL: con `dateField=proxima` filtra por la fecha estimada y con `ultima` por la de la última
 * mantención. Con algún extremo activo, una fila sin esa fecha (sin lecturas, sin pauta, sin mantención) queda fuera:
 * no se puede decir que cae en el rango.
 *
 * Excepción (UI-PAN-1, respuesta mixta): con `proxima`, una VENCIDA entra siempre, tenga o no fecha estimada. Una
 * vencida no desaparece de la vista urgente por un atajo de fechas. Las próximas sin fecha sí quedan fuera y se
 * cuentan aparte (`countUndatedPlanning`).
 */
export function matchesDateRange(
  row: Pick<PlanningRow, "estimatedDate" | "lastDate" | "remaining">,
  filters: Pick<LookerFilters, "dateField" | "dateFrom" | "dateTo">,
): boolean {
  if (!filters.dateFrom && !filters.dateTo) return true
  if (filters.dateField !== "ultima" && isVencidaRow(row)) return true
  const date = filters.dateField === "ultima" ? row.lastDate : row.estimatedDate
  if (!date) return false
  if (filters.dateFrom && date < filters.dateFrom) return false
  if (filters.dateTo && date > filters.dateTo) return false
  return true
}

/**
 * Próximas sin fecha estimada que el rango deja fuera (UI-PAN-1): la fila «Sin fecha estimada (N)» bajo la tabla.
 * Sólo cuenta con `proxima` y un rango activo. Una vencida nunca cuenta aquí porque entra siempre, y un equipo sin
 * cálculo (sin pauta ni lectura) tampoco: no tiene próxima que estimar.
 */
export function countUndatedPlanning(
  allRows: readonly PlanningRow[],
  filters: Pick<LookerFilters, "dateField" | "dateFrom" | "dateTo" | "planningState">,
): number {
  if (!filters.dateFrom && !filters.dateTo) return 0
  if (filters.dateField === "ultima") return 0
  return allRows.filter((row) => !row.estimatedDate && row.remaining != null && !isVencidaRow(row)
    && (!filters.planningState || planningStateOf(row) === filters.planningState)).length
}

/**
 * De las filas de la unidad a lo que dibuja la pestaña. La tira de cifras (`counts`) se cuenta con todos los filtros
 * salvo `estado`, que es justamente lo que ella elige; la tabla y los gráficos, con todos.
 */
export function buildPlanningData(
  allRows: readonly PlanningRow[],
  filters: Pick<LookerFilters, "dateField" | "dateFrom" | "dateTo" | "planningState">,
  selectedId: string | null,
): PlanningData {
  let rows = allRows.filter((row) => matchesDateRange(row, filters))
  const counts = Object.fromEntries(PLANNING_STATES.map((state) => [state, 0])) as PlanningData["counts"]
  counts.total = rows.length
  for (const row of rows) counts[planningStateOf(row)] += 1
  if (filters.planningState) rows = rows.filter((row) => planningStateOf(row) === filters.planningState)
  return { rows: sortPlanning(rows), counts, selectedId }
}

/**
 * Filas de Planificación de la unidad de la pestaña, con los filtros efectivos. `ignore` permite que el bloque que
 * emitió un clic no se filtre a sí mismo.
 */
export async function loadPlanningData(
  viewer: MantViewer,
  filters: LookerFilters,
  cross: ResolvedCrossFilters,
  ignore: readonly CrossDimension[] = [],
): Promise<PlanningTabData> {
  const query = queryFilters(filters, cross, ignore)
  const scope = effectiveWorksiteIds(viewer, query.worksiteIds)
  const today = todayInChile()
  const fleet = await loadFleet({
    scope,
    today,
    ...(query.equipmentIds.length ? { vehicleIds: query.equipmentIds } : {}),
  })
  const rowsOf = (unit: MantUnit) => {
    const rows = fleet.filter((row) => row.unit === unit).map((row) => toPlanningRow(row, filters, today))
    if (!query.frequencies.length) return rows
    const allowed = new Set(query.frequencies)
    return rows.filter((row) => row.intervals.some((value) => allowed.has(value)))
  }
  const rows = rowsOf(filters.unit)
  const otherUnit = filters.planningState ? otherUnitInState(rowsOf(filters.unit === "km" ? "h" : "km"), filters) : null
  return { ...buildPlanningData(rows, filters, cross.equipment?.id ?? null), undated: countUndatedPlanning(rows, filters), otherUnit }
}

/** Los equipos de la otra unidad en el estado elegido, con las mismas fechas. `null` si no hay ninguno o no hay estado. */
export function otherUnitInState(
  rows: readonly PlanningRow[],
  filters: Pick<LookerFilters, "dateField" | "dateFrom" | "dateTo" | "planningState" | "unit">,
): PlanningOtherUnit | null {
  if (!filters.planningState) return null
  const count = buildPlanningData(rows, filters, null).rows.length
  return count > 0 ? { unit: filters.unit === "km" ? "h" : "km", count } : null
}
