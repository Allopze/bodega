/**
 * Agregados del Panel sobre los trabajos (puros): totales por tipo, días en taller, horas, faenas y equipos con correctivas.
 * La serie por tipo mide la ventana del gráfico; las cifras, el período.
 */
import { bucketKey, isPartialBucket, listBuckets, type ChartWindow } from "@/lib/indicators/period"
import type { ActionTypeOrUnknown } from "@/lib/mantencion/action-type"
import type { MaintenanceWorkRow, WorkSource } from "./common"

export interface WorkTypeSeriesPoint {
  key: string
  partial: boolean
  preventiva: number
  correctiva: number
  predictiva: number
  sin_clasificar: number
}

export interface WorksiteWorkRow {
  /** Id de la faena o `__sin_faena__`. */
  key: string
  name: string
  worksiteId: string | null
  count: number
  correctives: number
  /** Suma de días en taller de los trabajos que los traen. */
  workshopDays: number
  laborHours: number
}

export interface CorrectiveEquipmentRow {
  vehicleId: string
  label: string
  count: number
}

export interface MaintenanceWorkSummary {
  total: number
  byType: Record<ActionTypeOrUnknown, number>
  /** Trabajos con tipo definido: la base del % de correctivas (los «sin clasificar» van aparte). */
  classified: number
  /** `null` sin trabajos clasificados: no hay porcentaje que inventar. */
  correctivePercent: number | null
  bySource: Record<WorkSource, number>
  workshopDays: { total: number; withData: number; withoutData: number; inWorkshop: number }
  /**
   * Días en taller del período, acotados al último día del período (UI-PAN-8): la cifra que el Panel pone junto a
   * «Días fuera de servicio». `null` = ningún trabajo del período trae días calculables.
   */
  workshopDaysInPeriod: number | null
  laborHours: { total: number; withData: number; withoutData: number }
  external: number
  series: WorkTypeSeriesPoint[]
  byWorksite: WorksiteWorkRow[]
  topCorrective: CorrectiveEquipmentRow[]
}

export const SIN_FAENA_KEY = "__sin_faena__"
export const SIN_FAENA_LABEL = "Sin faena"

const round1 = (value: number) => Math.round(value * 10) / 10
const emptyByType = (): Record<ActionTypeOrUnknown, number> => ({ preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 0 })

/**
 * Agrega los trabajos. Las cifras (totales, por faena, equipos) miden el período `[from, to]`; la serie por
 * tipo mide la ventana del gráfico (`chart`, que contiene al período), igual que el resto del Panel.
 */
export function summarizeMaintenanceWork(
  rows: readonly MaintenanceWorkRow[],
  query: { from: string; to: string; chart: ChartWindow | { from: string; to: string; granularity: "day" | "month" }; today: string },
  topLimit = 50,
  topMin = 2,
): MaintenanceWorkSummary {
  const { chart, today } = query
  const inPeriod = rows.filter((row) => row.date >= query.from && row.date <= query.to)
  const byType = emptyByType()
  const bySource: Record<WorkSource, number> = { historial: 0, ot: 0, registro: 0 }
  const days = { total: 0, withData: 0, withoutData: 0, inWorkshop: 0 }
  let daysInPeriod = 0
  let daysInPeriodWithData = 0
  const hours = { total: 0, withData: 0, withoutData: 0 }
  let external = 0
  const sites = new Map<string, WorksiteWorkRow>()
  const equipment = new Map<string, CorrectiveEquipmentRow>()

  for (const row of inPeriod) {
    byType[row.actionType] += 1
    bySource[row.source] += 1
    if (row.workshopDays === null) days.withoutData += 1
    else { days.withData += 1; days.total += row.workshopDays }
    if (row.workshopDaysInPeriod !== null && row.workshopDaysInPeriod !== undefined) {
      daysInPeriod += row.workshopDaysInPeriod
      daysInPeriodWithData += 1
    }
    if (row.inWorkshop) days.inWorkshop += 1
    if (row.laborHours === null) hours.withoutData += 1
    else { hours.withData += 1; hours.total += row.laborHours }
    if (row.external) external += 1

    const key = row.worksiteId ?? SIN_FAENA_KEY
    const site = sites.get(key) ?? { key, name: row.worksiteName ?? SIN_FAENA_LABEL, worksiteId: row.worksiteId, count: 0, correctives: 0, workshopDays: 0, laborHours: 0 }
    site.count += 1
    if (row.actionType === "correctiva") site.correctives += 1
    site.workshopDays += row.workshopDays ?? 0
    site.laborHours += row.laborHours ?? 0
    sites.set(key, site)

    if (row.actionType === "correctiva" && row.vehicleId) {
      const item = equipment.get(row.vehicleId) ?? { vehicleId: row.vehicleId, label: row.equipmentLabel, count: 0 }
      item.count += 1
      equipment.set(row.vehicleId, item)
    }
  }

  const classified = byType.preventiva + byType.correctiva + byType.predictiva

  const keys = listBuckets(chart.from, chart.to, chart.granularity)
  const points = new Map<string, WorkTypeSeriesPoint>(keys.map((key) => [key, {
    key, preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 0,
    partial: isPartialBucket(key, chart.granularity, today) && chart.to >= today,
  }]))
  for (const row of rows) {
    if (row.date < chart.from || row.date > chart.to) continue
    const point = points.get(bucketKey(row.date, chart.granularity))
    if (point) point[row.actionType] += 1
  }

  return {
    total: inPeriod.length,
    byType,
    classified,
    correctivePercent: classified > 0 ? (byType.correctiva / classified) * 100 : null,
    bySource,
    workshopDays: { ...days, total: round1(days.total) },
    workshopDaysInPeriod: daysInPeriodWithData > 0 ? round1(daysInPeriod) : null,
    laborHours: { ...hours, total: round1(hours.total) },
    external,
    series: keys.map((key) => points.get(key)!),
    byWorksite: [...sites.values()]
      .map((site) => ({ ...site, workshopDays: round1(site.workshopDays), laborHours: round1(site.laborHours) }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "es")),
    topCorrective: [...equipment.values()]
      .filter((item) => item.count >= topMin)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"))
      .slice(0, topLimit),
  }
}
