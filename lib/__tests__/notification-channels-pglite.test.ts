/**
 * Canal y dueños de los avisos de traspaso (B-AV): quién tiene la app conectada, quién es el dueño
 * de una faena para un permiso y la resolución de varios permisos a la vez.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error — PGlite es compatible en ejecución
testGlobal.__db = inMemoryDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { resolveAppConnections, resolveAppStates } = await import("@/lib/services/notification-channels")
const { resolveWorksiteOwners } = await import("@/lib/services/notification-owners")
const { getUserIdsWithPermissionsForWorksite } = await import("@/lib/services/notification-targeting")

const now = new Date().toISOString()
const user = (id: string) => ({ id, name: id, email: `${id}@chome.cl`, hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now })
const future = new Date(Date.now() + 86_400_000).toISOString()
const past = new Date(Date.now() - 86_400_000).toISOString()

beforeAll(async () => {
  const db = inMemoryDb
  await db.insert(schema.users).values(["mec", "mec-vencido", "mec-revocado", "sin-app", "jefe", "adminc", "admin", "global"].map(user))
  await db.insert(schema.worksites).values([
    { id: "A", name: "Faena A", code: "A" },
    { id: "B", name: "Faena B", code: "B" },
  ] as never)
  await db.insert(schema.permissions).values([
    { id: "p-manage", name: "mant:ot:manage", description: null, module: "mantencion" },
    { id: "p-receive", name: "mant:ot:receive", description: null, module: "mantencion" },
  ])
  await db.insert(schema.roles).values([
    { id: "r-jefe", name: "jefe_mantencion", label: "Jefe", isGlobal: false },
    { id: "r-global", name: "jefe_global", label: "Global", isGlobal: true },
    { id: "r-admin", name: "administrador", label: "Admin", isGlobal: true },
  ])
  await db.insert(schema.rolePermissions).values([
    { roleId: "r-jefe", permissionId: "p-manage" }, { roleId: "r-jefe", permissionId: "p-receive" },
    { roleId: "r-global", permissionId: "p-manage" },
    { roleId: "r-admin", permissionId: "p-manage" },
  ])
  await db.insert(schema.userRoles).values([
    { userId: "jefe", roleId: "r-jefe" }, { userId: "adminc", roleId: "r-jefe" },
    { userId: "global", roleId: "r-global" }, { userId: "admin", roleId: "r-admin" },
  ])
  await db.insert(schema.worksiteUsers).values([{ userId: "jefe", worksiteId: "A" }, { userId: "adminc", worksiteId: "B" }] as never)
  await db.insert(schema.mantDeviceCredentials).values([
    { id: "c1", userId: "mec", deviceId: "d", tokenHash: "h1", expiresAt: future },
    { id: "c2", userId: "mec-vencido", deviceId: "d", tokenHash: "h2", expiresAt: past },
    { id: "c3", userId: "mec-revocado", deviceId: "d", tokenHash: "h3", expiresAt: future, revokedAt: now },
  ])
})
afterAll(async () => { await pg.close() })

describe("resolveAppConnections", () => {
  it("sólo cuenta credenciales vigentes", async () => {
    expect([...await resolveAppConnections(["mec", "mec-vencido", "mec-revocado", "sin-app"])]).toEqual(["mec"])
    expect((await resolveAppConnections([])).size).toBe(0)
  })
})

describe("resolveAppStates (AV-7)", () => {
  it("dice, por persona, si la app está conectada y cuándo sincronizó por última vez: sale de la misma vigencia que resolveAppConnections", async () => {
    const used = new Date(Date.now() - 3 * 86_400_000).toISOString()
    const usedMore = new Date(Date.now() - 86_400_000).toISOString()
    await inMemoryDb.insert(schema.mantDeviceCredentials).values([
      { id: "c4", userId: "mec", deviceId: "d2", tokenHash: "h4", expiresAt: future, lastUsedAt: used },
      { id: "c5", userId: "mec", deviceId: "d3", tokenHash: "h5", expiresAt: future, lastUsedAt: usedMore },
      // Un teléfono revocado que sincronizó hace poco no cuenta: la orden ya no le llega a esa app.
      { id: "c6", userId: "mec-revocado", deviceId: "d2", tokenHash: "h6", expiresAt: future, revokedAt: now, lastUsedAt: now },
    ])
    const ids = ["mec", "mec-vencido", "mec-revocado", "sin-app"]
    const states = await resolveAppStates(ids)
    // Con dos teléfonos vigentes, la última conexión es la más reciente; la de `c1` nunca sincronizó.
    expect(states.get("mec")).toEqual({ connected: true, lastUsedAt: new Date(usedMore).toISOString() })
    expect(states.get("mec-vencido")).toEqual({ connected: false, lastUsedAt: null })
    expect(states.get("mec-revocado")).toEqual({ connected: false, lastUsedAt: null })
    expect(states.get("sin-app")).toEqual({ connected: false, lastUsedAt: null })
    // «Conectada» es exactamente lo que dice resolveAppConnections.
    expect([...await resolveAppConnections(ids)].sort()).toEqual(ids.filter((id) => states.get(id)!.connected).sort())
    expect((await resolveAppStates([])).size).toBe(0)
  })

  it("una credencial vigente que todavía no sincronizó está conectada y sin fecha", async () => {
    await inMemoryDb.insert(schema.users).values(["mec-nuevo"].map(user))
    await inMemoryDb.insert(schema.mantDeviceCredentials).values({ id: "c7", userId: "mec-nuevo", deviceId: "d", tokenHash: "h7", expiresAt: future })
    expect((await resolveAppStates(["mec-nuevo"])).get("mec-nuevo")).toEqual({ connected: true, lastUsedAt: null })
  })
})

describe("resolveWorksiteOwners con la base", () => {
  it("el dueño de la faena es su jefe local; el global y el administrador sólo cuentan si no hay local", async () => {
    expect(await resolveWorksiteOwners("ot_manage", "A")).toEqual(["jefe"])
    expect(await resolveWorksiteOwners("ot_manage", "B")).toEqual(["adminc"])
    expect(await resolveWorksiteOwners("ot_manage", "A", { exclude: ["jefe"] })).toEqual([])
  })
  it("sin local en la faena sube al global y no al administrador", async () => {
    await inMemoryDb.insert(schema.worksites).values({ id: "C", name: "Faena C", code: "C" } as never)
    expect(await resolveWorksiteOwners("ot_manage", "C")).toEqual(["global"])
  })
})

describe("getUserIdsWithPermissionsForWorksite", () => {
  it("une los permisos sin duplicar", async () => {
    const ids = await getUserIdsWithPermissionsForWorksite(["mant:ot:manage", "mant:ot:receive"], "A")
    expect([...ids].sort()).toEqual(["admin", "global", "jefe"])
  })
})
