// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react"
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
  }

  it("dos cifras en la tira (sin el % de pautas al día, que vive en Planificación) y las barras de estado llevan a Planificación", () => {
    const { container } = render(<PautasSection {...common} {...base} canViewOrders />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    expect(container.querySelectorAll("[data-kpi-card]")).toHaveLength(0)
    // SIM-PAN-3: «Equipos con la pauta al día» ya no se repite aquí: el estado se mide en una sola pestaña.
    expect(within(region).queryByText(/Equipos con la pauta al día/)).toBeNull()
    const preventivos = within(region).getByRole("link", { name: /Registros preventivos/ })
    expect(preventivos.getAttribute("href")).toContain("tipo=P")
    // 3 vs 2: +50 %.
    expect(preventivos.textContent).toContain("+50 % vs. período anterior")
    // R5 (crítica 2026-12-01): «Días fuera de servicio» no enlaza: Equipos «en taller» es lo de hoy, otra magnitud.
    expect(within(region).queryByRole("link", { name: /Días detenidos/ })).toBeNull()
    expect(region.textContent).toContain("+50 % vs. período anterior")
    for (const id of ["chart-records", "chart-days"]) expect(screen.getByTestId(id)).toBeTruthy()
    // Las pautas de hoy son un gráfico de barras y cada barra lleva a Planificación con su estado.
    const pautas = within(region).getByRole("img", { name: /^Equipos por estado de pauta hoy/ })
    expect(pautas.getAttribute("data-order")).toBe("input")
    expect(within(pautas).getByRole("link", { name: "Vencida" }).getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion&estado=vencida")
    expect(within(pautas).getByRole("link", { name: "Próxima" }).getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion&estado=proxima")
    expect(within(pautas).getByRole("link", { name: "Al día" }).getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion&estado=al_dia")
    // Planificación junta los tres «sin dato» en un solo estado.
    expect(within(pautas).getByRole("link", { name: "Sin lecturas" }).getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion&estado=sin_dato")
    expect(within(pautas).getByRole("link", { name: "Sin pauta" }).getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion&estado=sin_dato")
    // El ranking «Equipos con más OT de reparación» ya no está: «Equipos con más correctivas» dice lo mismo (SIM-PAN-3).
    expect(within(region).queryByRole("img", { name: /^Equipos con más órdenes de trabajo de reparación/ })).toBeNull()
    expect(region.textContent).not.toContain("OT de reparación")
    expect(region.textContent).toContain("Sin pauta")
    expect(region.textContent).not.toMatch(/sin_pauta|sin_lecturas/)
  })

  // R3 (tercera tanda): dos medidas de días con nombres parecidos. Cada rótulo dice qué cuenta y de dónde sale.
  it("«Días detenidos, por equipo» dice que cuenta días-equipo según el estado de cada equipo", () => {
    render(<PautasSection {...common} {...base} canViewOrders />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    expect(within(region).getByText("Días detenidos, por equipo")).toBeTruthy()
    expect(region.textContent).toContain("Días-equipo en mantención o reparación, según el estado de cada equipo")
  })

  it("con faena elegida, la barra lleva a Planificación con esa faena", () => {
    render(<PautasSection {...common} {...base} worksiteId="ws-1" canViewOrders />)
    const chart = screen.getByRole("img", { name: /^Equipos por estado de pauta hoy/ })
    expect(within(chart).getByRole("link", { name: "Al día" }).getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion&estado=al_dia&faena=ws-1")
  })

  it("PANN-18: el gráfico omite los estados en 0, pero «Ver datos» los conserva con su 0", () => {
    render(<PautasSection {...common} {...base} canViewOrders />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    const chart = within(region).getByRole("img", { name: /^Equipos por estado de pauta hoy/ })
    expect([...chart.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Vencida: 2", "Próxima: 1", "Al día: 5", "Sin lecturas: 2", "Sin pauta: 3"])
    expect(within(chart).queryByText(/Sin preventiva/)).toBeNull()
    const table = within(region).getByRole("table", { name: "Estado de las pautas hoy" })
    expect(within(table).getByRole("row", { name: /Sin información de preventiva\s*0/ })).toBeTruthy()
  })

  it("«Sin información de preventiva» sale en el gráfico y en su tabla, no como al día", () => {
    render(<PautasSection {...common} {...base} pautas={{ ...base.pautas, counts: counts({ vencida: 1, al_dia: 4, sin_preventiva: 3, sin_pauta: 1 }) }} canViewOrders />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    const chart = within(region).getByRole("img", { name: /^Equipos por estado de pauta hoy/ })
    // En el eje va corto («Sin preventiva»: el largo no cabe en 22 caracteres) y el nombre completo, en el detalle.
    const bar = within(chart).getByRole("link", { name: "Sin preventiva" })
    expect(bar.getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion&estado=sin_dato")
    expect(bar.getAttribute("data-detail")).toBe("Sin información de preventiva")
    expect(region.textContent).not.toMatch(/sin_preventiva/)
  })

  it("las preventivas declaradas se cuentan bajo el % al día y se listan con su respaldo y su origen", () => {
    render(<PautasSection {...common} {...base} pautas={{ ...base.pautas, declaredPreventives: [{ vehicleId: "v-9", code: "KA-9", plate: "ZZZZ-09", state: "al_dia" as const, date: "2026-03-10", reading: 60_000, intervalValue: 20_000, evidence: "OT-1234" }] }} canViewOrders />)
    const region = screen.getByRole("region", { name: "Pautas y disponibilidad" })
    // La declarada se dice una vez, en la nota bajo el gráfico (UI-PAN-34), no en la cifra.
    expect(within(region).getByText(/1 equipo con la preventiva declarada, anterior a la plataforma/)).toBeTruthy()
    const table = within(region).getByRole("table", { name: "Preventivas declaradas" })
    expect(table.textContent).toContain("KA-9 · ZZZZ-09")
    expect(table.textContent).toContain("OT-1234")
    expect(table.textContent).toContain("Declarada, anterior a la plataforma")
  })

  it("sin preventivas declaradas no hay línea ni tabla", () => {
    render(<PautasSection {...common} {...base} canViewOrders />)
    expect(screen.queryByRole("table", { name: "Preventivas declaradas" })).toBeNull()
    expect(screen.queryByText(/preventiva declarada/)).toBeNull()
  })

  it("con tres gráficos la fila a 2 columnas no queda coja: `layoutChartGrid` ensancha uno", () => {
    render(<PautasSection {...common} {...base} canViewOrders />)
    const cells = [
      screen.getByTestId("chart-records"),
      screen.getByRole("heading", { name: "Estado de las pautas hoy" }),
      screen.getByTestId("chart-days"),
    ].map((node) => node.closest("div.min-w-0.border-l"))
    expect(cells.every((cell) => cell !== null)).toBe(true)
    expect(cells.filter((cell) => cell?.className.includes("xl:col-span-2")).length).toBe(1)
  })

  it("quien no ve OT no recibe el enlace a las órdenes abiertas", () => {
    render(<PautasSection {...common} {...base} canViewOrders={false} />)
    expect(screen.queryByRole("link", { name: "Ver órdenes abiertas" })).toBeNull()
    cleanup()
    render(<PautasSection {...common} {...base} canViewOrders />)
    expect(screen.getByRole("link", { name: "Ver órdenes abiertas" })).toBeTruthy()
  })

  it("sin equipos, registros ni detenciones muestra un solo vacío con su enlace a Equipos", () => {
    const { container } = render(
      <PautasSection
        {...common}
        pautas={{ counts: counts(), total: 0, inWorkshop: 0, inWorkshopByOrder: 0, dueIn7Days: 0 }}
        records={{ points: [{ key: "2026-11", preventive: 0, corrective: 0, partial: true }], preventive: 0, preventivePrevious: 0 }}
        outOfService={{ points: [{ key: "2026-11", days: 0, partial: true }], total: 0, totalPrevious: 0 }}
        canViewOrders
      />,
    )
    expect(container.querySelectorAll("[data-kpi-card]")).toHaveLength(0)
    expect(screen.queryByRole("link", { name: /Equipos con la pauta al día/ })).toBeNull()
    expect(screen.getByRole("heading", { name: "Aún no hay equipos con pauta en el módulo" })).toBeTruthy()
    expect(within(screen.getByRole("region", { name: "Pautas y disponibilidad" })).getByRole("link", { name: /Ir a Equipos/ }).getAttribute("href")).toBe("/mantencion/equipos")
  })
})
