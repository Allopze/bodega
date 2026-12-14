/**
 * IC-5 (D43, M17): el responsable que el formulario propone al derivar una CAPA sale de la MISMA lista que AR-1 arma en
 * el servidor (`listAssignableCapaUsers` → `listWorksiteAssignableUsers`, con `canAct` por permiso real en la faena), no de
 * una segunda consulta: quien ejecutó la inspección si puede cumplirla y no es quien deriva; si no, el único candidato;
 * si no, ninguno.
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

const { listAssignableCapaUsers } = await import("@/lib/services/prevention-capa")
const { suggestCapaResponsible } = await import("@/lib/prevention/capa")

const WS_A = "ws-icr-a"
const WS_B = "ws-icr-b"
const WS_C = "ws-icr-c"
const SCOPE = { mode: "some", ids: [WS_A, WS_B, WS_C] } as WorksiteScope
const VIEW = ["prevention:capa:view"]

const EJECUTOR = "icr-ejecutor"
const REVISOR = "icr-revisor"
const LECTOR = "icr-lector"
const UNICO = "icr-unico"
const LECTOR_B = "icr-lector-b"
const LECTOR_C = "icr-lector-c"

const lista = (worksiteId: string) => listAssignableCapaUsers({ worksiteId, scope: SCOPE, permissions: VIEW, context: { sourceType: "inspection", sourceId: "run-inexistente" } })

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena A", code: "ICRA", isActive: true },
    { id: WS_B, name: "Faena B", code: "ICRB", isActive: true },
    { id: WS_C, name: "Faena C", code: "ICRC", isActive: true },
  ])
  await testDb.insert(schema.users).values([
    [EJECUTOR, "Eva Ejecutora"], [REVISOR, "Rodrigo Revisor"], [LECTOR, "Lucía Lectora"],
    [UNICO, "Ulises Único"], [LECTOR_B, "Laura Lectora"], [LECTOR_C, "Lino Lector"],
  ].map(([id, name]) => ({ id: id!, name: name!, email: `${id}@icr.cl`, hashedPassword: "x", isActive: true })))
  await testDb.insert(schema.permissions).values([
    { id: "perm-icr-view", name: "prevention:capa:view", module: "prevention" },
    { id: "perm-icr-complete", name: "prevention:capa:complete", module: "prevention" },
  ])
  await testDb.insert(schema.roles).values([
    { id: "role-icr-cumple", name: "icr_cumple", label: "Cumple CAPA", isGlobal: false },
    { id: "role-icr-lee", name: "icr_lee", label: "Lee CAPA", isGlobal: false },
  ])
  await testDb.insert(schema.rolePermissions).values([
    { roleId: "role-icr-cumple", permissionId: "perm-icr-view" },
    { roleId: "role-icr-cumple", permissionId: "perm-icr-complete" },
    { roleId: "role-icr-lee", permissionId: "perm-icr-view" },
  ])
  await testDb.insert(schema.userRoles).values([
    { userId: EJECUTOR, roleId: "role-icr-cumple" },
    { userId: REVISOR, roleId: "role-icr-cumple" },
    { userId: UNICO, roleId: "role-icr-cumple" },
    { userId: LECTOR, roleId: "role-icr-lee" },
    { userId: LECTOR_B, roleId: "role-icr-lee" },
    { userId: LECTOR_C, roleId: "role-icr-lee" },
  ])
  await testDb.insert(schema.worksiteUsers).values([
    { userId: EJECUTOR, worksiteId: WS_A }, { userId: REVISOR, worksiteId: WS_A }, { userId: LECTOR, worksiteId: WS_A },
    { userId: UNICO, worksiteId: WS_B }, { userId: LECTOR_B, worksiteId: WS_B },
    { userId: LECTOR_C, worksiteId: WS_C },
  ])
})

describe("IC-5 (D43): el responsable sugerido sale de la lista de quienes pueden cumplir la CAPA", () => {
  it("la lista marca a quien puede cumplirla y deja al final a quien solo lee", async () => {
    const usuarios = await lista(WS_A)
    expect(usuarios.map((item) => [item.id, item.canAct])).toEqual([[EJECUTOR, true], [REVISOR, true], [LECTOR, false]])
  })

  it("propone a quien ejecutó la inspección cuando puede cumplirla y no es quien deriva", async () => {
    const usuarios = await lista(WS_A)
    expect(suggestCapaResponsible({ assignees: usuarios, executorUserId: EJECUTOR, deriverUserId: REVISOR }))
      .toMatchObject({ id: EJECUTOR, reason: "executor" })
  })

  it("si quien ejecutó es quien deriva, propone al único otro candidato", async () => {
    const usuarios = await lista(WS_A)
    expect(suggestCapaResponsible({ assignees: usuarios, executorUserId: EJECUTOR, deriverUserId: EJECUTOR }))
      .toMatchObject({ id: REVISOR, reason: "only_candidate" })
  })

  it("un ejecutor que solo lee no se propone; con una sola persona que cumple, esa es el único candidato", async () => {
    const usuarios = await lista(WS_B)
    expect(usuarios.map((item) => [item.id, item.canAct])).toEqual([[UNICO, true], [LECTOR_B, false]])
    expect(suggestCapaResponsible({ assignees: usuarios, executorUserId: LECTOR_B, deriverUserId: "otra-persona" }))
      .toMatchObject({ id: UNICO, reason: "only_candidate" })
  })

  it("con dos que pueden y sin ejecutor entre ellos, no se propone a nadie", async () => {
    const usuarios = await lista(WS_A)
    expect(suggestCapaResponsible({ assignees: usuarios, executorUserId: LECTOR, deriverUserId: "otra-persona" })).toBeNull()
  })

  it("si nadie de la faena puede cumplirla, no se propone a nadie y la lista lo dice", async () => {
    const usuarios = await lista(WS_C)
    expect(usuarios.map((item) => item.canAct)).toEqual([false])
    expect(suggestCapaResponsible({ assignees: usuarios, executorUserId: LECTOR_C })).toBeNull()
  })
})
