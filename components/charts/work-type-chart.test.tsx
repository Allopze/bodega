// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/components/charts/chart-data-export", () => ({ ChartDataExport: vi.fn(() => null) }))
import { ChartDataExport } from "@/components/charts/chart-data-export"

const common = { granularity: "month" as const, scopeNote: "01-09-2026 al 13-11-2026 · todas las faenas" }

describe("Trabajos de mantención por tipo", () => {
  it("el titular es el % de correctivas sobre los clasificados y los «sin clasificar» se dicen aparte", async () => {
    const { WorkTypeChart } = await import("./work-type-chart")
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
    const { WorkTypeChart } = await import("./work-type-chart")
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
  it("Trabajos por tipo lleva la fuente en sus notas de «Ver datos», una sola vez", async () => {
    const { WorkTypeChart } = await import("./work-type-chart")
    vi.mocked(ChartDataExport).mockClear()
    render(<WorkTypeChart {...common} excel={{ permission: "mant:export", notes: ["Todas las faenas"] }} source="historial" data={[{ key: "2026-10", partial: false, preventiva: 1, correctiva: 1, predictiva: 0, sin_clasificar: 0 }]} />)
    expect(screen.queryByText(/Fuente:/)).toBeNull()
    expect(vi.mocked(ChartDataExport).mock.calls.at(-1)![0]).toMatchObject({ notes: ["Todas las faenas", "Fuente: historial"] })
  })
})
