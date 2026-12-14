/**
 * Avisos al teléfono de la app del mecánico (AV-5), contra un Postgres de verdad (PGlite con todas las migraciones):
 * revocar la credencial de un dispositivo borra TAMBIÉN su suscripción push, y sólo la de ese teléfono. Reemitir la
 * credencial del mismo teléfono (una renovación) no la toca.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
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

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { deleteMantAppPushForDevice, listPushTargets, upsertPushSubscription } = await import("@/lib/services/push-subscriptions")
const { issueDeviceCredential, revokeDeviceCredential } = await import("@/lib/services/mantencion/device-credentials")

const ENDPOINT_A = "https://fcm.googleapis.com/fcm/send/telefono-a"
const ENDPOINT_B = "https://updates.push.services.mozilla.com/wpush/v2/telefono-b"
const ENDPOINT_C = "https://web.push.apple.com/telefono-c"
const KEYS = { p256dh: "B".repeat(87), auth: "x".repeat(22) }
const sub = (endpoint: string) => ({ endpoint, keys: KEYS })

const rows = () => inMemoryDb.select().from(schema.pushSubscriptions)

describe("revocar la credencial del dispositivo y los avisos al teléfono", () => {
  beforeEach(async () => {
    testGlobal.__db = inMemoryDb
    await inMemoryDb.delete(schema.pushSubscriptions)
    await inMemoryDb.delete(schema.mantDeviceCredentials)
    await inMemoryDb.delete(schema.auditLog)
    await inMemoryDb.delete(schema.users)
    await inMemoryDb.insert(schema.users).values([
      { id: "u-ana", name: "Ana", email: "ana@chome.cl", hashedPassword: "x" },
      { id: "u-beto", name: "Beto", email: "beto@chome.cl", hashedPassword: "x" },
    ])
  })

  afterAll(async () => { await pg.close() })

  it("borra la suscripción de ese teléfono y deja la de la plataforma y la de otro teléfono", async () => {
    const issued = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-2" })
    await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "mant_app", deviceId: "tel-1" })
    await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_B), channel: "mant_app", deviceId: "tel-2" })
    await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_C), channel: "platform" })

    const result = await revokeDeviceCredential({
      credentialId: issued.credentialId,
      actorUserId: "u-beto",
      actor: { userId: "u-beto", isGlobal: true, viewAll: true, worksiteIds: [] },
    })
    expect(result.ok).toBe(true)
    expect((await rows()).map((r) => r.endpoint).sort()).toEqual([ENDPOINT_B, ENDPOINT_C].sort())
  })

  it("una revocación que no procede (fuera de alcance) no borra nada", async () => {
    const issued = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "mant_app", deviceId: "tel-1" })
    const result = await revokeDeviceCredential({
      credentialId: issued.credentialId,
      actorUserId: "u-beto",
      // Sin faenas compartidas con Ana: no alcanza su dispositivo.
      actor: { userId: "u-beto", isGlobal: false, viewAll: false, worksiteIds: ["ws-ajena"] },
    })
    expect(result.ok).toBe(false)
    expect(await rows()).toHaveLength(1)
  })

  it("tras revocar, ese teléfono ya no recibe avisos aunque la fila hubiera quedado", async () => {
    const issued = await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "mant_app", deviceId: "tel-1" })
    expect(await listPushTargets(["u-ana"])).toHaveLength(1)
    // Sólo la credencial (sin el borrado): el teléfono deja de ser destinatario porque su credencial ya no vale.
    await inMemoryDb.update(schema.mantDeviceCredentials).set({ revokedAt: new Date().toISOString() })
    expect(await listPushTargets(["u-ana"])).toHaveLength(0)
    expect(issued.credentialId).toBeTruthy()
  })

  it("reemitir la credencial del mismo teléfono NO borra su suscripción", async () => {
    await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "mant_app", deviceId: "tel-1" })
    await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
    expect(await rows()).toHaveLength(1)
    expect(await listPushTargets(["u-ana"])).toHaveLength(1)
  })

  it("el borrado por dispositivo no toca el teléfono de otra persona", async () => {
    await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "mant_app", deviceId: "tel-1" })
    await upsertPushSubscription({ userId: "u-beto", subscription: sub(ENDPOINT_B), channel: "mant_app", deviceId: "tel-1" })
    await deleteMantAppPushForDevice(inMemoryDb, "u-ana", "tel-1")
    expect((await rows()).map((r) => r.userId)).toEqual(["u-beto"])
  })
})
