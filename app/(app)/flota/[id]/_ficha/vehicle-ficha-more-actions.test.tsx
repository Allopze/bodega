// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * UIUX-198: «Dar de baja» y «Reactivar equipo» viven en «Más acciones» de la cabecera de la ficha, junto a «Editar
 * vehículo» y «Propietario y ubicación», y no como botones sueltos en una franja que sólo tenía el Resumen.
 */

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("../_estado/estado-actions", () => ({ decommissionVehicleAction: vi.fn(), reactivateVehicleAction: vi.fn() }))
vi.mock("./edit-vehicle-action", () => ({ loadVehicleEditAction: vi.fn(), loadVehicleOwnershipAction: vi.fn() }))
vi.mock("../../actions", () => ({ saveVehicleOwnershipAction: vi.fn() }))
vi.mock("@/app/(app)/combustibles/vehiculos/vehicle-form", () => ({ VehicleForm: () => null }))

import { VehicleFichaMoreActions } from "./vehicle-ficha-more-actions"

afterEach(cleanup)

const base = { vehicleId: "veh-1", code: "KA-115", today: "2026-12-08", canEditVehicle: false, canDecommission: false, canReactivate: false }

/** Radix abre el menú con `pointerdown`. */
function openMore() {
  fireEvent.pointerDown(screen.getByRole("button", { name: /^Más acciones/ }), { button: 0, ctrlKey: false })
}

describe("«Más acciones» de la ficha del vehículo (UIUX-198)", () => {
  it("la baja va en el menú, última, y abre su diálogo; no hay botones sueltos de edición ni de baja", () => {
    render(<VehicleFichaMoreActions {...base} canEditVehicle canDecommission />)
    expect(screen.queryByRole("button", { name: "Dar de baja" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Editar vehículo/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Propietario y ubicación/ })).toBeNull()
    openMore()
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent)
    expect(items).toEqual(["Editar vehículo", "Propietario y ubicación", "Dar de baja"])
    fireEvent.click(screen.getByRole("menuitem", { name: "Dar de baja" }))
    expect(screen.getByRole("dialog", { name: "Dar de baja KA-115" })).toBeDefined()
  })

  it("un equipo dado de baja ofrece «Reactivar equipo» y no «Dar de baja»", () => {
    render(<VehicleFichaMoreActions {...base} canReactivate />)
    openMore()
    expect(screen.queryByRole("menuitem", { name: "Dar de baja" })).toBeNull()
    fireEvent.click(screen.getByRole("menuitem", { name: "Reactivar equipo" }))
    expect(screen.getByRole("dialog", { name: "Reactivar KA-115" })).toBeDefined()
  })

  it("sólo con la baja (jefatura de mantención sin padrón) el menú tiene sólo esa acción", () => {
    render(<VehicleFichaMoreActions {...base} canDecommission />)
    openMore()
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Dar de baja"])
  })

  it("sin ninguna acción no hay menú", () => {
    const { container } = render(<VehicleFichaMoreActions {...base} />)
    expect(container.firstChild).toBeNull()
  })
})
