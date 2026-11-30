/**
 * Registros preventivos y correctivos del Panel por balde de la ventana de los gráficos, y el total preventivo del período
 * contra el anterior. Una sola consulta (`loadRecordSeries`) que se reparte en JS.
 */
import { bucketKey, isPartialBucket, listBuckets } from "@/lib/indicators/period"
import { todayInChile } from "@/lib/utils"
import type { MantViewer } from "../access"
import { loadRecordSeries } from "../panel"
import type { MantIndicatorQuery } from "./shared"

export interface RecordSeriesPoint {
  key: string
  preventive: number
  corrective: number
  partial: boolean
}

export interface RecordIndicators {
  points: RecordSeriesPoint[]
  preventive: number
  preventivePrevious: number
}

/**
 * Registros preventivos vs correctivos por balde de la ventana de los gráficos (`query.chart`), y total
 * preventivo del período contra el anterior (`query.from/to` y `query.previous`).
 *
 * Una sola consulta: se trae por día la unión de la ventana del gráfico y del período anterior (la ventana
 * siempre contiene al período) y se reparte en JS: los baldes del gráfico, el total del período y el del
 * anterior. Tres consultas por rango harían lo mismo con más idas a la base.
 */
export async function loadRecordIndicators(viewer: MantViewer, query: MantIndicatorQuery): Promise<RecordIndicators> {
  const today = query.today ?? todayInChile()
  const { chart } = query
  const unionFrom = [chart.from, query.previous.from, query.from].reduce((min, value) => (value < min ? value : min))
  const unionTo = chart.to > query.to ? chart.to : query.to
  const rows = await loadRecordSeries(viewer, { from: unionFrom, to: unionTo, granularity: "day", worksiteId: query.worksiteId })
  const keys = listBuckets(chart.from, chart.to, chart.granularity)
  const points = new Map<string, RecordSeriesPoint>(
    keys.map((key) => [key, { key, preventive: 0, corrective: 0, partial: isPartialBucket(key, chart.granularity, today) && chart.to >= today }]),
  )
  let preventive = 0
  let preventivePrevious = 0
  for (const row of rows) {
    // `bucket` es el día (`YYYY-MM-DD`) de la fecha de trabajo.
    if (row.bucket >= chart.from && row.bucket <= chart.to) {
      const point = points.get(bucketKey(row.bucket, chart.granularity))
      if (point) point[row.kind === "P" ? "preventive" : "corrective"] += row.n
    }
    if (row.kind !== "P") continue
    if (row.bucket >= query.from && row.bucket <= query.to) preventive += row.n
    if (row.bucket >= query.previous.from && row.bucket <= query.previous.to) preventivePrevious += row.n
  }
  return { points: keys.map((key) => points.get(key)!), preventive, preventivePrevious }
}
