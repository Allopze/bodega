// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/admin/usuarios" }))
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("./actions/create", () => ({ createUser: vi.fn(async () => ({})) }))
vi.mock("./actions/update", () => ({ updateUser: vi.fn(async () => ({})) }))
vi.mock("./actions/invite", () => ({ inviteUser: vi.fn(async () => ({})) }))

import { UserActions } from "./user-actions"

afterEach(() => cleanup())

function renderActions() {
  return render(
    <ShellHeaderProvider>
      <UserActions allRoles={[]} allPermissions={[]} allWorksites={[]} allWorkers={[]} />
    </ShellHeaderProvider>,
  )
}

// UIUX-185: «Nuevo usuario» e «Invitar» eran dos botones rellenos contiguos, sin
// jerarquía: el administrador no sabía cuál elegir. El alta queda en un solo
// camino principal y la invitación sin cuenta, como enlace secundario explícito.
describe("UserActions — una sola vía principal de alta", () => {
  it("«Nuevo usuario» es el único botón relleno; invitar queda como enlace secundario", () => {
    renderActions()

    const primary = screen.getByRole("button", { name: "Nuevo usuario" })
    const secondary = screen.getByRole("button", { name: "Invitar sin crear la cuenta" })

    expect(primary.className).toContain("bg-[var(--color-primary)]")
    expect(secondary.className).not.toContain("bg-[var(--color-primary)]")
    expect(secondary.className).toContain("text-[var(--color-primary-ink)]")
  })

  it("cada control abre su propia hoja", () => {
    renderActions()

    fireEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }))
    expect(screen.getByRole("dialog", { name: "Nuevo usuario" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))

    fireEvent.click(screen.getByRole("button", { name: "Invitar sin crear la cuenta" }))
    expect(screen.getByRole("dialog", { name: "Invitar usuario" })).toBeTruthy()
  })
})
