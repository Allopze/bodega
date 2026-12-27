import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ registerAbsence: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/can", () => ({
  guardPermission: async () => ({ session: {}, error: null }), guardAnyPermission: async () => ({ session: {}, error: null }),
}))
vi.mock("@/lib/services/hr/actor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/hr/actor")>()), loadHrActor: async () => ({ userId: "u-paula", permissions: [] }),
}))
vi.mock("@/lib/services/hr/absences", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/hr/absences")>()), registerAbsence: mocks.registerAbsence,
}))

import { registerAbsenceAction } from "./actions"

beforeEach(() => vi.clearAllMocks())

const register = (fields: Record<string, string>) => {
  const form = new FormData()
  for (const [name, value] of Object.entries({ workerId: "w1", startsOn: "", endsOn: "", comment: "", ...fields })) form.set(name, value)
  return registerAbsenceAction({ ok: false }, form)
}

describe("registrar una ausencia", () => {
  it("marca de una vez todo lo que falta", async () => {
    expect(await register({ type: "permiso_con_goce", unit: "horas", startTime: "", endTime: "" })).toMatchObject({
      ok: false,
      fieldErrors: {
        startsOn: ["Elige el primer día"], endsOn: ["Elige el último día"],
        legalKind: ["Elige el motivo"], startTime: ["Indica desde y hasta qué hora"],
      },
    })
    expect(mocks.registerAbsence).not.toHaveBeenCalled()
  })

  it("lo que quedó vacío y no es obligatorio no estorba", async () => {
    mocks.registerAbsence.mockResolvedValue({ id: "a1" })
    expect(await register({ type: "vacaciones", bucket: "normal", unit: "dias", startsOn: "2027-01-04", endsOn: "2027-01-08", halfDayPart: "" }))
      .toMatchObject({ ok: true, data: { id: "a1" } })
    expect(mocks.registerAbsence.mock.lastCall?.[1]).toEqual({
      workerId: "w1", type: "vacaciones", bucket: "normal", unit: "dias", startsOn: "2027-01-04", endsOn: "2027-01-08",
    })
  })
})
