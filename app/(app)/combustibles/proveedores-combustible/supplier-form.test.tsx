// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

/**
 * El proveedor de combustible y el proveedor general dicen lo mismo con las mismas palabras (revisión de
 * Administración 2026-12-19): «Correo», el RUT con el mismo formato y sin jerga («identidad», «resolver»).
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/flota-catalogos/proveedores-combustible",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("../actions", () => ({ createFuelSupplierAction: vi.fn(), updateFuelSupplierAction: vi.fn(), toggleFuelSupplierActive: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { FuelSupplierForm, type FuelSupplierRow } from "./supplier-form"
import { FuelSupplierList } from "./supplier-table"

const GENERAL = [
  { id: "sup-1", name: "Copec S.A.", rut: "99.520.000-7", isActive: true },
  { id: "sup-2", name: "Petrobras", rut: null, isActive: false },
]
const ROW: FuelSupplierRow = {
  id: "fs-1", supplierId: "sup-1", name: "Copec S.A.", rut: "99.520.000-7", contactName: "Ana", contactPhone: "+56 9 1111 2222",
  contactEmail: "ana@copec.cl", notes: null, isActive: true,
}

afterEach(cleanup)

function renderForm(editSupplier: FuelSupplierRow | null) {
  return render(<FuelSupplierForm open onClose={vi.fn()} editSupplier={editSupplier} generalSuppliers={GENERAL} />)
}

describe("formulario de proveedor de combustible", () => {
  it("usa «Correo» y «Razón social», y no el «Email» de antes", () => {
    renderForm(null)

    expect(screen.getByLabelText(/^Correo/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^Email/)).toBeNull()
    expect(screen.getByLabelText(/^Razón social/).getAttribute("aria-required")).toBe("true")
  })

  it("muestra el RUT en el formato canónico, sin puntos, y lo explica", () => {
    renderForm(ROW)

    expect((screen.getByLabelText("RUT") as HTMLInputElement).value).toBe("99520000-7")
    expect(screen.getByText("Con o sin puntos: se guarda como 12345678-9.")).toBeInTheDocument()
  })

  it("vinculado a un proveedor general no ofrece «Sin vincular» y dice con quién comparte los datos", () => {
    renderForm(ROW)

    expect(screen.getByText("Comparte razón social, RUT y contacto con este proveedor de Proveedores.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("combobox", { name: "Proveedor general" }))
    expect(screen.queryByRole("option", { name: /Sin vincular/ })).toBeNull()
    expect(screen.getByRole("option", { name: /Copec S\.A\. · 99520000-7/ })).toBeInTheDocument()
  })

  it("sin vincular explica qué pasará al guardar, sin jerga", () => {
    renderForm({ ...ROW, supplierId: null })

    expect(screen.getByText("Sin vincular: al guardar se asocia por RUT al proveedor que ya lo tenga, o se crea uno nuevo.")).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/identidad|resolver|maestro general/i)
  })

  it("el título del alta es el del botón", () => {
    renderForm(null)

    expect(screen.getByRole("dialog", { name: "Nuevo proveedor" })).toBeInTheDocument()
  })
})

describe("lista de proveedores de combustible", () => {
  it("el alta está en el encabezado y las acciones de la fila, en un menú con texto", () => {
    render(<ShellHeaderProvider><FuelSupplierList suppliers={[ROW]} generalSuppliers={GENERAL} /></ShellHeaderProvider>)

    expect(screen.getAllByRole("button", { name: "Nuevo proveedor" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: /^Desactivar proveedor de combustible/ })).toBeNull()
    expect(screen.getAllByRole("button", { name: "Acciones de proveedor de combustible Copec S.A." })).toHaveLength(2)
    const headers = within(screen.getByRole("table", { name: "Proveedores de combustible" })).getAllByRole("columnheader").map((h) => h.textContent)
    expect(headers.some((text) => /Correo/.test(text ?? ""))).toBe(true)
    expect(headers.some((text) => /Email/.test(text ?? ""))).toBe(false)
  })
})
