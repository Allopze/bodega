// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useActiveIndicator } from "./use-active-indicator"

/**
 * jsdom no tiene layout: cada caja se declara en `data-rect="izquierda,arriba,ancho,alto"` y el
 * `getBoundingClientRect` del prototipo la lee. La medida es lo único que el hook toma del layout.
 */
function rectOf(element: Element): DOMRect {
  const [left = 0, top = 0, width = 0, height = 0] = (element.getAttribute("data-rect") ?? "").split(",").map(Number)
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect
}

const SELECTOR = '[aria-pressed="true"]'

function Harness({
  active,
  enabled = true,
  second = true,
  containerRect = "100,50,300,40",
}: {
  active: string | null
  enabled?: boolean
  second?: boolean
  containerRect?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  useActiveIndicator(ref, SELECTOR, enabled)
  return (
    <div ref={ref} data-testid="contenedor" data-rect={containerRect}>
      <span aria-hidden="true" data-active-indicator="" />
      <button aria-pressed={active === "a"} data-rect="104,54,80,32">A</button>
      {second && <button aria-pressed={active === "b"} data-rect="188,54,120,32">B</button>}
    </div>
  )
}

const style = (name: string) => screen.getByTestId("contenedor").style.getPropertyValue(name)
const isReady = () => screen.getByTestId("contenedor").hasAttribute("data-indicator-ready")

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return rectOf(this)
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("useActiveIndicator", () => {
  it("mide la opción activa respecto del contenedor y marca data-indicator-ready", () => {
    render(<Harness active="a" />)
    // 104 - 100 = 4 desde la izquierda; 54 - 50 = 4 desde arriba.
    expect(style("--ind-x")).toBe("4px")
    expect(style("--ind-y")).toBe("4px")
    expect(style("--ind-w")).toBe("80px")
    expect(style("--ind-h")).toBe("32px")
    expect(isReady()).toBe(true)
  })

  it("al cambiar la opción activa (aria-pressed) vuelve a medir", async () => {
    const { rerender } = render(<Harness active="a" />)
    expect(style("--ind-x")).toBe("4px")

    rerender(<Harness active="b" />)

    await waitFor(() => expect(style("--ind-x")).toBe("88px"))
    expect(style("--ind-w")).toBe("120px")
    expect(isReady()).toBe(true)
  })

  it("sigue también aria-selected, aria-current y data-state", async () => {
    function Variants({ on }: { on: "selected" | "current" | "state" }) {
      const ref = React.useRef<HTMLDivElement>(null)
      useActiveIndicator(ref, '[aria-selected="true"], [aria-current="page"], [data-state="active"]')
      return (
        <div ref={ref} data-testid="contenedor" data-rect="0,0,200,40">
          <span aria-hidden="true" data-active-indicator="" />
          <i aria-selected={on === "selected"} data-rect="0,0,50,40" />
          <i aria-current={on === "current" ? "page" : undefined} data-rect="60,0,60,40" />
          <i data-state={on === "state" ? "active" : "inactive"} data-rect="130,0,70,40" />
        </div>
      )
    }
    const { rerender } = render(<Variants on="selected" />)
    expect(style("--ind-w")).toBe("50px")
    rerender(<Variants on="current" />)
    await waitFor(() => expect(style("--ind-w")).toBe("60px"))
    rerender(<Variants on="state" />)
    await waitFor(() => expect(style("--ind-w")).toBe("70px"))
  })

  it("antes de marcar ready recalcula estilos del indicador: la primera medida no viaja", () => {
    const order: string[] = []
    const getComputedStyleSpy = vi.spyOn(window, "getComputedStyle")
    const original = Element.prototype.setAttribute
    vi.spyOn(Element.prototype, "setAttribute").mockImplementation(function (this: Element, name: string, value: string) {
      if (name === "data-indicator-ready") order.push("ready")
      return original.call(this, name, value)
    })
    getComputedStyleSpy.mockImplementation(((element: Element) => {
      if (element.hasAttribute("data-active-indicator")) order.push("flush")
      return { borderRadius: "", transform: "" } as CSSStyleDeclaration
    }) as typeof window.getComputedStyle)

    render(<Harness active="a" />)

    // Primero se fuerza el cálculo con las variables ya puestas; recién entonces se enciende la transición.
    expect(order.indexOf("flush")).toBeGreaterThanOrEqual(0)
    expect(order.indexOf("flush")).toBeLessThan(order.indexOf("ready"))
  })

  it("si la misma opción cambia de caja (ventana, etiqueta que crece) el indicador la sigue sin transición", () => {
    const callbacks: ResizeObserverCallback[] = []
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback) }
      observe() {}
      disconnect() {}
      unobserve() {}
    })
    // Lo que el navegador ve al fijar los estilos: si `data-indicator-snap` está puesto, esa medida no transiciona.
    const snapAtCommit: boolean[] = []
    const original = window.getComputedStyle
    vi.spyOn(window, "getComputedStyle").mockImplementation(((element: Element, pseudo?: string | null) => {
      if (element.hasAttribute("data-active-indicator")) snapAtCommit.push(element.parentElement!.hasAttribute("data-indicator-snap"))
      return original(element, pseudo)
    }) as typeof window.getComputedStyle)
    render(<Harness active="a" />)
    const container = screen.getByTestId("contenedor")
    // La primera medida fija los estilos sin snap (es la que enciende ready).
    expect(snapAtCommit).toEqual([false])

    screen.getByText("A").setAttribute("data-rect", "104,54,96,32")
    act(() => callbacks.at(-1)?.([], {} as ResizeObserver))

    expect(style("--ind-w")).toBe("96px")
    expect(snapAtCommit).toEqual([false, true])
    // El atributo vive sólo el instante de fijar los estilos.
    expect(container).not.toHaveAttribute("data-indicator-snap")
  })

  it("al cambiar de opción activa no hay snap: el indicador viaja", async () => {
    const snapAtCommit: boolean[] = []
    const original = window.getComputedStyle
    vi.spyOn(window, "getComputedStyle").mockImplementation(((element: Element, pseudo?: string | null) => {
      if (element.hasAttribute("data-active-indicator")) snapAtCommit.push(element.parentElement!.hasAttribute("data-indicator-snap"))
      return original(element, pseudo)
    }) as typeof window.getComputedStyle)
    const { rerender } = render(<Harness active="a" />)
    rerender(<Harness active="b" />)
    await waitFor(() => expect(style("--ind-x")).toBe("88px"))
    // Sólo hubo el commit de la primera medida: pasar de A a B no fuerza ningún snap.
    expect(snapAtCommit).toEqual([false])
  })

  it("copia el border-radius de la opción activa en --ind-radius", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ borderRadius: "10px 0px 0px 10px", transform: "" } as CSSStyleDeclaration)
    render(<Harness active="a" />)
    expect(style("--ind-radius")).toBe("10px 0px 0px 10px")
  })

  it("suma el desplazamiento del contenedor y descuenta su borde", () => {
    function Scrolled() {
      const ref = React.useRef<HTMLDivElement>(null)
      useActiveIndicator(ref, SELECTOR)
      return (
        <div ref={ref} data-testid="contenedor" data-rect="100,50,300,40">
          <span aria-hidden="true" data-active-indicator="" />
          <button aria-pressed data-rect="-20,54,80,32">A</button>
        </div>
      )
    }
    // Tira desplazada 120 px con un borde de 1 px: la activa se ve en -20 pero vive en 120 + (-20 - 100) - 1.
    vi.spyOn(Element.prototype, "scrollLeft", "get").mockReturnValue(120)
    vi.spyOn(Element.prototype, "clientLeft", "get").mockReturnValue(1)
    render(<Scrolled />)
    expect(style("--ind-x")).toBe("-1px")
  })

  it("corrige la escala con que está pintado el contenedor (zoom de entrada de un diálogo)", () => {
    // Pintado a 95 % (285 de 300): una caja de 76 px pintada son 80 px de layout.
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(40)
    render(<Harness active="a" containerRect="100,50,285,38" />)
    // La activa está en 104,54 con 80x32 pintados: (104 - 100) / 0,95, 80 / 0,95, 32 / 0,95.
    expect(style("--ind-x")).toBe("4.21px")
    expect(style("--ind-w")).toBe("84.21px")
    expect(style("--ind-h")).toBe("33.68px")
  })

  it("una diferencia de escala bajo 0,5 % es el redondeo de offsetWidth, no una escala", () => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(40)
    render(<Harness active="a" containerRect="100,50,299.6,39.6" />)
    expect(style("--ind-w")).toBe("80px")
  })

  it("sin opción activa no hay indicador: ready se retira y las opciones conservan su fondo", async () => {
    const { rerender } = render(<Harness active="a" />)
    expect(isReady()).toBe(true)

    rerender(<Harness active={null} />)

    await waitFor(() => expect(isReady()).toBe(false))
  })

  it("con más de una opción activa (filtros acumulables) no sigue a ninguna", () => {
    function Many() {
      const ref = React.useRef<HTMLDivElement>(null)
      useActiveIndicator(ref, SELECTOR)
      return (
        <div ref={ref} data-testid="contenedor" data-rect="0,0,300,40">
          <span aria-hidden="true" data-active-indicator="" />
          <button aria-pressed data-rect="0,0,80,40">A</button>
          <button aria-pressed data-rect="90,0,80,40">B</button>
        </div>
      )
    }
    render(<Many />)
    expect(isReady()).toBe(false)
  })

  it("una opción activa sin caja (display: none) no marca ready", () => {
    function Hidden() {
      const ref = React.useRef<HTMLDivElement>(null)
      useActiveIndicator(ref, SELECTOR)
      return (
        <div ref={ref} data-testid="contenedor" data-rect="0,0,300,40">
          <span aria-hidden="true" data-active-indicator="" />
          <button aria-pressed data-rect="0,0,0,0">A</button>
        </div>
      )
    }
    render(<Hidden />)
    expect(isReady()).toBe(false)
  })

  it("enabled = false deja el contenedor intacto", () => {
    render(<Harness active="a" enabled={false} />)
    expect(isReady()).toBe(false)
    expect(style("--ind-x")).toBe("")
  })

  it("al agregarse una opción (childList) vuelve a medir", async () => {
    const { rerender } = render(<Harness active="b" second={false} />)
    expect(isReady()).toBe(false)

    rerender(<Harness active="b" />)

    await waitFor(() => expect(style("--ind-x")).toBe("88px"))
    expect(isReady()).toBe(true)
  })

  it("re-mide con ResizeObserver, también el de las opciones", () => {
    const callbacks: ResizeObserverCallback[] = []
    const observed: Element[] = []
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback) }
      observe(element: Element) { observed.push(element) }
      disconnect() {}
      unobserve() {}
    })
    render(<Harness active="a" />)
    const container = screen.getByTestId("contenedor")
    // El contenedor y sus dos opciones, no el indicador.
    expect(observed).toContain(container)
    expect(observed).toContain(screen.getByText("A"))
    expect(observed).toContain(screen.getByText("B"))
    expect(observed.some((element) => element.hasAttribute("data-active-indicator"))).toBe(false)

    // Una fuente que termina de cargar ensancha la activa.
    screen.getByText("A").setAttribute("data-rect", "104,54,96,32")
    act(() => callbacks.at(-1)?.([], {} as ResizeObserver))
    expect(style("--ind-w")).toBe("96px")
  })

  it("al desmontar retira ready y las variables", () => {
    const { unmount } = render(<Harness active="a" />)
    const container = screen.getByTestId("contenedor")
    expect(container.hasAttribute("data-indicator-ready")).toBe(true)

    unmount()

    expect(container.hasAttribute("data-indicator-ready")).toBe(false)
    expect(container.style.getPropertyValue("--ind-x")).toBe("")
  })
})
