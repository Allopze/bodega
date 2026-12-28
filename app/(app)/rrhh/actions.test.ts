import { beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"

const updatePerson = vi.hoisted(() => vi.fn())
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/can", () => ({ requirePermission: async () => ({}) }))
vi.mock("@/lib/services/hr/actor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/hr/actor")>()), loadHrActor: async () => ({ userId: "u-paula", permissions: [] }),
}))
vi.mock("@/lib/services/hr/people", () => ({ updatePerson }))

import { updatePersonAction } from "./actions"

beforeEach(() => vi.clearAllMocks())

const save = (personalEmail: string) => {
  const form = new FormData()
  for (const [name, value] of Object.entries({ workerId: "w1", expectedVersion: "3", personalEmail })) form.set(name, value)
  return updatePersonAction({ ok: false }, form)
}

describe("guardar una ficha", () => {
  it("dice con qué correo entra sólo si cambió", async () => {
    updatePerson.mockResolvedValueOnce(null)
    expect(await save("ana@correo.test")).toEqual({ ok: true, message: "Ficha guardada." })
    updatePerson.mockResolvedValueOnce("ana.nueva@correo.test")
    expect(await save("Ana.Nueva@correo.test")).toEqual({
      ok: true,
      message: "Ficha guardada. Avísale que vuelva a entrar con ana.nueva@correo.test y su misma contraseña.",
      data: { login: "ana.nueva@correo.test" },
    })
    expect(updatePerson.mock.lastCall?.[1]).toMatchObject({ workerId: "w1", expectedVersion: 3, personalEmail: "ana.nueva@correo.test" })
  })

  it("un correo que ya usa otra cuenta queda marcado en su campo", async () => {
    updatePerson.mockRejectedValueOnce(new z.ZodError([{ code: "custom", path: ["personalEmail"], message: "Otra cuenta ya entra con ese correo.", input: undefined }]))
    expect(await save("marta@correo.test")).toEqual({
      ok: false, message: "Revisa los campos marcados.", fieldErrors: { personalEmail: ["Otra cuenta ya entra con ese correo."] },
    })
  })
})
