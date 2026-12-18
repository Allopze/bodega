import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import { ChartDataTable } from "@/components/charts/chart-data-table"
import { MonthlyComplianceChartLazy } from "@/components/charts/monthly-compliance-chart-lazy"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { ChartSlot, PanelBlock } from "@/components/ui/dashboard-panel"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { layoutChartGrid } from "@/lib/indicators/chart-layout"
import { formsCutoverNote } from "@/lib/mantencion/forms-cutover"
import { plural } from "@/lib/mantencion/format"
import { mechanicAction, worksiteAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import type { PreventiveTabView } from "@/lib/services/mantencion/looker/work-data"
import type { MatrixCheck, PreventiveCompliance } from "@/lib/services/mantencion/looker/types"
import { formatPercent } from "@/lib/utils"
import { ChecklistMatrixView } from "./checklist-matrix"
import { CrossFilterBars } from "./cross-filter-bars"
import { BlockFailed, PeriodEmptyActions, type WiderPeriod } from "./filter-bar"
import { ComplianceByEquipmentTable } from "./preventive-tables"

/** Las faenas y mecánicos que dibuja el gráfico: los 12 de menor cumplimiento. */
const WORKSITE_BARS = 12
/** Bajo esta muestra un % es «Pocas pautas», no un porcentaje (UI-PAN-15). */
const MIN_CHECKS = 3

/** La tira de cifras del período, con todos los filtros aplicados (no ignora ninguna dimensión). */
export function preventiveStatBar(summary: PreventiveCompliance): SummaryStat[] {
  return [
    { key: "pautas", label: "Pautas cerradas", value: summary.total, secondary: "en el período" },
    summary.average == null
      ? { key: "cumplimiento", label: "Cumplimiento promedio", value: "Sin dato", valueKind: "text", secondary: "promedio por pauta" }
      : { key: "cumplimiento", label: "Cumplimiento promedio", value: formatPercent(summary.average, 1), secondary: "promedio por pauta" },
    { key: "sin-hacer", label: "Ítems no realizados", value: summary.notDone, tone: "signal", secondary: "suma de todas las pautas" },
    { key: "fotos", label: "Pautas con fotos incompletas", value: summary.withoutPhotos, tone: "danger", secondary: "filtros o sticker faltante" },
  ]
}

export interface PreventiveSelection {
  /** Mes elegido (`x_mes`, o el de la pauta elegida). */
  month: string | null
  worksiteId: string | null
  mechanicKey: string | null
  /** Equipo del filtro cruzado `x_equipo`. */
  equipmentId: string | null
  /** Pauta del filtro cruzado `x_check`. */
  checkId: string | null
  /** Equipo cuya ficha está abierta. */
  openVehicleId: string | null
}

/**
 * Columna Preventivo, de arriba abajo: la tira de cifras y tres preguntas, cada una un panel de celdas separadas por
 * líneas finas: ¿se cumplen las pautas? (por mes y por faena), ¿qué equipos tienen ítems sin hacer? (la tabla, que
 * abre la ficha) y ¿qué se hizo en cada pauta? (la matriz). El % es el promedio de los % de cada pauta (no el
 * cociente de los totales) y cada bloque ignora la dimensión que él mismo emite, así el clic no lo vacía.
 */
export function PreventivePanel({
  data,
  selected,
  currentMonth,
  hrefForCheck,
  period,
  clearHref,
  widerPeriod,
  retryHref,
}: {
  data: PreventiveTabView
  selected: PreventiveSelection
  /** `YYYY-MM` de hoy: ese mes está incompleto y se dibuja tenue. */
  currentMonth: string
  hrefForCheck: (check: MatrixCheck) => string | null
  /** Período del Panel: decide si el aviso del corte de formularios aplica (UI-PAN-2). */
  period?: { from: string; to: string }
  /** Quitar los filtros de la barra: el CTA de los estados vacíos (UI-PAN-31). */
  clearHref?: string
  /** Un rango más amplio para los vacíos por período («Ver últimos 30 días»); `null` si el período ya es largo (R2). */
  widerPeriod?: WiderPeriod | null
  /** A dónde vuelve «Intentar de nuevo» de un bloque que no cargó: la misma pantalla (UI-PAN-22). */
  retryHref?: string
}) {
  const { summary, monthly, byWorksite, byPlate, matrix } = data
  const { spans: [monthSpan, worksiteSpan], columns: chartColumns } = layoutChartGrid(["one", "one"])
  // Un vacío por período ofrece el rango más amplio y, si hay filtros, borrarlos (crítica 2026-12-01, R2).
  const clearAction = <PeriodEmptyActions wider={widerPeriod} clearHref={clearHref} />
  const cutover = period ? formsCutoverNote(period) : null

  const months = (monthly?.byMonth ?? []).map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    percent: bucket.percent,
    checks: bucket.checks,
    partial: bucket.key === currentMonth,
  }))
  const hasMonths = months.some((month) => month.percent != null)
  // Un solo mes con dato no dibuja un eje con una barra aislada: la cifra va en una línea (R3).
  const singleMonth = months.length === 1 && months[0]!.percent != null ? months[0]! : null

  const worksiteBuckets = (byWorksite?.byWorksiteMechanic ?? []).filter((bucket) => bucket.percent != null && !!bucket.worksiteId)
  const worksiteItems = worksiteBuckets.slice(0, WORKSITE_BARS).map((bucket) => ({
    key: bucket.key,
    // La faena y el mecánico van en dos líneas: juntos («A · B») se cortaban en el mismo punto.
    label: bucket.worksiteName ?? "Sin faena",
    sublabel: bucket.mechanicLabel ?? "Sin mecánico",
    value: bucket.percent!,
    detail: plural(bucket.checks, "pauta", "pautas"),
    n: bucket.checks,
  }))
  const monthRows = months.map((month) => [month.label, month.percent == null ? "—" : formatPercent(month.percent, 0), String(month.checks)])
  const worksiteRows = worksiteBuckets.map((bucket) => [
    bucket.worksiteName ?? "Sin faena",
    bucket.mechanicLabel ?? "Sin mecánico",
    bucket.percent == null ? "—" : formatPercent(bucket.percent, 0),
    String(bucket.checks),
  ])
  // Una sola faena y mecánico: la cifra en una línea, sin la barra aislada (R3). Bajo la muestra mínima no hay %.
  const singleWorksite = worksiteItems.length === 1 && worksiteBuckets.length === 1 ? worksiteItems[0]! : null
  const selectedWorksiteMechanic = selected.worksiteId && selected.mechanicKey ? `${selected.worksiteId}|${selected.mechanicKey}` : null

  return (
    <div className="flex flex-col gap-5">
      {summary ? <SummaryBar board numerals="sans" stats={preventiveStatBar(summary)} /> : <BlockFailed what="las cifras de pautas" retryHref={retryHref} />}

      <DashboardSection
        id="preventivo-cumplimiento"
        chartColumns={chartColumns}
        title="¿Se cumplen las pautas?"
        // La pestaña ya hace la pregunta y cada gráfico trae su título: el h2 queda sólo para lectores de pantalla.
        titleHidden
        coverage={cutover ? <p className="text-xs text-[var(--color-text-muted)]">{cutover}</p> : undefined}
        links={[]}
        charts={(
          <>
            <ChartSlot span={monthSpan!}>
              <ChartFrame
                title="Cumplimiento por mes"
                description={singleMonth
                  ? "Promedio de los % de cada pauta; el período cabe en un mes."
                  : "Promedio de los % de cada pauta del mes; el mes en curso está incompleto. Clic en un mes o en una faena filtra la tabla y el checklist."}
                headline={singleMonth ? (
                  <>
                    <ChartHeadlineValue>{singleMonth.checks < MIN_CHECKS ? "Pocas pautas" : formatPercent(singleMonth.percent!, 0)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>de cumplimiento en {singleMonth.label} · {plural(singleMonth.checks, "pauta", "pautas")}{singleMonth.partial ? ", mes en curso" : ""}</ChartHeadlineCaption>
                  </>
                ) : undefined}
              >
                {!monthly ? <BlockFailed what="el cumplimiento por mes" retryHref={retryHref} /> : singleMonth ? (
                  <ChartDataTable caption="Cumplimiento por mes" headers={["Mes", "Cumplimiento", "Pautas"]} rows={monthRows} />
                ) : hasMonths ? (
                  <>
                    <MonthlyComplianceChartLazy data={months} ariaLabel="Cumplimiento por mes" selectedKey={selected.month} />
                    <ChartDataTable caption="Cumplimiento por mes" headers={["Mes", "Cumplimiento", "Pautas"]} rows={monthRows} />
                  </>
                ) : (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-sm text-[var(--color-text-muted)]">Sin pautas con cumplimiento en el período.</p>
                    {clearAction}
                  </div>
                )}
              </ChartFrame>
            </ChartSlot>
            <ChartSlot span={worksiteSpan!}>
              <ChartFrame
                title="Cumplimiento por faena y mecánico"
                description={singleWorksite
                  ? "Una sola faena y mecánico con pautas en el período. Los nombres del histórico son texto libre."
                  : `Los ${WORKSITE_BARS} de menor cumplimiento, el más bajo primero. Los nombres del histórico son texto libre.`}
                headline={singleWorksite ? (
                  <>
                    <ChartHeadlineValue>{(singleWorksite.n ?? 0) < MIN_CHECKS ? "Pocas pautas" : formatPercent(singleWorksite.value, 0)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>en {singleWorksite.label} · {singleWorksite.sublabel} · {singleWorksite.detail}</ChartHeadlineCaption>
                  </>
                ) : undefined}
              >
                {!byWorksite ? <BlockFailed what="el cumplimiento por faena y mecánico" retryHref={retryHref} /> : singleWorksite ? (
                  <ChartDataTable caption="Cumplimiento por faena y mecánico" headers={["Faena", "Mecánico", "Cumplimiento", "Pautas"]} rows={worksiteRows} />
                ) : (
                <>
                <CrossFilterBars
                  ariaLabel="Cumplimiento por faena y mecánico"
                  items={worksiteItems}
                  unit="%"
                  mode="percent"
                  max={100}
                  minN={MIN_CHECKS}
                  selectedKey={selectedWorksiteMechanic}
                  actionFor={(item) => {
                    const bucket = worksiteBuckets.find((row) => row.key === item.key)
                    if (!bucket?.worksiteId) return worksiteAction("", false)
                    return bucket.mechanicKey
                      ? mechanicAction(bucket.worksiteId, bucket.mechanicLabel ?? bucket.mechanicKey, item.key === selectedWorksiteMechanic)
                      : worksiteAction(bucket.worksiteId, item.key === selectedWorksiteMechanic)
                  }}
                  emptyMessage="Sin pautas con faena y mecánico en el período."
                  emptyAction={clearAction}
                />
                {worksiteRows.length > 0 && (
                  <ChartDataTable caption="Cumplimiento por faena y mecánico" headers={["Faena", "Mecánico", "Cumplimiento", "Pautas"]} rows={worksiteRows} />
                )}
                </>
                )}
              </ChartFrame>
            </ChartSlot>
          </>
        )}
      />

      <DashboardSection
        id="preventivo-equipos"
        title="Cumplimiento por equipo"
        note="Primero los equipos con ítems sin hacer. Clic en un equipo abre sus pautas: qué se hizo y qué no."
        links={[]}
        charts={(
          <PanelBlock span="full" padding="none">
            {byPlate ? (
              <ComplianceByEquipmentTable rows={byPlate.byPlate} selectedId={selected.equipmentId} openId={selected.openVehicleId} clearHref={clearHref} widerPeriod={widerPeriod} />
            ) : (
              <BlockFailed what="el cumplimiento por equipo" retryHref={retryHref} />
            )}
          </PanelBlock>
        )}
      />

      <DashboardSection
        id="preventivo-checklist"
        title="¿Qué se hizo en cada pauta?"
        note="Cada columna es una pauta. La patente abre sus ítems; el embudo filtra el panel por esa pauta."
        links={[]}
        charts={matrix ? (
          <ChecklistMatrixView matrix={matrix} selectedCheckId={selected.checkId} hrefForCheck={hrefForCheck} totalChecks={summary?.total} clearHref={clearHref} widerPeriod={widerPeriod} />
        ) : (
          <BlockFailed what="la matriz de pautas" retryHref={retryHref} />
        )}
      />
    </div>
  )
}
