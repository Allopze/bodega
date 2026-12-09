// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  worksiteId: "w-b" as string | null,
  scope: { mode: "some", ids: ["w-a"] } as { mode: string; ids: string[] },
  listPermissionHolders: vi.fn(async () => ({ permission: "p", permissionDescription: null, holders: [{ id: "u2", name: "Revisora" }], othersCount: 1 })),
}))

vi.mock("@/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => (state.worksiteId ? [{ worksiteId: state.worksiteId }] : []) }) }) }) },
}))
vi.mock("@/lib/auth/can", () => ({ guardPermission: async () => ({ session: { user: { id: "u1" } } }) }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => state.scope }))
vi.mock("@/lib/services/permission-holders", () => ({ listPermissionHolders: state.listPermissionHolders }))

import { listRe20QualityReviewersAction } from "./quality-reviewers-action"

describe("listRe20QualityReviewersAction (INC-24, alcance de faena)", () => {
  beforeEach(() => {
    state.listPermissionHolders.mockClear()
    state.worksiteId = "w-b"
    state.scope = { mode: "some", ids: ["w-a"] }
  })

  it("no revela quién revisa en una faena fuera del alcance de quien consulta", async () => {
    expect(await listRe20QualityReviewersAction("inc-1")).toEqual({ ok: false })
    expect(state.listPermissionHolders).not.toHaveBeenCalled()
  })

  it("con alcance sobre la faena (o global) devuelve los revisores", async () => {
    state.scope = { mode: "some", ids: ["w-b"] }
    expect(await listRe20QualityReviewersAction("inc-1")).toMatchObject({ ok: true })
    state.scope = { mode: "all", ids: [] }
    expect(await listRe20QualityReviewersAction("inc-1")).toMatchObject({ ok: true })
  })

  it("un incidente inexistente responde igual que uno fuera de alcance", async () => {
    state.worksiteId = null
    expect(await listRe20QualityReviewersAction("inc-x")).toEqual({ ok: false })
  })
})
