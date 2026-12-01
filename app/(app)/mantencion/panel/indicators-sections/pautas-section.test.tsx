// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react"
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
vi.mock("../indicators-charts-lazy", () => ({
  WorkOrderFlowChart: (props: SeriesChartProps) => seriesChart("chart-flow", props),
  WorkOrderMixChart: (props: SeriesChartProps) => seriesChart("chart-mix", props),
  RecordsKindChart: (props: SeriesChartProps) => seriesChart("chart-records", props),
  OutOfServiceChart: (props: SeriesChartProps) => seriesChart("chart-days", props),
}))
vi.mock("@/components/charts/chart-data-export", () => ({ ChartDataExport: () => null }))

import { PautasSection } from "./pautas-section"
import { common, counts } from "./fixtures"

describe("PautasSection", () => {
  const base = {
    pautas: { counts: counts({ vencida: 2, proxima: 1, al_dia: 5, sin_lecturas: 2, sin_pauta: 3, baja: 1 }), total: 14, inWorkshop: 1, inWorkshopByOrder: 1, dueIn7Days: 0 },
    records: { points: [{ key: "2026-11", preventive: 3, corrective: 1, partial: true }], preventive: 3, preventivePrevious: 2 },
    outOfService: { points: [{ key: "2026-11", days: 4.5, partial: true }], total: 4.5, totalPrevious: 3 },
    ranking: [{ vehicleId: "v1", code: "KA-1", plate: "AAAA-01", count: 3 }, { vehicleId: "v2", code: "KA-2", plate: "AAAA-02", count: 2 }],
  }

  it("dos cifras con enlace en la tira; el % de pautas al día sale de al día sobre los equipos con pauta", () => {
    const { container } = render(<PautasSection {...common} {...base} showRanking />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    expect(container.querySelectorAll("[data-kpi-card]")).toHaveLength(0)
    const stat = within(region).getByRole("link", { name: /Equipos con la pauta al día/ })
    // 5 / (2 + 1 + 5 + 2) = 50 %: la cifra lleva a los equipos «al día» (PAN-6), no a su complemento (vencidas).
    expect(stat.textContent).toContain("50%")
    expect(stat.getAttribute("href")).toBe("/mantencion/equipos?estado=al_dia")
    const preventivos = within(region).getByRole("link", { name: /Registros preventivos/ })
    expect(preventivos.getAttribute("href")).toContain("tipo=P")
    // 3 vs 2: +50 %.
    expect(preventivos.textContent).toContain("+50 % vs. período anterior")
    // R5 (crítica 2026-12-01): «Días fuera de servicio» no enlaza: Equipos «en taller» es lo de hoy, otra magnitud.
    expect(within(region).queryByRole("link", { name: /Días fuera de servicio/ })).toBeNull()
    expect(region.textContent).toContain("+50 % vs. período anterior")
    for (const id of ["chart-records", "chart-days"]) expect(screen.getByTestId(id)).toBeTruthy()
    // Las pautas de hoy y el ranking son gráficos de barras, no franjas ni listas.
    const pautas = within(region).getByRole("img", { name: /^Equipos por estado de pauta hoy/ })
    expect(pautas.getAttribute("data-order")).toBe("input")
    expect(within(pautas).getByRole("link", { name: "Vencida" }).getAttribute("href")).toBe("/mantencion/equipos?estado=vencida")
    const ranking = within(region).getByRole("img", { name: /^Equipos con más órdenes de trabajo de reparación/ })
    expect(ranking.getAttribute("data-order")).toBe("desc")
    expect(within(ranking).getByRole("link", { name: "KA-1 · AAAA-01" }).getAttribute("href")).toBe("/flota/v1/mantencion")
    expect(region.textContent).toContain("Sin pauta")
    expect(region.textContent).not.toMatch(/sin_pauta|sin_lecturas/)
  })

  // R3 (tercera tanda): dos medidas de días con nombres parecidos. Cada rótulo dice qué cuenta y de dónde sale.
  it("«Días fuera de servicio, por equipo» dice que cuenta días-equipo según el estado de cada equipo", () => {
    render(<PautasSection {...common} {...base} showRanking />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    expect(within(region).getByText("Días fuera de servicio, por equipo")).toBeTruthy()
    expect(region.textContent).toContain("Días-equipo en mantención o fuera de servicio, según el estado de cada equipo")
  })

  it("PAN-6: con faena, «Equipos con la pauta al día» lleva a los al día de esa faena", () => {
    render(<PautasSection {...common} {...base} worksiteId="ws-1" showRanking />)
    expect(screen.getByRole("link", { name: /Equipos con la pauta al día/ }).getAttribute("href")).toBe("/mantencion/equipos?faena=ws-1&estado=al_dia")
  })

  it("PANN-18: el gráfico omite los estados en 0, pero «Ver datos» los conserva con su 0", () => {
    render(<PautasSection {...common} {...base} showRanking />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    const chart = within(region).getByRole("img", { name: /^Equipos por estado de pauta hoy/ })
    expect([...chart.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Vencida: 2", "Próxima: 1", "Al día: 5", "Sin lecturas: 2", "Sin pauta definida: 3"])
    expect(within(chart).queryByText(/Sin preventiva/)).toBeNull()
    const table = within(region).getByRole("table", { name: "Estado de las pautas hoy" })
    expect(within(table).getByRole("row", { name: /Sin información de preventiva\s*0/ })).toBeTruthy()
  })

  it("«Sin información de preventiva» sale en el gráfico, en su tabla y en el texto de cobertura, no como al día", () => {
    render(<PautasSection {...common} {...base} pautas={{ ...base.pautas, counts: counts({ vencida: 1, al_dia: 4, sin_preventiva: 3, sin_pauta: 1 }) }} showRanking />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    const chart = within(region).getByRole("img", { name: /^Equipos por estado de pauta hoy/ })
    // En el eje va corto («Sin preventiva»: el largo no cabe en 22 caracteres) y el nombre completo, en el detalle.
    const bar = within(chart).getByRole("link", { name: "Sin preventiva" })
    expect(bar.getAttribute("href")).toBe("/mantencion/equipos?estado=sin_preventiva")
    expect(bar.getAttribute("data-detail")).toBe("Sin información de preventiva")
    const stat = within(region).getByRole("link", { name: /Equipos con la pauta al día/ })
    // UI-PAN-34: la cifra dice sólo «N de M con pauta»; «sin información de preventiva» vive en el gráfico.
    expect(stat.textContent).toContain("4 de 8 con pauta · hoy")
    expect(stat.textContent).not.toMatch(/sin información de preventiva/)
    // 4 al día sobre 1 + 4 + 3 con pauta = 50 %: los sin información cuentan en el total, no como al día.
    expect(stat.textContent).toContain("50%")
    expect(region.textContent).not.toMatch(/sin_preventiva/)
  })

  it("las preventivas declaradas se cuentan bajo el % al día y se listan con su respaldo y su origen", () => {
    render(<PautasSection {...common} {...base} pautas={{ ...base.pautas, declaredPreventives: [{ vehicleId: "v-9", code: "KA-9", plate: "ZZZZ-09", state: "al_dia" as const, date: "2026-03-10", reading: 60_000, intervalValue: 20_000, evidence: "OT-1234" }] }} showRanking />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    // La declarada se dice una vez, en la nota bajo el gráfico (UI-PAN-34), no en la cifra.
    expect(within(region).getByText(/1 equipo con la preventiva declarada, anterior a la plataforma/)).toBeTruthy()
    const table = within(region).getByRole("table", { name: "Preventivas declaradas" })
    expect(table.textContent).toContain("KA-9 · ZZZZ-09")
    expect(table.textContent).toContain("OT-1234")
    expect(table.textContent).toContain("Declarada, anterior a la plataforma")
  })

  it("sin preventivas declaradas no hay línea ni tabla", () => {
    render(<PautasSection {...common} {...base} showRanking />)
    expect(screen.queryByRole("table", { name: "Preventivas declaradas" })).toBeNull()
    expect(screen.queryByText(/preventiva declarada/)).toBeNull()
  })

  it("con empate en la cima no hay un «equipo con más»: se dice cuántos empatan", () => {
    render(
      <PautasSection
        {...common}
        {...base}
        ranking={[{ vehicleId: "v1", code: "KA-1", plate: "AAAA-01", count: 2 }, { vehicleId: "v2", code: "KA-2", plate: "AAAA-02", count: 2 }, { vehicleId: "v3", code: "KA-3", plate: "AAAA-03", count: 2 }]}
        showRanking
      />,
    )
    expect(screen.getByText("3 equipos empatan con 2 OT de reparación en el período")).toBeTruthy()
    expect(screen.queryByText(/el equipo con más/)).toBeNull()
  })

  // R3 (crítica 2026-12-01): un solo equipo no dibuja una barra aislada; la cifra va en el titular y queda su ficha.
  it("con un solo equipo en el ranking, el titular dice la cifra y no hay barra", () => {
    render(<PautasSection {...common} {...base} ranking={[{ vehicleId: "v1", code: "KA-1", plate: "AAAA-01", count: 3 }]} showRanking />)
    expect(screen.queryByRole("img", { name: /^Equipos con más órdenes de trabajo de reparación/ })).toBeNull()
    expect(screen.getByText(/OT de reparación en KA-1, el único equipo con 2 o más en el período/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver la ficha de KA-1" }).getAttribute("href")).toBe("/flota/v1/mantencion")
  })

  it("sin equipos repetidos (ranking vacío) no se pinta la celda del ranking", () => {
    render(<PautasSection {...common} {...base} ranking={[]} showRanking />)
    expect(screen.queryByText("Equipos con más OT de reparación")).toBeNull()
    // Con tres gráficos «one» la fila a 2 columnas quedaría coja: `layoutChartGrid` ensancha uno para cerrarla.
    const cells = [
      screen.getByTestId("chart-records"),
      screen.getByRole("heading", { name: "Estado de las pautas hoy" }),
      screen.getByTestId("chart-days"),
    ].map((node) => node.closest("div.min-w-0.border-l"))
    expect(cells.every((cell) => cell !== null)).toBe(true)
    expect(cells.filter((cell) => cell?.className.includes("xl:col-span-2")).length).toBe(1)
  })

  it("quien no ve OT no recibe el ranking, que sale de las órdenes", () => {
    render(<PautasSection {...common} {...base} ranking={null} showRanking={false} />)
    expect(screen.queryByText("Equipos con más OT de reparación")).toBeNull()
    expect(screen.queryByRole("link", { name: "Órdenes de trabajo" })).toBeNull()
  })

  it("sin equipos, registros ni detenciones muestra un solo vacío con su enlace a Equipos", () => {
    const { container } = render(
      <PautasSection
        {...common}
        pautas={{ counts: counts(), total: 0, inWorkshop: 0, inWorkshopByOrder: 0, dueIn7Days: 0 }}
        records={{ points: [{ key: "2026-11", preventive: 0, corrective: 0, partial: true }], preventive: 0, preventivePrevious: 0 }}
        outOfService={{ points: [{ key: "2026-11", days: 0, partial: true }], total: 0, totalPrevious: 0 }}
        ranking={[]}
        showRanking
      />,
    )
    expect(container.querySelectorAll("[data-kpi-card]")).toHaveLength(0)
    expect(screen.queryByRole("link", { name: /Equipos con la pauta al día/ })).toBeNull()
    expect(screen.getByRole("heading", { name: "Aún no hay equipos con pauta en el módulo" })).toBeTruthy()
    expect(within(screen.getByRole("region", { name: "Pautas y disponibilidad" })).getByRole("link", { name: /Ir a Equipos/ }).getAttribute("href")).toBe("/mantencion/equipos")
  })

  it("sin equipos con pauta el porcentaje no se inventa: la cifra dice qué falta", () => {
    render(<PautasSection {...common} {...base} pautas={{ counts: counts({ sin_pauta: 4 }), total: 4, inWorkshop: 0, inWorkshopByOrder: 0, dueIn7Days: 0 }} showRanking />)
    expect(screen.getByText("Aún no hay equipos con pauta")).toBeTruthy()
  })
})
