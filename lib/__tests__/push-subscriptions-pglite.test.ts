/**
 * Web push (AV-4), contra un Postgres de verdad (PGlite con todas las migraciones):
 *
 * - el alta es un upsert por `endpoint` que REASIGNA al usuario (teléfono compartido: queda el último);
 * - la app del mecánico exige el teléfono (`device_id`), y su suscripción vale sólo con la credencial vigente;
 * - sólo las filas de notificación realmente insertadas generan push (el dedupe no).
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

const mocks = vi.hoisted(() => ({
  pushNotice: vi.fn(async (_ids: readonly string[], _notice: unknown) => undefined),
}))

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/push/dispatch", () => ({ pushNotice: mocks.pushNotice }))
vi.mock("@/lib/email/smtp", () => ({
  getAppBaseUrl: () => "https://chome.test",
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
}))
vi.mock("@/lib/services/email-templates", () => ({
  renderTemplate: vi.fn(async (_key: string, data: Record<string, unknown>) => ({ subject: String(data.title), html: "<p></p>" })),
}))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const {
  isPushEndpointOwnedBy, listPushTargets, pushSubscriptionInputSchema,
  removePushSubscription, upsertPushSubscription,
} = await import("@/lib/services/push-subscriptions")
const { issueDeviceCredential } = await import("@/lib/services/mantencion/device-credentials")
const { createNotification, createNotifications } = await import("@/lib/services/notification-create")

const ENDPOINT_A = "https://fcm.googleapis.com/fcm/send/telefono-a"
const ENDPOINT_B = "https://updates.push.services.mozilla.com/wpush/v2/telefono-b"
const ENDPOINT_C = "https://web.push.apple.com/telefono-c"
const KEYS = { p256dh: "B".repeat(87), auth: "x".repeat(22) }
const NEW_KEYS = { p256dh: "C".repeat(87), auth: "y".repeat(22) }
const sub = (endpoint: string, keys = KEYS) => ({ endpoint, keys })

async function insertUser(id: string, isActive = true) {
  await inMemoryDb.insert(schema.users).values({
    id, name: `Usuario ${id}`, email: `${id}@chome.cl`, hashedPassword: "x", isActive,
  })
}

async function rows() {
  return inMemoryDb.select().from(schema.pushSubscriptions)
}

describe("suscripciones de web push", () => {
  beforeEach(async () => {
    testGlobal.__db = inMemoryDb
    mocks.pushNotice.mockClear()
    await inMemoryDb.delete(schema.pushSubscriptions)
    await inMemoryDb.delete(schema.notifications)
    await inMemoryDb.delete(schema.mantDeviceCredentials)
    await inMemoryDb.delete(schema.auditLog)
    await inMemoryDb.delete(schema.users)
    await insertUser("u-ana")
    await insertUser("u-beto")
    await insertUser("u-inactivo", false)
  })

  afterAll(async () => { await pg.close() })

  describe("alta, baja y reasignación", () => {
    it("el alta guarda la suscripción del teléfono", async () => {
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "platform" })
      const [row] = await rows()
      expect(row).toMatchObject({ userId: "u-ana", endpoint: ENDPOINT_A, p256dh: KEYS.p256dh, auth: KEYS.auth, channel: "platform", deviceId: null })
    })

    it("el mismo endpoint de otro usuario REASIGNA la fila: un teléfono compartido queda con el último", async () => {
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "platform" })
      const [first] = await rows()
      await upsertPushSubscription({ userId: "u-beto", subscription: sub(ENDPOINT_A, NEW_KEYS), channel: "platform" })
      const after = await rows()
      expect(after).toHaveLength(1)
      expect(after[0]).toMatchObject({ id: first!.id, userId: "u-beto", p256dh: NEW_KEYS.p256dh, auth: NEW_KEYS.auth })
      expect(await isPushEndpointOwnedBy("u-ana", ENDPOINT_A)).toBe(false)
      expect(await isPushEndpointOwnedBy("u-beto", ENDPOINT_A)).toBe(true)
    })

    it("repetir el alta del mismo usuario no duplica la fila", async () => {
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "platform" })
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "platform" })
      expect(await rows()).toHaveLength(1)
    })

    it("la app del mecánico exige el teléfono, también en la base", async () => {
      await expect(upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "mant_app" })).rejects.toThrow(/teléfono/)
      await expect(inMemoryDb.insert(schema.pushSubscriptions).values({
        id: "x", userId: "u-ana", endpoint: ENDPOINT_B, p256dh: "p", auth: "a", channel: "mant_app",
      })).rejects.toThrow()
    })

    it("la baja sólo borra la suscripción de quien la pide", async () => {
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "platform" })
      expect(await removePushSubscription("u-beto", ENDPOINT_A)).toBe(0)
      expect(await rows()).toHaveLength(1)
      expect(await removePushSubscription("u-ana", ENDPOINT_A)).toBe(1)
      expect(await rows()).toHaveLength(0)
    })

    it("el esquema de entrada rechaza hosts fuera de la lista y llaves mal formadas", () => {
      expect(pushSubscriptionInputSchema.safeParse(sub(ENDPOINT_A)).success).toBe(true)
      expect(pushSubscriptionInputSchema.safeParse(sub("https://evil.example/x")).success).toBe(false)
      expect(pushSubscriptionInputSchema.safeParse(sub(ENDPOINT_A, { p256dh: "corta", auth: KEYS.auth })).success).toBe(false)
      expect(pushSubscriptionInputSchema.safeParse({ ...sub(ENDPOINT_A), extra: true }).success).toBe(false)
    })
  })

  describe("a quién se le envía", () => {
    it("sólo a cuentas activas", async () => {
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "platform" })
      await upsertPushSubscription({ userId: "u-inactivo", subscription: sub(ENDPOINT_B), channel: "platform" })
      const targets = await listPushTargets(["u-ana", "u-inactivo", "u-beto"])
      expect(targets.map((t) => t.userId)).toEqual(["u-ana"])
      expect(targets[0]).toMatchObject({ endpoint: ENDPOINT_A, channel: "platform" })
    })

    it("la suscripción de la app del mecánico vale sólo con su credencial de dispositivo vigente", async () => {
      await issueDeviceCredential({ userId: "u-ana", deviceId: "tel-1" })
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_A), channel: "mant_app", deviceId: "tel-1" })
      // Sin credencial para ese teléfono: no hay a quién avisarle.
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_B), channel: "mant_app", deviceId: "tel-sin-credencial" })
      // La de la plataforma no depende de credenciales.
      await upsertPushSubscription({ userId: "u-ana", subscription: sub(ENDPOINT_C), channel: "platform" })

      expect((await listPushTargets(["u-ana"])).map((t) => t.endpoint).sort()).toEqual([ENDPOINT_A, ENDPOINT_C].sort())

      // Credencial vencida: tampoco.
      await inMemoryDb.update(schema.mantDeviceCredentials).set({ expiresAt: "2020-01-01T00:00:00.000Z" })
      expect((await listPushTargets(["u-ana"])).map((t) => t.endpoint)).toEqual([ENDPOINT_C])
    })
  })

  describe("sólo las filas realmente insertadas generan push", () => {
    const base = { type: "ppa_stopped" as const, title: "PPA detenido: requiere revisión", body: "Revisa.", entityHref: "/prevencion/ppa/1", push: "ppa_stopped" as const }

    it("createNotifications: el dedupe que descarta a un destinatario también le quita el push", async () => {
      await createNotifications(["u-ana"], { ...base, dedupeKey: "ppa:stopped:1" })
      expect(mocks.pushNotice).toHaveBeenCalledTimes(1)
      expect(mocks.pushNotice.mock.calls[0]![0]).toEqual(["u-ana"])
      expect(mocks.pushNotice.mock.calls[0]![1]).toMatchObject({ kind: "ppa_stopped", title: base.title, entityHref: "/prevencion/ppa/1", dedupeKey: "ppa:stopped:1" })

      mocks.pushNotice.mockClear()
      // Ana ya tenía el aviso: sólo Beto recibe fila nueva y push.
      await createNotifications(["u-ana", "u-beto"], { ...base, dedupeKey: "ppa:stopped:1" })
      expect(mocks.pushNotice.mock.calls[0]![0]).toEqual(["u-beto"])

      mocks.pushNotice.mockClear()
      // Nadie nuevo: ni fila ni push.
      await createNotifications(["u-ana", "u-beto"], { ...base, dedupeKey: "ppa:stopped:1" })
      expect(mocks.pushNotice).not.toHaveBeenCalled()
    })

    it("createNotification: la segunda vez con la misma llave no manda push", async () => {
      await createNotification({ userId: "u-ana", ...base, dedupeKey: "ppa:stopped:2" })
      await createNotification({ userId: "u-ana", ...base, dedupeKey: "ppa:stopped:2" })
      expect(mocks.pushNotice).toHaveBeenCalledTimes(1)
      expect(await inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.userId, "u-ana"))).toHaveLength(1)
    })

    it("pushOnly deja el push sólo para esas personas; el resto igual recibe su fila", async () => {
      await createNotifications(["u-ana", "u-beto"], { ...base, dedupeKey: "ot:1", pushOnly: ["u-beto", null, undefined] })
      expect(mocks.pushNotice.mock.calls[0]![0]).toEqual(["u-beto"])
      expect(await inMemoryDb.select().from(schema.notifications)).toHaveLength(2)

      mocks.pushNotice.mockClear()
      await createNotifications(["u-ana"], { ...base, dedupeKey: "ot:2", pushOnly: [null] })
      expect(mocks.pushNotice).not.toHaveBeenCalled()
    })

    it("un aviso sin `push` no toca el canal del teléfono", async () => {
      await createNotifications(["u-ana"], { type: "ppa_stopped", title: "x", dedupeKey: "k1" })
      await createNotification({ userId: "u-ana", type: "ppa_stopped", title: "y", dedupeKey: "k2" })
      expect(mocks.pushNotice).not.toHaveBeenCalled()
    })
  })
})
