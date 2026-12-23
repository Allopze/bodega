import { beforeEach, describe, expect, it, vi } from "vitest"

const guardPermission = vi.hoisted(() => vi.fn())
const resolveWorksiteScope = vi.hoisted(() => vi.fn())
const explainPdtpActivityCalculation = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({ guardPermission }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/services/pdtp/calculation", () => ({ explainPdtpActivityCalculation }))

import { explainPdtpActivityCalculationAction } from "./calculation"

const session = { user: { id: "u1", permissions: ["prevention:pdtp:view"] } }

beforeEach(() => {
  vi.clearAllMocks()
  guardPermission.mockResolvedValue({ session, error: null })
  resolveWorksiteScope.mockReturnValue({ mode: "some", ids: ["ws-1"] })
})

describe("explainPdtpActivityCalculationAction", () => {
  it("exige ver el PDTP y pasa al servicio el alcance de quien consulta, no el que pida el navegador", async () => {
    explainPdtpActivityCalculation.mockResolvedValue({ activityId: "a1", summary: "18 de 20" })
    const result = await explainPdtpActivityCalculationAction({ activityId: "a1", worksiteId: "ws-1", month: 6 })
    expect(result).toEqual({ ok: true, data: { activityId: "a1", summary: "18 de 20" } })
    expect(guardPermission).toHaveBeenCalledWith("prevention:pdtp:view")
    expect(explainPdtpActivityCalculation).toHaveBeenCalledWith(
      { activityId: "a1", worksiteId: "ws-1", year: undefined, month: 6 },
      { userId: "u1", permissions: ["prevention:pdtp:view"], scope: { mode: "some", ids: ["ws-1"] } },
    )
  })

  it("sin permiso no llega al servicio", async () => {
    guardPermission.mockResolvedValue({ session: null, error: { ok: false, message: "No tienes permisos para realizar esta acción" } })
    expect(await explainPdtpActivityCalculationAction({ activityId: "a1" })).toEqual({ ok: false, message: "No tienes permisos para realizar esta acción" })
    expect(explainPdtpActivityCalculation).not.toHaveBeenCalled()
  })

  it("una actividad fuera del alcance llega como mensaje, sin detalle interno", async () => {
    explainPdtpActivityCalculation.mockRejectedValue(new Error("Actividad no encontrada o fuera de tu alcance."))
    expect(await explainPdtpActivityCalculationAction({ activityId: "a1", worksiteId: "ws-9" })).toEqual({
      ok: false, message: "Actividad no encontrada o fuera de tu alcance.",
    })
  })
})
