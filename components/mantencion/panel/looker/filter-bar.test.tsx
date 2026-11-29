// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { LookerFilters, LookerOptions, LookerTab } from "@/lib/services/mantencion/looker/types"
import { tabHref, worksiteAction } from "@/lib/services/mantencion/looker/filter-hrefs"

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/panel",
  useRouter: () => ({ replace: nav.replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}))

import { LookerFilterBar, LookerRegion } from "./filter-bar"
import { FilterToggle } from "./filter-toggle"
import { LookerNavigationProvider } from "./use-cross-filter"

const OPTIONS: LookerOptions = { worksites: [{ id: "ws-1", name: "Cabrero" }, { id: "ws-2", name: "Teno" }], equipment: [], frequencies: [] }

function filters(tab: LookerTab, unit: "km" | "h" = "km", extra: Partial<LookerFilters> = {}): LookerFilters {
  return {
    tab, unit, from: "2026-01-01", to: "2026-10-31", requestedFrom: "2026-01-01", requestedTo: "2026-10-31", invalidPeriod: false,
    worksiteIds: ["ws-1"], equipmentIds: [], frequencies: [], page: 1, cross: {},
    planningState: null, dateField: "proxima", dateFrom: null, dateTo: null, invalidDateRange: false, sheetVehicleId: null, sheetCheckId: null,
    ...extra,
  }
}
const CHIPS = [{ key: "faena:ws-1", label: "Faena", value: "ws-1", displayValue: "Cabrero", param: "faena" }]

function bar(tab: LookerTab, unit: "km" | "h" = "km", children?: React.ReactNode, extra: Partial<LookerFilters> = {}) {
  return render(<LookerFilterBar filters={filters(tab, unit, extra)} options={OPTIONS} cross={{}} chips={CHIPS}>{children}</LookerFilterBar>)
}

beforeEach(() => {
  nav.search = ""
  nav.replace.mockClear()
})
afterEach(cleanup)

describe("LookerFilterBar · período (PAN4-6)", () => {
  it("Planificación no muestra el control de período; la faena y el equipo se ven, y la frecuencia va en «Más filtros» (UI-PAN-10)", () => {
    bar("planificacion")
    expect(screen.queryByRole("group", { name: "Período" })).toBeNull()
    expect(screen.getByRole("button", { name: /^Faena:/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Equipo:/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Frecuencia:/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Más filtros" })).toBeTruthy()
  })

  it("«Más filtros de planificación» trae la frecuencia y el filtro por fechas, y su contador cuenta lo activo", () => {
    cleanup()
    bar("planificacion", "km", <span>Atajos</span>, { frequencies: [40000], dateField: "ultima", dateFrom: "2026-06-01", dateTo: "2026-09-30" })
    fireEvent.click(screen.getByRole("button", { name: "Más filtros (3 activos)" }))
    expect(screen.getByText("Más filtros de planificación")).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Frecuencia:/ })).toBeTruthy()
  })

  it("el contador de «Más filtros» de Planificación cuenta frecuencia, fecha de referencia y rango; sin nada activo no lo muestra", () => {
    bar("planificacion", "km", undefined, { dateField: "ultima", dateTo: "2026-09-30" })
    expect(screen.getByRole("button", { name: "Más filtros (2 activos)" })).toBeTruthy()
  })

  it("las otras pestañas lo siguen mostrando", () => {
    for (const tab of ["correctivo", "preventivo"] as const) {
      bar(tab)
      expect(screen.getByRole("group", { name: "Período" }), tab).toBeTruthy()
      // Correctivo y Preventivo no tienen «Más filtros»: su frecuencia queda a la vista.
      expect(screen.getByRole("button", { name: /^Frecuencia:/ }), tab).toBeTruthy()
      expect(screen.queryByRole("button", { name: /^Más filtros/ }), tab).toBeNull()
      cleanup()
    }
  })

  it("«Borrar filtros» en Planificación quita la faena pero no el período que se eligió en otra pestaña", () => {
    nav.search = "pestana=planificacion&desde=2026-01-01&hasta=2026-10-31&faena=ws-1&x_equipo=v-1"
    bar("planificacion")
    fireEvent.click(screen.getByRole("button", { name: "Borrar filtros" }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=planificacion&desde=2026-01-01&hasta=2026-10-31", { scroll: false })
  })

  it("en Planificación sin período en la URL, «Borrar filtros» deja sólo la pestaña", () => {
    nav.search = "pestana=planificacion&faena=ws-1"
    bar("planificacion")
    fireEvent.click(screen.getByRole("button", { name: "Borrar filtros" }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=planificacion", { scroll: false })
  })

  it("en las otras pestañas «Borrar filtros» sigue llevando el período a su valor por defecto", () => {
    nav.search = "pestana=correctivo&unidad=h&desde=2026-01-01&hasta=2026-10-31&faena=ws-1"
    bar("correctivo", "h")
    fireEvent.click(screen.getByRole("button", { name: "Borrar filtros" }))
    // La unidad no es un filtro: queda.
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=correctivo&unidad=h", { scroll: false })
  })

  it("cambiar la faena en Planificación conserva el período de la URL, y el enlace a otra pestaña lo lleva", () => {
    nav.search = "pestana=planificacion&desde=2026-01-01&hasta=2026-10-31&faena=ws-1"
    bar("planificacion")
    fireEvent.click(screen.getByRole("button", { name: "Faena: Cabrero" }))
    fireEvent.click(screen.getByRole("checkbox", { name: /Teno/ }))
    const href = String(nav.replace.mock.calls.at(-1)?.[0])
    const params = new URL(href, "http://x").searchParams
    expect([params.get("desde"), params.get("hasta"), params.get("faena")]).toEqual(["2026-01-01", "2026-10-31", "ws-1,ws-2"])
    // El período que no se ve sigue en la dirección: la pestaña vecina lo recibe tal cual.
    const current = Object.fromEntries(params.entries())
    expect(tabHref("/mantencion/panel", "correctivo", current)).toBe("/mantencion/panel?pestana=correctivo&desde=2026-01-01&hasta=2026-10-31&faena=ws-1%2Cws-2")
  })
})

describe("LookerFilterBar · «Hoy» usa la misma barra (UI-PAN-12)", () => {
  it("muestra faena, período y equipo, sin unidad ni frecuencia, y sin «Más filtros»", () => {
    bar("hoy")
    expect(screen.queryByRole("link", { name: "Por kilómetros" })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Frecuencia:/ })).toBeNull()
    expect(screen.getByRole("group", { name: "Período" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Faena:/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Equipo:/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Más filtros/ })).toBeNull()
  })

  it("la faena sin elegir lleva el rótulo del alcance que pasa la página", () => {
    cleanup()
    render(<LookerFilterBar filters={filters("hoy", "km", { worksiteIds: [] })} options={OPTIONS} cross={{}} chips={[]} worksiteAllLabel="Todas tus faenas" />)
    expect(screen.getByRole("button", { name: /^Faena:/ }).textContent).toContain("Todas tus faenas")
  })

  it("«Borrar filtros» en «Hoy» vuelve a la página sin parámetros", () => {
    nav.search = "faena=ws-1&desde=2026-01-01&hasta=2026-10-31"
    bar("hoy", "km", undefined, { worksiteIds: ["ws-1"] })
    fireEvent.click(screen.getByRole("button", { name: "Borrar filtros" }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel", { scroll: false })
  })
})

describe("LookerFilterBar · unidad de control", () => {
  it("ofrece «Por kilómetros» y «Por horas» como enlaces, marca la vigente y suelta lo que nombra un equipo", () => {
    nav.search = "pestana=preventivo&faena=ws-1&equipo=v-1&ficha=v-1&pauta=r:1&x_equipo=v-1"
    bar("preventivo")
    const km = screen.getByRole("link", { name: "Por kilómetros" })
    const hours = screen.getByRole("link", { name: "Por horas" })
    expect(km.getAttribute("aria-current")).toBe("page")
    expect(hours.getAttribute("aria-current")).toBeNull()
    expect(hours.getAttribute("href")).toBe("/mantencion/panel?pestana=preventivo&faena=ws-1&unidad=h")
  })

  it("los controles propios de la pestaña van en la barra (los atajos de Planificación)", () => {
    bar("planificacion", "km", <span>Filtro por fechas</span>)
    expect(screen.getByText("Filtro por fechas")).toBeTruthy()
  })
})

describe("LookerRegion · estado de carga compartido (UI-PAN-13)", () => {
  it("un cambio de filtro que espera al servidor atenúa la región de contenido y la marca como ocupada", async () => {
    // El servidor todavía no responde: la transición queda pendiente.
    nav.replace.mockReturnValueOnce(new Promise(() => {}))
    render(
      <LookerNavigationProvider>
        <LookerFilterBar filters={filters("correctivo")} options={OPTIONS} cross={{}} chips={CHIPS} />
        <LookerRegion><span>Contenido</span></LookerRegion>
      </LookerNavigationProvider>,
    )
    const region = document.querySelector("[data-looker-region]") as HTMLElement
    expect(region.getAttribute("aria-busy")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Faena: Cabrero" }))
    fireEvent.click(screen.getByRole("checkbox", { name: /Teno/ }))
    await waitFor(() => expect(region.getAttribute("aria-busy")).toBe("true"))
    expect(region.className).toContain("opacity-60")
    expect(region.className).toContain("pointer-events-none")
  })

  it("un clic en un filtro cruzado (un gráfico o una fila) también atenúa la región: el estado es de la pestaña, no del control", async () => {
    nav.replace.mockReturnValueOnce(new Promise(() => {}))
    render(
      <LookerNavigationProvider>
        <LookerRegion>
          <FilterToggle action={worksiteAction("ws-2", false)}>Teno</FilterToggle>
        </LookerRegion>
      </LookerNavigationProvider>,
    )
    const region = document.querySelector("[data-looker-region]") as HTMLElement
    fireEvent.click(screen.getByRole("button", { name: "Teno" }))
    await waitFor(() => expect(region.getAttribute("aria-busy")).toBe("true"))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?x_faena=ws-2", { scroll: false })
  })

  it("sin cambios pendientes la región queda normal", () => {
    render(<LookerNavigationProvider><LookerRegion><span>Contenido</span></LookerRegion></LookerNavigationProvider>)
    const region = document.querySelector("[data-looker-region]") as HTMLElement
    expect(region.getAttribute("aria-busy")).toBeNull()
    expect(region.className).not.toContain("opacity-60")
  })
})
