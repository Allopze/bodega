// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

// Los gráficos de recharts se sustituyen: aquí se mira la estructura de las secciones (tira de cifras,
// enlaces, vacíos y qué gráficos se piden), no el dibujo. El gráfico de barras queda como un
// `[role="img"]` con su nombre y una lista de sus ítems (rótulo, cifra, color y enlace).
vi.mock("@/components/charts/bar-ranking-chart-lazy", () => ({
  BarRankingChartLazy: (props: { ariaLabel: string; order?: string; items: Array<{ key: string; label: string; value: number; href?: string; color?: string; detail?: string }> }) => (
    <div role="img" aria-label={`${props.ariaLabel}; «Ver datos» trae las cifras exactas`} data-order={props.order}>
      <ul>
        {props.items.map((item) => (
          <li key={item.key} data-color={item.color ?? ""}>
            {item.href ? <a href={item.href} data-detail={item.detail}>{item.label}</a> : item.label}: {item.value}
          </li>
        ))}
      </ul>
    </div>
  ),
}))
// Cada gráfico de evolución expone la granularidad y el pie (`scopeNote`) y la nota del Excel que recibe.
type SeriesChartProps = { granularity: string; scopeNote: string; excel?: { notes?: string[] } }
const seriesChart = (testId: string, props: SeriesChartProps) => (
  <div data-testid={testId} data-granularity={props.granularity} data-note={props.scopeNote} data-excel-note={props.excel?.notes?.[0] ?? ""} />
)
vi.mock("./indicators-charts-lazy", () => ({
  WorkOrderFlowChart: (props: SeriesChartProps) => seriesChart("chart-flow", props),
  WorkOrderMixChart: (props: SeriesChartProps) => seriesChart("chart-mix", props),
  RecordsKindChart: (props: SeriesChartProps) => seriesChart("chart-records", props),
  OutOfServiceChart: (props: SeriesChartProps) => seriesChart("chart-days", props),
}))
vi.mock("@/components/charts/chart-data-export", () => ({ ChartDataExport: () => null }))

import { PautasSection, WorkOrdersSection } from "./indicators-sections"
import { common, counts, point } from "./indicators-sections/fixtures"

describe("ventana de los gráficos de evolución", () => {
  it("las series usan la granularidad y el pie de la ventana (también en la nota del Excel); lo de hoy y los rankings, el período", () => {
    const { container } = render(
      <>
        <WorkOrdersSection
          {...common}
          canExport
          series={[point("2026-10", { created: 3, closed: 1, backlog: 2 }), point("2026-11", { created: 2, repairOnly: 2, partial: true })]}
          stats={{ closed: 4, closedPrevious: 2, mttrHours: 27, repairClosed: 3 }}
          byStatus={[{ status: "solicitada", count: 2 }]}
        />
        <PautasSection
          {...common}
          canExport
          pautas={{ counts: counts({ al_dia: 2 }), total: 2, inWorkshop: 0, inWorkshopByOrder: 0, dueIn7Days: 0 }}
          records={{ points: [{ key: "2026-11", preventive: 1, corrective: 0, partial: true }], preventive: 1, preventivePrevious: 0 }}
          outOfService={{ points: [{ key: "2026-11", days: 1, partial: true }], total: 1, totalPrevious: 0 }}
          ranking={[{ vehicleId: "v1", code: "KA-1", plate: "AAAA-01", count: 3 }]}
          showRanking
        />
      </>,
    )
    for (const id of ["chart-flow", "chart-mix", "chart-records", "chart-days"]) {
      const chart = screen.getByTestId(id)
      expect(chart.getAttribute("data-granularity")).toBe("month")
      expect(chart.getAttribute("data-note")).toBe(common.chartNote)
      expect(chart.getAttribute("data-excel-note")).toBe(common.chartNote)
    }
    // El ranking sigue diciendo el período, no la ventana (su descripción y su tabla «Ver datos» van con `scopeNote`).
    expect(container.textContent).toContain(common.scopeNote)
    expect(container.textContent).not.toContain("Últimos 6 meses")
  })
})
