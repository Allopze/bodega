// @vitest-environment jsdom
/**
 * Barra de filtros de Facturación › Facturas sobre `ListingToolbar`: lo que se lee en un control de la barra
 * (período, cliente, estado de pago, búsqueda) no se repite como chip; lo de «Más filtros» sí, y quitarlo
 * conserva el resto de la URL.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/facturacion/facturas",
  useSearchParams: () => new URLSearchParams(nav.query),
}))

import { InvoiceFiltersBar } from "./invoice-filters"

const CLIENTS = [{ id: "c-1", name: "Forestal Arauco", rut: "76543210-K" }]

function renderBar(query: string) {
  nav.query = query
  return render(<InvoiceFiltersBar clients={CLIENTS} />)
}

afterEach(() => {
  cleanup()
  nav.query = ""
  nav.replace.mockReset()
})

describe("InvoiceFiltersBar", () => {
  it("cliente, estado de pago y búsqueda se leen en la barra: sin «Filtros activos», pero «Limpiar filtros» sigue", () => {
    renderBar("cliente=c-1&pago=paid&q=1234")

    expect(screen.getByRole("combobox", { name: "Cliente" })).toHaveTextContent("Forestal Arauco")
    expect(screen.getByRole("combobox", { name: "Estado de pago" })).toHaveTextContent("Pagada")
    expect(screen.getByRole("searchbox", { name: "Buscar por folio o RUT" })).toHaveValue("1234")
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.getByRole("button", { name: /limpiar filtros/i })).toBeInTheDocument()
  })

  it("lo de «Más filtros» sí es chip, con su cuenta en el botón, y quitarlo deja el resto de la URL", () => {
    renderBar("pago=paid&vencidas=1&documento=rejected")

    expect(screen.getByText("Filtros activos:")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Eliminar filtro Solo vencidas" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Eliminar filtro Estado documental" }).parentElement).toHaveTextContent("Rechazada por el SII")
    expect(screen.queryByRole("button", { name: "Eliminar filtro Estado de pago" })).toBeNull()
    expect(screen.getByRole("button", { name: "Más filtros (2 activos)" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Solo vencidas" }))
    expect(nav.replace).toHaveBeenCalledWith("/facturacion/facturas?pago=paid&documento=rejected", { scroll: false })
  })

  it("un cliente que no está en la lista no se lee en el select: su chip se queda", () => {
    renderBar("cliente=desconocido")

    expect(screen.getByRole("button", { name: "Eliminar filtro Cliente" }).parentElement).toHaveTextContent("desconocido")
  })
})
