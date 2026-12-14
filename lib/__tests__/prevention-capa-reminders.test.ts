import { beforeEach, describe, expect, it, vi } from "vitest"

const mockSelect = vi.hoisted(() => vi.fn())
const mockCreateNotifications = vi.hoisted(() => vi.fn())
const mockTargets = vi.hoisted(() => vi.fn())
const mockOwners = vi.hoisted(() => vi.fn())

vi.mock("@/db", () => ({ db: { select: mockSelect } }))
vi.mock("@/lib/services/notifications", () => ({
  createNotifications: mockCreateNotifications,
  getUserIdsWithPermissionForWorksite: mockTargets,
}))

vi.mock("@/lib/services/notification-owners", () => ({ resolveWorksiteOwners: mockOwners }))

import { runPreventionCapaReminders } from "@/lib/services/prevention-capa-reminders"

function selectRows(rows: unknown[]) {
  // La consulta lleva `orderBy` + `limit` (cota por corrida): el mock encadena
  // hasta el final en vez de resolver en `where`.
  mockSelect.mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        // La consulta de CAPA encadena `orderBy().limit()`; la lectura de
        // ajustes encadena `limit()` directo sobre `where()`.
        orderBy: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue(rows) }),
        limit: vi.fn().mockResolvedValue([]),
      }),
    }),
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  mockCreateNotifications.mockResolvedValue(undefined)
  mockTargets.mockImplementation(async (permission: string) => {
    if (permission === "prevention:capa:manage") return ["manager-1"]
    if (permission === "prevention:capa:verify") return ["verifier-1"]
    if (permission === "prevention:capa:close") return ["chief-1"]
    return []
  })
})

describe("CAPA reminders", () => {
  it("notifies the verifier for an implementation waiting for verification", async () => {
    selectRows([{
      id: "c1", code: "CAPA-1", worksiteId: "w1", status: "pending_verification",
      targetDate: "2099-01-01", version: 4, priority: "medium", responsibleUserId: "owner-1",
    }])
    const result = await runPreventionCapaReminders()
    expect(result).toEqual({ assignedActions: 1, overdueActions: 0, pendingVerificationActions: 1, pendingCloseActions: 0, notifiedUsers: 2, errors: 0 })
    expect(mockCreateNotifications).toHaveBeenCalledWith(["owner-1"], expect.objectContaining({
      dedupeKey: "capa-assigned:c1:owner-1:2099-01-01",
    }))
    expect(mockCreateNotifications).toHaveBeenCalledWith(["verifier-1"], expect.objectContaining({
      dedupeKey: "capa-pending-verification:c1:v4",
    }))
  })

  it("notifies owner/manager and escalates a high overdue action", async () => {
    selectRows([{
      id: "c2", code: "CAPA-2", worksiteId: "w1", status: "in_progress",
      targetDate: "2000-01-01", version: 2, priority: "high", responsibleUserId: "owner-1",
    }])
    const result = await runPreventionCapaReminders()
    expect(result.assignedActions).toBe(1)
    expect(result.overdueActions).toBe(1)
    expect(result.notifiedUsers).toBe(3)
    expect(mockCreateNotifications).toHaveBeenCalledWith(
      expect.arrayContaining(["owner-1", "manager-1"]),
      expect.objectContaining({ dedupeKey: "capa-overdue:c2:2000-01-01:owner" }),
    )
    expect(mockCreateNotifications).toHaveBeenCalledWith(["chief-1"], expect.objectContaining({
      dedupeKey: "capa-overdue:c2:2000-01-01:escalation",
    }))
  })

  it("AR-7: una verificada avisa a los dueños del cierre de la faena, sin quien la verificó, con la llave del aviso inmediato", async () => {
    mockOwners.mockResolvedValue(["chief-1", "verifier-9"])
    selectRows([{
      id: "c3", code: "CAPA-3", worksiteId: "w1", status: "verified", sourceType: "manual",
      targetDate: "2099-01-01", version: 7, priority: "medium", responsibleUserId: null, verifiedByUserId: "verifier-9",
    }])
    const result = await runPreventionCapaReminders()
    expect(result.pendingCloseActions).toBe(1)
    expect(mockOwners).toHaveBeenCalledWith("capa_close", "w1")
    expect(mockCreateNotifications).toHaveBeenCalledWith(["chief-1"], expect.objectContaining({
      title: "CAPA por cerrar: CAPA-3", dedupeKey: "capa-pending-close:c3:v7",
    }))
  })

  it("AR-7: una verificada de origen PPA no avisa «por cerrar» (la cierra el PPA, no capa:close) ni cuenta como pendiente de cierre", async () => {
    mockOwners.mockResolvedValue(["chief-1"])
    selectRows([{
      id: "c5", code: "CAPA-5", worksiteId: "w1", status: "verified", sourceType: "ppa",
      targetDate: "2099-01-01", version: 6, priority: "medium", responsibleUserId: null, verifiedByUserId: "verifier-9",
    }])
    const result = await runPreventionCapaReminders()
    expect(result.pendingCloseActions).toBe(0)
    expect(mockOwners).not.toHaveBeenCalled()
    const keys = mockCreateNotifications.mock.calls.map(([, payload]) => (payload as { dedupeKey: string }).dedupeKey)
    expect(keys.some((key) => key.startsWith("capa-pending-close:"))).toBe(false)
  })

  it("AR-7: con una verificada manual y otra de PPA en la misma faena, sólo la manual avisa «por cerrar»", async () => {
    mockOwners.mockResolvedValue(["chief-1"])
    selectRows([
      { id: "c6", code: "CAPA-6", worksiteId: "w1", status: "verified", sourceType: "ppa", targetDate: "2099-01-01", version: 2, priority: "medium", responsibleUserId: null, verifiedByUserId: "verifier-9" },
      { id: "c7", code: "CAPA-7", worksiteId: "w1", status: "verified", sourceType: "manual", targetDate: "2099-01-01", version: 3, priority: "medium", responsibleUserId: null, verifiedByUserId: "verifier-9" },
    ])
    const result = await runPreventionCapaReminders()
    expect(result.pendingCloseActions).toBe(1)
    expect(mockOwners).toHaveBeenCalledTimes(1)
    const keys = mockCreateNotifications.mock.calls.map(([, payload]) => (payload as { dedupeKey: string }).dedupeKey)
    expect(keys.filter((key) => key.startsWith("capa-pending-close:"))).toEqual(["capa-pending-close:c7:v3"])
  })

  it("AR-7: sin ninguna verificada no se resuelven dueños del cierre", async () => {
    selectRows([{
      id: "c4", code: "CAPA-4", worksiteId: "w1", status: "in_progress",
      targetDate: "2099-01-01", version: 2, priority: "medium", responsibleUserId: null, verifiedByUserId: null,
    }])
    await runPreventionCapaReminders()
    expect(mockOwners).not.toHaveBeenCalled()
  })
})
