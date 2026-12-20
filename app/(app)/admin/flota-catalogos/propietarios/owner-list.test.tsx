// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Propietarios de flota (revisión de Administración 2026-12-19): las acciones de la fila van en un menú con texto
 * (en el teléfono eran íconos sueltos), los equipos se cuentan en plural y el tipo de empresa se elige, no viene
 * puesto como «Tercero».
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/flota-catalogos/propietarios",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("./actions", () => ({ createFleetOwnerCatalogAction: vi.fn(), updateFleetOwnerCatalogAction: vi.fn(), setFleetOwnerActiveAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { OwnerForm } from "./owner-form"
import { OwnerList } from "./owner-list"

type Rows = React.ComponentProps<typeof OwnerList>["rows"]
const ROWS = [
  { id: "o1", name: "Leasing del Sur", kind: "financiera", isActive: true, vehicleCount: 3 },
  { id: "o2", name: "Chome", kind: "propia", isActive: true, vehicleCount: 1 },
  { id: "o3", name: "Sin flota", kind: "tercero", isActive: false, vehicleCount: 0 },
] as unknown as Rows

afterEach(cleanup)

describe("lista de propietarios", () => {
  it("las acciones de la fila van en un menú con texto, no como íconos sueltos", async () => {
    render(<OwnerList rows={ROWS} />)

    expect(screen.queryByRole("button", { name: "Editar empresa Chome" })).toBeNull()
    const trigger = screen.getAllByRole("button", { name: "Acciones de empresa Chome" })[0]!
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    const menu = await screen.findByRole("menu")
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Editar", "Desactivar"])
  })

  it("cuenta los equipos en singular y plural en la tarjeta del teléfono", () => {
    render(<OwnerList rows={ROWS} />)

    expect(screen.getByText("3 equipos")).toBeInTheDocument()
    expect(screen.getByText("1 equipo")).toBeInTheDocument()
    expect(screen.getByText("Sin equipos")).toBeInTheDocument()
  })
})

describe("formulario de empresa propietaria", () => {
  it("se llama como su botón, no preselecciona «Tercero» y no nombra empresas en la ayuda", () => {
    render(<OwnerForm open onClose={vi.fn()} editRow={null} />)

    expect(screen.getByRole("dialog", { name: "Nueva empresa" })).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: /^Tipo/ }).textContent).toContain("Selecciona un tipo")
    expect(document.body.textContent).not.toMatch(/ASIR|Servimar/)
  })
})
