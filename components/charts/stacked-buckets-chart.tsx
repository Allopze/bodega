"use client"

import type { ReactNode } from "react"
import { Bar, CartesianGrid, ComposedChart, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import {
  ChartActiveSync,
  ChartTooltipCard,
  ColumnHoverCursor,
  useActiveIndex,
  useChartMotion,
  useTooltipProps,
} from "@/components/ui/chart-interactions"
import { ChartDataTable, type ChartDataExcel } from "@/components/charts/chart-data-table"
import {
  InteractiveLegend,
  SERIES_FADE_CLASS,
  dimmedBarShape,
  emphasizedTick,
  useSeriesFocus,
  COUNT_DOMAIN,
  type LegendEntry,
} from "@/components/charts/chart-parts"
import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import { bucketLabel, type IndicatorGranularity } from "@/lib/indicators/period"
import { formatQty } from "@/lib/utils"

/**
 * Barras por balde (apiladas o una sola serie) y sus rótulos. Viven en `components/charts/` porque los
 * usan tanto los Indicadores del Panel (`app/(app)/mantencion/panel/indicators-charts.tsx`) como el
 * gráfico «Trabajos por tipo» del Historial: un componente de `components/` no importa desde `app/`.
 * Mismo código que tenía en `indicators-charts.tsx` (UI-HIS-14). Además de `StackedBucketsChart` se exportan sus
 * helpers (`withLabels`, `describePartial`, `formatDays`, `peakOf`…), que también usan los demás gráficos de ese archivo.
 */

export interface BucketPoint {
  /** Clave del balde: `YYYY-MM-DD` (día) o `YYYY-MM` (mes). */
  key: string
  /** El balde en curso: sus cifras valen sólo hasta hoy. */
  partial: boolean
}

export interface ChartCommon {
  granularity: IndicatorGranularity
  /** Ventana y alcance, tal como se dicen bajo el título: «1 sept 2026 al 13 nov 2026 · todas las faenas». */
  scopeNote: string
  /** Descarga de la tabla «Ver datos»; sólo con el permiso de exportar del módulo. */
  excel?: ChartDataExcel
}

/** «3 nov 2026» o «nov 2026»: el balde completo, para el tooltip y la tabla. */
export function bucketFullLabel(key: string, granularity: IndicatorGranularity): string {
  if (granularity === "month") return bucketLabel(key, "month")
  return `${bucketLabel(key, "day")} ${key.slice(0, 4)}`
}

/**
 * Rótulo corto del eje, único por balde (el eje X y el tooltip se indexan por él). En los meses el año va a dos
 * cifras («dic 25»): doce barras de «dic 2025» se pisaban en un eje de 440 px (UI-PAN-36).
 */
function axisLabel(key: string, granularity: IndicatorGranularity): string {
  if (granularity !== "month") return bucketLabel(key, granularity)
  const [month = "", year = ""] = bucketLabel(key, "month").split(" ")
  return `${month} ${year.slice(-2)}`
}

/** Los puntos con su rótulo de eje (único por balde): el eje X y el tooltip se indexan por él. */
export function withLabels<T extends BucketPoint>(data: T[], granularity: IndicatorGranularity): Array<T & { label: string }> {
  return data.map((point) => ({ ...point, label: axisLabel(point.key, granularity) }))
}

export function describePartial(points: BucketPoint[], granularity: IndicatorGranularity) {
  const partial = points.some((point) => point.partial)
  return partial ? ` · el ${granularity === "day" ? "último día" : "último mes"} es parcial` : ""
}

/**
 * El balde con el valor más alto de `pick`. Con empate no hay un «mayor» que nombrar: devuelve cuántos
 * baldes empatan (y ningún balde), para que el titular no corone a uno solo. El balde en curso
 * (`partial`) no compite: un mes a medias no es «el mes con más» (igual que en Indicadores GPS),
 * salvo que sea el único balde del rango.
 */
export function peakOf<T extends BucketPoint>(points: readonly T[], pick: (point: T) => number): { value: number; tied: number; point: T | null } {
  const closed = points.filter((point) => !point.partial)
  const candidates = closed.length > 0 ? closed : points
  const value = Math.max(0, ...candidates.map(pick))
  const leaders = candidates.filter((point) => pick(point) === value)
  return { value, tied: leaders.length, point: leaders.length === 1 ? leaders[0]! : null }
}

export const formatDays = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 1 })

// ── Barras por balde (apiladas o una sola serie) ───────────────────────────

interface StackSeries<K extends string> {
  key: K
  label: string
  color: string
}

export function StackedBucketsChart<K extends string>({
  title,
  source,
  describeSource = true,
  ariaLabel,
  series,
  data,
  granularity,
  scopeNote,
  excel,
  stacked,
  allowDecimals,
  headline,
}: ChartCommon & {
  title: string
  /** De dónde salen los datos («órdenes de trabajo»). */
  source: string
  /** Si la descripción del gráfico dice la fuente. Un gráfico que la lleva en «Ver datos» la calla aquí (UI-HIS-9). */
  describeSource?: boolean
  ariaLabel: string
  series: ReadonlyArray<StackSeries<K>>
  data: Array<BucketPoint & Record<K, number>>
  stacked: boolean
  allowDecimals?: boolean
  /** Cifra grande y su pie: de todo el rango o del balde apuntado. */
  headline: (at: (BucketPoint & Record<K, number>) | undefined, all: Array<BucketPoint & Record<K, number>>) => { value: ReactNode; caption: string }
}) {
  const motion = useChartMotion()
  const tooltip = useTooltipProps()
  const active = useActiveIndex()
  const focus = useSeriesFocus()

  if (!data.length || !data.some((point) => series.some((item) => point[item.key] > 0))) return null

  const rows = withLabels(data, granularity)
  const at = active.activeIndex === null ? undefined : data[Math.min(active.activeIndex, data.length - 1)]
  const atLabel = active.activeIndex === null ? undefined : rows[Math.min(active.activeIndex, rows.length - 1)]?.label
  const partialFrom = data.findIndex((point) => point.partial)
  const config = Object.fromEntries(series.map((item) => [item.key, { label: item.label, color: item.color }])) as ChartConfig
  const { value, caption } = headline(at, data)
  const legend: LegendEntry[] = series.map((item) => ({
    key: item.key,
    label: item.label,
    color: item.color,
    swatch: "box",
    value: at ? (allowDecimals ? formatDays(at[item.key]) : formatQty(at[item.key])) : undefined,
  }))
  const names = Object.fromEntries(series.map((item) => [item.key, item.label]))
  const lastIndex = series.length - 1
  // Sin la fuente en la descripción, va una vez a las notas de «Ver datos» (Metadatos del Excel), no repetida en el gráfico (UI-HIS-9).
  const tableExcel = describeSource || !excel ? excel : { ...excel, notes: [...(excel.notes ?? []), `Fuente: ${source}`] }

  return (
    <ChartFrame
      title={title}
      description={`${scopeNote}${describeSource ? ` · Fuente: ${source}` : ""}${describePartial(data, granularity)}`}
      headline={
        <>
          <ChartHeadlineValue>{value}</ChartHeadlineValue>
          <ChartHeadlineCaption>{caption}</ChartHeadlineCaption>
        </>
      }
    >
      <ChartContainer config={config} className={`h-52 w-full ${SERIES_FADE_CLASS}`} data-chart-kind="bars">
        <ComposedChart accessibilityLayer aria-label={ariaLabel} data={rows} margin={{ top: 12, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            fontSize={11}
            // Sin `interval={0}`: las etiquetas que no caben se omiten en vez de encimarse (UI-PAN-36).
            minTickGap={granularity === "day" ? 18 : 12}
            interval="preserveStartEnd"
            tick={emphasizedTick(atLabel)}
          />
          <ChartActiveSync labels={rows.map((point) => point.label)} onIndex={active.setActiveIndex} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            width={36}
            fontSize={11}
            allowDecimals={allowDecimals ?? false}
            {...(allowDecimals ? {} : { domain: COUNT_DOMAIN, tickCount: 5 })}
            tickFormatter={(tick: number) => (allowDecimals ? formatDays(tick) : formatQty(tick))}
          />
          <ChartTooltip
            {...tooltip}
            cursor={<ColumnHoverCursor />}
            content={
              <ChartTooltipCard
                names={names}
                labelFormatter={(label) => {
                  const point = rows.find((row) => row.label === String(label))
                  return point ? `${bucketFullLabel(point.key, granularity)}${point.partial ? " (parcial)" : ""}` : String(label)
                }}
              />
            }
          />
          {series.map((item, index) => (
            <Bar
              key={item.key}
              dataKey={item.key}
              name={item.label}
              fill={item.color}
              {...(stacked ? { stackId: "stack" } : {})}
              {...(!stacked || index === lastIndex ? { radius: [4, 4, 0, 0] as [number, number, number, number] } : {})}
              maxBarSize={granularity === "day" ? 18 : 44}
              shape={dimmedBarShape(item.key, active.activeIndex, focus.focusedKey, partialFrom)}
              {...motion}
            />
          ))}
        </ComposedChart>
      </ChartContainer>
      {series.length > 1 && <InteractiveLegend entries={legend} focus={focus} label={`Series: ${title}`} />}
      <ChartDataTable
        caption={title}
        headers={["Período", ...series.map((item) => item.label)]}
        rows={data.map((point) => [
          `${bucketFullLabel(point.key, granularity)}${point.partial ? " (parcial)" : ""}`,
          ...series.map((item) => (allowDecimals ? formatDays(point[item.key]) : point[item.key])),
        ])}
        excel={tableExcel}
      />
    </ChartFrame>
  )
}
