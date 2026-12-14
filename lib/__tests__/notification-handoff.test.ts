import { beforeEach, describe, expect, it, vi } from "vitest"

const sent: Array<{ userIds: string[]; entityHref?: string; dedupeKey?: string }> = []
const state = vi.hoisted(() => ({ inApp: new Set<string>(), fail: false }))

vi.mock("@/lib/services/notification-channels", () => ({
  resolveAppConnections: vi.fn(async () => { if (state.fail) throw new Error("db"); return state.inApp }),
}))
vi.mock("@/lib/services/notification-create", () => ({
  notifyManyUser: vi.fn(async (userIds: string[], input: { entityHref?: string; dedupeKey?: string }) => {
    sent.push({ userIds, entityHref: input.entityHref, dedupeKey: input.dedupeKey })
  }),
}))

const { notifyHandoff } = await import("@/lib/services/notification-handoff")
const base = { type: "mant_ot_assigned" as const, title: "t", entityHref: "/mantencion/ot/1", dedupeKey: "k", appHref: "/m/mantencion?ot=1" }

beforeEach(() => { sent.length = 0; state.inApp = new Set(); state.fail = false })

describe("notifyHandoff", () => {
  it("manda el enlace de la app a quien la tiene y el de PC al resto, con la misma clave", async () => {
    state.inApp = new Set(["a"])
    await notifyHandoff(["a", "b", "a"], base)
    expect(sent).toEqual([
      { userIds: ["a"], entityHref: "/m/mantencion?ot=1", dedupeKey: "k" },
      { userIds: ["b"], entityHref: "/mantencion/ot/1", dedupeKey: "k" },
    ])
  })
  it("appOnlyFor: la jefatura con la app conectada sigue recibiendo el enlace de PC", async () => {
    state.inApp = new Set(["mec"])
    await notifyHandoff(["mec", "jefe"], { ...base, appOnlyFor: ["mec"] })
    expect(sent.map((s) => s.entityHref)).toEqual(["/m/mantencion?ot=1", "/mantencion/ot/1"])
  })
  it("si no se pueden leer las conexiones, el aviso sale con el enlace de PC", async () => {
    state.fail = true
    await notifyHandoff(["a"], base)
    expect(sent).toEqual([{ userIds: ["a"], entityHref: "/mantencion/ot/1", dedupeKey: "k" }])
  })
})
