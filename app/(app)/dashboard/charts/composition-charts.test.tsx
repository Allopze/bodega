// @vitest-environment jsdom

/**
 * La dona de composición no puede colorear por el orden de tamaño: con 8 estados documentales,
 * «Vencido» cambiaba de color según cuántos documentos hubiera en cada estado ese día, y a partir
 * del séptimo se reciclaban los seis tonos, dejando dos estados con el mismo color (UIUX-156).
 */
import React from "react"
import { describe, expect, it, vi } from "vitest"
import { render } from "@testing-library/react"
import { CompositionDonutChart, compositionSlices } from "@/app/(app)/dashboard/charts/composition-charts"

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

describe("CompositionDonutChart · estados críticos y color por clave fija (M27)", () => {
  const STATUSES = { vigente: 40, borrador: 30, aprobado: 20, en_revision: 15, reemplazado: 12, archivado: 10, observado: 2, vencido: 1 }
  const data = Object.entries(STATUSES).map(([key, value]) => ({ key, label: key, value, pinned: key === "vencido" || key === "observado" }))

  it("un estado fijado nunca cae en «Otros», aunque sea el más chico", () => {
    const slices = compositionSlices(data)
    const keys = slices.map((slice) => slice.key)
    expect(keys).toContain("vencido")
    expect(keys).toContain("observado")
    expect(keys).toContain("__otros")
    // Seis arcos: los dos fijados + los tres más grandes + «Otros».
    expect(slices).toHaveLength(6)
    expect(keys.slice(0, 3)).toEqual(["vigente", "borrador", "aprobado"])
    const otros = slices.find((slice) => slice.key === "__otros")!
    expect(otros.value).toBe(15 + 12 + 10)
  })

  it("el arco y la leyenda de «vencido» salen aunque sólo haya uno", () => {
    const { container, getByRole } = render(
      <CompositionDonutChart title="Documentos" description="d" totalLabel="documentos" data={data.map((slice) => (slice.key === "vencido" ? { ...slice, color: "var(--color-danger-ink)" } : slice))} />,
    )
    expect(fills(container)).toContain("var(--color-danger-ink)")
    expect(getByRole("button", { name: /vencido/ })).toBeDefined()
  })

  it("el color de una clave no cambia cuando aparece otra categoría antes en el alfabeto", () => {
    const colorOf = (slices: ReturnType<typeof compositionSlices>, key: string) => slices.find((slice) => slice.key === key)?.color
    const without = compositionSlices([slice("servicios", 50), slice("stock", 30)])
    const withMore = compositionSlices([slice("servicios", 50), slice("stock", 30), slice("combustible", 40), slice("epp", 20)])
    expect(colorOf(withMore, "servicios")).toBe(colorOf(without, "servicios"))
    expect(colorOf(withMore, "stock")).toBe(colorOf(without, "stock"))
    // Y siguen siendo distintos entre sí.
    expect(new Set(withMore.map((item) => item.color)).size).toBe(withMore.length)
  })

  it("en la dona dibujada, el arco de una clave conserva su relleno con más categorías presentes", () => {
    const a = render(<CompositionDonutChart title="Gasto" description="d" totalLabel="del período" data={[slice("servicios", 50), slice("stock", 30), slice("ti", 10)]} />)
    const [servicios, stock] = fills(a.container)
    a.unmount()
    const b = render(<CompositionDonutChart title="Gasto" description="d" totalLabel="del período" data={[slice("servicios", 50), slice("combustible", 40), slice("stock", 30), slice("epp", 20), slice("ti", 10)]} />)
    const after = fills(b.container)
    expect(after[0]).toBe(servicios)
    expect(after[2]).toBe(stock)
  })

  it("si ya hay una categoría «Otros», el resto se suma a ella en vez de repetir el rótulo", () => {
    const many = ["a", "b", "c", "d", "e", "f"].map((key, index) => slice(key, 100 - index * 10))
    const slices = compositionSlices([...many, { key: "otro", label: "Otros", value: 95 }])
    expect(slices.filter((item) => item.label === "Otros")).toHaveLength(1)
    expect(slices.reduce((sum, item) => sum + item.value, 0)).toBe(100 + 90 + 80 + 70 + 60 + 50 + 95)
  })
})
