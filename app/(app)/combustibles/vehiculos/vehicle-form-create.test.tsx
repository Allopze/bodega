// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * «Nuevo vehículo» y «Editar vehículo» comparten campos, orden y ayudas (revisión de Administración 2026-12-19).
 * Lo que difiere lo decide Mantención: un equipo que está en ella elige la marca de su lista y exige el código, y
 * eso lo cubre `vehicle-form-maintenance.test.tsx`. Aquí, el alta y la edición de un equipo fuera de Mantención.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
vi.mock("../actions", () => ({ createFuelVehicleAction: vi.fn(), updateFuelVehicleAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock("@/components/fleet/transfer/transfer-button", () => ({ TransferButton: () => null }))

import { VehicleForm, type VehicleForEdit } from "./vehicle-form"

const TYPES = [
  { id: "t-camion", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter", isActive: true },
  { id: "t-exc", name: "Excavadora", category: "heavy", defaultMeterType: "hour_meter", defaultPerformanceUnit: "liters_per_hour", isActive: true },
]
const PRODUCTS = [{ id: "fuel-diesel", name: "Diésel", unit: "L", isActive: true }]

const VEHICLE: VehicleForEdit = {
  id: "veh-1", plate: "RSTV-12", code: "KA-800", type: "camion", equipmentTypeId: "t-camion", meterType: "odometer", performanceUnit: "km_per_liter",
  tankCapacityLiters: null, comparisonGroup: null, usualFuelSupplierId: null, compatibleProductIds: ["fuel-diesel"], operatingSchedule: null,
  brand: "Volvo", model: "FH 460", year: 2020, serialNumber: null, worksiteId: "ws-1", responsibleUserId: null, operationalStatus: "operativo",
  soapExpiresAt: null, technicalReviewExpiresAt: null, circulationPermitExpiresAt: null, insurancePolicyNumber: null, insuranceExpiresAt: null, notes: null,
}

function renderForm(editVehicle: VehicleForEdit | null) {
  return render(
    <VehicleForm
      open
      onClose={vi.fn()}
      worksites={[{ id: "ws-1", name: "Arauco" }]}
      users={[]}
      equipmentTypes={TYPES}
      suppliers={[]}
      products={PRODUCTS}
      editVehicle={editVehicle}
    />,
  )
}

afterEach(cleanup)

describe("Nuevo vehículo", () => {
  it("no trae tipo de equipo, medidor ni rendimiento puestos: hay que decidirlos", () => {
    renderForm(null)

    expect(screen.getByRole("combobox", { name: /^Tipo de equipo/ }).textContent).toContain("Seleccionar...")
    // El medidor y el rendimiento salen del tipo: sin tipo, piden elegirlo en vez de mostrar «Sin medidor / No aplica».
    const combustible = screen.getByRole("tab", { name: "Combustible" })
    fireEvent.mouseDown(combustible)
    expect(screen.getByRole("combobox", { name: /^Tipo de medidor/ }).textContent).toContain("Elige el tipo de equipo")
    expect(screen.getByRole("combobox", { name: /^Unidad de rendimiento/ }).textContent).toContain("Elige el tipo de equipo")
    expect((document.querySelector('input[name="compatibleProductIds"][value="fuel-diesel"]') as HTMLInputElement).checked).toBe(false)
  })

  it("elegir el tipo propone su medidor y su rendimiento", () => {
    renderForm(null)

    fireEvent.click(screen.getByRole("combobox", { name: /^Tipo de equipo/ }))
    fireEvent.click(screen.getByRole("option", { name: /^Excavadora/ }))
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Combustible" }))

    expect(screen.getByRole("combobox", { name: /^Tipo de medidor/ }).textContent).toContain("Horómetro")
    expect(screen.getByRole("combobox", { name: /^Unidad de rendimiento/ }).textContent).toContain("L/h")
    expect((document.querySelector('input[name="compatibleProductIds"][value="fuel-diesel"]') as HTMLInputElement).checked).toBe(true)
  })

  it("lleva los mismos campos, en el mismo orden y con las mismas ayudas que editar", () => {
    const labels = (container: HTMLElement) => [...container.querySelectorAll("label")].map((label) => label.textContent?.replace(/\*$/, "").trim())

    const created = renderForm(null)
    const createdLabels = labels(created.baseElement)
    expect(createdLabels.indexOf("Código interno")).toBeLessThan(createdLabels.indexOf("Patente"))
    expect(screen.getByText("Formato ABCD-12 o AB-1234.")).toBeInTheDocument()
    expect(screen.getByText("Hace falta para incorporar el equipo a Mantención.")).toBeInTheDocument()
    expect((screen.getByLabelText(/^Patente/) as HTMLInputElement).placeholder).toBe("ABCD-12")
    cleanup()

    const edited = renderForm(VEHICLE)
    const editedLabels = labels(edited.baseElement)
    for (const field of ["Código interno", "Patente", "Tipo de equipo", "Marca", "Modelo", "Año", "N.º de serie (PIN)", "Faena asignada"]) {
      expect(createdLabels, `alta: ${field}`).toContain(field)
      expect(editedLabels, `edición: ${field}`).toContain(field)
    }
  })

  it("marca los obligatorios con asterisco y aria-required", () => {
    renderForm(null)

    expect(screen.getByLabelText(/^Patente/).getAttribute("aria-required")).toBe("true")
    expect(screen.getByRole("combobox", { name: /^Tipo de equipo/ }).getAttribute("aria-required")).toBe("true")
    expect(document.querySelector("label[for='v-plate']")?.textContent).toContain("*")
    expect(document.querySelector("label[for='v-code']")?.textContent).not.toContain("*")
  })
})

describe("Editar vehículo", () => {
  it("se nombra por su patente, y el código interno va detrás", () => {
    renderForm(VEHICLE)

    expect(screen.getByRole("dialog", { name: "Editar vehículo" })).toBeInTheDocument()
    expect(screen.getByText("RSTV-12 · KA-800")).toBeInTheDocument()
  })

  it("un equipo «sin patente» (la patente es su código) no repite el nombre", () => {
    renderForm({ ...VEHICLE, plate: "KA-800" })

    expect(screen.getByText("KA-800")).toBeInTheDocument()
  })
})
