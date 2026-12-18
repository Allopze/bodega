// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const nav = vi.hoisted(() => ({ pathname: "/flota" }))
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }))

import {
  NavigationProgress,
  SHOW_DELAY_MS,
  SAFETY_MS,
  navigationTargetOf,
  nextProgress,
  startNavigationProgress,
} from "../navigation-progress"

function clickOn(href: string, init: MouseEventInit = {}, attrs: Record<string, string> = {}) {
  const a = document.createElement("a")
  a.href = href
  for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v)
  a.textContent = "ir"
  document.body.appendChild(a)
  // Sin navegación real en jsdom: se cancela en burbuja, después de que la barra lo vio en captura.
  a.addEventListener("click", (e) => e.preventDefault())
  a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }))
  a.remove()
}

function eventFor(href: string, init: MouseEventInit = {}, attrs: Record<string, string> = {}) {
  const a = document.createElement("a")
  a.href = href
  for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v)
  document.body.appendChild(a)
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init })
  Object.defineProperty(event, "target", { value: a })
  a.remove()
  return event
}

describe("navigationTargetOf", () => {
  it("un clic simple a otra página de la app navega", () => {
    expect(navigationTargetOf(eventFor("/flota/123"), "/flota")).toBe("/flota/123")
  })

  it.each([
    ["Ctrl+clic", eventFor("/flota/1", { ctrlKey: true })],
    ["Cmd+clic", eventFor("/flota/1", { metaKey: true })],
    ["botón medio", eventFor("/flota/1", { button: 1 })],
    ["target=_blank", eventFor("/flota/1", {}, { target: "_blank" })],
    ["download", eventFor("/flota/1", {}, { download: "" })],
    ["externo", eventFor("https://ejemplo.cl/flota")],
    ["sólo query", eventFor("/flota?estado=activo")],
    ["sólo hash", eventFor("/flota#tabla")],
  ])("%s no arranca la barra", (_label, event) => {
    expect(navigationTargetOf(event, "/flota")).toBeNull()
  })
})

describe("nextProgress", () => {
  it("se acerca al 90 % sin pasarlo", () => {
    let p = 0.08
    for (let i = 0; i < 200; i++) p = nextProgress(p)
    expect(p).toBeLessThan(0.9)
    expect(p).toBeGreaterThan(0.89)
  })
})

describe("NavigationProgress", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    nav.pathname = "/flota"
  })
  afterEach(() => vi.useRealTimers())

  it("no pinta nada al cargar ni al cambiar de ruta sin clic (antes simulaba una carga ya terminada)", () => {
    const { rerender } = render(<NavigationProgress />)
    expect(screen.queryByRole("progressbar")).toBeNull()
    nav.pathname = "/mantencion"
    rerender(<NavigationProgress />)
    act(() => { vi.advanceTimersByTime(500) })
    expect(screen.queryByRole("progressbar")).toBeNull()
  })

  it("aparece mientras se espera la página y se va al llegar", () => {
    const { rerender } = render(<NavigationProgress />)
    act(() => clickOn("/flota/123"))
    expect(screen.queryByRole("progressbar")).toBeNull()
    act(() => { vi.advanceTimersByTime(SHOW_DELAY_MS + 10) })
    expect(screen.getByRole("progressbar")).toBeTruthy()

    nav.pathname = "/flota/123"
    rerender(<NavigationProgress />)
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100")
    act(() => { vi.advanceTimersByTime(1000) })
    expect(screen.queryByRole("progressbar")).toBeNull()
  })

  it("una navegación instantánea (precargada) no la muestra", () => {
    const { rerender } = render(<NavigationProgress />)
    act(() => clickOn("/flota/123"))
    nav.pathname = "/flota/123"
    rerender(<NavigationProgress />)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(screen.queryByRole("progressbar")).toBeNull()
  })

  it("un filtro de la misma página no la arranca", () => {
    render(<NavigationProgress />)
    act(() => clickOn("/flota?estado=activo"))
    act(() => { vi.advanceTimersByTime(1000) })
    expect(screen.queryByRole("progressbar")).toBeNull()
  })

  it("startNavigationProgress la arranca para router.push, y el tope la retira si nunca llega", () => {
    render(<NavigationProgress />)
    act(() => startNavigationProgress())
    act(() => { vi.advanceTimersByTime(SHOW_DELAY_MS + 10) })
    expect(screen.getByRole("progressbar")).toBeTruthy()
    act(() => { vi.advanceTimersByTime(SAFETY_MS) })
    expect(screen.queryByRole("progressbar")).toBeNull()
  })
})
