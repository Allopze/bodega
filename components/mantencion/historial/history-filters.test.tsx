// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Estado compartido con los mocks (se levanta antes de los imports): la URL que lee el componente y los
// escritores que la cambian. Las pruebas miran qué se pidió escribir, no una navegación real.
const nav = vi.hoisted(() => ({ params: new URLSearchParams(), setFilter: vi.fn(), setFilters: vi.fn(), replace: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/mantencion/registros/historicos",
  useSearchParams: () => nav.params,
}))

vi.mock("@/lib/hooks/use-url-filters", () => ({
  useUrlFilters: () => ({
    searchParams: nav.params,
    getFilter: (key: string, defaultValue = "") => nav.params.get(key) ?? defaultValue,
    setFilter: nav.setFilter,
    setFilters: nav.setFilters,
    clearFilters: vi.fn(),
    debounceMs: 350,
    isPending: false,
  }),
}))

import { HistoryFilters, type HistoryFiltersState, type HistoryTypeCounts } from "./history-filters"

const WORKSITES = [
  { id: "ws-1", name: "Faena de prueba", isActive: true },
  { id: "ws-2", name: "Faena cerrada de prueba", isActive: false },
]
/** Un taller propio activo, uno desactivado y uno suelto (sin faena: el filtro no distingue la faena). */
const OWN_WORKSHOPS = [
  { id: "wk-1", name: "Taller de prueba", isActive: true },
  { id: "wk-2", name: "Taller cerrado de prueba", isActive: false },
]
const TODAY = "2026-11-25"
const DEFAULT_PERIOD: HistoryFiltersState = { period: "12m", from: "2025-12-01", to: TODAY, today: TODAY }
const TYPE_COUNTS: HistoryTypeCounts = { total: 10, byType: { correctiva: 4, preventiva: 3, predictiva: 1, sin_clasificar: 2 } }

function renderFilters(query: string, state: Partial<HistoryFiltersState> = {}, worksites = WORKSITES, allWorksitesLabel = "Todas las faenas", ownWorkshops = OWN_WORKSHOPS) {
  nav.params = new URLSearchParams(query)
  return render(
    <HistoryFilters worksites={worksites} ownWorkshops={ownWorkshops} state={{ ...DEFAULT_PERIOD, ...state }} typeCounts={TYPE_COUNTS} allWorksitesLabel={allWorksitesLabel} />,
  )
}

/** La pastilla de un filtro activo, por el nombre de su botón «Eliminar filtro …». */
function chip(label: string): HTMLElement {
  return screen.getByRole("button", { name: `Eliminar filtro ${label}` }).parentElement as HTMLElement
}

/** Abre «Más filtros» y devuelve su hoja. */
function openMoreFilters(): HTMLElement {
  fireEvent.click(screen.getByRole("button", { name: /^Más filtros/ }))
  return screen.getByRole("dialog")
}

/** Abre un selector de la barra y devuelve el texto de sus opciones. */
function optionsOf(name: string): string[] {
  fireEvent.click(screen.getByRole("combobox", { name }))
  return screen.getAllByRole("option").map((option) => option.textContent ?? "")
}

beforeEach(() => {
  nav.params = new URLSearchParams()
  nav.setFilter.mockReset()
  nav.setFilters.mockReset()
  nav.replace.mockReset()
})
afterEach(cleanup)

describe("chips de filtros activos", () => {
  it("sólo quedan como chip los filtros sin control a la vista, con su nombre legible y no con su id", () => {
    renderFilters("q=bomba&faena=ws-1&equipo=veh-1&origen=ot&taller=externo&especialidad=mecanica", {
      period: "todo",
      worksiteName: "Faena de prueba",
      vehicleLabel: "EQ-01 · ABCD12",
    })
    // Sin control en la barra (el equipo llega por enlace; taller y especialidad viven en «Más filtros»).
    expect(chip("Equipo").textContent).toBe("Equipo:EQ-01 · ABCD12")
    expect(chip("Hecho por").textContent).toBe("Hecho por:Externo")
    expect(chip("Especialidad").textContent).toBe("Especialidad:Mecánica")
  })

  it("búsqueda, faena, origen y período se leen en su control de la barra y no se repiten como chip", () => {
    renderFilters("q=bomba&faena=ws-1&origen=ot&periodo=todo", { period: "todo", worksiteName: "Faena de prueba" })
    expect(screen.getByRole("searchbox", { name: "Buscar en el historial de mantenciones" })).toHaveValue("bomba")
    expect(screen.getByRole("combobox", { name: "Filtrar por faena" })).toHaveTextContent("Faena de prueba")
    expect(screen.getByRole("combobox", { name: "Filtrar por origen del trabajo" })).toHaveTextContent("Orden de trabajo")
    expect(screen.getByRole("button", { name: "Todo" }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    for (const label of ["Búsqueda", "Faena", "Origen", "Período"]) {
      expect(screen.queryByRole("button", { name: `Eliminar filtro ${label}` })).toBeNull()
    }
    // El conteo no cambia: «Limpiar filtros» sigue disponible.
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeDefined()
  })

  it("«Hecho por» dice «Propio», «Externo» o «Propio · <taller>» (nunca «Interno» ni el id del taller)", () => {
    const { unmount } = renderFilters("taller=interno")
    expect(chip("Hecho por").textContent).toBe("Hecho por:Propio")
    unmount()
    const second = renderFilters("taller=externo")
    expect(chip("Hecho por").textContent).toBe("Hecho por:Externo")
    second.unmount()
    renderFilters("taller=wk-1")
    expect(chip("Hecho por").textContent).toBe("Hecho por:Propio · Taller de prueba")
  })

  it("un taller desactivado se nombra en el chip sin el «(inactivo)» de la lista", () => {
    renderFilters("taller=wk-2")
    expect(chip("Hecho por").textContent).toBe("Hecho por:Propio · Taller cerrado de prueba")
  })

  it("un `taller` que ni es «interno» ni «externo» ni un taller propio del catálogo no filtra: ni chip ni cuenta", () => {
    renderFilters("taller=wk-inventado")
    expect(screen.queryByRole("button", { name: "Eliminar filtro Hecho por" })).toBeNull()
    expect(screen.getByRole("button", { name: "Más filtros" })).toBeDefined()
  })

  it("quitar el chip de «Hecho por» escribe sólo `taller` en la URL", () => {
    renderFilters("taller=wk-1")
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Hecho por" }))
    expect(nav.setFilter).toHaveBeenCalledWith("taller", null)
  })

  it("el tipo elegido es un chip con su nombre, aunque su control esté en «Más filtros»", () => {
    renderFilters("tipo=preventiva")
    expect(chip("Tipo").textContent).toBe("Tipo:Preventivas")
  })

  it("sin nombre de equipo el chip dice «El elegido» en vez de un id, y una faena fuera de las opciones («La elegida») conserva su chip", () => {
    renderFilters("faena=ws-9&equipo=veh-1")
    expect(chip("Faena").textContent).toBe("Faena:La elegida")
    expect(chip("Equipo").textContent).toBe("Equipo:El elegido")
  })

  it("con el período por defecto (últimos 12 meses) no hay chip de período", () => {
    renderFilters("")
    expect(screen.queryByRole("button", { name: /^Eliminar filtro Período$/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Eliminar filtro (Desde|Hasta)/ })).toBeNull()
  })

  it("en rango personalizado, desde y hasta se leen en sus calendarios con la fecha en formato chileno, sin chips", () => {
    renderFilters("periodo=personalizado&desde=2026-01-05&hasta=2026-03-31", { period: "personalizado", from: "2026-01-05", to: "2026-03-31" })
    expect(screen.getByRole("button", { name: /^Mantenciones desde/ })).toHaveTextContent("05-01-2026")
    expect(screen.getByRole("button", { name: /^Mantenciones hasta/ })).toHaveTextContent("31-03-2026")
    expect(screen.queryByRole("button", { name: /Eliminar filtro (Período|Desde|Hasta)/ })).toBeNull()
    expect(screen.queryByText("Filtros activos:")).toBeNull()
  })

  it("quitar un chip sin control a la vista sólo borra ese filtro de la URL", () => {
    renderFilters("q=bomba&equipo=veh-1")
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Equipo" }))
    expect(nav.setFilter).toHaveBeenCalledWith("equipo", null)
    expect(nav.setFilters).not.toHaveBeenCalled()
  })

  it("quitar el chip de tipo escribe sólo `tipo` en la URL", () => {
    renderFilters("tipo=correctiva")
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Tipo" }))
    expect(nav.setFilter).toHaveBeenCalledWith("tipo", null)
  })

  it("«Limpiar filtros» borra todo, también el tipo", () => {
    renderFilters("q=bomba&tipo=correctiva")
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(nav.setFilters).toHaveBeenCalledWith({
      q: null, faena: null, equipo: null, origen: null, tipo: null, taller: null, especialidad: null, periodo: null, desde: null, hasta: null,
    })
  })
})

describe("«Más filtros»", () => {
  it("sin nada activo dentro, el botón dice «Más filtros» y la hoja está cerrada", () => {
    renderFilters("origen=ot")
    expect(screen.getByRole("button", { name: "Más filtros" })).toBeDefined()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("con taller o especialidad activos, el contador lo dice (también con un taller propio en particular)", () => {
    const { unmount } = renderFilters("taller=externo&especialidad=mecanica")
    expect(screen.getByRole("button", { name: "Más filtros (2 activos)" })).toBeDefined()
    unmount()
    const second = renderFilters("taller=interno")
    expect(screen.getByRole("button", { name: "Más filtros (1 activo)" })).toBeDefined()
    second.unmount()
    renderFilters("taller=wk-1")
    expect(screen.getByRole("button", { name: "Más filtros (1 activo)" })).toBeDefined()
  })

  it("el tipo cuenta dentro del contador, porque su control vive en la hoja", () => {
    renderFilters("tipo=correctiva&origen=ot")
    expect(screen.getByRole("button", { name: "Más filtros (1 activo)" })).toBeDefined()
  })

  it("el contador cuenta sólo los filtros que van dentro de la hoja, no los que están a la vista", () => {
    renderFilters("faena=ws-1&origen=ot&periodo=todo", { period: "todo" })
    expect(screen.getByRole("button", { name: "Más filtros" })).toBeDefined()
  })

  it("la hoja trae el tipo de trabajo con sus conteos, y elegir uno escribe sólo ese filtro", () => {
    renderFilters("")
    const dialog = openMoreFilters()
    expect(within(dialog).getByRole("heading", { name: "Más filtros del historial" })).toBeDefined()
    const tipos = within(dialog).getByRole("group", { name: "Filtrar por tipo de trabajo" })
    expect(within(tipos).getByRole("button", { name: "Todos (10)" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(within(tipos).getByRole("button", { name: "Preventivas (3)" }))
    expect(nav.setFilter).toHaveBeenCalledWith("tipo", "preventiva")
    expect(nav.setFilters).not.toHaveBeenCalled()
  })

  it("«Hecho por» ofrece exactamente «Propio», «Externo» y «Propio · <taller>» por cada taller propio, con «(inactivo)» en los desactivados", () => {
    renderFilters("")
    openMoreFilters()
    expect(optionsOf("Filtrar por taller propio o externo (hecho por)")).toEqual([
      "Propio y externo", "Propio", "Externo", "Propio · Taller de prueba", "Propio · Taller cerrado de prueba (inactivo)",
    ])
  })

  it("sin talleres propios en el catálogo, «Hecho por» ofrece sólo «Propio» y «Externo»", () => {
    renderFilters("", {}, WORKSITES, "Todas las faenas", [])
    openMoreFilters()
    expect(optionsOf("Filtrar por taller propio o externo (hecho por)")).toEqual(["Propio y externo", "Propio", "Externo"])
  })

  it("elegir «Propio», «Externo» o un taller propio escribe `taller` con interno, externo o el id del taller", () => {
    renderFilters("")
    openMoreFilters()
    optionsOf("Filtrar por taller propio o externo (hecho por)")
    fireEvent.click(screen.getByRole("option", { name: "Propio · Taller de prueba" }))
    expect(nav.setFilter).toHaveBeenLastCalledWith("taller", "wk-1")
    optionsOf("Filtrar por taller propio o externo (hecho por)")
    fireEvent.click(screen.getByRole("option", { name: "Propio" }))
    expect(nav.setFilter).toHaveBeenLastCalledWith("taller", "interno")
    optionsOf("Filtrar por taller propio o externo (hecho por)")
    fireEvent.click(screen.getByRole("option", { name: "Externo" }))
    expect(nav.setFilter).toHaveBeenLastCalledWith("taller", "externo")
    expect(nav.setFilters).not.toHaveBeenCalled()
  })

  it("el select muestra el taller que trae la URL", () => {
    renderFilters("taller=wk-1")
    openMoreFilters()
    expect(screen.getByRole("combobox", { name: "Filtrar por taller propio o externo (hecho por)" })).toHaveTextContent("Propio · Taller de prueba")
  })

  it("«Todos» quita el tipo de la URL", () => {
    renderFilters("tipo=correctiva")
    const dialog = openMoreFilters()
    fireEvent.click(within(within(dialog).getByRole("group", { name: "Filtrar por tipo de trabajo" })).getByRole("button", { name: "Todos (10)" }))
    expect(nav.setFilter).toHaveBeenCalledWith("tipo", null)
  })
})

describe("fechas Desde y Hasta", () => {
  it("sólo aparecen con período personalizado", () => {
    const { unmount } = renderFilters("")
    expect(screen.queryByRole("button", { name: /^Mantenciones desde/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Mantenciones hasta/ })).toBeNull()
    unmount()
    renderFilters("periodo=personalizado&desde=2026-01-05&hasta=2026-03-31", { period: "personalizado", from: "2026-01-05", to: "2026-03-31" })
    expect(screen.getByRole("button", { name: /^Mantenciones desde/ })).toBeDefined()
    expect(screen.getByRole("button", { name: /^Mantenciones hasta/ })).toBeDefined()
  })
})

describe("período", () => {
  it("el período es un control segmentado «12 meses | Todo | Rango» y marca el activo", () => {
    renderFilters("")
    const periodo = screen.getByRole("group", { name: "Período del historial" })
    expect(within(periodo).getByRole("button", { name: "12 meses" }).getAttribute("aria-pressed")).toBe("true")
    expect(within(periodo).getByRole("button", { name: "Todo" }).getAttribute("aria-pressed")).toBe("false")
    expect(within(periodo).getByRole("button", { name: "Rango" }).getAttribute("aria-pressed")).toBe("false")
  })

  it("elegir «Todo» pide período todo y quita las fechas", () => {
    renderFilters("")
    fireEvent.click(screen.getByRole("button", { name: "Todo" }))
    expect(nav.setFilters).toHaveBeenCalledWith({ periodo: "todo", desde: null, hasta: null })
  })

  it("volver a «12 meses» quita el período de la URL, que vuelve al de por defecto", () => {
    renderFilters("periodo=todo", { period: "todo", from: "2000-01-01" })
    fireEvent.click(screen.getByRole("button", { name: "12 meses" }))
    expect(nav.setFilters).toHaveBeenCalledWith({ periodo: null, desde: null, hasta: null })
  })

  it("elegir «Rango» conserva el rango que ya se ve", () => {
    renderFilters("")
    fireEvent.click(screen.getByRole("button", { name: "Rango" }))
    expect(nav.setFilters).toHaveBeenCalledWith({ periodo: null, desde: "2025-12-01", hasta: TODAY })
  })

  it("elegir «Rango» desde «Todo» parte de los últimos 12 meses, no de 01-01-2000", () => {
    renderFilters("periodo=todo", { period: "todo", from: "2000-01-01" })
    fireEvent.click(screen.getByRole("button", { name: "Rango" }))
    expect(nav.setFilters).toHaveBeenCalledWith({ periodo: null, desde: "2025-12-01", hasta: TODAY })
  })
})

describe("faenas", () => {
  it("una faena cerrada lleva «(inactiva)» en la lista; una activa no", () => {
    renderFilters("")
    expect(optionsOf("Filtrar por faena")).toEqual(["Todas las faenas", "Faena de prueba", "Faena cerrada de prueba (inactiva)"])
  })

  it("con alcance limitado, la opción de todas dice «Todas tus faenas»", () => {
    renderFilters("", {}, WORKSITES, "Todas tus faenas")
    expect(optionsOf("Filtrar por faena")[0]).toBe("Todas tus faenas")
  })

  it("elegir una faena escribe sólo ese filtro en la URL", () => {
    renderFilters("")
    optionsOf("Filtrar por faena")
    fireEvent.click(screen.getByRole("option", { name: "Faena de prueba" }))
    expect(nav.setFilter).toHaveBeenCalledWith("faena", "ws-1")
    expect(nav.setFilters).not.toHaveBeenCalled()
  })
})

describe("buscador", () => {
  it("muestra el texto que la URL ya trae en `q`, para que la búsqueda se vea al volver a la página", () => {
    renderFilters("q=bomba")
    expect(screen.getByRole("searchbox", { name: "Buscar en el historial de mantenciones" })).toHaveValue("bomba")
  })

  it("dice que también busca por folio", () => {
    renderFilters("")
    expect(screen.getByRole("searchbox", { name: "Buscar en el historial de mantenciones" })).toHaveAttribute("placeholder", "Folio, equipo, trabajo o taller")
  })
})
