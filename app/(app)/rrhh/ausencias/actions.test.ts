import { beforeEach, describe, expect, it, vi } from "vitest"
import { HrError } from "@/lib/services/hr/actor"

const mocks = vi.hoisted(() => ({ registerAbsence: vi.fn(), cancelAbsence: vi.fn(), revalidatePath: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/can", () => ({
  guardPermission: async () => ({ session: {}, error: null }), guardAnyPermission: async () => ({ session: {}, error: null }),
}))
vi.mock("@/lib/services/hr/actor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/hr/actor")>()), loadHrActor: async () => ({ userId: "u-paula", permissions: [] }),
}))
vi.mock("@/lib/services/hr/absences", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/hr/absences")>()), registerAbsence: mocks.registerAbsence, cancelAbsence: mocks.cancelAbsence,
}))

import { cancelAbsenceAction, registerAbsenceAction } from "./actions"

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

it("si otra persona la cambió antes, la pantalla se pone al día y la respuesta lo dice; un dato que falta no la toca", async () => {
  const cancel = () => cancelAbsenceAction({ absenceId: "a1", expectedVersion: 1, reason: "Parada de planta" })
  mocks.cancelAbsence.mockRejectedValueOnce(new HrError("Escribe el motivo.", "invalid"))
  expect(await cancel()).toEqual({ ok: false, message: "Escribe el motivo." })
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
  mocks.cancelAbsence.mockRejectedValueOnce(new HrError("Alguien la cambió recién.", "conflict"))
  expect(await cancel()).toEqual({ ok: false, message: "Alguien la cambió recién.", data: { refreshed: true } })
  expect(mocks.revalidatePath).toHaveBeenCalled()
})
