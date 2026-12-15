/**
 * Renovación deslizante de la credencial del teléfono (M11), contra un Postgres de verdad (PGlite con todas las migraciones):
 * una credencial viva a la que le quedan menos de 7 días recibe otros 30, con el mismo token y la misma fecha de emisión; una
 * revocada o vencida NUNCA se renueva, ni aunque la renovación y la revocación corran a la vez; y cada renovación queda en la
 * bitácora.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

await pg.exec("set time zone 'UTC'")
await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const {
  DEVICE_CREDENTIAL_DAYS, DEVICE_RENEW_WINDOW_DAYS, authenticateDeviceToken, issueDeviceCredential, renewDeviceCredential, revokeDeviceCredential,
} = await import("@/lib/services/mantencion/device-credentials")

const DAY = 86_400_000
const GLOBAL_ACTOR = { userId: "u-jefe", isGlobal: true, viewAll: true, worksiteIds: [] as string[] }

const credential = async (id: string) => (await inMemoryDb.select().from(schema.mantDeviceCredentials).where(eq(schema.mantDeviceCredentials.id, id)))[0]!
const setExpiry = (id: string, expiresAt: Date) => inMemoryDb.update(schema.mantDeviceCredentials).set({ expiresAt: expiresAt.toISOString() }).where(eq(schema.mantDeviceCredentials.id, id))
const renewals = async () => (await inMemoryDb.select().from(schema.auditLog)).filter((row) => row.action === "update" && row.entityType === "mant_device_credential")

describe("renovación deslizante de la credencial del dispositivo (M11)", () => {
  beforeEach(async () => {
    testGlobal.__db = inMemoryDb
    await inMemoryDb.delete(schema.mantDeviceCredentials)
    await inMemoryDb.delete(schema.auditLog)
    await inMemoryDb.delete(schema.users)
    await inMemoryDb.insert(schema.users).values([
      { id: "u-ana", name: "Ana", email: "ana@chome.cl", hashedPassword: "x" },
      { id: "u-jefe", name: "Jefe", email: "jefe@chome.cl", hashedPassword: "x" },
    ])
  })

  afterAll(async () => { await pg.close() })

  it("con menos de 7 días de vida suma otros 30, con el mismo token y la misma fecha de emisión, y lo deja en la bitácora", async () => {
    const issued = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    await setExpiry(issued.credentialId, new Date(Date.now() + 3 * DAY))
    const before = await credential(issued.credentialId)

    const result = await renewDeviceCredential(issued.credentialId, { actorEmail: "ana@chome.cl" })
    expect(result).toMatchObject({ renewed: true })
    const expectedMs = Date.now() + DEVICE_CREDENTIAL_DAYS * DAY
    expect(Math.abs(Date.parse(result!.expiresAt) - expectedMs)).toBeLessThan(60_000)

    const after = await credential(issued.credentialId)
    expect(Date.parse(after.expiresAt)).toBe(Date.parse(result!.expiresAt))
    expect(after.createdAt).toBe(before.createdAt)
    expect(after.tokenHash).toBe(before.tokenHash)
    expect(after.revokedAt).toBeNull()
    // El mismo token sigue autenticando.
    expect(await authenticateDeviceToken(issued.token)).toMatchObject({ credentialId: issued.credentialId, userId: "u-ana" })

    const [audit] = await renewals()
    expect(audit).toMatchObject({ userId: "u-ana", userEmail: "ana@chome.cl", entityId: issued.credentialId, entityCode: "tel-1" })
    expect(JSON.parse(audit!.oldState!)).toEqual({ expiresAt: new Date(before.expiresAt).toISOString() })
    expect(JSON.parse(audit!.newState!)).toEqual({ expiresAt: result!.expiresAt })
  })

  it("con 7 días o más no escribe nada y devuelve la fecha vigente", async () => {
    const issued = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    const now = Date.now()
    // Justo en el borde (7 días exactos): todavía no.
    await setExpiry(issued.credentialId, new Date(now + DEVICE_RENEW_WINDOW_DAYS * DAY))
    const before = await credential(issued.credentialId)
    const result = await renewDeviceCredential(issued.credentialId, { now })
    expect(result).toEqual({ expiresAt: new Date(before.expiresAt).toISOString(), renewed: false })
    expect(await credential(issued.credentialId)).toEqual(before)
    expect(await renewals()).toHaveLength(0)
  })

  it("una credencial revocada nunca se renueva, aunque le queden pocos días", async () => {
    const issued = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    await setExpiry(issued.credentialId, new Date(Date.now() + 2 * DAY))
    const revoked = await revokeDeviceCredential({ credentialId: issued.credentialId, actorUserId: "u-jefe", actor: GLOBAL_ACTOR })
    expect(revoked.ok).toBe(true)
    const before = await credential(issued.credentialId)

    expect(await renewDeviceCredential(issued.credentialId)).toBeNull()
    expect(await credential(issued.credentialId)).toEqual(before)
    expect(await authenticateDeviceToken(issued.token)).toBeNull()
    expect(await renewals()).toHaveLength(0)
  })

  it("una credencial ya vencida o inexistente no se renueva: hay que entrar de nuevo", async () => {
    const issued = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    await setExpiry(issued.credentialId, new Date(Date.now() - 60_000))
    const before = await credential(issued.credentialId)
    expect(await renewDeviceCredential(issued.credentialId)).toBeNull()
    expect(await credential(issued.credentialId)).toEqual(before)
    expect(await renewDeviceCredential("cred-que-no-existe")).toBeNull()
    expect(await renewals()).toHaveLength(0)
  })

  it("la reemplazada por otra emisión del mismo teléfono (revocada sin autor) tampoco se renueva; la nueva sí", async () => {
    const first = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    const second = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    await setExpiry(first.credentialId, new Date(Date.now() + 2 * DAY))
    await setExpiry(second.credentialId, new Date(Date.now() + 2 * DAY))
    expect(await renewDeviceCredential(first.credentialId)).toBeNull()
    expect(await renewDeviceCredential(second.credentialId)).toMatchObject({ renewed: true })
  })

  it("renueva sólo la credencial que pide, no las de otros teléfonos de la misma persona", async () => {
    const one = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    const two = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-2" })
    await setExpiry(one.credentialId, new Date(Date.now() + 2 * DAY))
    await setExpiry(two.credentialId, new Date(Date.now() + 2 * DAY))
    const twoBefore = await credential(two.credentialId)
    await renewDeviceCredential(one.credentialId)
    expect(await credential(two.credentialId)).toEqual(twoBefore)
  })

  it("renovar y revocar a la vez: la credencial queda revocada y su token ya no autentica, gane quien gane", async () => {
    for (let round = 0; round < 5; round++) {
      const issued = await issueDeviceCredential({ userId: "u-ana", deviceId: `tel-carrera-${round}` })
      await setExpiry(issued.credentialId, new Date(Date.now() + 2 * DAY))
      const [renewed, revoked] = await Promise.all([
        renewDeviceCredential(issued.credentialId),
        revokeDeviceCredential({ credentialId: issued.credentialId, actorUserId: "u-jefe", actor: GLOBAL_ACTOR }),
      ])
      expect(revoked.ok).toBe(true)
      // O la renovación se adelantó (y la revocación la dejó revocada), o llegó después y no renovó.
      expect(renewed === null || renewed.renewed).toBe(true)
      expect((await credential(issued.credentialId)).revokedAt).not.toBeNull()
      expect(await authenticateDeviceToken(issued.token)).toBeNull()
      // Revocada, ya no hay renovación posible.
      expect(await renewDeviceCredential(issued.credentialId)).toBeNull()
    }
  })
})
