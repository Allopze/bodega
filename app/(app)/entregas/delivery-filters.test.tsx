// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/entregas",
  useSearchParams: () => new URLSearchParams("q=Eduardo&page=3"),
  useRouter: () => ({ replace: vi.fn() }),
}))

import { DeliveryFilters } from "./delivery-filters"

describe("DeliveryFilters (BOD-01)", () => {
  it("ofrece la búsqueda de servidor y la búsqueda activa se lee en su campo, sin repetirla como chip", () => {
    render(<DeliveryFilters worksites={[{ id: "w1", name: "Faena E2E" }]} faena="" q="Eduardo" />)

    expect(screen.getByRole("searchbox", { name: "Buscar en el historial de entregas" })).toHaveValue("Eduardo")
    // El filtro ya se lee en el campo: no hay fila «Filtros activos», pero «Limpiar filtros» sigue a mano.
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.queryByText("Eduardo")).toBeNull()
    expect(screen.getByRole("button", { name: /limpiar filtros/i })).toBeInTheDocument()
  })

  it("la faena elegida se lee en su selector y no se repite como chip", () => {
    render(<DeliveryFilters worksites={[{ id: "w1", name: "Faena E2E" }]} faena="w1" q="" />)

    expect(screen.getByRole("combobox", { name: "Filtrar por faena" })).toHaveTextContent("Faena E2E")
    expect(screen.queryByRole("button", { name: "Eliminar filtro Faena" })).toBeNull()
    expect(screen.getByRole("button", { name: /limpiar filtros/i })).toBeInTheDocument()
  })
})
