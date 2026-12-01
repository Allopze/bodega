"use client"

import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import {
  ChartActiveSync,
  ChartTooltipCard,
  ColumnHoverCursor,
  seriesOpacity,
  useActiveIndex,
  useChartMotion,
  useTooltipProps,
} from "@/components/ui/chart-interactions"
import { ChartDataTable } from "@/components/charts/chart-data-table"
import {
  InteractiveLegend,
  SERIES_FADE_CLASS,
  activeDotFor,
  dimmedBarShape,
  emphasizedTick,
  partialTailLineShape,
  useSeriesFocus,
  COUNT_DOMAIN,
  type LegendEntry,
} from "@/components/charts/chart-parts"
import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import {
  StackedBucketsChart,
  bucketFullLabel,
  describePartial,
  formatDays,
  peakOf,
  withLabels,
  type BucketPoint,
  type ChartCommon,
} from "@/components/charts/stacked-buckets-chart"
import { ongoingAbovePeak, ongoingPeakClause } from "@/lib/indicators/peak"
import { CHART_COLORS } from "@/lib/chart-palette"
import { formatPercent, formatQty } from "@/lib/utils"
import { plural } from "@/lib/mantencion/format"
import { enoughSample } from "./indicators-sections/shared"

// Reexports: `bucketFullLabel`, `peakOf`, `BucketPoint` y `StackedBucketsChart` siguen saliendo de aquí
// (los consumen `reporte-equipos-charts.tsx` y los tests). `WorkTypeChart` vive en `components/charts/`.
export { bucketFullLabel, peakOf, StackedBucketsChart, type BucketPoint } from "@/components/charts/stacked-buckets-chart"
export { WorkTypeChart, type WorkTypePoint } from "@/components/charts/work-type-chart"

/**
 * Gráficos de los Indicadores de mantención. Los de recharts que dibujan aquí se cargan diferido
 * (`indicators-charts-lazy.tsx`); la página nunca importa este archivo de forma estática. Las barras
 * por balde (`StackedBucketsChart`) y «Trabajos por tipo» viven en `components/charts/` (UI-HIS-14).
 *
 * Cada gráfico devuelve `null` sin datos (su `ChartSlot` se oculta) y declara una sola unidad
 * por eje (A5b): OT, registros y días-equipo nunca comparten escala.
 */

// ── (b) Reparación vs mantención ───────────────────────────────────────────

export interface WorkOrderMixPoint extends BucketPoint {
  repairOnly: number
  maintenanceOnly: number
  both: number
}

const MIX_SERIES = [
  { key: "repairOnly", label: "Reparación", color: CHART_COLORS.blue },
  { key: "maintenanceOnly", label: "Mantención", color: CHART_COLORS.brand },
  { key: "both", label: "Reparación y mantención", color: CHART_COLORS.amber },
] as const

export function WorkOrderMixChart(props: ChartCommon & { data: WorkOrderMixPoint[] }) {
  return (
    <StackedBucketsChart
      {...props}
      // La base va en el título (crítica 2026-12-01, R6): tres gráficos de «Hoy» responden «¿qué parte es correctiva?»
      // sobre bases distintas (OT creadas, trabajos del historial, registros firmados) y cada uno dice la suya.
      title="Reparación y mantención en las OT creadas"
      source="órdenes de trabajo creadas"
      describeSource={false}
      ariaLabel="Órdenes de trabajo creadas por período, reparación y mantención apiladas"
      series={MIX_SERIES}
      stacked
      headline={(at, all) => {
        const rows = at ? [at] : all
        const total = rows.reduce((sum, point) => sum + point.repairOnly + point.maintenanceOnly + point.both, 0)
        const repairs = rows.reduce((sum, point) => sum + point.repairOnly + point.both, 0)
        const when = at ? `, ${bucketFullLabel(at.key, props.granularity)}` : ""
        // Con pocas OT el porcentaje no se publica (DESIGN.md: una tasa nunca va sin su `n` ni con muestra chica).
        if (!enoughSample(total)) return { value: "—", caption: `datos insuficientes para un porcentaje (${plural(total, "OT creada", "OT creadas")}${when})` }
        return {
          value: formatPercent((repairs / total) * 100, 0),
          caption: `de las OT creadas son reparaciones (${formatQty(repairs)} de ${formatQty(total)}${when})`,
        }
      }}
    />
  )
}

// ── (d) Registros preventivos vs correctivos ───────────────────────────────

export interface RecordsPoint extends BucketPoint {
  preventive: number
  corrective: number
}

const RECORD_SERIES = [
  { key: "preventive", label: "Preventivos", color: CHART_COLORS.brand },
  { key: "corrective", label: "Correctivos", color: CHART_COLORS.blue },
] as const

export function RecordsKindChart(props: ChartCommon & { data: RecordsPoint[] }) {
  return (
    <StackedBucketsChart
      {...props}
      title="Registros firmados: preventivos y correctivos"
      source="registros firmados vigentes"
      describeSource={false}
      ariaLabel="Registros firmados por período, preventivos y correctivos apilados"
      series={RECORD_SERIES}
      stacked
      headline={(at, all) => {
        const rows = at ? [at] : all
        const preventive = rows.reduce((sum, point) => sum + point.preventive, 0)
        const corrective = rows.reduce((sum, point) => sum + point.corrective, 0)
        const total = preventive + corrective
        // El titular no repite el tile «Registros preventivos»: dice qué parte del trabajo firmado fue correctivo.
        const when = at ? `, ${bucketFullLabel(at.key, props.granularity)}` : ""
        if (!enoughSample(total)) return { value: "—", caption: `datos insuficientes para un porcentaje (${plural(total, "registro", "registros")}${when})` }
        return {
          value: formatPercent((corrective / total) * 100, 0),
          caption: `de los registros firmados fueron correctivos (${formatQty(corrective)} de ${formatQty(total)}${when})`,
        }
      }}
    />
  )
}

// ── (f) Días fuera de servicio ─────────────────────────────────────────────

export interface OutOfServicePoint extends BucketPoint {
  days: number
}

const DAYS_SERIES = [{ key: "days", label: "Días fuera de servicio", color: CHART_COLORS.amber }] as const

export function OutOfServiceChart(props: ChartCommon & { data: OutOfServicePoint[] }) {
  return (
    <StackedBucketsChart
      {...props}
      title="Días fuera de servicio"
      source="estado operacional de los equipos (mantención o fuera de servicio)"
      describeSource={false}
      ariaLabel="Días-equipo fuera de servicio por período"
      series={DAYS_SERIES}
      stacked={false}
      allowDecimals
      headline={(at, all) => {
        // El total del período es el del tile (se calcula y redondea una sola vez, en el servicio): aquí se
        // dice cuándo se concentró, que es lo que el tile no dice.
        if (at) return { value: formatDays(at.days), caption: `días-equipo fuera de servicio en ${bucketFullLabel(at.key, props.granularity)}` }
        // El mes en curso que ya supera a todos los cerrados se dice: callarlo contradecía la barra más alta.
        const ongoing = ongoingAbovePeak(all, (point) => point.days)
        if (ongoing) {
          return {
            value: formatDays(ongoing.value),
            caption: `días-equipo fuera de servicio en ${bucketFullLabel(ongoing.point.key, props.granularity)}${ongoingPeakClause(props.granularity)}`,
          }
        }
        const peak = peakOf(all, (point) => point.days)
        return {
          value: formatDays(peak.value),
          caption: peak.point
            ? `días-equipo fuera de servicio en ${bucketFullLabel(peak.point.key, props.granularity)}, el período con más`
            : `días-equipo fuera de servicio en cada uno de ${peak.tied} períodos, el máximo del rango`,
        }
      }}
    />
  )
}

// ── (a) OT creadas vs cerradas y backlog ───────────────────────────────────

export interface WorkOrderFlowPoint extends BucketPoint {
  created: number
  closed: number
  backlog: number
}

const FLOW_CONFIG = {
  created: { label: "Creadas", color: CHART_COLORS.blue },
  closed: { label: "Cerradas", color: CHART_COLORS.brand },
  backlog: { label: "En cola", color: CHART_COLORS.signal },
} satisfies ChartConfig

/**
 * Barras: OT creadas y cerradas por período. Línea: OT en cola al terminar el período (pedidas y
 * aún no cerradas ni anuladas). Las tres son OT, una sola unidad: comparten eje sin engañar.
 */
export function WorkOrderFlowChart({ data, granularity, scopeNote, excel }: ChartCommon & { data: WorkOrderFlowPoint[] }) {
  const motion = useChartMotion()
  const tooltip = useTooltipProps()
  const active = useActiveIndex()
  const focus = useSeriesFocus()

  if (!data.length || !data.some((point) => point.created + point.closed + point.backlog > 0)) return null

  const rowsWithLabel = withLabels(data, granularity)
  const at = active.activeIndex === null ? undefined : data[Math.min(active.activeIndex, data.length - 1)]
  const atLabel = active.activeIndex === null ? undefined : rowsWithLabel[Math.min(active.activeIndex, rowsWithLabel.length - 1)]?.label
  const partialFrom = data.findIndex((point) => point.partial)
  // El titular no repite los tiles de la sección (OT abiertas, OT cerradas): dice cuándo se pidió más trabajo.
  const peak = peakOf(data, (point) => point.created)
  const ongoing = ongoingAbovePeak(data, (point) => point.created)
  const headlineValue = at ? at.created : ongoing ? ongoing.value : peak.value
  const headlineCaption = at
    ? `OT creadas en ${bucketFullLabel(at.key, granularity)}`
    : ongoing
      ? `OT creadas en ${bucketFullLabel(ongoing.point.key, granularity)}${ongoingPeakClause(granularity)}`
      : peak.point
      ? `OT creadas en ${bucketFullLabel(peak.point.key, granularity)}, el período con más`
      : `OT creadas en cada uno de ${peak.tied} períodos, el máximo del rango`
  const legend: LegendEntry[] = [
    { key: "created", label: "Creadas", color: CHART_COLORS.blue, swatch: "box", value: at ? formatQty(at.created) : undefined },
    { key: "closed", label: "Cerradas", color: CHART_COLORS.brand, swatch: "box", value: at ? formatQty(at.closed) : undefined },
    { key: "backlog", label: "En cola", color: CHART_COLORS.signal, value: at ? formatQty(at.backlog) : undefined },
  ]

  return (
    <ChartFrame
      title="Órdenes de trabajo: creadas, cerradas y en cola"
      description={`${scopeNote} · Fuente: órdenes de trabajo${describePartial(data, granularity)}`}
      headline={
        <>
          <ChartHeadlineValue>{formatQty(headlineValue)}</ChartHeadlineValue>
          <ChartHeadlineCaption>{headlineCaption}</ChartHeadlineCaption>
        </>
      }
    >
      <ChartContainer config={FLOW_CONFIG} className={`h-52 w-full ${SERIES_FADE_CLASS}`} data-chart-kind="bars">
        <ComposedChart accessibilityLayer aria-label="Órdenes de trabajo creadas y cerradas por período, y órdenes en cola al cierre de cada período" data={rowsWithLabel} margin={{ top: 12, right: 4, left: 0, bottom: 0 }}>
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
          <ChartActiveSync labels={rowsWithLabel.map((point) => point.label)} onIndex={active.setActiveIndex} />
          <YAxis tickLine={false} axisLine={false} tickMargin={8} width={36} fontSize={11} allowDecimals={false} domain={COUNT_DOMAIN} tickCount={5} tickFormatter={(tick: number) => formatQty(tick)} />
          <ChartTooltip
            {...tooltip}
            cursor={<ColumnHoverCursor />}
            content={
              <ChartTooltipCard
                names={{ created: "Creadas", closed: "Cerradas", backlog: "En cola al cierre" }}
                labelFormatter={(label) => {
                  const point = rowsWithLabel.find((row) => row.label === String(label))
                  return point ? `${bucketFullLabel(point.key, granularity)}${point.partial ? " (parcial)" : ""}` : String(label)
                }}
              />
            }
          />
          <Bar dataKey="created" name="Creadas" fill={CHART_COLORS.blue} radius={[4, 4, 0, 0]} maxBarSize={granularity === "day" ? 10 : 24} shape={dimmedBarShape("created", active.activeIndex, focus.focusedKey, partialFrom)} {...motion} />
          <Bar dataKey="closed" name="Cerradas" fill={CHART_COLORS.brand} radius={[4, 4, 0, 0]} maxBarSize={granularity === "day" ? 10 : 24} shape={dimmedBarShape("closed", active.activeIndex, focus.focusedKey, partialFrom)} {...motion} />
          <Line
            type="monotone"
            dataKey="backlog"
            name="En cola"
            stroke={CHART_COLORS.signal}
            strokeWidth={2}
            strokeLinecap="round"
            strokeOpacity={seriesOpacity("backlog", focus.focusedKey)}
            shape={partialTailLineShape(partialFrom)}
            dot={granularity === "month" ? { r: 3, fill: "var(--color-surface)", strokeWidth: 2 } : false}
            activeDot={activeDotFor(CHART_COLORS.signal)}
            {...motion}
          />
        </ComposedChart>
      </ChartContainer>
      <InteractiveLegend entries={legend} focus={focus} label="Series de las órdenes de trabajo" />
      <ChartDataTable
        caption="Órdenes de trabajo: creadas, cerradas y en cola"
        headers={["Período", "Creadas", "Cerradas", "En cola al cierre"]}
        rows={data.map((point) => [`${bucketFullLabel(point.key, granularity)}${point.partial ? " (parcial)" : ""}`, point.created, point.closed, point.backlog])}
        excel={excel}
      />
    </ChartFrame>
  )
}
