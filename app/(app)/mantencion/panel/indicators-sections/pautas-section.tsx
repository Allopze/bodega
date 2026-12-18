import Link from "next/link"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { EmptyState } from "@/components/ui/empty-state"
import { ChartSlot } from "@/components/ui/dashboard-panel"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { CHART_COLORS } from "@/lib/chart-palette"
import { EQUIPMENT_STATE_LABEL } from "@/lib/mantencion/format"
import type { MantEquipmentState } from "@/lib/mantencion/types"
import {
  percentChange,
  type OutOfServiceIndicators,
  type PautaState,
  type RecordIndicators,
} from "@/lib/services/mantencion/indicators"
import type { PlanningState } from "@/lib/services/mantencion/looker/types"
import { formatQty } from "@/lib/utils"
import { OutOfServiceChart, RecordsKindChart } from "../indicators-charts-lazy"
import { excelFor, spansFor, trendHint, withParams, type Common } from "./shared"
import { PautasHoyChart } from "./pautas-hoy-chart"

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

/**
 * El estado de Planificación al que lleva cada barra de «Estado de las pautas hoy» (SIM-PAN-3): el detalle por equipo
 * vive allí. Planificación agrupa los tres «sin dato» (sin información de preventiva, sin lecturas y sin pauta) en uno.
 */
const PLANNING_STATE_OF_BAR: Record<(typeof PAUTA_BAR_STATES)[number], PlanningState> = {
  vencida: "vencida",
  proxima: "proxima",
  al_dia: "al_dia",
  sin_preventiva: "sin_dato",
  sin_lecturas: "sin_dato",
  sin_pauta: "sin_dato",
}

export function PautasSection({
  pautas,
  records,
  outOfService,
  canViewOrders,
  ...common
}: Common & {
  pautas: PautaState | null
  records: RecordIndicators | null
  outOfService: OutOfServiceIndicators | null
  /** Quien no ve OT no recibe el enlace a las órdenes abiertas. */
  canViewOrders: boolean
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
    ...(canViewOrders ? [{ label: "Ver órdenes abiertas", href: withParams("/mantencion/ot", { estado: "abiertas", faena }) }] : []),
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

  const declared = pautas?.declaredPreventives ?? []
  // El detalle de cada estado vive en Planificación: la barra lleva allí con `estado=` (y la faena elegida).
  const planningHref = (state: PlanningState) => withParams("/mantencion/panel", { pestana: "planificacion", estado: state, faena })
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
              label: "Días detenidos, por equipo",
              value: formatDays(outOfService.total),
              hint: trendHint(daysTrend),
              secondary: outOfService.total === 0 ? "Ningún equipo estuvo detenido en el período" : "Días-equipo en mantención o reparación, según el estado de cada equipo",
              // Sin enlace (crítica 2026-12-01, R5): antes abría Equipos «en taller hoy», otra magnitud. Ninguna lista
              // muestra los días-equipo del período (salen del estado operacional, no de los trabajos); el gráfico de al
              // lado los reparte por mes.
            }
          : { key: "dias-fuera-servicio", label: "Días detenidos, por equipo", value: "Sin dato", valueKind: "text", secondary: "No se pudo calcular" },
      ] satisfies SummaryStat[]}
    />
  )

  const excel = excelFor(common, common.scopeNote)
  const chartExcel = excelFor(common, common.chartNote)
  const barCounts = pautas ? PAUTA_BAR_STATES.map((state) => ({ state, count: pautas.counts[state] })) : []
  const barTotal = barCounts.reduce((sum, item) => sum + item.count, 0)
  const pautaSegments = barCounts.map((item) => ({
    key: item.state,
    // Un solo nombre corto por estado en ejes y chips (SIM-TRV-4): «Sin pauta» y «Sin preventiva». «Sin información de
    // preventiva» no cabe en el eje del gráfico (22 caracteres): el nombre completo queda sólo en el detalle y en la insignia.
    label: item.state === "sin_preventiva" ? "Sin preventiva" : EQUIPMENT_STATE_LABEL[item.state],
    ...(item.state === "sin_preventiva" ? { detail: EQUIPMENT_STATE_LABEL.sin_preventiva } : {}),
    value: item.count,
    color: PAUTA_COLOR[item.state],
    href: planningHref(PLANNING_STATE_OF_BAR[item.state]),
  }))
  const needAttention = pautas ? pautas.counts.vencida + pautas.counts.proxima : 0
  const { spans, columns: chartColumns } = spansFor([
    { id: "records", visible: !!records && records.points.some((point) => point.preventive + point.corrective > 0) },
    { id: "pautas", visible: !!pautas && barTotal > 0 },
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
