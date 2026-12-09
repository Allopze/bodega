import { beforeEach, describe, expect, it, vi } from "vitest"

const guardPermission = vi.hoisted(() => vi.fn())
const addRiskMapMarker = vi.hoisted(() => vi.fn())
const removeRiskMapMarker = vi.hoisted(() => vi.fn())
const confirmRiskMapUpToDate = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({ guardPermission }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "some", ids: ["ws-own"] }) }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/services/prevention-risk-map", () => ({ addRiskMapMarker, removeRiskMapMarker, confirmRiskMapUpToDate }))

import { RiskLegalDomainError } from "@/lib/services/prevention-risk-legal-errors"
import { addRiskMapMarkerAction, confirmRiskMapUpToDateAction, removeRiskMapMarkerAction } from "./actions"

const session = { user: { id: "trusted-map-user", permissions: ["prevention:risk:edit"] } }

/*
 * Todo error del servicio caía en «No se pudo completar la acción»: marcar un
 * peligro sobre una matriz que no está publicada, o fuera del plano, se leía
 * como una falla sin causa. El error de dominio viaja con su mensaje; el resto
 * sigue oculto tras el genérico.
 */
describe("mapa de riesgos: los rechazos de negocio llegan con su motivo", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guardPermission.mockResolvedValue({ session, error: null })
  })

  it("agregar y quitar un marcador devuelven el motivo del servicio", async () => {
    addRiskMapMarker.mockRejectedValue(new RiskLegalDomainError("El peligro no pertenece a la MIPER publicada de la faena."))
    removeRiskMapMarker.mockRejectedValue(new RiskLegalDomainError("Marcador no encontrado o fuera de alcance."))

    await expect(addRiskMapMarkerAction({ markerId: "m-1" }))
      .resolves.toEqual({ ok: false, message: "El peligro no pertenece a la MIPER publicada de la faena." })
    await expect(removeRiskMapMarkerAction({ markerId: "m-1" }))
      .resolves.toEqual({ ok: false, message: "Marcador no encontrado o fuera de alcance." })
  })

  it("un error inesperado sigue oculto tras el mensaje genérico", async () => {
    addRiskMapMarker.mockRejectedValue(new Error('duplicate key value violates unique constraint "prevention_risk_map_markers_pkey"'))
    await expect(addRiskMapMarkerAction({ markerId: "m-1" }))
      .resolves.toEqual({ ok: false, message: "No se pudo completar la acción. Intenta nuevamente." })
  })

  it("confirmar que el mapa está al día exige permiso y devuelve el motivo del servicio", async () => {
    confirmRiskMapUpToDate.mockResolvedValueOnce({ id: "layout-1", coverage: { placed: 2, total: 2, missing: 0 } })
    await expect(confirmRiskMapUpToDateAction({ layoutId: "layout-1" })).resolves.toEqual({ ok: true })
    expect(guardPermission).toHaveBeenCalledWith("prevention:risk:edit")

    // Fechar con riesgos críticos sin ubicar no se bloquea, pero se avisa cuántos faltan.
    confirmRiskMapUpToDate.mockResolvedValueOnce({ id: "layout-1", coverage: { placed: 1, total: 3, missing: 2 } })
    const partial = await confirmRiskMapUpToDateAction({ layoutId: "layout-1" })
    expect(partial.ok).toBe(true)
    expect(partial.message).toMatch(/Quedan 2 de 3 riesgos Importantes e Intolerables sin ubicar/)

    confirmRiskMapUpToDate.mockRejectedValueOnce(new RiskLegalDomainError("No hay MIPER vigente en esta faena: no se pueden ubicar riesgos."))
    await expect(confirmRiskMapUpToDateAction({ layoutId: "layout-1" }))
      .resolves.toEqual({ ok: false, message: "No hay MIPER vigente en esta faena: no se pueden ubicar riesgos." })
  })
})
