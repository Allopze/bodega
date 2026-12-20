// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

/**
 * Tipos de equipo (revisión de Administración 2026-12-19): sin el identificador interno (`camion_3_4`) a la vista,
 * columnas que ordenan, tarjeta de teléfono y un formulario donde familia, medidor y rendimiento no vienen puestos.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/flota-catalogos/tipos-equipo",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("./actions", () => ({ createFuelEquipmentTypeAction: vi.fn(), updateFuelEquipmentTypeAction: vi.fn(), setFuelEquipmentTypeStatusAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { EquipmentTypeCatalog } from "./equipment-type-catalog"

const ROWS = [
  { id: "t1", slug: "camion_3_4", name: "Camión 3/4", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter", description: null, sortOrder: 30, isActive: true, vehicleCount: 5 },
  { id: "t2", slug: "station_wagon", name: "Station wagon", category: "light", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter", description: null, sortOrder: 50, isActive: true, vehicleCount: 1 },
]

afterEach(cleanup)

const renderCatalog = () => render(<ShellHeaderProvider><EquipmentTypeCatalog rows={ROWS} /></ShellHeaderProvider>)

describe("tipos de equipo", () => {
  it("no muestra los identificadores internos y traduce familia, medidor y rendimiento", () => {
    renderCatalog()

    expect(document.body.textContent).not.toMatch(/camion_3_4|station_wagon/)
    const table = screen.getByRole("table", { name: "Catálogo de tipos de equipo" })
    expect(within(table).getByText("Camiones y tractocamiones")).toBeInTheDocument()
    expect(within(table).getAllByText("Odómetro").length).toBe(2)
    expect(within(table).getAllByText("km/L").length).toBe(2)
  })

  it("las columnas ordenan y hay una tarjeta por fila para el teléfono", () => {
    renderCatalog()

    for (const column of ["Tipo", "Familia", "Medidor", "Rendimiento", "Equipos", "Estado"]) {
      expect(screen.getByRole("button", { name: new RegExp(`^Ordenar por ${column}`) })).toBeInTheDocument()
    }
    expect(screen.getAllByRole("button", { name: "Acciones de tipo de equipo Camión 3/4" })).toHaveLength(2)
  })

  it("el botón y el diálogo se llaman igual y ningún obligatorio viene con valor puesto", () => {
    renderCatalog()
    fireEvent.click(screen.getAllByRole("button", { name: "Nuevo tipo de equipo" })[0]!)

    const dialog = screen.getByRole("dialog", { name: "Nuevo tipo de equipo" })
    for (const field of ["Nombre", "Familia analítica", "Medidor predeterminado", "Rendimiento predeterminado"]) {
      expect(within(dialog).getByText(field, { selector: "label" }).textContent).toContain("*")
    }
    expect(within(dialog).getByRole("combobox", { name: /Familia analítica/ }).textContent).toContain("Elige la familia")
    expect(within(dialog).getByRole("combobox", { name: /Medidor predeterminado/ }).textContent).toContain("Elige el medidor")
    expect(within(dialog).getByRole("combobox", { name: /Rendimiento predeterminado/ }).textContent).toContain("Elige la unidad")
    // «Orden» pasó a decir de qué es el número.
    expect(within(dialog).getByText("Posición en las listas")).toBeInTheDocument()
  })
})
