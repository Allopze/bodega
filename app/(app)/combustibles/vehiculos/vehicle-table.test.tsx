// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * La lista del padrón (revisión de Administración 2026-12-19): un solo estado por equipo, filtros por faena y
 * tipo, y una tarjeta para el teléfono por fila. La tabla y las tarjetas conviven en el DOM (el CSS decide cuál
 * se ve), así que las consultas que podrían repetirse toman la de la tabla.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/flota-catalogos/vehiculos",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("../actions", () => ({
  createFuelVehicleAction: vi.fn(),
  updateFuelVehicleAction: vi.fn(),
  toggleFuelVehicleActiveAction: vi.fn(),
  bulkToggleFuelVehicleActiveAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { VehicleCatalogTable } from "./vehicle-table"
import type { VehicleRow } from "./vehicle-catalog-items"

function vehicle(overrides: Partial<VehicleRow> & Pick<VehicleRow, "id" | "plate">): VehicleRow {
  return {
    code: null, type: "Camión", equipmentTypeId: "t-camion", meterType: "odometer", performanceUnit: "km_per_liter",
    tankCapacityLiters: null, comparisonGroup: null, usualFuelSupplierId: null, compatibleProductIds: [], operatingSchedule: null,
    brand: null, model: null, year: null, serialNumber: null, worksiteId: "ws-a", responsibleUserId: null, operationalStatus: "operativo",
    soapExpiresAt: null, technicalReviewExpiresAt: null, circulationPermitExpiresAt: null, insurancePolicyNumber: null, insuranceExpiresAt: null, notes: null,
    equipmentTypeName: "Camión", usualFuelSupplierName: null, worksiteName: "Cholguán", responsibleName: null, isActive: true,
    ...overrides,
  }
}

const VEHICLES: VehicleRow[] = [
  vehicle({ id: "v1", plate: "AAAA-11", code: "KA-1" }),
  vehicle({ id: "v2", plate: "BBBB-22", worksiteId: "ws-b", worksiteName: "Santa Fe", operationalStatus: "mantencion" }),
  vehicle({ id: "v3", plate: "CCCC-33", equipmentTypeId: "t-exc", equipmentTypeName: "Excavadora", responsibleName: "Ana Pérez" }),
]

function renderTable(vehicles = VEHICLES) {
  return render(
    <VehicleCatalogTable
      vehicles={vehicles}
      worksites={[{ id: "ws-a", name: "Cholguán" }, { id: "ws-b", name: "Santa Fe" }]}
      users={[]}
      equipmentTypes={[{ id: "t-camion", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter", isActive: true }]}
      suppliers={[]}
      products={[]}
      maintenanceBrands={[]}
    />,
  )
}

afterEach(cleanup)

const table = () => screen.getByRole("table", { name: "Vehículos activos" })

describe("lista de vehículos", () => {
  it("dice un solo estado por equipo: el operacional, sin una segunda columna de activo/inactivo", () => {
    renderTable()

    const headers = within(table()).getAllByRole("columnheader").map((header) => header.textContent)
    expect(headers.filter((text) => /Estado/.test(text ?? ""))).toHaveLength(1)
    expect(within(table()).getAllByText("Operativo").length).toBeGreaterThan(0)
    expect(within(table()).getByText("En mantención")).toBeInTheDocument()
    expect(within(table()).queryByText("Activo")).toBeNull()
  })

  it("la patente va primero y el código interno debajo", () => {
    renderTable()

    const row = within(table()).getByRole("row", { name: /AAAA-11/ })
    expect(row).toHaveTextContent("AAAA-11")
    expect(row).toHaveTextContent("KA-1")
  })

  it("filtra por faena y por tipo, y los contadores de las pestañas siguen al filtro", () => {
    renderTable()
    expect(screen.getByRole("button", { name: /^Activos\s*3/ })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar por faena" }))
    fireEvent.click(screen.getByRole("option", { name: "Santa Fe" }))
    expect(within(table()).getByText("BBBB-22")).toBeInTheDocument()
    expect(within(table()).queryByText("AAAA-11")).toBeNull()
    expect(screen.getByRole("button", { name: /^Activos\s*1/ })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Quitar filtros" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar por tipo de equipo" }))
    fireEvent.click(screen.getByRole("option", { name: "Excavadora" }))
    expect(within(table()).getByText("CCCC-33")).toBeInTheDocument()
    expect(within(table()).queryByText("BBBB-22")).toBeNull()
  })

  it("sin vehículos inactivos no ofrece «Seleccionar todo» en esa pestaña", () => {
    renderTable()
    expect(screen.getByText("Seleccionar todo")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /^Inactivos/ }))
    expect(screen.queryByText("Seleccionar todo")).toBeNull()
  })

  it("cada fila trae su tarjeta de teléfono sin «Responsable —» cuando no hay responsable", () => {
    renderTable()

    const cards = screen.getAllByRole("heading", { level: 2 })
    expect(cards.map((heading) => heading.textContent)).toEqual(["AAAA-11", "BBBB-22", "CCCC-33"])
    // Sólo el equipo de Ana Pérez tiene responsable: los otros dos no escriben el campo vacío.
    expect(screen.getAllByText("Responsable", { selector: "dt" })).toHaveLength(1)
  })

  it("las acciones de la fila van en un solo menú con texto, no como íconos sueltos", () => {
    renderTable()

    expect(screen.queryByRole("button", { name: "Editar vehículo AAAA-11" })).toBeNull()
    expect(screen.getAllByRole("button", { name: "Acciones de vehículo AAAA-11" })).toHaveLength(2)
  })
})
