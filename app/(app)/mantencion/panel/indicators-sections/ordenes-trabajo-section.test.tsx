// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react"
import { CHART_COLORS } from "@/lib/chart-palette"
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

import { formatDuration, mttrStat, WorkOrdersSection } from "./ordenes-trabajo-section"
import { common, point } from "./fixtures"

describe("WorkOrdersSection", () => {
  const stats = { closed: 4, closedPrevious: 2, mttrHours: 27, repairClosed: 6, repairMeasured: 5 }

  it("una tira de cifras con enlace a /mantencion/ot, variación en texto y sin tiles ni enums crudos", () => {
    const { container } = render(
      <WorkOrdersSection
        {...common}
        series={[point("2026-10", { created: 3, closed: 1, backlog: 2 }), point("2026-11", { created: 2, closed: 3, backlog: 1, partial: true })]}
        stats={stats}
        byStatus={[{ status: "solicitada", count: 2 }, { status: "en_ejecucion", count: 1 }]}
      />,
    )
    const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
    expect(container.querySelectorAll("[data-kpi-card]")).toHaveLength(0)
    // Los enlaces de acción «Ver las N OT abiertas» no son cifras de la tira: la tira es cerradas y tiempo medio.
    const strip = within(region).getAllByRole("link").filter((link) => (link.getAttribute("href") ?? "").startsWith("/mantencion/ot?") && /OT cerradas|Tiempo medio/.test(link.textContent ?? ""))
    // Las OT abiertas son el total del gráfico por estado: su cifra va en el titular del gráfico, no repetida en la tira (A5).
    expect(strip).toHaveLength(2)
    // R3 (tercera tanda): el total de abiertas se dice una vez. Aquí el titular del gráfico ya dice «de 3 OT abiertas»: el enlace
    // de acción no repite la cifra.
    expect(within(region).getByRole("link", { name: "Ver las OT abiertas" })).toBeTruthy()
    // La OT no lleva costo (decisión 2026-11-17): la tira no publica mano de obra ni costo alguno.
    expect(region.textContent).not.toMatch(/Mano de obra|costo/i)
    expect(within(region).queryByRole("link", { name: /^OT abiertas/ })).toBeNull()
    expect(within(region).getByText("de 3 OT abiertas están en «Por asignar», la etapa con más")).toBeTruthy()
    expect(within(region).getByRole("link", { name: /^Ver las OT abiertas/ }).getAttribute("href")).toBe("/mantencion/ot?estado=abiertas")
    // 4 vs 2 cerradas: +100 %, como texto junto a la cifra.
    expect(within(region).getByRole("link", { name: /^OT cerradas en el período/ }).textContent).toContain("+100 % vs. período anterior")
    expect(within(region).getByText("27 h")).toBeTruthy()
    // Los estados son un gráfico de barras en el orden del flujo, con su enlace; en español, no el enum.
    const chart = within(region).getByRole("img", { name: /^OT abiertas hoy por estado/ })
    expect(chart.getAttribute("data-order")).toBe("input")
    expect(within(chart).getByRole("link", { name: "Por asignar" }).getAttribute("href")).toBe("/mantencion/ot?estado=solicitada")
    expect(within(chart).getByText(/En taller/)).toBeTruthy()
    // Sólo «Por asignar» va en naranja (lo pendiente); la etapa en curso va en el tono categórico, no en el naranja (punto 5).
    expect([...chart.querySelectorAll("li")].map((item) => item.getAttribute("data-color"))).toEqual(["var(--color-signal)", CHART_COLORS.violet])
    expect(region.textContent).not.toMatch(/solicitada|en_ejecucion/)
    expect(screen.getByTestId("chart-flow")).toBeTruthy()
    expect(screen.getByTestId("chart-mix")).toBeTruthy()
  })

  // R3 (crítica 2026-12-01, tercera tanda): «Por asignar 5» estaba en la franja «Hoy» y en una barra, y «26 OT abiertas» en el
  // enlace y en el titular. Cada cifra se dice una vez.
  describe("no repite lo que la franja «Hoy» ya dice", () => {
    const byStatus = [
      { status: "solicitada" as const, count: 5 }, { status: "asignada" as const, count: 7 }, { status: "en_ejecucion" as const, count: 7 },
      { status: "trabajo_terminado" as const, count: 3 }, { status: "recepcionada" as const, count: 4 },
    ]
    const flow = [point("2026-11", { created: 3, closed: 1, backlog: 2 })]
    const chartOf = () => within(screen.getByRole("region", { name: "Órdenes de trabajo" })).getByRole("img", { name: /^OT abiertas hoy por estado/ })

    it("si la franja ya dice las por asignar, el gráfico omite esa barra, el titular habla de las OT con mecánico y el enlace dice el total de abiertas", () => {
      render(<WorkOrdersSection {...common} series={flow} stats={stats} byStatus={byStatus} unassignedInStrip={5} />)
      const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
      expect([...chartOf().querySelectorAll("li")].map((item) => item.textContent)).toEqual([
        "Asignada: 7", "En taller: 7", "Por recibir: 3", "Por conformidad: 4",
      ])
      expect(within(region).getByText("de 21 OT con mecánico están en «Asignada», la etapa con más")).toBeTruthy()
      // El 26 se dice una sola vez: en el enlace, no en el titular.
      expect(within(region).getByRole("link", { name: "Ver las 26 OT abiertas" })).toBeTruthy()
      expect(region.textContent).not.toMatch(/de 26 OT abiertas/)
      // Y la nota del gráfico dice adónde fue la barra.
      expect(region.textContent).toContain("sin las 5 por asignar, que van arriba")
      // La tabla «Ver datos» es la misma que el gráfico.
      expect(within(region).queryByRole("rowheader", { name: "Por asignar" })).toBeNull()
    })

    it("sin la franja (quien no asigna, o con un equipo elegido) la barra se queda, con el total en el titular y sin cifra en el enlace", () => {
      render(<WorkOrdersSection {...common} series={flow} stats={stats} byStatus={byStatus} unassignedInStrip={null} />)
      const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
      expect([...chartOf().querySelectorAll("li")].map((item) => item.textContent)).toContain("Por asignar: 5")
      expect(within(region).getByText("de 26 OT abiertas están en «Asignada», la etapa con más")).toBeTruthy()
      expect(within(region).getByRole("link", { name: "Ver las OT abiertas" })).toBeTruthy()
      expect(region.textContent).not.toContain("que van arriba")
    })

    it("si la franja y la barra no cuentan lo mismo, no se omite nada: no se esconde una diferencia", () => {
      render(<WorkOrdersSection {...common} series={flow} stats={stats} byStatus={byStatus} unassignedInStrip={4} />)
      expect([...chartOf().querySelectorAll("li")].map((item) => item.textContent)).toContain("Por asignar: 5")
    })

    it("la franja en «Ninguna» no deja una nota sobre una barra que no existe", () => {
      render(<WorkOrdersSection {...common} series={flow} stats={stats} byStatus={byStatus.filter((item) => item.status !== "solicitada")} unassignedInStrip={0} />)
      const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
      expect(region.textContent).not.toContain("que van arriba")
      expect(within(region).getByText("de 21 OT abiertas están en «Asignada», la etapa con más")).toBeTruthy()
    })

    it("si sólo hay OT por asignar y la franja las dice, el gráfico no queda vacío: la tira de OT abiertas toma el relevo", () => {
      render(<WorkOrdersSection {...common} series={flow} stats={stats} byStatus={[{ status: "solicitada", count: 2 }]} unassignedInStrip={2} />)
      const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
      expect(within(region).queryByRole("img", { name: /^OT abiertas hoy por estado/ })).toBeNull()
      expect(within(region).getByRole("link", { name: /^OT abiertas/ })).toBeTruthy()
    })
  })

  it("el filtro de faena viaja a los enlaces", () => {
    render(
      <WorkOrdersSection {...common} worksiteId="ws-1" series={[point("2026-11", { created: 1 })]} stats={stats} byStatus={[{ status: "solicitada", count: 1 }]} />,
    )
    const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
    for (const name of [/^OT cerradas en el período/, /^Tiempo medio/]) {
      expect(within(region).getByRole("link", { name }).getAttribute("href")).toContain("faena=ws-1")
    }
    expect(within(region).getByRole("link", { name: "Por asignar" }).getAttribute("href")).toContain("faena=ws-1")
  })

  it("PAN-1: «cerradas en el período» y el tiempo de reparación abren la lista con los días de cierre del período", () => {
    render(<WorkOrdersSection {...common} series={[point("2026-11", { created: 1 })]} stats={stats} byStatus={[{ status: "solicitada", count: 1 }]} />)
    const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
    for (const name of [/^OT cerradas en el período/, /^Tiempo medio/]) {
      expect(within(region).getByRole("link", { name }).getAttribute("href")).toBe("/mantencion/ot?estado=cerrada&cerradaDesde=2026-11-01&cerradaHasta=2026-11-13")
    }
  })

  it("PAN-1: con faena y equipo elegidos, ambos viajan junto a los días de cierre", () => {
    render(<WorkOrdersSection {...common} worksiteId="ws-1" equipmentId="v-1" series={[point("2026-11", { created: 1 })]} stats={stats} byStatus={[{ status: "solicitada", count: 1 }]} />)
    const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
    expect(within(region).getByRole("link", { name: /^OT cerradas en el período/ }).getAttribute("href")).toBe("/mantencion/ot?faena=ws-1&equipo=v-1&estado=cerrada&cerradaDesde=2026-11-01&cerradaHasta=2026-11-13")
  })

  it("PANN-5: con un equipo elegido todos los enlaces a las OT llevan `equipo`", () => {
    render(<WorkOrdersSection {...common} equipmentId="v-1" series={[point("2026-11", { created: 1 })]} stats={stats} byStatus={[{ status: "solicitada", count: 1 }]} />)
    const region = screen.getByRole("region", { name: "Órdenes de trabajo" })
    const otLinks = within(region).getAllByRole("link").filter((link) => (link.getAttribute("href") ?? "").startsWith("/mantencion/ot"))
    // Encabezado de la sección, dos cifras de la tira y la barra «Por asignar».
    expect(otLinks.length).toBeGreaterThanOrEqual(4)
    for (const link of otLinks) expect(link.getAttribute("href")).toContain("equipo=v-1")
    expect(within(region).getByRole("link", { name: "Por asignar" }).getAttribute("href")).toBe("/mantencion/ot?equipo=v-1&estado=solicitada")
  })

  it("sin equipo elegido ningún enlace lleva `equipo`", () => {
    render(<WorkOrdersSection {...common} series={[point("2026-11", { created: 1 })]} stats={stats} byStatus={[{ status: "solicitada", count: 1 }]} />)
    for (const link of within(screen.getByRole("region", { name: "Órdenes de trabajo" })).getAllByRole("link")) expect(link.getAttribute("href")).not.toContain("equipo=")
  })

  it("sin ninguna OT muestra un solo vacío con su enlace, sin cifras ni gráficos", () => {
    const { container } = render(
      <WorkOrdersSection {...common} series={[point("2026-11")]} stats={{ closed: 0, closedPrevious: 0, mttrHours: null, repairClosed: 0 }} byStatus={[]} />,
    )
    expect(container.querySelectorAll("[data-kpi-card]")).toHaveLength(0)
    expect(screen.queryByRole("link", { name: /^OT abiertas/ })).toBeNull()
    expect(screen.getByRole("heading", { name: "Todavía no hay órdenes de trabajo en este período" })).toBeTruthy()
    expect(screen.getByRole("link", { name: /Ver órdenes de trabajo/ }).getAttribute("href")).toBe("/mantencion/ot")
    expect(screen.queryByTestId("chart-flow")).toBeNull()
  })

  it("una consulta caída (null) da «Sin dato» en su cifra y no pinta su gráfico, sin tumbar al resto", () => {
    render(
      <WorkOrdersSection {...common} series={null} stats={null} byStatus={[{ status: "asignada", count: 2 }]} />,
    )
    expect(screen.getAllByText("Sin dato")).toHaveLength(2)
    expect(screen.getByText("OT abiertas, todas en «Asignada»")).toBeTruthy()
    expect(screen.queryByTestId("chart-flow")).toBeNull()
    expect(within(screen.getByRole("img", { name: /^OT abiertas hoy por estado/ })).getByText(/Asignada/)).toBeTruthy()
  })

  it("sin el gráfico por estado, la cifra de OT abiertas vuelve a la tira", () => {
    render(<WorkOrdersSection {...common} series={[point("2026-11", { created: 1 })]} stats={stats} byStatus={null} />)
    const abiertas = screen.getByRole("link", { name: /^OT abiertas/ })
    expect(abiertas.textContent).toContain("Sin dato")
    expect(abiertas.getAttribute("href")).toBe("/mantencion/ot?estado=abiertas")
    expect(screen.queryByRole("img", { name: /^OT abiertas hoy por estado/ })).toBeNull()
  })

  it("sin cierres en el período la cifra dice qué falta en vez de un cero", () => {
    render(
      <WorkOrdersSection {...common} series={[point("2026-11", { created: 1, backlog: 1 })] } stats={{ closed: 0, closedPrevious: 0, mttrHours: null, repairClosed: 0 }} byStatus={[{ status: "solicitada", count: 1 }]} />,
    )
    expect(screen.getByText("Ninguna OT se cerró en el período")).toBeTruthy()
    // «Sin dato» es una consulta que falló; sin reparaciones cerradas, la cifra dice por qué no hay (crítica 2026-11-15).
    const mttr = screen.getByRole("link", { name: /^Tiempo medio de reparación/ })
    expect(mttr.textContent).toContain("Sin reparaciones")
    expect(mttr.textContent).not.toContain("Sin dato")
  })

  // P1 (crítica 2026-12-01): «0,02 h» sobre 2 reparaciones. Un plazo va con su `n` y, bajo 5, dice «Datos insuficientes».
  it("el tiempo medio de reparación lleva su n y, con menos de 5 reparaciones medidas, dice «Datos insuficientes»", () => {
    const few = mttrStat({ closed: 2, closedPrevious: 0, mttrHours: 0.02, repairClosed: 2, repairMeasured: 2 }, "/x")
    expect(few).toMatchObject({ value: "Datos insuficientes", valueKind: "text", secondary: "Sólo 2 reparaciones" })
    const enough = mttrStat({ closed: 6, closedPrevious: 0, mttrHours: 27, repairClosed: 7, repairMeasured: 5 }, "/x")
    expect(enough).toMatchObject({ value: "27 h", valueKind: "number", secondary: "De 5 reparaciones" })
    // Los datos viejos sin `repairMeasured` usan las cerradas como muestra.
    expect(mttrStat({ closed: 1, closedPrevious: 0, mttrHours: 3, repairClosed: 1 }, "/x").secondary).toBe("Sólo 1 reparación")
    expect(mttrStat({ closed: 0, closedPrevious: 0, mttrHours: null, repairClosed: 0, repairMeasured: 0 }, "/x").value).toBe("Sin reparaciones")
  })

  it("las duraciones cortas van en minutos, las medianas en horas y las largas en días", () => {
    expect(formatDuration(0.02)).toBe("1 min")
    expect(formatDuration(0.75)).toBe("45 min")
    expect(formatDuration(27)).toBe("27 h")
    expect(formatDuration(126)).toBe("5,3 días")
  })
})
