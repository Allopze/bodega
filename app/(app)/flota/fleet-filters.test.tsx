// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FleetFilters } from "./fleet-filters"

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/flota",
  useSearchParams: () => new URLSearchParams(nav.search),
}))

const props = {
  operationalStatuses: ["operativo", "mantencion"],
  responsibleUsers: [{ id: "Ana", name: "Ana" }],
  worksites: [{ id: "ws-1", name: "Santa Fe" }, { id: "ws-2", name: "Mininco" }],
  warningDays: 30,
}

beforeEach(() => { vi.useFakeTimers(); nav.search = ""; nav.replace.mockClear() })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe("FleetFilters", () => {
  it("el buscador escribe en la URL con router.replace y sin saltar el scroll, tras un retardo", () => {
    render(<FleetFilters {...props} current={{}} />)

    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar" }), { target: { value: "DZTH" } })
    expect(nav.replace).not.toHaveBeenCalled()

    act(() => { vi.advanceTimersByTime(450) })
    expect(nav.replace).toHaveBeenCalledTimes(1)
    expect(nav.replace).toHaveBeenCalledWith("/flota?q=DZTH", { scroll: false })
  })

  it("no es un formulario GET: no hay recarga completa al buscar", () => {
    const { container } = render(<FleetFilters {...props} current={{ q: "abc" }} />)
    expect(container.querySelector("form")).toBeNull()
  })

  it("el selector de estado muestra el valor de la URL (controlado), no el de la primera carga", () => {
    const { rerender } = render(<FleetFilters {...props} current={{ estado: "mantencion" }} />)
    expect(screen.getByRole("combobox", { name: "Estado operacional" }).textContent).toContain("En mantención")

    // Al quitar el filtro la URL cambia y el selector vuelve a «todos»: antes seguía mostrando el valor viejo.
    rerender(<FleetFilters {...props} current={{}} />)
    expect(screen.getByRole("combobox", { name: "Estado operacional" }).textContent).toContain("Todos los estados")
  })

  it("quitar el chip de la búsqueda borra el texto del campo", () => {
    nav.search = "q=abc"
    const { rerender } = render(<FleetFilters {...props} current={{ q: "abc" }} />)
    expect((screen.getByRole("searchbox", { name: "Buscar" }) as HTMLInputElement).value).toBe("abc")

    rerender(<FleetFilters {...props} current={{}} />)
    expect((screen.getByRole("searchbox", { name: "Buscar" }) as HTMLInputElement).value).toBe("")
  })

  it("«Limpiar filtros» vuelve a la lista sin parámetros, sin saltar el scroll", () => {
    nav.search = "estado=mantencion"
    render(<FleetFilters {...props} current={{ estado: "mantencion" }} />)

    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(nav.replace).toHaveBeenCalledWith("/flota", { scroll: false })
  })
})

describe("FleetFilters · faena", () => {
  it("ofrece todas las faenas del selector, por defecto en «Todas las faenas»", () => {
    render(<FleetFilters {...props} current={{}} />)
    const faena = screen.getByRole("combobox", { name: "Faena" })
    expect(faena.textContent).toContain("Todas las faenas")
    fireEvent.click(faena)
    expect(screen.getByRole("option", { name: "Santa Fe" })).toBeTruthy()
    expect(screen.getByRole("option", { name: "Mininco" })).toBeTruthy()
  })

  it("con la faena de la URL, el selector la muestra (el chip se lee en el control, no se repite)", () => {
    nav.search = "faena=ws-2"
    render(<FleetFilters {...props} current={{ faena: "ws-2" }} />)
    expect(screen.getByRole("combobox", { name: "Faena" }).textContent).toContain("Mininco")
    expect(screen.queryByRole("button", { name: "Eliminar filtro Faena" })).toBeNull()
  })

  it("la búsqueda nombra el código, que el servidor ya busca", () => {
    render(<FleetFilters {...props} current={{}} />)
    expect(screen.getByPlaceholderText(/Código, patente/)).toBeTruthy()
  })
})

describe("FleetFilters · ubicación por confirmar", () => {
  it("vive en «Más filtros»: la barra no carga con un selector de una sola opción útil", () => {
    render(<FleetFilters {...props} current={{}} />)
    expect(screen.queryByRole("combobox", { name: "Ubicación" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Más filtros" }))
    expect(screen.getByRole("combobox", { name: "Ubicación" }).textContent).toContain("Todas las ubicaciones")
  })

  it("con el filtro activo muestra su chip y el selector lo refleja", () => {
    nav.search = "ubicacion=confirmar"
    render(<FleetFilters {...props} current={{ ubicacion: "confirmar" }} />)
    expect(screen.getByText("Por confirmar")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(nav.replace).toHaveBeenCalledWith("/flota", { scroll: false })
    fireEvent.click(screen.getByRole("button", { name: "Más filtros (1 activo)" }))
    expect(screen.getByRole("combobox", { name: "Ubicación" }).textContent).toContain("Ubicación por confirmar")
  })
})

describe("FleetFilters · filtros vacíos", () => {
  it("sin responsables en los datos no ofrece el selector «Responsable»", () => {
    render(<FleetFilters {...props} responsibleUsers={[]} current={{}} />)
    expect(screen.queryByRole("combobox", { name: "Responsable" })).toBeNull()
  })

  it("el buscador no lleva rótulo visible encima: se nombra con aria-label como el resto de la barra", () => {
    const { container } = render(<FleetFilters {...props} current={{}} />)
    const input = screen.getByRole("searchbox", { name: "Buscar" })
    expect(container.querySelector("label[for='fleet-search']")).toBeNull()
    expect(input).toBeTruthy()
  })
})
