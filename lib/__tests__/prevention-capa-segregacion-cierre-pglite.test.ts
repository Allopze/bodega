/**
 * AR-7 (F30): la segregación «quien verificó no cierra» vale para todos, también Jefatura.
 * En vivo audit.jefatura verificó y cerró la misma CAPA; el cierre sólo miraba el permiso.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/services/notification-targeting", () => ({
  getUserIdsWithPermission: vi.fn(async () => []),
  getUserIdsWithPermissionForWorksite: vi.fn(async () => []),
  getUserIdsWithPermissionsForWorksite: vi.fn(async () => ["resp"]),
}))
vi.mock("@/lib/services/notifications", () => ({ createNotifications: vi.fn(), notifyManyUser: vi.fn() }))
vi.mock("@/lib/services/notification-create", () => ({ notifyAfterCommit: vi.fn(), notifyManyUser: vi.fn() }))

const { createCapaAction, transitionCapaAction } = await import("@/lib/services/prevention-capa")

const WS = "ws-ar7"
const scope = { mode: "some", ids: [WS] } as WorksiteScope
const access = (userId: string, permissions: string[]) => ({ ctx: { userId }, scope, permissions })

async function capaVerified(jefaId: string) {
  const created = await createCapaAction({
    ...access("creador", ["prevention:capa:manage"]),
    input: {
      sourceType: "manual", sourceId: `ronda-${jefaId}-${Math.random()}`, worksiteId: WS,
      finding: "Extintor sin carga", actionDescription: "Recargar el extintor.",
      priority: "medium", targetDate: "2026-12-30", responsibleUserId: "resp",
      evidenceRequired: false, evidenceExemptionReason: "La acción no deja producto verificable.",
    },
  })
  const step = async (userId: string, permissions: string[], input: Record<string, unknown>, version: number) =>
    transitionCapaAction({ ...access(userId, permissions), input: { actionId: created.id, expectedVersion: version, ...input } })
  const a = await step("resp", ["prevention:capa:complete"], { toStatus: "in_progress" }, created.version)
  const b = await step("resp", ["prevention:capa:complete"], { toStatus: "pending_verification" }, a.version)
  const c = await step(jefaId, ["prevention:capa:verify"], {
    toStatus: "verified", effectivenessStatus: "effective", effectivenessAssessment: "Se comprobó en terreno.",
  }, b.version)
  return { id: created.id, version: c.version, step }
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.worksites).values({ id: WS, name: "Faena AR-7", code: "AR7", isActive: true })
  for (const id of ["creador", "resp", "jefa", "otra"]) {
    await testDb.insert(schema.users).values({ id, name: id, email: `${id}@ar7.cl`, hashedPassword: "x", isActive: true })
  }
})

describe("AR-7: verificar ≠ cerrar", () => {
  it("quien verificó no puede cerrar, aunque tenga capa:close", async () => {
    const capa = await capaVerified("jefa")
    await expect(capa.step("jefa", ["prevention:capa:close"], { toStatus: "closed" }, capa.version))
      .rejects.toThrow(/persona distinta de quien verificó/)
  })

  it("con la excepción existente y un motivo sí puede; sin motivo, no", async () => {
    const capa = await capaVerified("jefa")
    const perms = ["prevention:capa:close", "prevention:capa:override_segregation"]
    await expect(capa.step("jefa", perms, { toStatus: "closed" }, capa.version)).rejects.toThrow(/escribe el motivo de la excepción/)
    await expect(capa.step("jefa", perms, { toStatus: "closed", segregationExceptionReason: "corto" }, capa.version)).rejects.toThrow(/escribe el motivo de la excepción/)
    const closed = await capa.step("jefa", perms, { toStatus: "closed", segregationExceptionReason: "Única persona con el permiso en la faena" }, capa.version)
    expect(closed.status).toBe("closed")
  })

  it("otra persona con capa:close cierra sin excepción", async () => {
    const capa = await capaVerified("jefa")
    const closed = await capa.step("otra", ["prevention:capa:close"], { toStatus: "closed" }, capa.version)
    expect(closed.status).toBe("closed")
  })
})
