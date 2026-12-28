// @vitest-environment jsdom
import * as React from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { HrPersonDetail } from "@/lib/services/hr/people"

const mocks = vi.hoisted(() => ({ save: vi.fn(), success: vi.fn() }))
vi.mock("../actions", () => ({ updatePersonAction: mocks.save }))
vi.mock("@/lib/toast", () => ({ toast: { success: mocks.success } }))

import { PersonEdit } from "./person-edit"

const person = (login: Pick<HrPersonDetail, "accountEmail" | "emailMovesLogin">) => ({
  workerId: "w1", name: "Ana Soto", version: 3, manager: null, managerName: null, personalEmail: "ana@correo.test", mobile: null, phone: null,
  address: null, commune: null, nationality: null, birthDate: null, seniorityOn: null, priorYears: null, ...login,
}) as HrPersonDetail

const open = (login: Parameters<typeof person>[0]) => {
  render(<PersonEdit person={person(login)} managers={[]} locked={null} />)
  fireEvent.click(screen.getByRole("button", { name: "Editar ficha" }))
  return screen.getByLabelText("Correo personal")
}

beforeEach(() => vi.clearAllMocks())

describe("corregir el correo personal", () => {
  it.each([
    ["cambia también con qué entra", { accountEmail: "ana@correo.test", emailMovesLogin: true }, "Si lo cambias, también cambia el correo con que entra a la plataforma."],
    ["no cambia con qué entra", { accountEmail: "ana@chome.test", emailMovesLogin: false }, "No cambia el correo con que entra a la plataforma: ése lo cambia TI."],
    ["no dice nada sin cuenta", { accountEmail: null, emailMovesLogin: false }, ""],
  ])("%s", (_, login, helper) => {
    expect(open(login)).toHaveAccessibleDescription(helper)
  })

  it("el aviso con el correo nuevo dura lo suficiente para leerlo; el de siempre, no", async () => {
    mocks.save.mockResolvedValueOnce({ ok: true, message: "Ficha guardada. Avísale.", data: { login: "ana.nueva@correo.test" } })
    open({ accountEmail: "ana@correo.test", emailMovesLogin: true })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Ficha guardada. Avísale.", { duration: 10_000 }))

    mocks.save.mockResolvedValueOnce({ ok: true, message: "Ficha guardada." })
    fireEvent.click(await screen.findByRole("button", { name: "Editar ficha" }))
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(mocks.success).toHaveBeenLastCalledWith("Ficha guardada.", undefined))
  })
})
