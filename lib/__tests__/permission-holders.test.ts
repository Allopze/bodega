/**
 * `listPermissionHolders` (patrón 8 de la auditoría de Prevención 2026-12-09):
 * dice quién puede aprobar para que una cola no quede trabada sin explicación.
 * PGlite: la resolución de roles, permisos directos, usuarios activos y alcance
 * por faena es SQL real.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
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

const PERMISSION = "test-holders:thing:approve"

beforeEach(async () => {
  await inMemoryDb.delete(schema.userPermissions)
  await inMemoryDb.delete(schema.userRoles)
  await inMemoryDb.delete(schema.rolePermissions)
  await inMemoryDb.delete(schema.worksiteUsers)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.delete(schema.roles)
  await inMemoryDb.delete(schema.permissions)
  await inMemoryDb.delete(schema.worksites)

  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-1", name: "Faena A", code: "FA", isActive: true },
    { id: "ws-2", name: "Faena B", code: "FB", isActive: true },
  ])
  await inMemoryDb.insert(schema.permissions).values({ id: "perm-t", name: PERMISSION, module: "test", description: "Aprobar la cosa" })
  await inMemoryDb.insert(schema.roles).values([
    { id: "role-faena", name: "aprobador_faena", label: "Aprobador de faena", isGlobal: false },
    { id: "role-global", name: "aprobador_global", label: "Aprobador global", isGlobal: true },
  ])
  await inMemoryDb.insert(schema.rolePermissions).values([
    { roleId: "role-faena", permissionId: "perm-t" },
    { roleId: "role-global", permissionId: "perm-t" },
  ])
  await inMemoryDb.insert(schema.users).values([
    { id: "u-ana", name: "Ana Pérez", email: "ana@example.test", hashedPassword: "x" },
    { id: "u-luis", name: "Luis Soto", email: "luis@example.test", hashedPassword: "x" },
    { id: "u-inactivo", name: "Inés Inactiva", email: "ines@example.test", hashedPassword: "x", isActive: false },
    { id: "u-sin", name: "Sin Permiso", email: "sin@example.test", hashedPassword: "x" },
  ])
})

async function grantRole(userId: string, roleId: string) {
  await inMemoryDb.insert(schema.userRoles).values({ userId, roleId })
}

describe("listPermissionHolders", () => {
  it("lista por nombre a quienes tienen el permiso, sin inactivos ni quien no lo tiene", async () => {
    await grantRole("u-ana", "role-global")
    await grantRole("u-luis", "role-faena")
    await grantRole("u-inactivo", "role-global")
    const { listPermissionHolders } = await import("@/lib/services/permission-holders")

    const result = await listPermissionHolders({ permission: PERMISSION })

    expect(result.holders.map((holder) => holder.name)).toEqual(["Ana Pérez", "Luis Soto"])
    expect(result.othersCount).toBe(2)
    expect(result.permissionDescription).toBeNull() // no está en el manifest
  })

  it("también cuenta el permiso asignado directamente a la persona", async () => {
    await inMemoryDb.insert(schema.userPermissions).values({ userId: "u-luis", permissionId: "perm-t" })
    const { listPermissionHolders } = await import("@/lib/services/permission-holders")

    const result = await listPermissionHolders({ permission: PERMISSION })

    expect(result.holders.map((holder) => holder.id)).toEqual(["u-luis"])
  })

  it("excluye a quien mira: si sólo él lo tiene, nadie más puede aprobar", async () => {
    await grantRole("u-ana", "role-global")
    const { listPermissionHolders } = await import("@/lib/services/permission-holders")

    const result = await listPermissionHolders({ permission: PERMISSION, excludeUserId: "u-ana" })

    expect(result.holders).toEqual([])
    expect(result.othersCount).toBe(0)
  })

  // PL-1 (F33): la paridad de una plantilla la declara alguien distinto de su autor, aunque el autor sí tenga el permiso.
  it("excluir a una persona concreta (el autor) deja su permiso fuera del conteo y lo declara", async () => {
    await grantRole("u-ana", "role-global")
    const { listPermissionHolders } = await import("@/lib/services/permission-holders")

    const soloElAutor = await listPermissionHolders({ permission: PERMISSION, excludeUserIds: ["u-ana"] })
    expect(soloElAutor.holders).toEqual([])
    expect(soloElAutor.othersCount).toBe(0)
    expect(soloElAutor.excludedCount).toBe(1)

    await grantRole("u-luis", "role-faena")
    const conSegundo = await listPermissionHolders({ permission: PERMISSION, excludeUserIds: ["u-ana"] })
    expect(conSegundo.holders.map((holder) => holder.name)).toEqual(["Luis Soto"])
    expect(conSegundo.othersCount).toBe(1)
  })

  it("con faena, cuentan quienes la tienen asignada o un rol global", async () => {
    await grantRole("u-ana", "role-faena")
    await grantRole("u-luis", "role-faena")
    await inMemoryDb.insert(schema.worksiteUsers).values({ userId: "u-ana", worksiteId: "ws-1" })
    await inMemoryDb.insert(schema.worksiteUsers).values({ userId: "u-luis", worksiteId: "ws-2" })
    const { listPermissionHolders } = await import("@/lib/services/permission-holders")

    const ws1 = await listPermissionHolders({ permission: PERMISSION, worksiteId: "ws-1" })
    expect(ws1.holders.map((holder) => holder.name)).toEqual(["Ana Pérez"])

    await grantRole("u-sin", "role-global")
    const withGlobal = await listPermissionHolders({ permission: PERMISSION, worksiteId: "ws-1" })
    expect(withGlobal.holders.map((holder) => holder.name)).toEqual(["Ana Pérez", "Sin Permiso"])
  })

  it("un permiso que nadie tiene o que no existe da cero", async () => {
    const { listPermissionHolders } = await import("@/lib/services/permission-holders")

    expect((await listPermissionHolders({ permission: PERMISSION })).othersCount).toBe(0)
    expect((await listPermissionHolders({ permission: "no:existe" })).holders).toEqual([])
  })

  it("el límite acota los nombres pero no el conteo", async () => {
    await grantRole("u-ana", "role-global")
    await grantRole("u-luis", "role-global")
    const { listPermissionHolders } = await import("@/lib/services/permission-holders")

    const result = await listPermissionHolders({ permission: PERMISSION, limit: 1 })

    expect(result.holders).toHaveLength(1)
    expect(result.othersCount).toBe(2)
  })
})

describe("listNoticeOwnerNames", () => {
  // AR-7: la ficha de una CAPA verificada nombra a quien recibe el aviso de cierre (`capa_close`, local primero),
  // no a todos los que tienen el permiso.
  beforeEach(async () => {
    await inMemoryDb.insert(schema.permissions).values({ id: "perm-capa-close", name: "prevention:capa:close", module: "prevention", description: "Cerrar CAPA" })
    await inMemoryDb.insert(schema.rolePermissions).values([
      { roleId: "role-faena", permissionId: "perm-capa-close" },
      { roleId: "role-global", permissionId: "perm-capa-close" },
    ])
  })

  it("con titulares locales nombra sólo a esos: el global no recibe el aviso", async () => {
    await grantRole("u-ana", "role-faena")
    await inMemoryDb.insert(schema.worksiteUsers).values({ userId: "u-ana", worksiteId: "ws-1" })
    await grantRole("u-luis", "role-global")
    const { listNoticeOwnerNames } = await import("@/lib/services/permission-holders")

    expect(await listNoticeOwnerNames({ rule: "capa_close", worksiteId: "ws-1" })).toEqual(["Ana Pérez"])
    // `listPermissionHolders` junta ambos: es justo lo que la ficha no debe decir.
    const { listPermissionHolders } = await import("@/lib/services/permission-holders")
    const all = await listPermissionHolders({ permission: "prevention:capa:close", worksiteId: "ws-1" })
    expect(all.holders.map((holder) => holder.name)).toEqual(["Ana Pérez", "Luis Soto"])
  })

  it("sin titulares locales escala a los globales", async () => {
    await grantRole("u-luis", "role-global")
    const { listNoticeOwnerNames } = await import("@/lib/services/permission-holders")

    expect(await listNoticeOwnerNames({ rule: "capa_close", worksiteId: "ws-1" })).toEqual(["Luis Soto"])
  })

  it("excluye a quien mira y a quien verificó, sin inactivos, y no sube de nivel por excluir", async () => {
    await grantRole("u-ana", "role-faena")
    await grantRole("u-sin", "role-faena")
    await grantRole("u-inactivo", "role-faena")
    for (const userId of ["u-ana", "u-sin", "u-inactivo"]) await inMemoryDb.insert(schema.worksiteUsers).values({ userId, worksiteId: "ws-1" })
    await grantRole("u-luis", "role-global")
    const { listNoticeOwnerNames } = await import("@/lib/services/permission-holders")

    expect(await listNoticeOwnerNames({ rule: "capa_close", worksiteId: "ws-1", exclude: ["u-ana", null] })).toEqual(["Sin Permiso"])
    expect(await listNoticeOwnerNames({ rule: "capa_close", worksiteId: "ws-1", exclude: ["u-ana", "u-sin"] })).toEqual([])
  })
})
