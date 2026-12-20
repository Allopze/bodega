// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs"

const scrollIntoView = vi.fn()

Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
  configurable: true,
  value: scrollIntoView,
})

afterEach(() => {
  scrollIntoView.mockClear()
})

function ExampleTabs() {
  return (
    <Tabs defaultValue="first">
      <TabsList aria-label="Secciones del ejemplo">
        <TabsTrigger value="first">Primera</TabsTrigger>
        <TabsTrigger value="second">Segunda</TabsTrigger>
        <TabsTrigger value="third">Tercera</TabsTrigger>
      </TabsList>
      <TabsContent value="first">Contenido primero</TabsContent>
      <TabsContent value="second">Contenido segundo</TabsContent>
      <TabsContent value="third">Contenido tercero</TabsContent>
    </Tabs>
  )
}

describe("TabsList", () => {
  it("lleva la pestaña activa a la zona visible al cargar y al cambiar de selección", async () => {
    render(<ExampleTabs />)

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" })
    const callsBeforeSelection = scrollIntoView.mock.calls.length

    fireEvent.click(screen.getByRole("tab", { name: "Tercera" }))

    await vi.waitFor(() => {
      expect(scrollIntoView.mock.calls.length).toBeGreaterThan(callsBeforeSelection)
    })
  })

  it("si la tira no cabe, centra la pestaña activa moviendo sólo la tira", async () => {
    render(<ExampleTabs />)
    const list = screen.getByRole("tablist", { name: "Secciones del ejemplo" })
    // jsdom no tiene layout: se declara una tira de 300 px con 600 px de contenido.
    Object.defineProperty(list, "scrollWidth", { configurable: true, value: 600 })
    Object.defineProperty(list, "clientWidth", { configurable: true, value: 300 })
    list.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect
    const third = screen.getByRole("tab", { name: "Tercera" })
    third.getBoundingClientRect = () => ({ left: 400, width: 100 }) as DOMRect

    // Radix activa la pestaña con mousedown (botón principal).
    fireEvent.mouseDown(third)

    // Centro de la activa (450) menos centro de la tira (150).
    await vi.waitFor(() => expect(list.scrollLeft).toBe(300))
  })

  it("lleva un indicador decorativo como primer hijo y no cambia las pestañas ni su orden", () => {
    render(<ExampleTabs />)
    const list = screen.getByRole("tablist", { name: "Secciones del ejemplo" })
    const indicator = list.firstElementChild as HTMLElement
    expect(indicator).toHaveAttribute("data-active-indicator")
    expect(indicator).toHaveAttribute("aria-hidden", "true")
    // El contenedor es la referencia de posición del indicador.
    expect(list.className).toContain("relative")
    // Lo demás sigue siendo exactamente las tres pestañas.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Primera", "Segunda", "Tercera"])
    expect(list.children).toHaveLength(4)
  })

  it("con el indicador midiendo, la pestaña activa suelta su fondo y su sombra; antes los conserva", () => {
    render(<ExampleTabs />)
    const list = screen.getByRole("tablist", { name: "Secciones del ejemplo" })
    // La regla es de CSS (variante arbitraria): se verifica que está declarada sobre el contenedor.
    expect(list.className).toContain("[&[data-indicator-ready]_[role=tab][data-state=active]]:bg-transparent")
    expect(list.className).toContain("[&[data-indicator-ready]_[role=tab][data-state=active]]:shadow-none")
    // Y que la pestaña sigue declarando su propio fondo para el estado sin medir (servidor, sin hidratar).
    expect(screen.getByRole("tab", { name: "Primera" }).className).toContain("data-[state=active]:bg-[var(--color-surface)]")
  })

  it("mide la pestaña activa y la sigue al cambiar de selección", async () => {
    render(<ExampleTabs />)
    const list = screen.getByRole("tablist", { name: "Secciones del ejemplo" })
    list.getBoundingClientRect = () => ({ left: 10, top: 10, width: 300, height: 40 }) as DOMRect
    const boxes = {
      Primera: { left: 14, top: 14, width: 80, height: 32 },
      Segunda: { left: 98, top: 14, width: 90, height: 32 },
      Tercera: { left: 192, top: 14, width: 100, height: 32 },
    }
    for (const [name, box] of Object.entries(boxes)) {
      screen.getByRole("tab", { name }).getBoundingClientRect = () => box as DOMRect
    }

    // La medida inicial ya se hizo sin cajas (jsdom): se fuerza una nueva con un cambio de selección.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Segunda" }))

    await vi.waitFor(() => expect(list.style.getPropertyValue("--ind-x")).toBe("88px"))
    expect(list.style.getPropertyValue("--ind-w")).toBe("90px")
    expect(list).toHaveAttribute("data-indicator-ready")

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Tercera" }))
    await vi.waitFor(() => expect(list.style.getPropertyValue("--ind-x")).toBe("182px"))
    expect(list.style.getPropertyValue("--ind-w")).toBe("100px")
  })
  // Revisión de administración 2026-12-19: a 390 px las pestañas de /admin/talana se veían cortadas.
  it("la tira se desplaza sin barra visible y las pestañas no se encogen ni parten su texto", () => {
    render(<ExampleTabs />)
    const list = screen.getByRole("tablist", { name: "Secciones del ejemplo" })
    expect(list.className).toContain("overflow-x-auto")
    expect(list.className).toContain("max-w-full")
    // Con `!`: la regla global `* { scrollbar-width: thin }` no tiene capa y le ganaría a la utilidad.
    expect(list.className).toContain("[scrollbar-width:none]!")
    expect(list.className).toContain("[&::-webkit-scrollbar]:hidden")
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.className).toContain("shrink-0")
      expect(tab.className).toContain("whitespace-nowrap")
    }
  })

  it("sin desborde no hay máscara; con desborde el borde se difumina para avisar que hay más", () => {
    const { unmount } = render(<ExampleTabs />)
    expect(screen.getByRole("tablist")).not.toHaveAttribute("data-scroll-end")
    unmount()

    const widths = { scrollWidth: 600, clientWidth: 300 }
    const originals = Object.fromEntries(
      Object.keys(widths).map((key) => [key, Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)]),
    )
    for (const [key, value] of Object.entries(widths)) {
      Object.defineProperty(HTMLElement.prototype, key, {
        configurable: true,
        get() { return this.getAttribute("role") === "tablist" ? value : 0 },
      })
    }
    try {
      render(<ExampleTabs />)
      const list = screen.getByRole("tablist")
      // Al inicio sólo se difumina el borde de la derecha, donde sigue la tira.
      expect(list).toHaveAttribute("data-scroll-end", "true")
      expect(list).not.toHaveAttribute("data-scroll-start")
    } finally {
      for (const [key, descriptor] of Object.entries(originals)) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, key, descriptor)
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key]
      }
    }
  })
})
