import Link from "next/link"
import { BarRankingChartLazy } from "@/components/charts/bar-ranking-chart-lazy"
import { ChartDataTable } from "@/components/charts/chart-data-table"
import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { EmptyState } from "@/components/ui/empty-state"
import { WiderPeriodAction } from "@/components/mantencion/panel/looker/filter-bar"
import { ChartSlot } from "@/components/ui/dashboard-panel"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { CHART_COLORS } from "@/lib/chart-palette"
import { formatHours, plural } from "@/lib/mantencion/format"
import { OT_STATUS_LABELS, type OtStatus } from "@/lib/mantencion/work-order-states"
import { percentChange, type WorkOrderPeriodStats, type WorkOrderSeriesPoint } from "@/lib/services/mantencion/indicators"
import { formatQty } from "@/lib/utils"
import { WorkOrderFlowChart, WorkOrderMixChart } from "../indicators-charts-lazy"
import { enoughSample, excelFor, INSUFFICIENT_DATA, spansFor, trendHint, withParams, type Common } from "./shared"

/** «45 min» bajo una hora (no «0,75 h»); «18,5 h» hasta dos días; sobre eso, en días: 126 h se leen mejor como «5,3 días». */
export function formatDuration(hours: number): string {
  if (hours < 1) return `${formatQty(Math.max(1, Math.round(hours * 60)))} min`
  if (hours < 48) return formatHours(hours)
  return `${formatQty(hours / 24, undefined, { maximumFractionDigits: 1 })} días`
}

/**
 * «Tiempo medio de reparación» con su `n` siempre a la vista y, bajo `MIN_RATE_SAMPLE` reparaciones medidas, «Datos
 * insuficientes» en vez del promedio (DESIGN.md: un plazo nunca va sin su `n`). Con dos reparaciones de un minuto el
 * Panel decía «0,02 h» como si fuera el tiempo del taller (P1, crítica 2026-12-01).
 */
export function mttrStat(stats: WorkOrderPeriodStats, href: string): SummaryStat {
  const base = { key: "mttr", label: "Tiempo medio de reparación", href }
  const n = stats.repairMeasured ?? stats.repairClosed
  // «Sin dato» queda para una consulta que falló; aquí la cifra existe y dice qué falta (crítica 2026-11-15).
  if (stats.mttrHours === null || n === 0) {
    return { ...base, value: "Sin reparaciones", valueKind: "text", secondary: "Aún no hay reparaciones cerradas con su paso por taller" }
  }
  const sample = plural(n, "reparación", "reparaciones")
  if (!enoughSample(n)) return { ...base, value: INSUFFICIENT_DATA, valueKind: "text", secondary: `Sólo ${sample}` }
  return { ...base, value: formatDuration(stats.mttrHours), valueKind: "number", secondary: `De ${sample}` }
}

// ── Sección 1: Órdenes de trabajo ──────────────────────────────────────────

/**
 * Color de cada etapa de las OT abiertas. El naranja (`signal`) es sólo para lo PENDIENTE de asignar: «Por asignar» es
 * la única que espera una decisión de jefatura. Las demás etapas están en curso, no son alerta, así que van en el tono
 * categórico del sistema (`CHART_COLORS`, DESIGN.md «Gráficos»), sin el naranja y sin hex. La etapa dice su nombre en
 * la barra, así que el color no es lo único que la identifica (crítica 2026-12-01, cuarta tanda, punto 5).
 */
const OPEN_OT_STAGE_COLOR: Partial<Record<OtStatus, string>> = {
  solicitada: CHART_COLORS.signal,
  asignada: CHART_COLORS.blue,
  en_ejecucion: CHART_COLORS.violet,
  trabajo_terminado: CHART_COLORS.teal,
  recepcionada: CHART_COLORS.slate,
}
const OPEN_OT_COLOR_DEFAULT = CHART_COLORS.slate

export function WorkOrdersSection({
  series,
  stats,
  byStatus,
  unassignedInStrip = null,
  ...common
}: Common & {
  series: WorkOrderSeriesPoint[] | null
  stats: WorkOrderPeriodStats | null
  byStatus: Array<{ status: OtStatus; count: number }> | null
  /**
   * Las órdenes por asignar que la franja «Hoy» ya dice como su primera cifra, o `null` si la franja no las muestra (quien
   * no asigna, un equipo elegido). Si coincide con la barra «Por asignar», el gráfico no la repite: una cifra, un lugar (R3).
   */
  unassignedInStrip?: number | null
}) {
  const { worksiteId, equipmentId } = common
  const faena = worksiteId ?? undefined
  const equipo = equipmentId ?? undefined
  const open = byStatus ? byStatus.reduce((sum, item) => sum + item.count, 0) : null
  const noData =
    byStatus !== null && series !== null && stats !== null &&
    open === 0 && stats.closed === 0 && stats.closedPrevious === 0 &&
    series.every((point) => point.created === 0 && point.closed === 0 && point.backlog === 0)

  // «Por asignar» ya es la primera cifra de la franja «Hoy» y la barra diría lo mismo: el gráfico la omite y se queda con las
  // etapas que ya tienen mecánico. Sólo si la franja y la barra cuentan lo mismo; si no coinciden, se muestran las dos.
  const unassignedBar = byStatus?.find((item) => item.status === "solicitada")?.count ?? 0
  const hidesUnassigned = unassignedInStrip !== null && unassignedInStrip > 0 && unassignedInStrip === unassignedBar
  const stages = (byStatus ?? []).filter((item) => !(hidesUnassigned && item.status === "solicitada"))

  // Un enlace de acción, no el título otra vez: «Ver las 21 OT abiertas» (UI-PAN-45). El total de abiertas se dice una sola
  // vez: en el titular del gráfico o, si el gráfico no lo dice (omitió «Por asignar», o no hay gráfico y lo dice la tira),
  // aquí sólo cuando el titular habla de las OT con mecánico.
  const openLinkLabel = open === null || open === 0
    ? "Ver órdenes abiertas"
    : open === 1 ? "Ver la OT abierta" : hidesUnassigned && stages.length > 0 ? `Ver las ${formatQty(open)} OT abiertas` : "Ver las OT abiertas"
  const links = [
    { label: openLinkLabel, href: withParams("/mantencion/ot", { estado: "abiertas", faena, equipo }) },
  ]

  if (noData) {
    return (
      <DashboardSection
        id="ordenes-trabajo"
        title="Órdenes de trabajo"
        links={links}
        charts={
          <ChartSlot span="full">
            <EmptyState
              compact
              title="Todavía no hay órdenes de trabajo en este período"
              description="Aparecerán cuando se pida una reparación o una mantención para un equipo."
              // Con un período pasado, el rango reciente puede tener órdenes (R2); si no, la lista de OT.
              action={common.widerWindow ? <WiderPeriodAction wider={common.widerWindow} /> : undefined}
              secondaryAction={<Link href="/mantencion/ot" className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-0">Ver órdenes de trabajo</Link>}
            />
          </ChartSlot>
        }
      />
    )
  }

  const otHref = (params: Record<string, string | null | undefined>) => withParams("/mantencion/ot", { faena, equipo, ...params })
  const closedTrend = stats ? percentChange(stats.closed, stats.closedPrevious) : null
  // Las cifras «cerradas en el período» y el tiempo de reparación miden las OT cerradas en el período: la
  // lista se abre sobre esos mismos días de cierre, no sobre todas las cerradas de la historia.
  const closedList = otHref({ estado: "cerrada", cerradaDesde: common.from, cerradaHasta: common.to })
  const segments = stages
    .map((item) => ({
      key: item.status,
      label: OT_STATUS_LABELS[item.status],
      value: item.count,
      color: OPEN_OT_STAGE_COLOR[item.status] ?? OPEN_OT_COLOR_DEFAULT,
      href: otHref({ estado: item.status }),
    }))
  const top = [...segments].sort((a, b) => b.value - a.value)[0]
  // Lo que suman las barras que se dibujan: con «Por asignar» omitida son las OT que ya tienen mecánico.
  const drawn = segments.reduce((sum, item) => sum + item.value, 0)
  // Con el gráfico «OT abiertas hoy, por estado» a la vista, su total va en su titular y no se
  // repite en la tira (A5): eran la misma cifra en dos lugares. Sin gráfico, la tira la dice.
  const showStateChart = !!top && open !== null

  const summary = (
    <SummaryBar
      board
      numerals="sans"
      stats={[
        ...(showStateChart ? [] : [{
          key: "ot-abiertas",
          label: "OT abiertas",
          value: open === null ? "Sin dato" : open === 0 ? "Ninguna" : open,
          valueKind: open === null || open === 0 ? "text" : "number",
          // Las órdenes por asignar ya están en la franja «Hoy» de arriba: no se repiten acá (A5).
          secondary: open === null ? "No se pudo calcular" : open === 0 ? "Sin órdenes abiertas · hoy" : "Hoy",
          href: otHref({ estado: "abiertas" }),
        } satisfies SummaryStat]),
        stats
          ? {
              key: "ot-cerradas",
              label: "OT cerradas en el período",
              value: stats.closed,
              hint: trendHint(closedTrend),
              secondary: stats.closed === 0 ? "Ninguna OT se cerró en el período" : stats.closedPrevious > 0 ? `Período anterior: ${formatQty(stats.closedPrevious)}` : "Sin cierres en el período anterior",
              href: closedList,
            }
          : { key: "ot-cerradas", label: "OT cerradas en el período", value: "Sin dato", valueKind: "text", secondary: "No se pudo calcular", href: closedList },
        stats ? mttrStat(stats, closedList) : { key: "mttr", label: "Tiempo medio de reparación", value: "Sin dato", valueKind: "text", secondary: "No se pudo calcular", href: closedList },
      ] satisfies SummaryStat[]}
    />
  )

  const excel = excelFor(common, common.scopeNote)
  const chartExcel = excelFor(common, common.chartNote)
  const { spans, columns: chartColumns } = spansFor([
    { id: "state", visible: showStateChart },
    { id: "flow", visible: !!series && series.some((point) => point.created + point.closed + point.backlog > 0) },
    { id: "mix", visible: !!series && series.some((point) => point.created > 0) },
  ])

  return (
    <DashboardSection
      chartColumns={chartColumns}
      id="ordenes-trabajo"
      title="Órdenes de trabajo"
      links={links}
      summary={summary}
      charts={
        <>
          {/* Los anchos salen de `spansFor`: con los gráficos que de verdad se pintan, la grilla de 2 y de 3
              columnas cierra sin celdas huérfanas (ver `lib/indicators/chart-layout.ts`). */}
          {showStateChart && top && open !== null && (
            <ChartSlot span={spans.state}>
              <ChartFrame
                title="OT abiertas hoy, por estado"
                description={hidesUnassigned ? `Hoy · Fuente: órdenes de trabajo · sin las ${formatQty(unassignedBar)} por asignar, que van arriba` : "Hoy · Fuente: órdenes de trabajo"}
                headline={
                  <>
                    <ChartHeadlineValue>{formatQty(top.value)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>
                      {hidesUnassigned
                        ? drawn === top.value
                          ? `${drawn === 1 ? "OT con mecánico, en" : "OT con mecánico, todas en"} «${top.label}»`
                          : `de ${formatQty(drawn)} OT con mecánico están en «${top.label}», la etapa con más`
                        : open === top.value
                        ? `${open === 1 ? "OT abierta, en" : "OT abiertas, todas en"} «${top.label}»`
                        : `de ${formatQty(open)} OT abiertas están en «${top.label}», la etapa con más`}
                    </ChartHeadlineCaption>
                  </>
                }
              >
                {/* Filas de 44 px: el rótulo de cada etapa es un enlace y en el teléfono debe tocarse con el dedo. */}
                <BarRankingChartLazy items={segments} ariaLabel="OT abiertas hoy por estado" unit=" OT" order="input" limit={8} rowHeight={44} />
                <ChartDataTable
                  caption="OT abiertas hoy, por estado"
                  headers={["Estado", "OT"]}
                  rows={segments.map((segment) => [segment.label, segment.value])}
                  excel={excel}
                />
              </ChartFrame>
            </ChartSlot>
          )}
          {series && (
            <ChartSlot span={spans.flow}>
              <WorkOrderFlowChart
                data={series.map((point) => ({ key: point.key, partial: point.partial, created: point.created, closed: point.closed, backlog: point.backlog }))}
                granularity={common.chart.granularity}
                scopeNote={common.chartNote}
                excel={chartExcel}
              />
            </ChartSlot>
          )}
          {series && (
            <ChartSlot span={spans.mix}>
              <WorkOrderMixChart
                data={series.map((point) => ({ key: point.key, partial: point.partial, repairOnly: point.repairOnly, maintenanceOnly: point.maintenanceOnly, both: point.both }))}
                granularity={common.chart.granularity}
                scopeNote={common.chartNote}
                excel={chartExcel}
              />
            </ChartSlot>
          )}
        </>
      }
    />
  )
}
