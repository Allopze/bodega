// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Encabezado y formulario de Proveedores (revisión de Administración 2026-12-19): «Nuevo proveedor» a la vista,
 * las dos acciones de Excel en «Más acciones», y el formulario con «Correo», el RUT en su formato canónico y la
 * «Razón social» marcada como obligatoria.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
vi.mock("./actions", () => ({ createSupplier: vi.fn(), updateSupplier: vi.fn(), toggleSupplierActive: vi.fn(), importSuppliersFromXlsx: vi.fn(), downloadSupplierImportTemplateAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { SupplierActions } from "./supplier-actions"
import { SupplierForm } from "./supplier-form"

afterEach(cleanup)

describe("encabezado de Proveedores", () => {
  it("deja «Nuevo proveedor» a la vista y manda Exportar e Importar a «Más acciones»", async () => {
    render(<SupplierActions />)

    expect(screen.getByRole("button", { name: "Nuevo proveedor" })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /Exportar Excel/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Importar/ })).toBeNull()

    const trigger = screen.getByRole("button", { name: "Más acciones" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    const menu = await screen.findByRole("menu")
    expect(within(menu).getByRole("menuitem", { name: /Exportar Excel/ })).toHaveAttribute("href", "/api/admin/catalogos/export?tipo=proveedores")
    expect(within(menu).getByRole("menuitem", { name: /Importar desde Excel/ })).toBeInTheDocument()
  })

  it("«Nuevo proveedor» abre el diálogo del mismo nombre", () => {
    render(<SupplierActions />)
    fireEvent.click(screen.getByRole("button", { name: "Nuevo proveedor" }))

    expect(screen.getByRole("dialog", { name: "Nuevo proveedor" })).toBeInTheDocument()
  })
})

describe("formulario de proveedor", () => {
  const supplier = {
    id: "s1", name: "Ferretería Cáceres", rut: "76.123.456-0", businessActivity: null, contactName: null, email: "ventas@caceres.cl", phone: null,
    address: null, commune: null, city: null, paymentTerms: null, notes: null, isActive: true,
  }

  it("pide la «Razón social» como obligatoria y llama «Correo» al correo", () => {
    render(<SupplierForm open onClose={vi.fn()} editSupplier={null} />)

    expect(screen.getByLabelText(/^Razón social/).getAttribute("aria-required")).toBe("true")
    expect(screen.getByLabelText("Correo")).toBeInTheDocument()
  })

  it("al editar muestra el RUT sin puntos, como lo guarda, y el nombre del proveedor como subtítulo", () => {
    render(<SupplierForm open onClose={vi.fn()} editSupplier={supplier} />)

    expect((screen.getByLabelText("RUT") as HTMLInputElement).value).toBe("76123456-0")
    expect(screen.getByText("Con o sin puntos: se guarda como 12345678-9.")).toBeInTheDocument()
    expect(screen.getByText("Ferretería Cáceres")).toBeInTheDocument()
    expect(screen.getByRole("dialog", { name: "Editar proveedor" })).toBeInTheDocument()
  })
})
