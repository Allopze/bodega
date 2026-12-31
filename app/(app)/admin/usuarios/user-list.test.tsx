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

function row(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id, name, email: `${id}@chome.cl`, isActive: true, emailNotifications: true, passwordSetupPending: false,
    createdAt: "2026-11-01T12:00:00.000Z", avatarColor: null, roleIds: [], roleLabels: [], permissionIds: [],
    workerId: null, worksiteAssignments: [], worksiteCount: 1,
    ...overrides,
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

describe("UserList — filtros por estado y por rol", () => {
  const ROLES = [
    { id: "rol-bodega", name: "bodega", label: "Bodega" },
    { id: "rol-prev", name: "prevencionista", label: "Prevencionista" },
  ]

  function renderFiltered() {
    return render(
      <ShellHeaderProvider>
        <UserList
          users={[
            row("ana", "Ana Activa", { roleIds: ["rol-bodega"], roleLabels: ["Bodega"] }),
            row("beto", "Beto Pendiente", { passwordSetupPending: true, roleIds: ["rol-prev"], roleLabels: ["Prevencionista"] }),
            row("cata", "Cata Inactiva", { isActive: false, roleIds: ["rol-bodega"], roleLabels: ["Bodega"] }),
          ]}
          invitations={[]} allRoles={ROLES} allPermissions={[]} allWorksites={[]} allWorkers={[]}
          currentUserId="nadie"
        />
      </ShellHeaderProvider>,
    )
  }

  const tableNames = () => within(screen.getByRole("table")).getAllByRole("row").slice(1).map((r) => r.textContent ?? "")

  it("el estado es un solo control con contadores sin paréntesis", () => {
    renderFiltered()

    const group = screen.getByRole("group", { name: "Filtrar usuarios por estado" })
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Todos 3", "Activos 1", "Pendientes 1", "Inactivos 1",
    ])
  })

  it("filtrar por estado deja sólo las filas de ese estado y se puede limpiar", () => {
    renderFiltered()

    // jsdom junta el espacio del contador anidado; el navegador dice «Pendientes 1».
    fireEvent.click(screen.getByRole("button", { name: /^Pendientes ?1$/ }))
    expect(tableNames()).toHaveLength(1)
    expect(tableNames()[0]).toContain("Beto Pendiente")

    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(tableNames()).toHaveLength(3)
  })

  it("filtrar por rol deja sólo a quienes lo tienen", async () => {
    // jsdom no implementa `scrollIntoView`, que Radix Select llama al abrir la lista.
    window.HTMLElement.prototype.scrollIntoView = vi.fn()
    renderFiltered()

    const trigger = screen.getByRole("combobox", { name: "Filtrar usuarios por rol" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    fireEvent.click(await screen.findByRole("option", { name: "Bodega" }))

    await waitFor(() => expect(tableNames()).toHaveLength(2))
    expect(tableNames().join(" ")).toContain("Ana Activa")
    expect(tableNames().join(" ")).toContain("Cata Inactiva")
    expect(tableNames().join(" ")).not.toContain("Beto Pendiente")
  })

  it("la columna Alta sólo aparece desde xl, para que las acciones quepan a 1024 px", () => {
    renderFiltered()

    const header = within(screen.getByRole("table")).getByRole("columnheader", { name: /Alta/ })
    expect(header.className).toContain("hidden")
    expect(header.className).toContain("xl:table-cell")
  })
})
