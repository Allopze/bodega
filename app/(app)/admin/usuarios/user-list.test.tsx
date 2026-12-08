// @vitest-environment jsdom
/**
 * La propia fila de Usuarios: el servidor rechaza editarla, desactivarla y
 * borrarla (nadie se cambia sus roles a sí mismo). La lista no ofrece esos tres
 * botones para que fallen: lleva a Mi perfil. Las demás filas no cambian.
 */
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin/usuarios",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("./actions/create", () => ({ createUser: vi.fn() }))
vi.mock("./actions/update", () => ({ updateUser: vi.fn() }))
vi.mock("./actions/invite", () => ({ inviteUser: vi.fn() }))
vi.mock("./actions/delete", () => ({ deleteUser: vi.fn() }))
vi.mock("./actions/toggle-active", () => ({ toggleUserActive: vi.fn() }))
vi.mock("./user-invitations-panel", () => ({ UserInvitationsPanel: () => null }))

import { UserList } from "./user-list"

function row(id: string, name: string) {
  return {
    id, name, email: `${id}@chome.cl`, isActive: true, emailNotifications: true, passwordSetupPending: false,
    createdAt: "2026-11-01T12:00:00.000Z", avatarColor: null, roleIds: [], roleLabels: [], permissionIds: [],
    workerId: null, worksiteAssignments: [], worksiteCount: 1,
  }
}

describe("UserList — la propia fila", () => {
  it("no ofrece editar, desactivar ni borrar la propia cuenta: lleva a Mi perfil", () => {
    render(
      <ShellHeaderProvider>
        <UserList
          users={[row("yo", "Ana Pérez"), row("otro", "Luis Soto")]}
          invitations={[]} allRoles={[]} allPermissions={[]} allWorksites={[]} allWorkers={[]}
          currentUserId="yo"
        />
      </ShellHeaderProvider>,
    )

    expect(screen.queryByRole("button", { name: "Editar usuario Ana Pérez" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Desactivar usuario Ana Pérez" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar usuario Ana Pérez" })).toBeNull()
    for (const link of screen.getAllByRole("link", { name: "Mi perfil" })) {
      expect(link).toHaveAttribute("href", "/perfil")
    }

    expect(screen.getAllByRole("button", { name: "Editar usuario Luis Soto" }).length).toBeGreaterThan(0)
    const table = screen.getByRole("table")
    expect(within(table).getByRole("button", { name: "Eliminar usuario Luis Soto" })).toBeInTheDocument()
  })
})
