// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("./actions", () => ({ saveRoleAction: vi.fn(async () => ({ ok: false })) }))

import { RoleForm, type RoleRow } from "./role-form"

afterEach(cleanup)

const PERMISSIONS = [
  { id: "p-1", name: "requests:view", module: "requests", description: "Ver solicitudes" },
  { id: "p-own", name: "rrhh:self:use", module: "rrhh", description: "Pedir sus vacaciones" },
]
const GROUPED = PERMISSIONS.map((permission) => ({ module: permission.module, permissions: [permission] }))

const IN_USE: RoleRow = {
  id: "role-1", name: "jefe_bodega", label: "Jefe de bodega", description: "", isGlobal: false,
  isProtected: false, permissionCount: 1, permissionIds: ["p-1"], userCount: 3,
  identifierLockReason: "Lo usan 3 usuarios.",
}

function renderForm(editRole: RoleRow | null) {
  return render(<RoleForm open onClose={vi.fn()} editRole={editRole} groupedPermissions={GROUPED} permissions={PERMISSIONS} />)
}

describe("RoleForm — etiqueta primero, identificador derivado (D4)", () => {
  it("pide la etiqueta antes que el identificador y deriva el identificador mientras se escribe", () => {
    renderForm(null)

    const label = screen.getByRole("textbox", { name: /Etiqueta/ })
    const identifier = screen.getByRole("textbox", { name: /Identificador interno/ })
    expect(label.compareDocumentPosition(identifier) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.change(label, { target: { value: "Jefe de Bodega Ñuñoa" } })
    expect(identifier).toHaveValue("jefe_de_bodega_nunoa")
    expect(identifier).not.toHaveAttribute("readonly")
  })

  it("si la persona ajusta el identificador a mano, deja de derivarse", () => {
    renderForm(null)

    const label = screen.getByRole("textbox", { name: /Etiqueta/ })
    const identifier = screen.getByRole("textbox", { name: /Identificador interno/ })
    fireEvent.change(label, { target: { value: "Jefe" } })
    fireEvent.change(identifier, { target: { value: "jefe_propio" } })
    fireEvent.change(label, { target: { value: "Jefe de bodega" } })

    expect(identifier).toHaveValue("jefe_propio")
  })

  it("un rol en uso muestra el identificador de sólo lectura, con la razón al lado, y lo sigue enviando", () => {
    renderForm(IN_USE)

    const identifier = screen.getByRole("textbox", { name: /Identificador interno/ })
    expect(identifier).toHaveValue("jefe_bodega")
    expect(identifier).toHaveAttribute("readonly")
    expect(screen.getByText("No se puede cambiar. Lo usan 3 usuarios.")).toBeTruthy()
    const form = screen.getByRole("dialog").querySelector("form")!
    expect(new FormData(form).get("name")).toBe("jefe_bodega")
  })

  it("un rol sin usuarios deja el identificador editable", () => {
    renderForm({ ...IN_USE, userCount: 0, identifierLockReason: null })

    expect(screen.getByRole("textbox", { name: /Identificador interno/ })).not.toHaveAttribute("readonly")
  })

  it("un rol nuevo parte con lo propio de cada persona; uno que ya existe, con lo que tenga", () => {
    renderForm(null)
    expect(screen.getByRole("checkbox", { name: "Pedir sus vacaciones" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Ver solicitudes" })).not.toBeChecked()
    cleanup()
    renderForm(IN_USE)
    expect(screen.getByRole("checkbox", { name: "Pedir sus vacaciones" })).not.toBeChecked()
  })

  it("dice una sola vez cuántos usuarios tienen el rol", () => {
    renderForm(IN_USE)

    expect(screen.getAllByText(/3 usuarios tienen este rol/)).toHaveLength(1)
  })

  it("el alta siguiente parte en blanco: la etiqueta no queda pegada del rol anterior", () => {
    const { rerender } = renderForm(null)
    fireEvent.change(screen.getByRole("textbox", { name: /Etiqueta/ }), { target: { value: "Rol anterior" } })

    rerender(<RoleForm open={false} onClose={vi.fn()} editRole={null} groupedPermissions={GROUPED} permissions={PERMISSIONS} />)
    rerender(<RoleForm open onClose={vi.fn()} editRole={null} groupedPermissions={GROUPED} permissions={PERMISSIONS} />)

    expect(screen.getByRole("textbox", { name: /Etiqueta/ })).toHaveValue("")
  })
})
