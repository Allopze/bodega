// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
const inviteUser = vi.hoisted(() => vi.fn())
vi.mock("./actions/invite", () => ({ inviteUser }))

import { UserInviteForm } from "./user-invite-form"

const roles = [
  { id: "rol-cphs", name: "cphs", label: "Comité Paritario de Higiene y Seguridad" },
  { id: "rol-prev", name: "prevencionista_faena", label: "Prevencionista de faena", requiresWorksiteAssignment: true },
]

function renderForm() {
  return render(
    <UserInviteForm
      open
      onClose={vi.fn()}
      allRoles={roles}
      allWorksites={[{ id: "ws-1", name: "Faena Norte", code: "FN-01" }]}
      allWorkers={[]}
    />,
  )
}

beforeEach(() => {
  inviteUser.mockReset()
  inviteUser.mockResolvedValue({ ok: false })
})
afterEach(() => cleanup())

describe("UserInviteForm", () => {
  it("tiene el mismo ancho que «Nuevo usuario», para que los nombres de rol no se corten", () => {
    renderForm()

    expect(screen.getByRole("dialog", { name: "Invitar usuario" }).className).toContain("sm:max-w-2xl")
    const role = screen.getByRole("button", { name: "Comité Paritario de Higiene y Seguridad" })
    expect(within(role).getByText("Comité Paritario de Higiene y Seguridad").className).not.toContain("truncate")
  })

  it("pide nombre y correo antes que los roles", () => {
    renderForm()

    const email = screen.getByLabelText(/Correo electrónico/)
    const role = screen.getByRole("button", { name: "Prevencionista de faena" })
    expect(email.compareDocumentPosition(role) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("deja «Enviar invitación» habilitado y, al enviar con datos faltantes, dice qué falta sin llamar al servidor", async () => {
    renderForm()

    const submit = screen.getByRole("button", { name: "Enviar invitación" })
    expect(submit).toBeEnabled()
    fireEvent.click(submit)

    expect(await screen.findByText("Completa este campo")).toBeInTheDocument()
    expect(screen.getAllByText("Selecciona al menos un rol").length).toBeGreaterThan(0)
    expect(inviteUser).not.toHaveBeenCalled()
  })

  it("un rol acotado a faena sin faena se avisa al enviar", async () => {
    renderForm()

    fireEvent.change(screen.getByLabelText(/Correo electrónico/), { target: { value: "ana@chome.cl" } })
    fireEvent.click(screen.getByRole("button", { name: "Prevencionista de faena" }))
    fireEvent.click(screen.getByRole("button", { name: "Enviar invitación" }))

    expect((await screen.findAllByText(/Prevencionista de faena requiere al menos una faena/)).length).toBeGreaterThan(0)
    expect(inviteUser).not.toHaveBeenCalled()
  })
})
