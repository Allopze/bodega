// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { UserForm } from "./user-form"
import { INITIAL_STATE } from "@/lib/form-state"

// El formulario navega con `useHighlightSaved` (router.replace) al guardar; aquí no hay App Router montado.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
const createUser = vi.hoisted(() => vi.fn())
vi.mock("./actions/create", () => ({ createUser }))

vi.mock("./actions/update", () => ({
  updateUser: vi.fn(async () => INITIAL_STATE),
}))

beforeEach(() => {
  createUser.mockReset()
  createUser.mockImplementation(async () => INITIAL_STATE)
})
afterEach(() => cleanup())

const roles = [
  { id: "rol-admin", name: "administrador", label: "Administrador" },
  { id: "rol-jefatura", name: "jefatura", label: "Jefatura" },
]

const permissions = [
  {
    id: "p-admin-users",
    name: "admin:users",
    module: "admin",
    description: "Gestionar usuarios",
    roleIds: ["rol-admin"],
  },
  {
    id: "p-reports-view",
    name: "reports:view",
    module: "reports",
    description: "Ver reportes",
    roleIds: [],
  },
]

const editUser = {
  id: "user-1",
  name: "Alejandro Lopez Zelaya",
  email: "allopze@gmail.com",
  isActive: true,
  emailNotifications: true,
  roleIds: ["rol-admin"],
  permissionIds: ["p-reports-view"],
  worksiteAssignments: [],
}

describe("UserForm permissions layout", () => {
  it("makes selected roles visually and semantically distinct", () => {
    render(
      <UserForm
        open
        onClose={vi.fn()}
        editUser={editUser}
        allRoles={roles}
        allPermissions={permissions}
        allWorksites={[]}
      />,
    )

    const selectedRole = screen.getByRole("button", { name: "Administrador" })
    expect(selectedRole).toHaveAttribute("aria-pressed", "true")
    expect(selectedRole).toHaveClass("bg-[var(--color-primary)]")
  })

  it("exposes the email-notifications toggle when editing, reflecting the saved value", () => {
    render(
      <UserForm
        open
        onClose={vi.fn()}
        editUser={{ ...editUser, emailNotifications: false }}
        allRoles={roles}
        allPermissions={permissions}
        allWorksites={[]}
      />,
    )

    const toggle = screen.getByLabelText("Recibe notificaciones por correo") as HTMLInputElement
    expect(toggle).toHaveAttribute("name", "emailNotifications")
    expect(toggle.checked).toBe(false)
  })

  it("hides the email-notifications toggle when creating a user", () => {
    render(
      <UserForm
        open
        onClose={vi.fn()}
        editUser={null}
        allRoles={roles}
        allPermissions={permissions}
        allWorksites={[]}
      />,
    )

    expect(screen.queryByLabelText("Recibe notificaciones por correo")).not.toBeInTheDocument()
  })

  it("keeps role chip dimensions stable between selected and unselected states", () => {
    render(
      <UserForm
        open
        onClose={vi.fn()}
        editUser={editUser}
        allRoles={roles}
        allPermissions={permissions}
        allWorksites={[]}
      />,
    )

    const selectedRole = screen.getByRole("button", { name: "Administrador" })
    const unselectedRole = screen.getByRole("button", { name: "Jefatura" })

    expect(selectedRole).toHaveClass("font-medium")
    expect(unselectedRole).toHaveClass("font-medium")
    expect(selectedRole.querySelector("[data-role-selection-slot='true']")).toBeInTheDocument()
    expect(unselectedRole.querySelector("[data-role-selection-slot='true']")).toBeInTheDocument()
  })

  it("keeps direct permissions in an explicit exception section without technical keys", () => {
    render(
      <UserForm
        open
        onClose={vi.fn()}
        editUser={editUser}
        allRoles={roles}
        allPermissions={permissions}
        allWorksites={[]}
      />,
    )

    expect(screen.getByText("1 permiso directo")).toBeInTheDocument()

    expect(screen.getByText("Excepciones de permisos (1)")).toBeInTheDocument()
    const permissionsRegion = screen.getByRole("region", { name: "Excepciones de permisos" })
    expect(within(permissionsRegion).getByText("Gestionar usuarios")).toBeInTheDocument()
    expect(within(permissionsRegion).queryByText("reports:view")).not.toBeInTheDocument()
  })

  it("deja «Crear usuario» habilitado y, al enviar con datos faltantes, dice todo lo que falta sin llamar al servidor", async () => {
    render(
      <UserForm
        open
        onClose={vi.fn()}
        editUser={null}
        allRoles={roles}
        allPermissions={permissions}
        allWorksites={[]}
      />,
    )

    const submit = screen.getByRole("button", { name: "Crear usuario" })
    // Antes de intentar enviar no hay avisos y el botón está habilitado: nunca queda mudo y apagado.
    expect(submit).toBeEnabled()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()

    fireEvent.click(submit)

    // Correo y rol faltan: los dos avisos a la vez, cada uno bajo su campo.
    expect(await screen.findByText("Completa este campo")).toBeInTheDocument()
    expect(screen.getAllByText("Selecciona al menos un rol").length).toBeGreaterThan(0)
    expect(createUser).not.toHaveBeenCalled()

    // Cada aviso se va al corregir su causa.
    fireEvent.click(screen.getByRole("button", { name: "Administrador" }))
    expect(screen.queryByText("Selecciona al menos un rol")).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Correo electrónico/), { target: { value: "ana@chome.cl" } })
    expect(screen.queryByText("Completa este campo")).not.toBeInTheDocument()
  })

  it("un correo mal escrito se marca bajo su campo", async () => {
    render(<UserForm open onClose={vi.fn()} editUser={null} allRoles={roles} allPermissions={permissions} allWorksites={[]} />)

    fireEvent.click(screen.getByRole("button", { name: "Administrador" }))
    fireEvent.change(screen.getByLabelText(/Correo electrónico/), { target: { value: "no-es-un-correo" } })
    fireEvent.click(screen.getByRole("button", { name: "Crear usuario" }))

    expect(await screen.findByText("Escribe un correo válido")).toBeInTheDocument()
    expect(createUser).not.toHaveBeenCalled()
  })

  it("un rol acotado a una faena exige elegir una antes de enviar, y lo dice al enviar", async () => {
    render(
      <UserForm
        open
        onClose={vi.fn()}
        editUser={null}
        allRoles={[
          ...roles,
          { id: "rol-prevencion", name: "prevencionista_faena", label: "Prevencionista de faena", requiresWorksiteAssignment: true },
        ]}
        allPermissions={permissions}
        allWorksites={[{ id: "ws-1", name: "Faena Norte", code: "FN-01" }]}
      />,
    )

    fireEvent.change(screen.getByLabelText(/Correo electrónico/), { target: { value: "ana@chome.cl" } })
    fireEvent.click(screen.getByRole("button", { name: "Prevencionista de faena" }))
    const submit = screen.getByRole("button", { name: "Crear usuario" })
    expect(submit).toBeEnabled()
    fireEvent.click(submit)

    expect((await screen.findAllByText(/Prevencionista de faena requiere al menos una faena/)).length).toBeGreaterThan(0)
    expect(createUser).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar Faena Norte (FN-01)" }))
    expect(screen.queryByText(/requiere al menos una faena/)).not.toBeInTheDocument()
  })

  it("pide nombre y correo antes que los roles, y los roles en columnas con el nombre completo", () => {
    render(<UserForm open onClose={vi.fn()} editUser={null} allRoles={roles} allPermissions={permissions} allWorksites={[]} />)

    const email = screen.getByLabelText(/Correo electrónico/)
    const firstRole = screen.getByRole("button", { name: "Administrador" })
    expect(email.compareDocumentPosition(firstRole) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const grid = firstRole.parentElement!
    expect(grid.className).toContain("sm:grid-cols-3")
    // Sin `truncate`: el nombre del rol baja de línea en vez de cortarse con «…».
    expect(within(firstRole).getByText("Administrador").className).not.toContain("truncate")
  })

  it("no repite el código de la faena cuando es el mismo nombre", () => {
    render(
      <UserForm
        open
        onClose={vi.fn()}
        editUser={null}
        allRoles={roles}
        allPermissions={permissions}
        allWorksites={[
          { id: "ws-1", name: "Biodiversa", code: "BIODIVERSA" },
          { id: "ws-2", name: "Faena Norte", code: "FN-01" },
        ]}
      />,
    )

    expect(screen.queryByText("BIODIVERSA")).not.toBeInTheDocument()
    expect(screen.getByText("FN-01")).toBeInTheDocument()
  })

  it("al editar, el título es «Editar usuario» y el subtítulo identifica al registro", () => {
    render(<UserForm open onClose={vi.fn()} editUser={editUser} allRoles={roles} allPermissions={permissions} allWorksites={[]} />)

    expect(screen.getByRole("dialog", { name: "Editar usuario" })).toBeInTheDocument()
    expect(screen.getByText("Alejandro Lopez Zelaya · allopze@gmail.com")).toBeInTheDocument()
  })
})
