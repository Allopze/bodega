// @vitest-environment jsdom

/**
 * Un `ChartContainer` con `role="img"` es una imagen y sus hijos no pueden ser interactivos:
 * la capa de accesibilidad de Recharts pondría `tabindex="0"` y `role="application"` en el
 * `<svg>` de adentro (axe: `nested-interactive`), un tope de tabulación por gráfico que
 * anuncia otra cosa. `ChartContainer` la apaga sola cuando el contenedor es una imagen.
 */
import React from "react"
import { describe, expect, it, vi } from "vitest"
import { render } from "@testing-library/react"
import { Bar, BarChart, XAxis } from "recharts"
import { ChartContainer } from "@/components/ui/chart"

// jsdom no mide: sin tamaño, el `ResponsiveContainer` no dibuja el `<svg>` y no habría nada que mirar.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>()
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement<{ width?: number; height?: number }> }) =>
      React.cloneElement(children, { width: 600, height: 240 }),
  }
})

const data = [{ label: "Ene", value: 3 }]

function draw(role?: string) {
  return render(
    <ChartContainer config={{ value: { label: "Valor" } }} role={role} aria-label="Valores por mes">
      <BarChart data={data}>
        <XAxis dataKey="label" />
        <Bar dataKey="value" isAnimationActive={false} />
      </BarChart>
    </ChartContainer>,
  )
}

describe("ChartContainer · imagen sin controles anidados", () => {
  it("con role=img, el svg interno no recibe foco ni role=application", () => {
    const { container } = draw("img")
    const svg = container.querySelector(".recharts-wrapper svg")
    expect(svg).not.toBeNull()
    expect(svg!.getAttribute("tabindex")).toBeNull()
    expect(svg!.getAttribute("role")).not.toBe("application")
  })

  it("sin role=img la capa de accesibilidad sigue encendida", () => {
    const { container } = draw(undefined)
    const svg = container.querySelector(".recharts-wrapper svg")
    expect(svg!.getAttribute("tabindex")).toBe("0")
  })
})
