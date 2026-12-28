import { beforeEach, describe, expect, it, vi } from "vitest"
import { HrError } from "@/lib/services/hr/actor"

const service = vi.hoisted(() => ({ decideAbsence: vi.fn(), cancelAbsence: vi.fn() }))
const revalidatePath = vi.hoisted(() => vi.fn())
vi.mock("next/cache", () => ({ revalidatePath }))
vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/can", () => ({ guardPermission: async () => ({ session: {}, error: null }) }))
vi.mock("@/lib/services/hr/actor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/hr/actor")>()), loadHrActor: async () => ({ userId: "u-luis", permissions: [] }),
}))
vi.mock("@/lib/services/hr/absences", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/hr/absences")>()), ...service,
}))

import { cancelTeamAbsenceAction, rejectAbsenceAction } from "./actions"

beforeEach(() => {
  vi.clearAllMocks()
  service.decideAbsence.mockResolvedValue({ status: "rechazada" })
})

const form = (reason: string) => {
  const data = new FormData()
  for (const [name, value] of Object.entries({ absenceId: "a1", expectedVersion: "2", reason })) data.set(name, value)
  return data
}

describe("la jefatura escribe por qué", () => {
  it("sin motivo no se rechaza ni se anula, y queda marcado el campo", async () => {
    for (const action of [rejectAbsenceAction, cancelTeamAbsenceAction]) {
      for (const reason of ["", "  ", "no"]) {
        expect((await action({ ok: false }, form(reason))).fieldErrors?.reason?.[0]).toMatch(/^Escribe/)
      }
    }
    expect(service.decideAbsence).not.toHaveBeenCalled()
    expect(service.cancelAbsence).not.toHaveBeenCalled()
  })

  it("con motivo llega al servicio tal como se escribió", async () => {
    expect(await rejectAbsenceAction({ ok: false }, form(" Falta gente "))).toMatchObject({ ok: true })
    expect(service.decideAbsence.mock.lastCall?.[1]).toEqual({ absenceId: "a1", expectedVersion: "2", decision: "rechazar", reason: "Falta gente" })
    expect(await cancelTeamAbsenceAction({ ok: false }, form("Lo pidió"))).toMatchObject({ ok: true })
    expect(service.cancelAbsence.mock.lastCall?.[1]).toEqual({ absenceId: "a1", expectedVersion: "2", reason: "Lo pidió" })
  })

  it("si otra persona la resolvió antes, la pantalla se pone al día y la respuesta lo dice; sin permiso, no", async () => {
    service.decideAbsence.mockRejectedValueOnce(new HrError("No te toca resolver esta solicitud.", "forbidden"))
    expect(await rejectAbsenceAction({ ok: false }, form("Falta gente"))).toEqual({ ok: false, message: "No te toca resolver esta solicitud." })
    expect(revalidatePath).not.toHaveBeenCalled()
    service.decideAbsence.mockRejectedValueOnce(new HrError("Esta solicitud ya no está por resolver.", "conflict"))
    expect(await rejectAbsenceAction({ ok: false }, form("Falta gente")))
      .toEqual({ ok: false, message: "Esta solicitud ya no está por resolver.", data: { refreshed: true } })
    expect(revalidatePath).toHaveBeenCalled()
  })
})
