// @vitest-environment jsdom

/**
 * La dona de composición no puede colorear por el orden de tamaño: con 8 estados documentales,
 * «Vencido» cambiaba de color según cuántos documentos hubiera en cada estado ese día, y a partir
 * del séptimo se reciclaban los seis tonos, dejando dos estados con el mismo color (UIUX-156).
 */
import React from "react"
import { describe, expect, it, vi } from "vitest"
import { render } from "@testing-library/react"
import { CompositionDonutChart } from "@/app/(app)/dashboard/charts/composition-charts"

// jsdom no mide: sin tamaño, `ResponsiveContainer` no dibuja los arcos y no habría colores que mirar.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>()
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement<{ width?: number; height?: number }> }) =>
      React.cloneElement(children, { width: 400, height: 180 }),
  }
})

vi.mock("@/components/ui/chart-interactions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/chart-interactions")>()
  return { ...actual, useChartMotion: () => ({ isAnimationActive: false }) }
})

const slice = (key: string, value: number, color?: string) => ({ key, label: key, value, ...(color ? { color } : {}) })

/** Los rellenos de los sectores, en el orden en que salen del SVG. */
function fills(container: HTMLElement) {
  return [...container.querySelectorAll(".recharts-pie-sector path")].map((path) => path.getAttribute("fill"))
}

describe("CompositionDonutChart · el color va por categoría, no por tamaño", () => {
  it("la misma categoría conserva su color cuando cambia el orden del ranking", () => {
    const a = render(<CompositionDonutChart title="Gasto" description="d" totalLabel="del período" data={[slice("compras", 70), slice("combustible", 20), slice("ti", 10)]} />)
    const first = fills(a.container)
    a.unmount()
    const b = render(<CompositionDonutChart title="Gasto" description="d" totalLabel="del período" data={[slice("ti", 60), slice("compras", 30), slice("combustible", 10)]} />)
    const second = fills(b.container)
    // «compras» es el 1.er arco arriba y el 2.º abajo: mismo relleno en las dos corridas.
    expect(first[0]).toBe(second[1])
    expect(first[1]).toBe(second[2])
    expect(first[2]).toBe(second[0])
  })

  it("un color declarado por la categoría manda sobre la paleta", () => {
    const { container } = render(
      <CompositionDonutChart
        title="Documentos" description="d" totalLabel="documentos"
        data={[slice("vigente", 40, "var(--color-primary)"), slice("vencido", 30, "var(--color-danger-ink)"), slice("borrador", 20)]}
      />,
    )
    const [vigente, vencido] = fills(container)
    expect(vigente).toBe("var(--color-primary)")
    expect(vencido).toBe("var(--color-danger-ink)")
  })

  it("con más de seis categorías agrupa el resto en «Otros» con el gris de referencia en vez de reciclar tonos", () => {
    const data = ["a", "b", "c", "d", "e", "f", "g", "h"].map((key, index) => slice(key, 100 - index * 5))
    const { container, getByText } = render(<CompositionDonutChart title="Documentos" description="d" totalLabel="documentos" data={data} />)
    const colors = fills(container)
    expect(colors).toHaveLength(6)
    expect(new Set(colors).size).toBe(6)
    expect(colors[5]).toBe("var(--color-chart-reference)")
    expect(getByText("Otros")).toBeDefined()
  })
})
