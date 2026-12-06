// @vitest-environment jsdom

/**
 * `BarRankingChart` como filtro del Panel: la fila elegida (`selectedKey`) lleva `aria-current`
 * y el resto se atenúa; con `linkMode="replace"` el clic cambia la URL sin apilar historial ni
 * mover el scroll. Bajo 360 px el ranking es la lista de `RankedList`, y ahí el `replace` se
 * resuelve con la misma regla.
 */
import React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { NARROW_CHART_QUERY } from "@/components/charts/dense-chart"

// Recharts de verdad salvo el contenedor: jsdom no mide y sin tamaño no dibuja ticks ni barras.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>()
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement<{ width?: number; height?: number }> }) => React.cloneElement(children, { width: 600, height: 240 }),
  }
})

// Sin la entrada animada las barras se dibujan en el primer render; con ella jsdom las deja vacías («recharts-inactive-bar»).
vi.mock("@/components/ui/chart-interactions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/chart-interactions")>()
  return { ...actual, useChartMotion: () => ({ isAnimationActive: false }) }
})

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  useSearchParams: () => new URLSearchParams(),
}))

import { BarRankingChart, type BarRankingItem } from "@/components/charts/bar-ranking-chart"

const original = window.matchMedia

function viewport(narrow: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: narrow && query === NARROW_CHART_QUERY,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

afterEach(() => {
  cleanup()
  nav.push.mockReset()
  nav.replace.mockReset()
  Object.defineProperty(window, "matchMedia", { writable: true, configurable: true, value: original })
})

const ITEMS: BarRankingItem[] = [
  { key: "b", label: "CA-16", value: 17_312, href: "/mantencion/panel?equipo=b" },
  { key: "a", label: "CA-17", value: 18_142, href: "/mantencion/panel?equipo=a" },
  { key: "c", label: "CA-18", value: 17_224, href: "/mantencion/panel?equipo=c" },
]

/** Enlaces del eje (el rótulo de cada fila es un `<a>` del SVG). */
function axisLinks(container: HTMLElement) {
  return Array.from(container.querySelectorAll("a[href]"))
}

/** Barras atenuadas: recharts escribe `fill-opacity` en cada celda. */
function dimmedBars(container: HTMLElement) {
  return Array.from(container.querySelectorAll("[fill-opacity]")).filter((node) => node.getAttribute("fill-opacity") !== "1")
}

describe("BarRankingChart · fila elegida (selectedKey)", () => {
  it("marca con aria-current sólo el rótulo de la fila elegida y atenúa las demás barras", () => {
    viewport(false)
    const { container } = render(<BarRankingChart items={ITEMS} ariaLabel="Equipos con más km" unit=" km" selectedKey="a" />)
    const current = container.querySelectorAll("a[aria-current='true']")
    expect(current).toHaveLength(1)
    expect(current[0]!.getAttribute("href")).toBe("/mantencion/panel?equipo=a")
    // El `<title>` del enlace repite el rótulo: se lee el texto del eje, no el del enlace entero.
    expect(current[0]!.querySelector("text")?.textContent).toBe("CA-17")
    // Dos barras de tres quedan atenuadas; la elegida conserva su opacidad plena.
    expect(dimmedBars(container)).toHaveLength(2)
  })

  it("sin selectedKey no hay marca ni barras atenuadas", () => {
    viewport(false)
    const { container } = render(<BarRankingChart items={ITEMS} ariaLabel="Equipos con más km" unit=" km" />)
    expect(container.querySelectorAll("a[aria-current]")).toHaveLength(0)
    expect(dimmedBars(container)).toHaveLength(0)
  })

  it("una clave que no está entre las filas dibujadas no atenúa el gráfico", () => {
    viewport(false)
    const { container } = render(<BarRankingChart items={ITEMS} ariaLabel="Equipos con más km" unit=" km" limit={2} selectedKey="c" />)
    expect(container.querySelectorAll("a[aria-current]")).toHaveLength(0)
    expect(dimmedBars(container)).toHaveLength(0)
  })
})

describe("BarRankingChart · navegación (linkMode)", () => {
  it("por defecto el clic en una fila empuja al historial, como antes", () => {
    viewport(false)
    const { container } = render(<BarRankingChart items={ITEMS} ariaLabel="Equipos con más km" unit=" km" />)
    fireEvent.click(axisLinks(container).find((link) => link.getAttribute("href") === "/mantencion/panel?equipo=b")!)
    expect(nav.push).toHaveBeenCalledWith("/mantencion/panel?equipo=b")
    expect(nav.replace).not.toHaveBeenCalled()
  })

  it("con linkMode «replace» el clic reemplaza la entrada y no mueve el scroll", () => {
    viewport(false)
    const { container } = render(<BarRankingChart items={ITEMS} ariaLabel="Equipos con más km" unit=" km" linkMode="replace" />)
    fireEvent.click(axisLinks(container).find((link) => link.getAttribute("href") === "/mantencion/panel?equipo=a")!)
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?equipo=a", { scroll: false })
    expect(nav.push).not.toHaveBeenCalled()
  })

  it("bajo 360 px, con linkMode «replace», el clic de la lista también reemplaza y no empuja", () => {
    viewport(true)
    render(<BarRankingChart items={ITEMS} ariaLabel="Equipos con más km" unit=" km" linkMode="replace" limit={2} />)
    fireEvent.click(screen.getByRole("link", { name: /CA-17/ }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?equipo=a", { scroll: false })
    expect(nav.push).not.toHaveBeenCalled()
  })

  it("bajo 360 px, sin linkMode, la lista conserva su navegación por defecto", () => {
    viewport(true)
    render(<BarRankingChart items={ITEMS} ariaLabel="Equipos con más km" unit=" km" limit={2} />)
    // Sin router en el test, `next/link` no cancela el clic y jsdom intentaría navegar: se cancela aquí.
    const cancel = (event: Event) => event.preventDefault()
    document.addEventListener("click", cancel)
    try {
      fireEvent.click(screen.getByRole("link", { name: /CA-17/ }))
    } finally {
      document.removeEventListener("click", cancel)
    }
    expect(nav.replace).not.toHaveBeenCalled()
  })

  // «Abrir en otra pestaña» es del navegador: interceptarlo reemplazaba el tablero (UIUX-159).
  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
    ["Mayús", { shiftKey: true }],
    ["botón central", { button: 1 }],
  ])("un clic con %s en el rótulo no lo intercepta el router", (_label, init) => {
    viewport(false)
    const { container } = render(<BarRankingChart items={ITEMS} ariaLabel="Equipos con más km" unit=" km" />)
    const link = axisLinks(container).find((node) => node.getAttribute("href") === "/mantencion/panel?equipo=b")!
    const notCancelled = fireEvent.click(link, init)
    expect(nav.push).not.toHaveBeenCalled()
    expect(nav.replace).not.toHaveBeenCalled()
    // `fireEvent` devuelve `false` si alguien llamó `preventDefault`: el navegador queda a cargo.
    expect(notCancelled).toBe(true)
  })
})

describe("BarRankingChart · rótulos que colisionan al truncar", () => {
  it("dos equipos con el mismo prefijo no comparten franja ni enlace", () => {
    viewport(false)
    const largo = Array.from({ length: 3 }, (_, index) => ({
      key: `k${index}`,
      label: `Camión Pluma Cholguán ${index + 1}`,
      value: 100 - index * 10,
      href: `/flota/equipos/${index}`,
    }))
    const { container } = render(<BarRankingChart items={largo} ariaLabel="Equipos" unit=" km" />)
    const ticks = Array.from(container.querySelectorAll("a[href] text")).map((node) => node.textContent)
    expect(new Set(ticks).size).toBe(3)
    // Cada rótulo conserva su propio destino: el 2.º y el 3.º no apuntan al último.
    const hrefs = Array.from(container.querySelectorAll("a[href]")).map((node) => node.getAttribute("href"))
    expect(hrefs).toEqual(["/flota/equipos/0", "/flota/equipos/1", "/flota/equipos/2"])
  })
})
