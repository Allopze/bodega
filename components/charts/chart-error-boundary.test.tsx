// @vitest-environment jsdom

/**
 * Un gráfico que revienta no puede desaparecer en silencio: el fallo se reporta, el usuario
 * recibe una causa con «Reintentar» y el mensaje no promete una tabla que tal vez no exista.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { ChartErrorBoundary } from "@/components/chart-error-boundary"

const report = vi.hoisted(() => ({ reportBoundaryError: vi.fn() }))
vi.mock("@/lib/observability/sentry-client", () => report)

let shouldThrow = true

function Broken() {
  if (shouldThrow) throw new Error("datos con forma inesperada")
  return <p>gráfico dibujado</p>
}

let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  shouldThrow = true
  report.reportBoundaryError.mockReset()
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  consoleError.mockRestore()
  shouldThrow = true
})

describe("ChartErrorBoundary", () => {
  it("reporta el error que atrapó y anuncia el fallo con role=alert", () => {
    render(
      <ChartErrorBoundary chartName="la tendencia operativa">
        <Broken />
      </ChartErrorBoundary>,
    )

    expect(report.reportBoundaryError).toHaveBeenCalledTimes(1)
    expect(report.reportBoundaryError.mock.calls[0]![0]).toBeInstanceOf(Error)
    const alert = screen.getByRole("alert")
    expect(alert.textContent).toContain("No se pudo dibujar la tendencia operativa.")
  })

  it("sin tabla en el chunk no promete una tabla", () => {
    render(
      <ChartErrorBoundary chartName="la tendencia operativa">
        <Broken />
      </ChartErrorBoundary>,
    )

    expect(screen.getByRole("alert").textContent).not.toContain("los datos siguen disponibles en la tabla")
  })

  it("con tabla en el chunk sí la ofrece", () => {
    render(
      <ChartErrorBoundary chartName="los trabajos por tipo" hasDataTable>
        <Broken />
      </ChartErrorBoundary>,
    )

    expect(screen.getByRole("alert").textContent).toMatch(/Los datos siguen disponibles en la tabla\./i)
  })

  it("«Reintentar» vuelve a montar el gráfico y el titular desaparece", () => {
    render(
      <ChartErrorBoundary chartName="la tendencia operativa">
        <Broken />
      </ChartErrorBoundary>,
    )

    shouldThrow = false
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))

    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByText("gráfico dibujado")).toBeTruthy()
  })
})
