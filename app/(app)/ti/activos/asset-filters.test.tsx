// @vitest-environment jsdom
/**
 * Chips de «Filtros activos» del inventario de activos de TI: los filtros que se leen en un control de la barra no se
 * repiten bajo ella. Tipo, estado, faena y orden están en la barra sólo desde `sm` (en el teléfono viven en «Más
 * filtros»), así que su chip lleva `inBar: "sm"` y CSS lo oculta desde `sm`.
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

function renderFilters(current: Record<string, string | undefined>) {
  nav.query = new URLSearchParams(Object.entries(current).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString()
  return render(<AssetFilters types={TYPES} workers={WORKERS} worksites={WORKSITES} suppliers={[]} current={current} />)
}

afterEach(() => {
  cleanup()
  nav.query = ""
})

describe("AssetFilters: chips que no repiten la barra", () => {
  it("tipo/estado/faena se leen en su select desde `sm`: su chip existe sólo para el teléfono (`sm:hidden`); trabajador y reparación se ven en todo ancho", () => {
    renderFilters({ tipo: "t-1", estado: "active", faena: "ws-1", trabajador: "w-1", reparacion: "demorada" })

    expect(screen.getAllByRole("combobox", { name: "Filtrar por tipo" })[0]).toHaveTextContent("Notebook")
    for (const label of ["Tipo", "Estado", "Faena"]) {
      // El chip queda en el DOM para el teléfono y CSS lo oculta desde `sm` (sin esperar a JavaScript).
      expect(screen.getByRole("button", { name: `Eliminar filtro ${label}` }).parentElement).toHaveClass("sm:hidden")
    }
    expect(screen.getByRole("button", { name: "Eliminar filtro Tipo" }).parentElement).toHaveTextContent("Tipo:Notebook")
    for (const label of ["Trabajador", "Reparación"]) {
      expect(screen.getByRole("button", { name: `Eliminar filtro ${label}` }).parentElement).not.toHaveClass("sm:hidden")
    }
    // Con un chip visible en todo ancho, la fila no se oculta.
    expect(screen.getByText("Filtros activos:").parentElement).not.toHaveClass("sm:hidden")
  })

  it("si sólo quedan chips del teléfono, la fila entera se oculta desde `sm`", () => {
    renderFilters({ tipo: "t-1", faena: "ws-1" })

    expect(screen.getByText("Filtros activos:").parentElement).toHaveClass("sm:hidden")
    expect(screen.getByRole("button", { name: "Eliminar filtro Faena" }).parentElement).toHaveTextContent("Faena:Biodiversa")
  })

  it("la búsqueda se lee en su campo en cualquier ancho: sin chip, pero «Limpiar filtros» sigue", () => {
    renderFilters({ q: "ThinkPad" })

    expect(screen.getByRole("searchbox", { name: "Buscar activos" })).toHaveValue("ThinkPad")
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.getByRole("button", { name: /limpiar filtros/i })).toBeInTheDocument()
  })
})
