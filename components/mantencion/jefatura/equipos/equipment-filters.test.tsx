// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// La URL que lee el componente y el `router.replace` que la cambia: se mira qué navegación se pidió, con qué opciones.
const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/mantencion/equipos",
  useSearchParams: () => nav.params,
}))

import { EquipmentFilters } from "./equipment-filters"

const OPTIONS = {
  worksites: [{ value: "ws-1", label: "Faena de prueba" }],
  types: [{ value: "t-1", label: "Camión" }],
  schedules: [{ value: "s-1", label: "Camiones y tractos" }],
}

function renderFilters(query = "") {
  nav.params = new URLSearchParams(query)
  return render(<EquipmentFilters options={OPTIONS} canViewGps />)
}

/** «En taller» y «Mostrar dados de baja» van en «Más filtros de equipos» (UI-EQ-3): se abre la hoja antes de buscarlas. */
function openMoreFilters() {
  const trigger = screen.queryByRole("button", { name: /^Más filtros/ })
  if (trigger) fireEvent.click(trigger)
}
const taller = () => { openMoreFilters(); return screen.getByRole("checkbox", { name: "En taller" }) as HTMLInputElement }
const bajas = () => { openMoreFilters(); return screen.getByRole("checkbox", { name: "Mostrar dados de baja" }) as HTMLInputElement }

beforeEach(() => {
  nav.params = new URLSearchParams()
  nav.replace.mockReset()
})
afterEach(cleanup)

describe("«En taller» como filtro de Equipos", () => {
  it("es una casilla junto a «Mostrar dados de baja», apagada si la URL no trae `taller`", () => {
    renderFilters()
    expect(taller().checked).toBe(false)
    expect(taller().parentElement!.parentElement).toBe(bajas().parentElement!.parentElement)
  })

  it("marcarla escribe `taller=1` en la URL con `router.replace` y sin mover el scroll", () => {
    renderFilters()
    fireEvent.click(taller())
    expect(nav.replace).toHaveBeenCalledTimes(1)
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/equipos?taller=1", { scroll: false })
    // Responde al toque, sin esperar a que la URL nueva llegue del servidor.
    expect(taller().checked).toBe(true)
  })

  it("conserva los demás filtros y la casilla de bajas al marcarla", () => {
    renderFilters("faena=ws-1&bajas=1&page=3")
    fireEvent.click(taller())
    const [href, options] = nav.replace.mock.calls[0]!
    const params = new URLSearchParams(String(href).split("?")[1])
    expect(params.get("faena")).toBe("ws-1")
    expect(params.get("bajas")).toBe("1")
    expect(params.get("taller")).toBe("1")
    // Un filtro nuevo vuelve a la primera página.
    expect(params.has("page")).toBe(false)
    expect(options).toEqual({ scroll: false })
  })

  it("con `?taller=1` (por ejemplo desde la cifra del Panel) llega marcada y con su chip; desmarcarla quita el parámetro", () => {
    renderFilters("taller=1")
    // El chip va en la barra, fuera de la hoja: se mira antes de abrir «Más filtros de equipos» (que lo oculta).
    expect(screen.getByRole("button", { name: /Eliminar filtro Situación/ })).toBeTruthy()
    expect(taller().checked).toBe(true)
    fireEvent.click(taller())
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/equipos", { scroll: false })
    expect(taller().checked).toBe(false)
  })

  it("quitar el chip quita el parámetro y la casilla vuelve a apagarse con la URL", () => {
    const view = renderFilters("taller=1")
    fireEvent.click(screen.getByRole("button", { name: /Eliminar filtro Situación/ }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/equipos", { scroll: false })
    // La URL cambia por otro camino que la casilla: se realinea con ella.
    nav.params = new URLSearchParams()
    view.rerender(<EquipmentFilters options={OPTIONS} canViewGps />)
    expect(taller().checked).toBe(false)
  })

  it("es independiente de «Mostrar dados de baja»: cada casilla escribe su propio parámetro", () => {
    renderFilters()
    fireEvent.click(bajas())
    expect(nav.replace).toHaveBeenLastCalledWith("/mantencion/equipos?bajas=1", { scroll: false })
    expect(taller().checked).toBe(false)
  })
})

// P1 (crítica 2026-12-01): «Vencen en 7 días» del Panel llega a Equipos con `?vence=7`, visible y quitable.
describe("«Vence en N días» como filtro de Equipos", () => {
  it("con `?vence=7` muestra su chip y quitarlo deja los demás filtros", () => {
    renderFilters("vence=7&faena=ws-1")
    const chip = screen.getByRole("button", { name: /Eliminar filtro Preventiva/ })
    expect(chip.closest("[data-chip], li, span, div")!.textContent).toContain("Vencidos o en 7 días")
    fireEvent.click(chip)
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/equipos?faena=ws-1", { scroll: false })
  })

  it("un valor que no es un número de días no pone chip", () => {
    renderFilters("vence=pronto")
    expect(screen.queryByRole("button", { name: /Eliminar filtro Preventiva/ })).toBeNull()
  })
})

describe("«Requiere tu atención» como primer filtro de Equipos (UIUX-229)", () => {
  it("son las vistas de la barra, van primero y llevan su contador en el nombre accesible", () => {
    const view = render(<EquipmentFilters options={OPTIONS} canViewGps attentionCount={1234} />)
    const views = screen.getByRole("navigation", { name: "Filtrar por atención requerida" })
    expect(view.container.querySelector("a, button")?.textContent).toBe("Todos")
    const attention = within(views).getByRole("link", { name: /^Requiere tu atención ?1\.234$/ })
    expect(attention.getAttribute("aria-current")).toBeNull()
  })

  it("pulsarlo escribe `atencion=1` y «Todos» lo quita", () => {
    renderFilters()
    expect(screen.getByRole("link", { name: /Requiere tu atención/ }).getAttribute("href")).toBe("/mantencion/equipos?atencion=1")
    cleanup()
    renderFilters("atencion=1")
    expect(screen.getByRole("link", { name: "Todos" }).getAttribute("href")).toBe("/mantencion/equipos")
  })

  it("con `?atencion=1` queda activo y «Limpiar filtros» lo quita", () => {
    renderFilters("atencion=1&faena=ws-1")
    expect(screen.getByRole("link", { name: /Requiere tu atención/ }).getAttribute("aria-current")).toBe("page")
    fireEvent.click(screen.getByRole("button", { name: /Limpiar filtros/ }))
    expect(new URLSearchParams(String(nav.replace.mock.calls.at(-1)?.[0]).split("?")[1] ?? "").has("atencion")).toBe(false)
  })
})

// La celda «Equipos Cat» del Panel llega a Equipos con `?telemetria=alerta`: sin control propio, sólo su chip, que lo quita.
describe("«Telemetría Cat: con alerta» como filtro de Equipos", () => {
  it("con `?telemetria=alerta` muestra su chip «Telemetría Cat: con alerta»; quitarlo deja los demás filtros", () => {
    renderFilters("telemetria=alerta&faena=ws-1")
    const chip = screen.getByRole("button", { name: /Eliminar filtro Telemetría Cat/ })
    expect(chip.closest("[data-chip], li, span, div")!.textContent).toContain("con alerta")
    fireEvent.click(chip)
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/equipos?faena=ws-1", { scroll: false })
  })

  it("no tiene select ni casilla en la barra: es un filtro que sólo llega por el enlace", () => {
    renderFilters("telemetria=alerta")
    expect(screen.queryByRole("combobox", { name: /telemetr/i })).toBeNull()
    expect(screen.queryByRole("checkbox", { name: /telemetr/i })).toBeNull()
  })

  it("un valor que no es «alerta» no pone chip", () => {
    renderFilters("telemetria=todos")
    expect(screen.queryByRole("button", { name: /Eliminar filtro Telemetría Cat/ })).toBeNull()
  })

  it("«Limpiar filtros» también lo quita", () => {
    renderFilters("telemetria=alerta&q=ka")
    fireEvent.click(screen.getByRole("button", { name: /Limpiar filtros/ }))
    const params = new URLSearchParams(String(nav.replace.mock.calls.at(-1)?.[0]).split("?")[1] ?? "")
    expect(params.has("telemetria")).toBe(false)
    expect(params.has("q")).toBe(false)
  })
})
