import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const listReservedCasesForMember = vi.hoisted(() => vi.fn())
const listKarinChannelNotices = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/prevention-reserved-cases", () => ({ listReservedCasesForMember, listKarinChannelNotices }))

import { loadReservedCasesTile } from "./load-reserved-cases-tile"

/**
 * GR-2: el tile pide los casos con el permiso, el alcance de faena y el usuario de quien mira (membresía incluida),
 * y sólo pasa a la página lo que resume.
 */
beforeEach(() => {
  vi.clearAllMocks()
  listKarinChannelNotices.mockResolvedValue([])
  // El «hoy» de los plazos y del semestre sale del reloj: se fija para que la prueba no dependa del día en que corre.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-14T15:00:00.000Z"))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("loadReservedCasesTile", () => {
  it("consulta con el usuario, su alcance y sus permisos, nunca con otro", async () => {
    listReservedCasesForMember.mockResolvedValue([])
    const args = { userId: "u-legal", scope: { mode: "some" as const, ids: ["ws-1"] }, permissions: ["prevention:reserved_case:view"] }

    await loadReservedCasesTile(args)

    expect(listReservedCasesForMember).toHaveBeenCalledWith(args)
  })

  it("resume los casos que devuelve y los semestres con difusión", async () => {
    listReservedCasesForMember.mockResolvedValue([
      {
        id: "prc-1", code: "RES-2026-AAAA0001", worksiteId: "ws-1", worksiteName: "Faena Uno", category: "ley_karin", status: "abierto",
        stage: "recibida", channel: "formulario", receivedAt: "2026-12-13", createdAt: "2026-12-13T12:00:00.000Z",
        derivationDueAt: "2026-12-16T03:00:00.000Z", investigationDueAt: "2027-01-12T03:00:00.000Z",
        derivedToDtAt: null, investigationStartedAt: null, reportSentToDtAt: null, protectiveMeasuresAt: null, closedAt: null,
      },
    ])
    listKarinChannelNotices.mockResolvedValue([{ period: "2026-S1" }, { period: "2025-S2" }])

    const tile = await loadReservedCasesTile({ userId: "u", scope: { mode: "all", ids: [] }, permissions: ["prevention:reserved_case:view"] })

    expect(tile.open).toBe(1)
    expect(tile.nearest).toMatchObject({ code: "RES-2026-AAAA0001", days: 2 })
    expect(tile.notice.previousMissing).toBe(false)
    // Lo que se serializa hacia la página no trae la faena, la categoría ni el canal del caso.
    expect(JSON.stringify(tile)).not.toMatch(/Faena Uno|ley_karin|formulario/)
  })
})
