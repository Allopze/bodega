// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type * as React from "react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { LookerFilters, LookerOptions, LookerTab, ResolvedCrossFilters } from "@/lib/services/mantencion/looker/types"
import { filterChips } from "@/lib/services/mantencion/looker/filter-chips"
import { tabHref, worksiteAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { rememberPanelFaena } from "@/lib/services/mantencion/looker/panel-faena-memory"

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/panel",
  useRouter: () => ({ replace: nav.replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}))

const presence = vi.hoisted(() => vi.fn())
vi.mock("@/components/layout/header-context", () => ({ useWorksiteFilterPresence: presence }))

import { LookerFilterBar, LookerRegion } from "./filter-bar"
import { FilterToggle } from "./filter-toggle"
import { LookerNavigationProvider } from "./use-cross-filter"

const OPTIONS: LookerOptions = { worksites: [{ id: "ws-1", name: "Cabrero" }, { id: "ws-2", name: "Teno" }], equipment: [], frequencies: [] }
/** Con un equipo y una frecuencia, para los chips que de verdad se arman con `filterChips`. */
const FULL: LookerOptions = {
  worksites: OPTIONS.worksites,
  equipment: [{
    id: "v-1", code: "KA-143", plate: "SJFC-66", label: "KA-143 · SJFC-66", worksiteId: "ws-1", worksiteName: "Cabrero",
    typeName: "Camión", unit: "km", scheduleId: "s-1", scheduleName: "Camiones", intervals: [40_000], frequency: 40_000,
  }],
  frequencies: [{ value: 40_000, unit: "km", label: "40.000 km" }],
}
const X_EQUIPO: ResolvedCrossFilters = {
  equipment: {
    id: "v-1", code: "KA-143", plate: "SJFC-66", label: "KA-143 · SJFC-66", worksiteId: "ws-1", worksiteName: "Cabrero",
    unit: "km", intervals: [40_000], frequency: 40_000,
  },
}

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

/** La barra con los chips que arma la página (`filterChips`), no con una lista a mano. */
function barWithRealChips(tab: LookerTab, extra: Partial<LookerFilters> = {}, cross: ResolvedCrossFilters = {}) {
  const current = filters(tab, "km", extra)
  return render(<LookerFilterBar filters={current} options={FULL} cross={cross} chips={filterChips(current, FULL, cross)} />)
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
    // La unidad queda escrita aunque sea kilómetros: sin ella Planificación abriría en la que tiene vencidas.
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=planificacion&unidad=km&desde=2026-01-01&hasta=2026-10-31", { scroll: false })
  })

  it("en Planificación sin período en la URL, «Borrar filtros» deja sólo la pestaña y la unidad", () => {
    nav.search = "pestana=planificacion&unidad=h&faena=ws-1"
    bar("planificacion", "h")
    fireEvent.click(screen.getByRole("button", { name: "Borrar filtros" }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=planificacion&unidad=h", { scroll: false })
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

describe("LookerFilterBar · «Filtros activos» no repite lo que la barra ya dice", () => {
  it("con «Faena: Cabrero» elegida en el select no aparece «Filtros activos» ni su chip, pero «Borrar filtros» sí", () => {
    for (const tab of ["planificacion", "correctivo", "preventivo", "hoy"] as const) {
      barWithRealChips(tab)
      // «Hoy» la elige en un combobox de selección única; las otras tres, en un popover de casillas.
      if (tab === "hoy") expect((screen.getByRole("combobox", { name: "Faena" }) as HTMLInputElement).value).toBe("Cabrero")
      else expect(screen.getByRole("button", { name: "Faena: Cabrero" }), tab).toBeTruthy()
      expect(screen.queryByText("Filtros activos:"), tab).toBeNull()
      expect(screen.queryByRole("button", { name: /^Eliminar filtro/ }), tab).toBeNull()
      expect(screen.getByRole("button", { name: "Borrar filtros" }), tab).toBeTruthy()
      cleanup()
    }
  })

  it("con un filtro cruzado (x_equipo) sí aparece «Filtros activos», con ese chip y sin repetir la faena del select", () => {
    nav.search = "pestana=correctivo&faena=ws-1&x_equipo=v-1"
    barWithRealChips("correctivo", {}, X_EQUIPO)
    expect(screen.getByText("Filtros activos:")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Eliminar filtro Patente" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Faena" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Patente" }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?pestana=correctivo&faena=ws-1", { scroll: false })
  })

  it("con varias faenas el select dice «2 seleccionados» y los chips son lo que nombra cada una", () => {
    barWithRealChips("correctivo", { worksiteIds: ["ws-1", "ws-2"] })
    expect(screen.getByRole("button", { name: "Faena: 2 seleccionados" })).toBeTruthy()
    expect(screen.getByText("Filtros activos:")).toBeTruthy()
    expect(screen.getAllByRole("button", { name: "Eliminar filtro Faena" })).toHaveLength(2)
  })

  it("la frecuencia se repite en «Filtros activos» sólo donde no hay control a la vista (Planificación la lleva en «Más filtros»)", () => {
    barWithRealChips("correctivo", { frequencies: [40_000] })
    expect(screen.getByRole("button", { name: "Frecuencia: 40.000 km" })).toBeTruthy()
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    cleanup()

    barWithRealChips("planificacion", { frequencies: [40_000] })
    expect(screen.queryByRole("button", { name: /^Frecuencia:/ })).toBeNull()
    expect(screen.getByText("Filtros activos:")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Eliminar filtro Frecuencia" })).toBeTruthy()
  })

  it("sin ningún filtro no hay chips ni «Borrar filtros»", () => {
    barWithRealChips("correctivo", { worksiteIds: [] })
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.queryByRole("button", { name: "Borrar filtros" })).toBeNull()
  })
})

describe("LookerFilterBar · rótulos dentro de los controles", () => {
  it("la unidad no lleva un rótulo encima: conserva su nombre accesible y el resto de los controles dicen su nombre adentro", () => {
    barWithRealChips("planificacion")
    expect(screen.queryByText("Unidad")).toBeNull()
    expect(document.querySelector("[data-looker-filter-bar] .text-eyebrow")).toBeNull()
    expect(screen.getByRole("group", { name: "Unidad" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Faena:/ }).textContent).toMatch(/^Faena:/)
    expect(screen.getByRole("button", { name: /^Equipo:/ }).textContent).toMatch(/^Equipo:/)
  })

  it("«Más filtros de planificación» dice que los atajos de la barra incluyen las vencidas", () => {
    barWithRealChips("planificacion")
    fireEvent.click(screen.getByRole("button", { name: "Más filtros" }))
    expect(screen.getByText(/atajos de 7, 30 y 90 días siguen en la barra e incluyen las vencidas/)).toBeTruthy()
  })
})

describe("LookerFilterBar · «Hoy» usa la misma barra (UI-PAN-12)", () => {
  it("muestra faena, período y equipo, sin unidad ni frecuencia, y sin «Más filtros»", () => {
    bar("hoy")
    expect(screen.queryByRole("link", { name: "Kilómetros" })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Frecuencia:/ })).toBeNull()
    expect(screen.getByRole("group", { name: "Período" })).toBeTruthy()
    // Faena y equipo son de selección única (SIM-PAN-5): combobox, no casillas.
    expect(screen.getByRole("combobox", { name: "Faena" })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Equipo" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Faena:/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Equipo:/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Más filtros/ })).toBeNull()
  })

  it("la faena sin elegir lleva el rótulo del alcance que pasa la página", () => {
    cleanup()
    render(<LookerFilterBar filters={filters("hoy", "km", { worksiteIds: [] })} options={OPTIONS} cross={{}} chips={[]} worksiteAllLabel="Todas tus faenas" />)
    expect(screen.getByRole("combobox", { name: "Faena" }).getAttribute("placeholder")).toBe("Faena: Todas tus faenas")
  })

  it("elegir una faena la deja sola en la URL y «Todas tus faenas» la quita", () => {
    cleanup()
    nav.search = "faena=ws-1&desde=2026-01-01&hasta=2026-10-31"
    render(<LookerFilterBar filters={filters("hoy")} options={OPTIONS} cross={{}} chips={[]} worksiteAllLabel="Todas tus faenas" />)
    const faena = screen.getByRole("combobox", { name: "Faena" })
    fireEvent.focus(faena)
    fireEvent.mouseDown(screen.getByRole("option", { name: /Teno/ }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?faena=ws-2&desde=2026-01-01&hasta=2026-10-31", { scroll: false })
    nav.replace.mockClear()
    fireEvent.focus(faena)
    fireEvent.mouseDown(screen.getByRole("option", { name: "Todas tus faenas" }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel?desde=2026-01-01&hasta=2026-10-31", { scroll: false })
  })

  it("«Borrar filtros» en «Hoy» vuelve a la página sin parámetros", () => {
    nav.search = "faena=ws-1&desde=2026-01-01&hasta=2026-10-31"
    bar("hoy", "km", undefined, { worksiteIds: ["ws-1"] })
    fireEvent.click(screen.getByRole("button", { name: "Borrar filtros" }))
    expect(nav.replace).toHaveBeenCalledWith("/mantencion/panel", { scroll: false })
  })
})

describe("LookerFilterBar · unidad de control", () => {
  it("ofrece «Kilómetros» y «Horas» (UNIT_OPTIONS) como enlaces, marca la vigente y suelta lo que nombra un equipo", () => {
    nav.search = "pestana=preventivo&faena=ws-1&equipo=v-1&ficha=v-1&pauta=r:1&x_equipo=v-1"
    bar("preventivo")
    const km = screen.getByRole("link", { name: "Kilómetros" })
    const hours = screen.getByRole("link", { name: "Horas" })
    expect(km.getAttribute("aria-current")).toBe("page")
    expect(hours.getAttribute("aria-current")).toBeNull()
    expect(hours.getAttribute("href")).toBe("/mantencion/panel?pestana=preventivo&faena=ws-1&unidad=h")
  })

  // R1 (crítica 2026-12-01, tercera tanda): el segmento dice cuántos equipos hay y cuántos vencidos, para no abrir a ciegas.
  describe("con los equipos de cada unidad (Planificación)", () => {
    const COUNTS = { km: { total: 14, overdue: 0 }, h: { total: 114, overdue: 7 } }

    it("rotula cada segmento con sus equipos y, si los hay, sus vencidas, y mantiene el enlace y la unidad vigente", () => {
      nav.search = "pestana=planificacion&unidad=h&faena=ws-1"
      render(<LookerFilterBar filters={filters("planificacion", "h")} options={OPTIONS} cross={{}} chips={CHIPS} unitCounts={COUNTS} />)
      const group = screen.getByRole("group", { name: "Unidad" })
      expect(group.textContent).toBe("Kilómetros · 14Horas · 114 · 7 vencidas")
      const km = screen.getByRole("link", { name: "Kilómetros · 14" })
      expect(screen.getByRole("link", { name: "Horas · 114 · 7 vencidas" }).getAttribute("aria-current")).toBe("page")
      // En Planificación, kilómetros va escrito: sin `unidad` la pestaña elegiría horas, que es donde están las vencidas.
      expect(km.getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion&unidad=km&faena=ws-1")
    })

    it("una sola vencida va en singular y sin vencidas no dice «0 vencidas»", () => {
      nav.search = "pestana=planificacion&unidad=km"
      render(<LookerFilterBar filters={filters("planificacion")} options={OPTIONS} cross={{}} chips={CHIPS} unitCounts={{ km: { total: 8, overdue: 1 }, h: { total: 0, overdue: 0 } }} />)
      expect(screen.getByRole("group", { name: "Unidad" }).textContent).toBe("Kilómetros · 8 · 1 vencidaHoras · 0")
    })

    it("sin las cifras (otra pestaña, o la consulta falló) los segmentos llevan sólo su nombre", () => {
      nav.search = "pestana=correctivo"
      const { rerender } = render(<LookerFilterBar filters={filters("correctivo")} options={OPTIONS} cross={{}} chips={CHIPS} />)
      expect(screen.getByRole("group", { name: "Unidad" }).textContent).toBe("KilómetrosHoras")
      rerender(<LookerFilterBar filters={filters("planificacion")} options={OPTIONS} cross={{}} chips={CHIPS} unitCounts={null} />)
      expect(screen.getByRole("group", { name: "Unidad" }).textContent).toBe("KilómetrosHoras")
    })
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

describe("LookerFilterBar · faena del Panel (cuarta tanda, puntos 7 y 8)", () => {
  beforeAll(() => {
    // La cookie del Panel tiene `Path=/mantencion/panel`: jsdom sólo la guarda si la página está ahí.
    window.history.replaceState({}, "", "/mantencion/panel")
  })
  afterEach(() => {
    rememberPanelFaena([])
  })

  it("declara su propio filtro de faena: el chip «Tu faena» del TopBar no se muestra mientras el Panel lo tiene", () => {
    render(<LookerFilterBar filters={filters("correctivo")} options={OPTIONS} cross={{}} chips={CHIPS}>{null}</LookerFilterBar>)
    expect(presence).toHaveBeenCalled()
  })

  it("recuerda en el navegador la faena que se ve, para la próxima vez que se abra el Panel sin `faena`", () => {
    render(<LookerFilterBar filters={filters("correctivo", "km", { worksiteIds: ["ws-1"] })} options={OPTIONS} cross={{}} chips={CHIPS}>{null}</LookerFilterBar>)
    expect(document.cookie).toContain("chome_mant_panel_faena=ws-1")
  })

  it("«Hoy» recorta a una faena pero no pisa la selección múltiple recordada de las otras pestañas", () => {
    rememberPanelFaena(["ws-1", "ws-2"])
    render(<LookerFilterBar filters={filters("hoy", "km", { worksiteIds: ["ws-1"] })} options={OPTIONS} cross={{}} chips={[]} worksiteAllLabel="Todas tus faenas">{null}</LookerFilterBar>)
    expect(decodeURIComponent(document.cookie)).toContain("chome_mant_panel_faena=ws-1,ws-2")
  })

  it("sin faena no deja ninguna recordada", () => {
    rememberPanelFaena(["ws-2"])
    render(<LookerFilterBar filters={filters("correctivo")} options={OPTIONS} cross={{}} chips={[]}>{null}</LookerFilterBar>)
    expect(document.cookie).not.toContain("chome_mant_panel_faena=ws-2")
  })

  // Regresión (2026-12-02, e2e `mantencion-panel-looker-cobertura` «el teclado opera las barras de faena + mecánico»): el clic en
  // la barra «Faena · Mecánico» (`x_faena`) mueve el control de faena, y ese valor derivado se recordaba. La petición que quita
  // el clic sale con la cookie vieja y sin `faena`: el servidor redirigía a `faena=<la del clic>` y el segundo clic dejaba
  // el Panel filtrado por una faena que nadie eligió.
  it("la faena que sólo se deriva de un clic en un gráfico se ve en el control pero no se recuerda", () => {
    render(
      <LookerFilterBar
        filters={filters("preventivo", "km", { worksiteIds: [] })}
        options={OPTIONS}
        cross={{ worksite: { id: "ws-2", name: "Teno" } }}
        chips={[]}
      >
        {null}
      </LookerFilterBar>,
    )
    expect(screen.getByRole("button", { name: "Faena: Teno" })).toBeTruthy()
    expect(document.cookie).not.toContain("chome_mant_panel_faena")
  })

  it("con una faena elegida y otra derivada de un clic, recuerda sólo la elegida", () => {
    render(
      <LookerFilterBar
        filters={filters("preventivo", "km", { worksiteIds: ["ws-1"] })}
        options={OPTIONS}
        cross={{ worksite: { id: "ws-2", name: "Teno" } }}
        chips={[]}
      >
        {null}
      </LookerFilterBar>,
    )
    expect(document.cookie).toContain("chome_mant_panel_faena=ws-1")
    expect(document.cookie).not.toContain("ws-2")
  })
})

describe("LookerFilterBar · con una sola faena no hay filtro de faena", () => {
  it("el supervisor de su faena no ve el control en ninguna pestaña; el de equipo sigue", () => {
    const one: LookerOptions = { ...OPTIONS, worksites: [{ id: "ws-1", name: "Cabrero" }] }
    for (const tab of ["hoy", "planificacion", "correctivo", "preventivo"] as const) {
      cleanup()
      render(<LookerFilterBar filters={filters(tab)} options={one} cross={{}} chips={CHIPS} />)
      expect(screen.queryByRole("combobox", { name: "Faena" }), tab).toBeNull()
      expect(screen.queryByRole("button", { name: /^Faena:/ }), tab).toBeNull()
      expect(screen.queryByRole("combobox", { name: "Equipo" }) ?? screen.queryByRole("button", { name: /^Equipo:/ }), tab).not.toBeNull()
    }
  })
})
