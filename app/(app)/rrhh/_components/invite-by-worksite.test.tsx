// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({ inviteWorkersAction: vi.fn(), loadInvitableAction: vi.fn() }))
vi.mock("../actions", () => actions)

import { InviteByWorksite } from "./invite-by-worksite"

const people = Array.from({ length: 23 }, (_, index) => ({
  workerId: `w-${index}`, name: `Persona ${index}`, email: `p${index}@correo.test`, positionName: "Operador",
  state: index === 0 ? "ya_invitada" : "lista", invitedAt: index === 0 ? "2026-12-01T12:00:00.000Z" : null, similarAccount: null,
}))

beforeEach(() => {
  vi.clearAllMocks()
  actions.loadInvitableAction.mockResolvedValue({ ok: true, data: { people } })
})

async function open() {
  render(<InviteByWorksite worksites={[{ id: "ws-1", name: "Cholguán", open: true }]} companyDomain={null} />)
  fireEvent.click(screen.getByRole("button", { name: "Invitar por faena" }))
  fireEvent.click(screen.getByRole("combobox", { name: "Faena" }))
  fireEvent.click(screen.getByRole("option", { name: "Cholguán" }))
}
async function markAll() {
  fireEvent.click(await screen.findByLabelText("Marcar las 22 listas"))
  fireEvent.click(screen.getByLabelText(/^Persona 0/))
}

describe("invitar una faena", () => {
  it("sale de a diez y suma lo que pasó en cada tanda", async () => {
    actions.inviteWorkersAction.mockImplementation(async ({ workerIds }: { workerIds: string[] }) => ({
      ok: true,
      data: workerIds.includes("w-5")
        ? { invited: workerIds.length - 1, skipped: [{ workerId: "w-5", name: "Persona 5", reason: "El correo no salió." }] }
        : { invited: workerIds.length, skipped: [] },
    }))
    await open()
    await markAll()
    fireEvent.click(screen.getByRole("button", { name: "Invitar a 23 personas" }))

    expect(await screen.findByText("Salieron 22 invitaciones.")).toBeInTheDocument()
    expect(screen.getByText("Persona 5: El correo no salió.")).toBeInTheDocument()
    const sent = actions.inviteWorkersAction.mock.calls.map(([input]) => input as { workerIds: string[]; confirmedIds: string[] })
    expect(sent.map((input) => input.workerIds.length)).toEqual([10, 10, 3])
    expect(new Set(sent.flatMap((input) => input.workerIds)).size).toBe(23)
    // Sólo a quien se marcó con el aviso a la vista.
    expect(sent.flatMap((input) => input.confirmedIds)).toEqual(["w-0"])
    await waitFor(() => expect(actions.loadInvitableAction).toHaveBeenCalledTimes(2))
  })

  it("si se corta a medias dice cuántas salieron y vuelve a leer la lista", async () => {
    actions.inviteWorkersAction
      .mockResolvedValueOnce({ ok: true, data: { invited: 10, skipped: [] } })
      .mockResolvedValueOnce({ ok: false, message: "No se pudo completar la acción." })
    await open()
    await markAll()
    fireEvent.click(screen.getByRole("button", { name: "Invitar a 23 personas" }))
    expect(await screen.findByText("No se pudo completar la acción.")).toBeInTheDocument()
    expect(screen.getByText("Salieron 10 invitaciones.")).toBeInTheDocument()
    expect(actions.inviteWorkersAction).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(actions.loadInvitableAction).toHaveBeenCalledTimes(2))
  })

  it("si la lista no carga, se puede reintentar sin volver a elegir la faena", async () => {
    actions.loadInvitableAction.mockResolvedValueOnce({ ok: false, message: "No se pudo completar la acción." })
    await open()
    fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }))
    expect(await screen.findByLabelText("Marcar las 22 listas")).toBeInTheDocument()
  })
})
