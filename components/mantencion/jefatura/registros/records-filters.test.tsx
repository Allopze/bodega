// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// La URL que lee el componente y los escritores que la cambian: las pruebas miran qué se pidió escribir.
const nav = vi.hoisted(() => ({ params: new URLSearchParams(), setFilter: vi.fn(), setFilters: vi.fn(), replace: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/mantencion/registros",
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

import { RecordsFilters } from "./records-filters"

const OPTIONS = {
  worksites: [{ id: "ws-1", name: "Faena de prueba" }, { id: "ws-2", name: "Otra faena de prueba" }],
  executors: [{ value: "u:user-1", label: "Mecánico de prueba" }],
  registrars: [{ value: "user-2", label: "Jefatura de prueba" }],
}

function renderFilters(query: string) {
  nav.params = new URLSearchParams(query)
  return render(<RecordsFilters options={OPTIONS} />)
}

beforeEach(() => {
  nav.params = new URLSearchParams()
  nav.setFilter.mockReset()
  nav.setFilters.mockReset()
  nav.replace.mockReset()
})
afterEach(cleanup)

describe("buscador de Registros", () => {
  it("busca por folio, código o patente: ese es su rótulo y su texto de ayuda", () => {
    renderFilters("")
    const search = screen.getByRole("searchbox", { name: "Folio, código o patente" })
    expect(search).toHaveAttribute("placeholder", "Folio, código o patente")
    // El rótulo viejo, que sólo hablaba del equipo, ya no existe.
    expect(screen.queryByRole("searchbox", { name: /Buscar equipo/ })).toBeNull()
  })

  it("conserva `equipo` como parámetro y lo escrito se lee en el buscador, sin repetirlo como pastilla «Búsqueda»", () => {
    renderFilters("equipo=MP-STF-0147")
    expect(screen.getByRole("searchbox", { name: "Folio, código o patente" })).toHaveValue("MP-STF-0147")
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Búsqueda" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Equipo" })).toBeNull()
    // El conteo no cambia: «Limpiar filtros» sigue disponible.
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeInTheDocument()
  })

  it("«Limpiar filtros» borra el parámetro `equipo` junto con el resto", () => {
    renderFilters("equipo=ka91&tipo=C")
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(nav.setFilters).toHaveBeenCalledTimes(1)
    expect(nav.setFilters.mock.calls[0]![0]).toMatchObject({ equipo: null, tipo: null })
  })

  it("el tipo se lee en su selector y no se repite como chip; un filtro de «Más filtros» (estado del registro) sí deja el suyo", () => {
    renderFilters("tipo=C&estado=anulado")
    expect(screen.getByRole("combobox", { name: "Filtrar por tipo de mantención" })).toHaveTextContent("Correctiva")
    expect(screen.queryByRole("button", { name: "Eliminar filtro Tipo" })).toBeNull()
    expect(screen.getByText("Filtros activos:")).toBeInTheDocument()
    const chip = screen.getByRole("button", { name: "Eliminar filtro Estado del registro" }).parentElement as HTMLElement
    expect(chip.textContent).toBe("Estado del registro:Anulados")
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Estado del registro" }))
    expect(nav.setFilter).toHaveBeenCalledWith("estado", null)
  })

  it("sin elegir a nadie, «Hecho por» dice de qué es («Todos» a secas no lo decía), como sus vecinos", () => {
    renderFilters("")
    expect(screen.getByRole("combobox", { name: "Filtrar por quién hizo el trabajo" })).toHaveTextContent("Todos los mecánicos y talleres")
    expect(screen.getByRole("combobox", { name: "Filtrar por tipo de mantención" })).toHaveTextContent("Todos los tipos")
  })
})
