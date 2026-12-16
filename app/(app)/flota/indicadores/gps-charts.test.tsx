// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/components/charts/chart-data-export", () => ({ ChartDataExport: () => null }))

import { GpsAlertsChart, GpsTripsChart, GpsUsageChart } from "./gps-charts"

/**
 * El titular en reposo de los gráficos GPS (crítica 2026-11-15, paso 5): el mes en curso no
 * compite por «el mes de más recorrido» mientras no supere a los cerrados; cuando ya los supera,
 * se dice, en vez de nombrar un mes cerrado más bajo junto a la barra más alta.
 */
describe("titulares de los gráficos GPS", () => {
  it("el mes en curso que ya supera a los cerrados se dice", () => {
    render(
      <>
        <GpsUsageChart
          granularity="month"
          description="Por mes"
          data={[
            { key: "2026-09", label: "sept 2026", km: 1_000, hours: 0 },
            { key: "2026-10", label: "oct 2026", km: 1_400, hours: 0 },
            { key: "2026-11", label: "nov 2026", km: 2_100, hours: 0, partial: true },
          ]}
        />
        <GpsTripsChart
          granularity="month"
          description="Por mes"
          totalTrips={70}
          data={[
            { key: "2026-10", label: "oct 2026", trips: 30, avgKm: 12 },
            { key: "2026-11", label: "nov 2026", trips: 40, avgKm: 10, partial: true },
          ]}
        />
      </>,
    )
    expect(screen.getByText("km en nov 2026, que sigue en curso y ya supera a todos los meses anteriores del gráfico")).toBeTruthy()
    expect(screen.getByText("viajes en nov 2026, que sigue en curso y ya supera a todos los meses anteriores del gráfico")).toBeTruthy()
  })

  it("mientras no los supere, el titular nombra el mes cerrado con más", () => {
    render(
      <GpsUsageChart
        granularity="month"
        description="Por mes"
        data={[
          { key: "2026-10", label: "oct 2026", km: 1_400, hours: 0 },
          { key: "2026-11", label: "nov 2026", km: 300, hours: 0, partial: true },
        ]}
      />,
    )
    expect(screen.getByText("km en oct 2026, el mes de más recorrido")).toBeTruthy()
    expect(screen.queryByText(/sigue en curso/)).toBeNull()
  })
})

/**
 * Los conteos de la serie son episodios de alerta (agrupados por equipo y clase), no alertas
 * crudas: el título, el titular, la leyenda y la tabla lo dicen.
 */
describe("GpsAlertsChart", () => {
  const data = [
    { key: "2026-11-02", label: "2 nov", title: "Semana del 2 nov", counts: { speeding: 3, harsh_driving: 1, pothole: 0, idle: 0, other: 0 } },
  ]
  const totals = { speeding: 3, harsh_driving: 1, pothole: 0, idle: 0, other: 0 }

  it("nombra episodios en el título, el titular, la leyenda y la tabla", () => {
    render(
      <GpsAlertsChart
        data={data}
        totals={totals}
        description="Por semana · Últimos 6 meses, hasta noviembre de 2026 · Entel OnWay · episodios de alerta; sin encendido, apagado ni movimiento"
        totalCaption="episodios en los últimos 6 meses"
      />,
    )
    expect(screen.getByText("Episodios de alerta de conducción")).toBeTruthy()
    expect(screen.getByText("episodios en los últimos 6 meses")).toBeTruthy()
    expect(screen.getByRole("group", { name: "Clases de episodios de alerta" })).toBeTruthy()
    expect(screen.getByRole("table", { name: "Episodios de alerta de conducción por clase y período" })).toBeTruthy()
  })

  it("sin ventana larga usa el rótulo por defecto de episodios en el período", () => {
    render(<GpsAlertsChart data={data} totals={totals} description="Por semana" />)
    expect(screen.getByText("episodios en el período")).toBeTruthy()
  })
})
