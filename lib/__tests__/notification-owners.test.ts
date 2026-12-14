import { describe, expect, it, vi } from "vitest"
import type { QueueHolder } from "@/lib/mantencion/queue-owners"

const holders = vi.hoisted(() => [] as QueueHolder[])
vi.mock("@/lib/services/mantencion/queue-holders", () => ({
  loadQueueHolders: vi.fn(async (names: string[]) => new Map(names.map((n) => [n, holders]))),
}))

const { resolveWorksiteOwners, NOTICE_OWNER_RULES } = await import("@/lib/services/notification-owners")
const h = (userId: string, o: Partial<QueueHolder> = {}): QueueHolder => ({ userId, responsible: true, isGlobal: false, worksiteIds: [], ...o })

describe("resolveWorksiteOwners", () => {
  it("local primero y el actor se excluye después de resolver", async () => {
    holders.splice(0, holders.length, h("loc", { worksiteIds: ["A"] }), h("glob", { isGlobal: true }))
    expect(await resolveWorksiteOwners("ot_manage", "A")).toEqual(["loc"])
    expect(await resolveWorksiteOwners("ot_manage", "A", { exclude: ["loc"] })).toEqual([])
  })
  it("excludeBeforeLevel saca al solicitante ANTES de elegir nivel: si era el único local, sube al global", async () => {
    holders.splice(0, holders.length, h("sol", { worksiteIds: ["A"] }), h("glob", { isGlobal: true }))
    expect(await resolveWorksiteOwners("permit_approve", "A")).toEqual(["sol"])
    expect(await resolveWorksiteOwners("permit_approve", "A", { exclude: ["sol"] })).toEqual([])
    expect(await resolveWorksiteOwners("permit_approve", "A", { excludeBeforeLevel: ["sol", null] })).toEqual(["glob"])
    holders.splice(0, holders.length, h("sol", { worksiteIds: ["A"] }), h("otro", { worksiteIds: ["A"] }), h("glob", { isGlobal: true }))
    expect(await resolveWorksiteOwners("permit_approve", "A", { excludeBeforeLevel: ["sol"] })).toEqual(["otro"])
    // Sin ningún titular que pueda actuar, cae al administrador, como cualquier faena sin dueño.
    holders.splice(0, holders.length, h("sol", { worksiteIds: ["A"] }), h("adm", { responsible: false, isGlobal: true }))
    expect(await resolveWorksiteOwners("permit_approve", "A", { excludeBeforeLevel: ["sol"] })).toEqual(["adm"])
  })
  it("nominal manda solo al responsable; sin él, cae a la regla", async () => {
    holders.splice(0, holders.length, h("loc", { worksiteIds: ["A"] }))
    expect(await resolveWorksiteOwners("capa_close", "A", { mode: "nominal", nominalUserIds: ["x", null] })).toEqual(["x"])
    expect(await resolveWorksiteOwners("capa_close", "A", { mode: "nominal", nominalUserIds: [null] })).toEqual(["loc"])
  })
  it("las notas de pedido van global primero", async () => {
    holders.splice(0, holders.length, h("loc", { worksiteIds: ["A"] }), h("glob", { isGlobal: true }))
    expect(NOTICE_OWNER_RULES.np_manage.direction).toBe("global_first")
    expect(await resolveWorksiteOwners("np_manage", "A")).toEqual(["glob"])
  })
})
