// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/components/charts/chart-data-export", () => ({ ChartDataExport: vi.fn(() => null) }))
import { ChartDataExport } from "@/components/charts/chart-data-export"

import { bucketFullLabel, OutOfServiceChart, peakOf, RecordsKindChart, WorkOrderFlowChart, WorkOrderMixChart } from "./indicators-charts"

const common = { granularity: "month" as const, scopeNote: "01-09-2026 al 13-11-2026 · todas las faenas" }

describe("gráficos de los Indicadores de mantención", () => {
  it("el flujo de OT dice en qué período se pidió más trabajo (no repite los tiles) y trae su tabla «Ver datos»", () => {
    render(
      <WorkOrderFlowChart
        {...common}
        data={[
          { key: "2026-09", created: 4, closed: 1, backlog: 3, partial: false },
          { key: "2026-10", created: 2, closed: 3, backlog: 2, partial: false },
          { key: "2026-11", created: 1, closed: 0, backlog: 3, partial: true },
        ]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Órdenes de trabajo: creadas, cerradas y en cola" })).toBeTruthy()
    // El titular es el pico de OT creadas (septiembre, 4), no el total en cola ni el de cerradas, que son tiles.
    expect(screen.getByText(/OT creadas en sept 2026, el período con más/)).toBeTruthy()
    expect(screen.queryByText(/en cola hoy/)).toBeNull()
    expect(screen.getByText(/el último mes es parcial/)).toBeTruthy()
    expect(screen.getByText("Ver datos")).toBeTruthy()
    expect(screen.getByRole("table", { hidden: true, name: "Órdenes de trabajo: creadas, cerradas y en cola" })).toBeTruthy()
  })

  it("el mes en curso que ya supera a los cerrados se dice, en vez de coronar a uno cerrado más bajo (crítica 2026-11-15, paso 5)", () => {
    render(
      <>
        <OutOfServiceChart
          {...common}
          data={[{ key: "2026-09", partial: false, days: 12 }, { key: "2026-10", partial: false, days: 23.8 }, { key: "2026-11", partial: true, days: 58 }]}
        />
        <WorkOrderFlowChart
          {...common}
          data={[
            { key: "2026-10", created: 4, closed: 1, backlog: 3, partial: false },
            { key: "2026-11", created: 9, closed: 0, backlog: 12, partial: true },
          ]}
        />
      </>,
    )
    expect(screen.getByText(/días-equipo fuera de servicio en nov 2026, que sigue en curso y ya supera a todos los meses anteriores del gráfico/)).toBeTruthy()
    expect(screen.queryByText(/el período con más/)).toBeNull()
    // La cifra del titular es la del mes en curso (también está en «Ver datos»).
    expect(screen.getAllByText("58").length).toBeGreaterThan(0)
    expect(screen.getByText(/OT creadas en nov 2026, que sigue en curso y ya supera/)).toBeTruthy()
  })

  it("sin ningún dato cada gráfico devuelve null (su celda se oculta)", () => {
    const empty = [{ key: "2026-11", partial: true }]
    const { container } = render(
      <>
        <WorkOrderFlowChart {...common} data={[{ ...empty[0]!, created: 0, closed: 0, backlog: 0 }]} />
        <WorkOrderMixChart {...common} data={[{ ...empty[0]!, repairOnly: 0, maintenanceOnly: 0, both: 0 }]} />
        <RecordsKindChart {...common} data={[{ ...empty[0]!, preventive: 0, corrective: 0 }]} />
        <OutOfServiceChart {...common} data={[{ ...empty[0]!, days: 0 }]} />
      </>,
    )
    expect(container.innerHTML).toBe("")
  })

  it("la mezcla dice qué parte de las OT creadas son reparaciones (incluye las que son ambas)", () => {
    render(<WorkOrderMixChart {...common} data={[{ key: "2026-10", partial: false, repairOnly: 2, maintenanceOnly: 2, both: 2 }]} />)
    // (2 + 2) de 6.
    expect(screen.getByText("67%")).toBeTruthy()
    expect(screen.getByText(/de las OT creadas son reparaciones \(4 de 6\)/)).toBeTruthy()
  })

  it("registros: el titular es la parte correctiva; días fuera de servicio: el período con más, no el total del tile", () => {
    render(
      <>
        <RecordsKindChart {...common} data={[{ key: "2026-10", partial: false, preventive: 6, corrective: 2 }]} />
        <OutOfServiceChart
          {...common}
          data={[{ key: "2026-09", partial: false, days: 3.4 }, { key: "2026-10", partial: false, days: 12.5 }, { key: "2026-11", partial: true, days: 1 }]}
        />
      </>,
    )
    expect(screen.getByText("25%")).toBeTruthy()
    expect(screen.getByText(/de los registros fueron correctivos \(2 de 8\)/)).toBeTruthy()
    expect(screen.getAllByText("12,5").length).toBeGreaterThan(0)
    expect(screen.getByText(/días-equipo fuera de servicio en oct 2026, el período con más/)).toBeTruthy()
    // La suma (16,9) es la del tile; el gráfico no la repite.
    expect(screen.queryByText("16,9")).toBeNull()
  })

  it("con empate en el pico no se corona a un período", () => {
    render(
      <OutOfServiceChart {...common} data={[{ key: "2026-09", partial: false, days: 5 }, { key: "2026-10", partial: false, days: 5 }, { key: "2026-11", partial: true, days: 1 }]} />,
    )
    expect(screen.getByText(/en cada uno de 2 períodos, el máximo del rango/)).toBeTruthy()
  })

  it("peakOf: devuelve el balde único o cuántos empatan", () => {
    const points = [{ key: "a", partial: false, n: 1 }, { key: "b", partial: false, n: 3 }, { key: "c", partial: false, n: 3 }]
    expect(peakOf(points, (point) => point.n)).toMatchObject({ value: 3, tied: 2, point: null })
    expect(peakOf(points.slice(0, 2), (point) => point.n)).toMatchObject({ value: 3, tied: 1, point: { key: "b" } })
  })

  it("peakOf: el balde en curso no compite, salvo que sea el único", () => {
    const points = [{ key: "oct", partial: false, n: 20 }, { key: "nov", partial: true, n: 50 }]
    expect(peakOf(points, (point) => point.n)).toMatchObject({ value: 20, tied: 1, point: { key: "oct" } })
    expect(peakOf(points.slice(1), (point) => point.n)).toMatchObject({ value: 50, tied: 1, point: { key: "nov" } })
  })

  it("rótulos de balde: el día lleva el año y el mes no repite nada", () => {
    expect(bucketFullLabel("2026-11-03", "day")).toBe("3 nov 2026")
    expect(bucketFullLabel("2026-11", "month")).toBe("nov 2026")
  })
})

describe("Trabajos de mantención por tipo", () => {
  it("el titular es el % de correctivas sobre los clasificados y los «sin clasificar» se dicen aparte", async () => {
    const { WorkTypeChart } = await import("./indicators-charts")
    render(
      <WorkTypeChart
        {...common}
        source="historial de formularios y órdenes de trabajo"
        data={[
          { key: "2026-09", partial: false, preventiva: 2, correctiva: 2, predictiva: 0, sin_clasificar: 6 },
          { key: "2026-10", partial: false, preventiva: 1, correctiva: 3, predictiva: 0, sin_clasificar: 0 },
        ]}
      />,
    )
    // (2 + 3) de 8 clasificados; los 6 sin clasificar no entran en la base.
    expect(screen.getByText("63%")).toBeTruthy()
    expect(screen.getByText(/de los trabajos clasificados son correctivos \(5 de 8\) · 6 sin clasificar aparte/)).toBeTruthy()
    // UI-HIS-9: la fuente no se repite en la descripción del gráfico (va en «Ver datos»).
    expect(screen.queryByText(/Fuente:/)).toBeNull()
    expect(screen.getByRole("table", { hidden: true, name: "Trabajos de mantención por tipo" })).toBeTruthy()
  })

  it("sin trabajos clasificados no hay porcentaje y sin trabajos el gráfico no se pinta", async () => {
    const { WorkTypeChart } = await import("./indicators-charts")
    const { container, rerender } = render(
      <WorkTypeChart {...common} source="historial" data={[{ key: "2026-10", partial: false, preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 4 }]} />,
    )
    expect(screen.getByText("—")).toBeTruthy()
    expect(screen.getByText(/sin trabajos clasificados por tipo · 4 sin clasificar aparte/)).toBeTruthy()
    rerender(<WorkTypeChart {...common} source="historial" data={[{ key: "2026-10", partial: false, preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 0 }]} />)
    expect(container.innerHTML).toBe("")
  })
})

describe("la fuente va una vez: a las notas de «Ver datos», no a la descripción (UI-HIS-9)", () => {
  it("Registros, Fuera de servicio y Mezcla no dicen la fuente en el gráfico y la llevan en la hoja de datos", () => {
    const excel = { permission: "mant:export" as const, notes: ["Todas las faenas"] }
    vi.mocked(ChartDataExport).mockClear()
    const { unmount } = render(<RecordsKindChart {...common} excel={excel} data={[{ key: "2026-10", partial: false, preventive: 2, corrective: 1 }]} />)
    expect(screen.queryByText(/Fuente:/)).toBeNull()
    expect(vi.mocked(ChartDataExport).mock.calls.at(-1)![0]).toMatchObject({ notes: ["Todas las faenas", "Fuente: registros firmados vigentes"] })
    unmount()
    vi.mocked(ChartDataExport).mockClear()
    const outOfService = render(<OutOfServiceChart {...common} excel={excel} data={[{ key: "2026-10", partial: false, days: 2 }]} />)
    expect(screen.queryByText(/Fuente:/)).toBeNull()
    expect(vi.mocked(ChartDataExport).mock.calls.at(-1)![0]).toMatchObject({ notes: ["Todas las faenas", "Fuente: estado operacional de los equipos (mantención o fuera de servicio)"] })
    outOfService.unmount()
    vi.mocked(ChartDataExport).mockClear()
    render(<WorkOrderMixChart {...common} excel={excel} data={[{ key: "2026-10", partial: false, repairOnly: 1, maintenanceOnly: 0, both: 1 }]} />)
    expect(screen.queryByText(/Fuente:/)).toBeNull()
    expect(vi.mocked(ChartDataExport).mock.calls.at(-1)![0]).toMatchObject({ notes: ["Todas las faenas", "Fuente: órdenes de trabajo creadas"] })
  })

  it("Trabajos por tipo lleva la fuente en sus notas de «Ver datos», una sola vez", async () => {
    const { WorkTypeChart } = await import("./indicators-charts")
    vi.mocked(ChartDataExport).mockClear()
    render(<WorkTypeChart {...common} excel={{ permission: "mant:export", notes: ["Todas las faenas"] }} source="historial" data={[{ key: "2026-10", partial: false, preventiva: 1, correctiva: 1, predictiva: 0, sin_clasificar: 0 }]} />)
    expect(screen.queryByText(/Fuente:/)).toBeNull()
    expect(vi.mocked(ChartDataExport).mock.calls.at(-1)![0]).toMatchObject({ notes: ["Todas las faenas", "Fuente: historial"] })
  })
})
