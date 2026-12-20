// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

/**
 * Productos de combustible (revisión de Administración 2026-12-19): tabla con tarjeta de teléfono y columnas que
 * ordenan, sin códigos internos a la vista y con los obligatorios sin un valor puesto de antemano.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/flota-catalogos/productos-combustible",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("./actions", () => ({ createFuelProductAction: vi.fn(), updateFuelProductAction: vi.fn(), setFuelProductStatusAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { FuelProductCatalog } from "./product-catalog"

const ROWS = [
  { id: "p1", code: "GASOLINE", name: "Gasolina", category: "gasoline", unit: "liter", aliases: [], description: null, isSystem: true, isActive: true, vehicleCount: 4 },
  { id: "p2", code: "HISTORICAL_UNSPECIFIED", name: "No especificado (histórico)", category: "other", unit: "liter", aliases: [], description: null, isSystem: true, isActive: false, vehicleCount: 0 },
]

afterEach(cleanup)

const renderCatalog = (rows = ROWS) => render(<ShellHeaderProvider><FuelProductCatalog rows={rows} /></ShellHeaderProvider>)

describe("productos de combustible", () => {
  it("traduce categoría y unidad y no muestra los códigos internos (GASOLINE, HISTORICAL_UNSPECIFIED)", () => {
    renderCatalog()

    const table = screen.getByRole("table", { name: "Catálogo de productos de combustible" })
    // «Gasolina» aparece como nombre del producto y como su categoría.
    expect(within(table).getAllByText("Gasolina", { selector: "td" })).toHaveLength(2)
    expect(within(table).getAllByText("Litro").length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/GASOLINE|HISTORICAL_UNSPECIFIED/)
  })

  it("las columnas ordenan y cada fila tiene su tarjeta para el teléfono", () => {
    renderCatalog()

    for (const column of ["Producto", "Categoría", "Unidad", "Equipos", "Estado"]) {
      expect(screen.getByRole("button", { name: new RegExp(`^Ordenar por ${column}`) })).toBeInTheDocument()
    }
    expect(screen.getAllByRole("button", { name: "Acciones de producto Gasolina" })).toHaveLength(2)
  })

  it("«Nuevo producto» abre el diálogo del mismo nombre, con obligatorios marcados y sin categoría ni unidad puestas", () => {
    renderCatalog()
    fireEvent.click(screen.getAllByRole("button", { name: "Nuevo producto" })[0]!)

    const dialog = screen.getByRole("dialog", { name: "Nuevo producto" })
    for (const field of ["Nombre", "Código", "Categoría", "Unidad"]) {
      expect(within(dialog).getByText(field, { selector: "label" }).textContent).toContain("*")
    }
    expect(within(dialog).getByRole("combobox", { name: /Categoría/ }).textContent).toContain("Elige la categoría")
    expect(within(dialog).getByRole("combobox", { name: /Unidad/ }).textContent).toContain("Elige la unidad")
    expect(within(dialog).getByRole("button", { name: "Crear producto" })).toBeInTheDocument()
  })
})
