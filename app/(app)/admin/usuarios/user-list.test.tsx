// @vitest-environment jsdom
/**
 * La propia fila de Usuarios: el servidor rechaza editarla, desactivarla y
 * borrarla (nadie se cambia sus roles a sí mismo). La lista no ofrece esos tres
 * botones para que fallen: lleva a Mi perfil. Las demás filas no cambian.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin/usuarios",
  useSearchParams: () => new URLSearchParams(),
}))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
const toggleUserActive = vi.hoisted(() => vi.fn())
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("./actions/create", () => ({ createUser: vi.fn() }))
vi.mock("./actions/update", () => ({ updateUser: vi.fn() }))
vi.mock("./actions/invite", () => ({ inviteUser: vi.fn() }))
vi.mock("./actions/delete", () => ({ deleteUser: vi.fn() }))
vi.mock("./actions/toggle-active", () => ({ toggleUserActive }))
vi.mock("./user-invitations-panel", () => ({ UserInvitationsPanel: () => null }))

import { UserList } from "./user-list"

function row(id: string, name: string) {
  return {
    id, name, email: `${id}@chome.cl`, isActive: true, emailNotifications: true, passwordSetupPending: false,
    createdAt: "2026-11-01T12:00:00.000Z", avatarColor: null, roleIds: [], roleLabels: [], permissionIds: [],
    workerId: null, worksiteAssignments: [], worksiteCount: 1,
  }
}

function renderList() {
  return render(
    <ShellHeaderProvider>
      <UserList
        users={[row("yo", "Ana Pérez"), row("otro", "Luis Soto")]}
        invitations={[]} allRoles={[]} allPermissions={[]} allWorksites={[]} allWorkers={[]}
        currentUserId="yo"
      />
    </ShellHeaderProvider>,
  )
}

/** El menú de Radix no abre con un `click` sintético en jsdom: abre con teclado. */
async function openRowMenu(trigger: HTMLElement) {
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
  return screen.findByRole("menu")
}

describe("UserList — la propia fila", () => {
  it("no ofrece editar, desactivar ni borrar la propia cuenta: lleva a Mi perfil", async () => {
    renderList()

    // La propia fila no tiene menú de acciones (ni en la tabla ni en la tarjeta).
    expect(screen.queryByRole("button", { name: "Acciones de usuario Ana Pérez" })).toBeNull()
    for (const link of screen.getAllByRole("link", { name: "Mi perfil" })) {
      expect(link).toHaveAttribute("href", "/perfil")
    }

    // Las demás filas sí: editar, desactivar y eliminar en un solo «⋯» (TB4).
    const table = screen.getByRole("table")
    const menu = await openRowMenu(within(table).getByRole("button", { name: "Acciones de usuario Luis Soto" }))
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Editar", "Desactivar", "Eliminar"])
  })
})

describe("UserList — acciones de la fila (TB4)", () => {
  it("no repite botones sueltos por fila: editar, desactivar y eliminar van en el menú", () => {
    renderList()

    expect(screen.queryByRole("button", { name: "Editar usuario Luis Soto" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Desactivar usuario Luis Soto" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar usuario Luis Soto" })).toBeNull()
  })

  it("desactivar desde el menú llama a la acción y avisa el resultado", async () => {
    toggleUserActive.mockResolvedValue({ ok: true, message: "Usuario desactivado" })
    renderList()

    const table = screen.getByRole("table")
    const menu = await openRowMenu(within(table).getByRole("button", { name: "Acciones de usuario Luis Soto" }))
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Desactivar" }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Usuario desactivado"))
    const formData = toggleUserActive.mock.calls[0]![1] as FormData
    expect(formData.get("id")).toBe("otro")
    expect(formData.get("activate")).toBe("false")
  })
})
