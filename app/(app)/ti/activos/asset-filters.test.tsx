// @vitest-environment jsdom
/**
 * Chips de «Filtros activos» del inventario de activos de TI: los filtros que se leen en un control de la barra no se
 * repiten bajo ella. Tipo, estado, faena y orden están en la barra sólo desde `sm` (en el teléfono viven en «Más
 * filtros»), así que su chip se oculta únicamente donde su control está a la vista.
 */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const nav = vi.hoisted(() => ({ query: "" }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/ti/activos",
  useSearchParams: () => new URLSearchParams(nav.query),
}))

import { AssetFilters } from "./asset-filters"

const TYPES = [{ id: "t-1", name: "Notebook", category: "equipo" }]
const WORKERS = [{ id: "w-1", name: "Ana", lastName: "Soto" }]
const WORKSITES = [{ id: "ws-1", name: "Biodiversa" }]

/** `matchMedia` de jsdom no existe: se simula el ancho (escritorio coincide con `min-width: 640px`). */
function setViewport(desktop: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: desktop && query.includes("min-width"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

function renderFilters(current: Record<string, string | undefined>) {
  nav.query = new URLSearchParams(Object.entries(current).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString()
  return render(<AssetFilters types={TYPES} workers={WORKERS} worksites={WORKSITES} suppliers={[]} current={current} />)
}

afterEach(() => {
  cleanup()
  nav.query = ""
})

describe("AssetFilters: chips que no repiten la barra", () => {
  it("en pantalla ancha, tipo/estado/faena se leen en su select y no son chip; el trabajador (de «Más filtros») y la reparación (de un enlace) sí", () => {
    setViewport(true)
    renderFilters({ tipo: "t-1", estado: "active", faena: "ws-1", trabajador: "w-1", reparacion: "demorada" })

    // El select de la barra lo dice (el de móvil, dentro de «Más filtros», está cerrado).
    expect(screen.getAllByRole("combobox", { name: "Filtrar por tipo" })[0]).toHaveTextContent("Notebook")
    for (const label of ["Tipo", "Estado", "Faena"]) {
      expect(screen.queryByRole("button", { name: `Eliminar filtro ${label}` })).toBeNull()
    }
    expect(screen.getByText("Filtros activos:")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Eliminar filtro Trabajador" }).parentElement).toHaveTextContent("Trabajador:Ana Soto")
    expect(screen.getByRole("button", { name: "Eliminar filtro Reparación" })).toBeInTheDocument()
  })

  it("en el teléfono esos tres viven en «Más filtros»: su chip es lo único que dice qué está aplicado", () => {
    setViewport(false)
    renderFilters({ tipo: "t-1", faena: "ws-1" })

    expect(screen.getByRole("button", { name: "Eliminar filtro Tipo" }).parentElement).toHaveTextContent("Tipo:Notebook")
    expect(screen.getByRole("button", { name: "Eliminar filtro Faena" }).parentElement).toHaveTextContent("Faena:Biodiversa")
  })

  it("la búsqueda se lee en su campo en cualquier ancho: sin chip, pero «Limpiar filtros» sigue", () => {
    setViewport(false)
    renderFilters({ q: "ThinkPad" })

    expect(screen.getByRole("searchbox", { name: "Buscar activos" })).toHaveValue("ThinkPad")
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.getByRole("button", { name: /limpiar filtros/i })).toBeInTheDocument()
  })
})
