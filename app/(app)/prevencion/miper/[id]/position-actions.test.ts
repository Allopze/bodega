import { beforeEach, describe, expect, it, vi } from "vitest"

const guardPermission = vi.hoisted(() => vi.fn())
const resolveWorksiteScope = vi.hoisted(() => vi.fn())
const mapRiskPosition = vi.hoisted(() => vi.fn())
const revalidatePath = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({ guardPermission }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope }))
vi.mock("next/cache", () => ({ revalidatePath }))
vi.mock("@/lib/services/miper/positions", () => ({ mapRiskPosition }))

import { mapRiskPositionAction } from "./position-actions"

const session = { user: { id: "trusted-user", permissions: ["prevention:risk:edit"] } }

describe("mapRiskPositionAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resolveWorksiteScope.mockReturnValue({ mode: "some", ids: ["ws-own"] })
  })

  it("sin permiso de edición no llama al servicio", async () => {
    const denied = { session: null, error: { ok: false, message: "No tienes permisos para realizar esta acción" } }
    guardPermission.mockResolvedValue(denied)
    await expect(mapRiskPositionAction({ matrixId: "m1", riskPositionId: "p1", workerPositionId: "c1" })).resolves.toEqual(denied.error)
    expect(guardPermission).toHaveBeenCalledWith("prevention:risk:edit")
    expect(mapRiskPosition).not.toHaveBeenCalled()
  })

  it("el alcance y el actor salen de la sesión, nunca del input, y revalida la MIPER", async () => {
    guardPermission.mockResolvedValue({ session, error: null })
    mapRiskPosition.mockResolvedValue({ riskPositionId: "p1", workerPositionId: "c1" })
    const result = await mapRiskPositionAction({ matrixId: "m1", riskPositionId: "p1", workerPositionId: "c1", userId: "intruso", scope: { mode: "all" } })
    expect(result).toEqual({ ok: true, message: "Puesto actualizado" })
    expect(mapRiskPosition).toHaveBeenCalledWith(
      { matrixId: "m1", riskPositionId: "p1", workerPositionId: "c1" },
      { userId: "trusted-user", scope: { mode: "some", ids: ["ws-own"] }, permissions: ["prevention:risk:edit"] },
    )
    expect(revalidatePath).toHaveBeenCalledWith("/prevencion/miper/m1")
  })

  it("quitar la asociación manda null", async () => {
    guardPermission.mockResolvedValue({ session, error: null })
    mapRiskPosition.mockResolvedValue({ riskPositionId: "p1", workerPositionId: null })
    await mapRiskPositionAction({ matrixId: "m1", riskPositionId: "p1", workerPositionId: null })
    expect(mapRiskPosition).toHaveBeenCalledWith({ matrixId: "m1", riskPositionId: "p1", workerPositionId: null }, expect.anything())
  })

  it("un input mal formado responde con los campos y no llega al servicio", async () => {
    guardPermission.mockResolvedValue({ session, error: null })
    const result = await mapRiskPositionAction({ matrixId: "m1", riskPositionId: "", workerPositionId: "c1" })
    expect(result.ok).toBe(false)
    expect(mapRiskPosition).not.toHaveBeenCalled()
  })

  it("un error de dominio viaja con su mensaje", async () => {
    guardPermission.mockResolvedValue({ session, error: null })
    const { RiskLegalDomainError } = await import("@/lib/services/prevention-risk-legal-errors")
    mapRiskPosition.mockRejectedValue(new RiskLegalDomainError("El cargo elegido no existe o está desactivado."))
    await expect(mapRiskPositionAction({ matrixId: "m1", riskPositionId: "p1", workerPositionId: "c9" })).resolves.toEqual({ ok: false, message: "El cargo elegido no existe o está desactivado." })
  })
})
