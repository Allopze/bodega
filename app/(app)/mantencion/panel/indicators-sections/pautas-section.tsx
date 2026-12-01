import Link from "next/link"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { EmptyState } from "@/components/ui/empty-state"
import { ChartSlot } from "@/components/ui/dashboard-panel"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { CHART_COLORS } from "@/lib/chart-palette"
import { EQUIPMENT_STATE_LABEL } from "@/lib/mantencion/format"
import type { MantEquipmentState } from "@/lib/mantencion/types"
import {
  pautaCompliance,
  percentChange,
  type OutOfServiceIndicators,
  type PautaState,
  type RecordIndicators,
  type RepairRankingRow,
} from "@/lib/services/mantencion/indicators"
import { formatPercent, formatQty } from "@/lib/utils"
import { OutOfServiceChart, RecordsKindChart } from "../indicators-charts-lazy"
import { enoughSample, excelFor, INSUFFICIENT_DATA, spansFor, trendHint, withParams, type Common } from "./shared"
import { PautasHoyChart } from "./pautas-hoy-chart"
import { RankingReparacionChart } from "./ranking-reparacion-chart"

// ── Sección 2: Pautas y disponibilidad ─────────────────────────────────────

/** Estados que se dibujan en la barra de hoy: la flota activa (los dados de baja no cuentan). */
const PAUTA_BAR_STATES = ["vencida", "proxima", "sin_preventiva", "al_dia", "sin_lecturas", "sin_pauta"] as const satisfies readonly MantEquipmentState[]

const PAUTA_COLOR: Record<(typeof PAUTA_BAR_STATES)[number], string> = {
  vencida: CHART_COLORS.danger,
  proxima: CHART_COLORS.signal,
  // Sin información de preventiva: no se sabe cuándo toca, no es «al día»; mismo tono neutro que «sin lecturas».
  sin_preventiva: CHART_COLORS.neutral,
  al_dia: CHART_COLORS.brand,
  sin_lecturas: CHART_COLORS.neutral,
  sin_pauta: CHART_COLORS.slate,
}

export function PautasSection({
  pautas,
  records,
  outOfService,
  ranking,
  showRanking,
  ...common
}: Common & {
  pautas: PautaState | null
  records: RecordIndicators | null
  outOfService: OutOfServiceIndicators | null
  /** `null` = la consulta falló; sin `showRanking` ni se consulta. */
  ranking: RepairRankingRow[] | null
  /** Quien no ve OT no recibe el ranking (sale de las órdenes de trabajo). */
  showRanking: boolean
}) {
  const { worksiteId } = common
  const faena = worksiteId ?? undefined
  const noData =
    pautas !== null && records !== null && outOfService !== null &&
    // Con la ventana de seis meses, «sin nada» se mide sobre ella: un mes sin registros con historia detrás
    // no es una sección vacía (los gráficos de evolución tienen qué mostrar).
    pautas.total === 0 && records.points.every((point) => point.preventive + point.corrective === 0) &&
    outOfService.total === 0 && outOfService.points.every((point) => point.days === 0)

  // Enlaces de acción: el título de la sección ya es «Pautas y disponibilidad» (UI-PAN-45).
  const links = [
    { label: "Ver equipos", href: withParams("/mantencion/equipos", { faena }) },
    ...(showRanking ? [{ label: "Ver órdenes abiertas", href: withParams("/mantencion/ot", { estado: "abiertas", faena }) }] : []),
  ]

  if (noData) {
    return (
      <DashboardSection
        id="pautas-disponibilidad"
        title="Pautas y disponibilidad"
        links={links}
        charts={
          <ChartSlot span="full">
            <EmptyState
              compact
              title="Aún no hay equipos con pauta en el módulo"
              description="Registra o importa los equipos y asígnales su pauta."
              action={<Link href="/mantencion/equipos" className="text-xs font-semibold text-[var(--color-primary-ink)] hover:underline">Ir a Equipos</Link>}
            />
          </ChartSlot>
        }
      />
    )
  }

  const compliance = pautas ? pautaCompliance(pautas.counts) : null
  const declared = pautas?.declaredPreventives ?? []
  const equiposHref = (params: Record<string, string | null | undefined>) => withParams("/mantencion/equipos", { faena, ...params })
  const recordsHref = withParams("/mantencion/registros", {
    revision: "todos",
    estado: "vigente",
    tipo: "P",
    desde: common.from,
    hasta: common.to,
    faena,
  })
  const preventiveTrend = records ? percentChange(records.preventive, records.preventivePrevious) : null
  const daysTrend = outOfService ? percentChange(outOfService.total, outOfService.totalPrevious) : null
  const formatDays = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 1 })

  const summary = (
    <SummaryBar
      board
      numerals="sans"
      stats={[
        pautas && compliance
          ? {
              key: "pauta-al-dia",
              label: "Equipos con la pauta al día",
              // Con menos de `MIN_RATE_SAMPLE` equipos con pauta el porcentaje no se publica; la `n` sigue al lado.
              value: compliance.percent === null ? "Sin dato" : enoughSample(compliance.withSchedule) ? formatPercent(compliance.percent, 0) : INSUFFICIENT_DATA,
              valueKind: compliance.percent === null || !enoughSample(compliance.withSchedule) ? "text" : "number",
              secondary: compliance.percent === null
                ? "Aún no hay equipos con pauta"
                // Sin lecturas, sin preventiva y declaradas ya están en el gráfico y en su nota (UI-PAN-34).
                : `${formatQty(compliance.onTime)} de ${formatQty(compliance.withSchedule)} con pauta · hoy`,
              tone: pautas.counts.vencida > 0 ? "signal" : undefined,
              // El porcentaje cuenta los equipos «al día»: la lista es ese conjunto, no su complemento (vencidas).
              href: equiposHref({ estado: "al_dia" }),
            }
          : { key: "pauta-al-dia", label: "Equipos con la pauta al día", value: "Sin dato", valueKind: "text", secondary: "No se pudo calcular", href: equiposHref({}) },
        records
          ? {
              key: "registros-preventivos",
              label: "Registros preventivos del período",
              value: records.preventive,
              hint: trendHint(preventiveTrend),
              secondary: records.preventive === 0 ? "Ninguna mantención preventiva firmada en el período" : records.preventivePrevious > 0 ? `Período anterior: ${formatQty(records.preventivePrevious)}` : "Sin registros preventivos en el período anterior",
              href: recordsHref,
            }
          : { key: "registros-preventivos", label: "Registros preventivos del período", value: "Sin dato", valueKind: "text", secondary: "No se pudo calcular", href: recordsHref },
        outOfService
          ? {
              key: "dias-fuera-servicio",
              // «Por equipo»: cada equipo cuenta una vez por día según su estado. «Días en taller, por trabajo» (Trabajos de
              // mantención) suma lo que duró cada trabajo con sus fechas: otra medida, de otra fuente (R3, tercera tanda).
              label: "Días fuera de servicio, por equipo",
              value: formatDays(outOfService.total),
              hint: trendHint(daysTrend),
              secondary: outOfService.total === 0 ? "Ningún equipo estuvo detenido en el período" : "Días-equipo en mantención o fuera de servicio, según el estado de cada equipo",
              // Sin enlace (crítica 2026-12-01, R5): antes abría Equipos «en taller hoy», otra magnitud. Ninguna lista
              // muestra los días-equipo del período (salen del estado operacional, no de los trabajos); el gráfico de al
              // lado los reparte por mes.
            }
          : { key: "dias-fuera-servicio", label: "Días fuera de servicio, por equipo", value: "Sin dato", valueKind: "text", secondary: "No se pudo calcular" },
      ] satisfies SummaryStat[]}
    />
  )

  const excel = excelFor(common, common.scopeNote)
  const chartExcel = excelFor(common, common.chartNote)
  const barCounts = pautas ? PAUTA_BAR_STATES.map((state) => ({ state, count: pautas.counts[state] })) : []
  const barTotal = barCounts.reduce((sum, item) => sum + item.count, 0)
  const pautaSegments = barCounts.map((item) => ({
    key: item.state,
    // «Sin pauta» es un estado con su propia cifra, no «al día» ni cero: se nombra completo (Trinorma R5).
    // «Sin información de preventiva» no cabe en el eje del gráfico (22 caracteres): va corto, y el
    // nombre completo queda en el detalle, en la insignia y en el filtro.
    label: item.state === "sin_pauta" ? "Sin pauta definida" : item.state === "sin_preventiva" ? "Sin preventiva" : EQUIPMENT_STATE_LABEL[item.state],
    ...(item.state === "sin_preventiva" ? { detail: EQUIPMENT_STATE_LABEL.sin_preventiva } : {}),
    value: item.count,
    color: PAUTA_COLOR[item.state],
    href: equiposHref({ estado: item.state }),
  }))
  const needAttention = pautas ? pautas.counts.vencida + pautas.counts.proxima : 0
  const rankingRows = showRanking && ranking ? ranking : []
  const rankingTop = rankingRows[0]
  // Con empate en la cima no hay un «equipo con más»: se dice cuántos empatan.
  const rankingLeaders = rankingTop ? rankingRows.filter((row) => row.count === rankingTop.count) : []
  const { spans, columns: chartColumns } = spansFor([
    { id: "records", visible: !!records && records.points.some((point) => point.preventive + point.corrective > 0) },
    { id: "pautas", visible: !!pautas && barTotal > 0 },
    { id: "ranking", visible: !!rankingTop },
    { id: "days", visible: !!outOfService && outOfService.points.some((point) => point.days > 0) },
  ])

  return (
    <DashboardSection
      chartColumns={chartColumns}
      id="pautas-disponibilidad"
      title="Pautas y disponibilidad"
      links={links}
      summary={summary}
      charts={
        <>
          {records && (
            <ChartSlot span={spans.records}>
              <RecordsKindChart
                data={records.points}
                granularity={common.chart.granularity}
                scopeNote={common.chartNote}
                excel={chartExcel}
              />
            </ChartSlot>
          )}
          {pautas && barTotal > 0 && (
            <ChartSlot span={spans.pautas}>
              <PautasHoyChart pautas={pautas} segments={pautaSegments} needAttention={needAttention} declared={declared} excel={excel} />
            </ChartSlot>
          )}
          {rankingTop && (
            <ChartSlot span={spans.ranking}>
              <RankingReparacionChart rows={rankingRows} top={rankingTop} leaders={rankingLeaders} scopeNote={common.scopeNote} excel={excel} />
            </ChartSlot>
          )}
          {outOfService && (
            <ChartSlot span={spans.days}>
              <OutOfServiceChart
                data={outOfService.points}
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
