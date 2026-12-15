import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

/*
 * F106: «sólo del comité» sale de los permisos reales, no de una lista de roles. El rol `cphs` trae `investigate` de fábrica,
 * pero `jefe_terreno` y `supervisor_terreno` también investigan con su propio rol: quien tiene `cphs` y alguno de ellos
 * (o un permiso directo, o triage, o revisión de calidad) trabaja el expediente y no es «sólo del comité».
 * La cola de Mis pendientes, el aviso «Te toca» y la ficha del incidente usan esta misma regla.
 */

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite compatibility
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

import { isCommitteeOnlyUser, listCommitteeOnlyUserIds } from "@/lib/services/incident-committee-only"

const INVESTIGATE = "prevention:incidents:investigate"
const TRIAGE = "prevention:incidents:triage"
const QUALITY = "prevention:incidents:review_quality"
const VIEW = "prevention:incidents:view"

const ROLE_GRANTS: Record<string, string[]> = {
  // Como en `modules/prevention/manifest.ts`: el comité, la jefatura de terreno y la supervisión investigan; el comité además convoca.
  cphs: [VIEW, INVESTIGATE, "prevention:cphs:manage"],
  jefe_terreno: [VIEW, INVESTIGATE],
  supervisor_terreno: [VIEW, INVESTIGATE],
  solo_triage: [VIEW, TRIAGE],
  solo_calidad: [VIEW, QUALITY],
  solo_lectura: [VIEW],
}

const USERS = {
  soloComite: { roles: ["cphs"] },
  comiteYSupervisor: { roles: ["cphs", "supervisor_terreno"] },
  comiteYJefe: { roles: ["cphs", "jefe_terreno"] },
  comiteConTriage: { roles: ["cphs", "solo_triage"] },
  comiteConCalidad: { roles: ["cphs", "solo_calidad"] },
  comiteYLectura: { roles: ["cphs", "solo_lectura"] },
  comiteConPermisoDirecto: { roles: ["cphs"], direct: [INVESTIGATE] },
  comiteConTriageDirecto: { roles: ["cphs"], direct: [TRIAGE] },
  supervisorSinComite: { roles: ["supervisor_terreno"] },
  sinRoles: { roles: [] as string[] },
  comiteInactivo: { roles: ["cphs"], inactive: true },
} satisfies Record<string, { roles: string[]; direct?: string[]; inactive?: boolean }>
type UserKey = keyof typeof USERS
const id = (key: UserKey) => `u-cm-${key}`

let seeded: Promise<void> | null = null
function seed() {
  seeded ??= (async () => {
    const permissionNames = [...new Set([...Object.values(ROLE_GRANTS).flat(), INVESTIGATE, TRIAGE])]
    await inMemoryDb.insert(schema.permissions).values(permissionNames.map((name, index) => ({ id: `perm-cm-${index}`, name, module: "prevention" }))).onConflictDoNothing()
    const permissionId = new Map((await inMemoryDb.select({ id: schema.permissions.id, name: schema.permissions.name }).from(schema.permissions)).map((row) => [row.name, row.id]))
    await inMemoryDb.insert(schema.roles).values(Object.keys(ROLE_GRANTS).map((name) => ({ id: `role-cm-${name}`, name, label: name }))).onConflictDoNothing()
    const roleId = new Map((await inMemoryDb.select({ id: schema.roles.id, name: schema.roles.name }).from(schema.roles)).map((row) => [row.name, row.id]))
    // `cphs` y otros roles pueden venir sembrados por las migraciones con otros permisos: se parte de lo declarado aquí.
    for (const name of Object.keys(ROLE_GRANTS)) await inMemoryDb.delete(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, roleId.get(name)!))
    await inMemoryDb.insert(schema.rolePermissions).values(Object.entries(ROLE_GRANTS).flatMap(([name, grants]) =>
      grants.map((permission) => ({ roleId: roleId.get(name)!, permissionId: permissionId.get(permission)! }))))
    const entries = Object.entries(USERS) as Array<[UserKey, { roles: string[]; direct?: string[]; inactive?: boolean }]>
    await inMemoryDb.insert(schema.users).values(entries.map(([key, user]) => ({
      id: id(key), name: key, email: `${key}@example.test`, hashedPassword: "x", isActive: !user.inactive,
    })))
    await inMemoryDb.insert(schema.userRoles).values(entries.flatMap(([key, user]) => user.roles.map((role) => ({ userId: id(key), roleId: roleId.get(role)! }))))
    await inMemoryDb.insert(schema.userPermissions).values(entries.flatMap(([key, user]) => (user.direct ?? []).map((permission) => ({ userId: id(key), permissionId: permissionId.get(permission)! }))))
  })()
  return seeded
}

describe("F106: quién es sólo del comité", () => {
  it("el rol cphs a secas sí, también con un rol que no investiga ni clasifica", async () => {
    await seed()
    expect(await isCommitteeOnlyUser(id("soloComite"))).toBe(true)
    expect(await isCommitteeOnlyUser(id("comiteYLectura"))).toBe(true)
  })

  it("quien investiga por otro rol (supervisor_terreno, jefe_terreno) o por un permiso directo no lo es", async () => {
    await seed()
    expect(await isCommitteeOnlyUser(id("comiteYSupervisor"))).toBe(false)
    expect(await isCommitteeOnlyUser(id("comiteYJefe"))).toBe(false)
    expect(await isCommitteeOnlyUser(id("comiteConPermisoDirecto"))).toBe(false)
  })

  it("quien además clasifica o revisa la calidad (por rol o por permiso directo) tampoco", async () => {
    await seed()
    expect(await isCommitteeOnlyUser(id("comiteConTriage"))).toBe(false)
    expect(await isCommitteeOnlyUser(id("comiteConCalidad"))).toBe(false)
    expect(await isCommitteeOnlyUser(id("comiteConTriageDirecto"))).toBe(false)
  })

  it("sin el rol cphs no aplica", async () => {
    await seed()
    expect(await isCommitteeOnlyUser(id("supervisorSinComite"))).toBe(false)
    expect(await isCommitteeOnlyUser(id("sinRoles"))).toBe(false)
    expect(await isCommitteeOnlyUser("u-no-existe")).toBe(false)
  })

  it("la lista (la del aviso) trae exactamente a los activos que lo son", async () => {
    await seed()
    expect((await listCommitteeOnlyUserIds()).sort()).toEqual([id("soloComite"), id("comiteYLectura")].sort())
  })
})
