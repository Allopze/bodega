import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ notifyManyUser: vi.fn(async () => undefined), owners: vi.fn() }))
vi.mock("@/lib/services/notification-create", () => ({ notifyManyUser: mocks.notifyManyUser, notifyAfterCommit: vi.fn() }))
vi.mock("@/lib/services/notification-owners", () => ({ resolveWorksiteOwners: mocks.owners }))

import { notifyCapaAssigned, notifyCapaTransition } from "@/lib/services/prevention-capa-notify"

const row = {
  id: "c1", code: "CAPA-0001", worksiteId: "w1", priority: "high", targetDate: "2026-12-31", version: 5,
  status: "in_progress", responsibleUserId: "resp", createdByUserId: "creator", completedByUserId: "doer",
}

beforeEach(() => {
  mocks.notifyManyUser.mockClear()
  mocks.owners.mockReset().mockResolvedValue(["verifier"])
})

const sent = () => mocks.notifyManyUser.mock.calls.map((call) => call as unknown as [string[], { dedupeKey: string }])

describe("PV-4: avisos de CAPA", () => {
  it("asignada: va al responsable con la llave del cron y no a quien la asigna", async () => {
    await notifyCapaAssigned(row, "creator")
    expect(sent()).toEqual([[["resp"], expect.objectContaining({ dedupeKey: "capa-assigned:c1:resp:2026-12-31" })]])
    mocks.notifyManyUser.mockClear()
    await notifyCapaAssigned(row, "resp")
    expect(sent()).toEqual([[[], expect.anything()]])
  })

  it("a verificación: va a quien verifica, excluyendo creador, responsable y completador, con la llave del cron", async () => {
    await notifyCapaTransition({ ...row, status: "pending_verification" }, "in_progress", "doer")
    expect(mocks.owners).toHaveBeenCalledWith("capa_verify", "w1", { exclude: ["doer", "creator", "resp", "doer"] })
    expect(sent()[0]![1].dedupeKey).toBe("capa-pending-verification:c1:v5")
  })

  it("verificada: avisa a quien cierra y al creador", async () => {
    mocks.owners.mockResolvedValue(["closer"])
    await notifyCapaTransition({ ...row, status: "verified" }, "pending_verification", "verifier")
    expect(sent().map(([ids, n]) => [ids, n.dedupeKey])).toEqual([
      [["closer"], "capa-pending-close:c1:v5"],
      [["creator"], "capa-verified:c1:v5"],
    ])
  })

  it("cerrada, cancelada y reabierta avisan; sin cambio de estado no", async () => {
    await notifyCapaTransition({ ...row, status: "closed" }, "verified", "closer")
    expect(sent()[0]![0]).toEqual(["resp", "creator"])
    mocks.notifyManyUser.mockClear()
    await notifyCapaTransition({ ...row, status: "reopened" }, "closed", "closer")
    expect(sent()[0]![0]).toEqual(["resp"])
    mocks.notifyManyUser.mockClear()
    await notifyCapaTransition({ ...row, status: "closed" }, "closed", "closer")
    expect(sent()).toEqual([])
  })
})
