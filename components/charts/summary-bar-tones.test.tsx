// @vitest-environment jsdom

/**
 * Una cifra formateada en es-CL («$116.076.702», «0,4 %») es una cifra, no un cero: la tira del
 * tablero la atenuaba con el gris de los ceros y perdía su tono, porque `Number.parseFloat` leía
 * el símbolo y el punto de miles como «0» (UIUX-154).
 */
import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import { SummaryBar } from "@/components/ui/summary-bar"
import { summaryStatNumber } from "@/components/ui/summary-bar-tone"

describe("SummaryBar · cifras formateadas en es-CL", () => {
  it("lee la cifra en es-CL: el punto es de miles y la coma, decimal", () => {
    expect(summaryStatNumber("$116.076.702")).toBe(116_076_702)
    expect(summaryStatNumber("0,4 %")).toBeCloseTo(0.4)
    expect(summaryStatNumber("0 %")).toBe(0)
    expect(summaryStatNumber(12)).toBe(12)
    expect(summaryStatNumber("Sin dato")).toBeNull()
  })

  it("un monto en texto no se atenúa como un cero", () => {
    render(<SummaryBar board stats={[{ key: "costo", label: "Costo del libro de Copec", value: "$116.076.702" }]} />)
    const value = screen.getByText("$116.076.702")
    expect(value).toHaveClass("text-[var(--color-text)]")
    expect(value).not.toHaveClass("text-[var(--color-text-faint)]")
  })

  it("un valor en texto conserva su tono, y un cero real sigue atenuado", () => {
    render(
      <SummaryBar
        board
        stats={[
          { key: "costo", label: "Costo del libro de Copec", value: "$5.000", tone: "danger" },
          { key: "pct", label: "Desviación", value: "0,4 %", tone: "signal" },
          { key: "cero", label: "Pendientes", value: "0" },
        ]}
      />,
    )
    expect(screen.getByText("$5.000")).toHaveClass("text-[var(--color-danger-ink)]")
    expect(screen.getByText("0,4 %")).toHaveClass("text-[var(--color-signal-ink)]")
    expect(screen.getByText("0")).toHaveClass("text-[var(--color-text-faint)]")
  })
})
