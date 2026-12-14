import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  session: { user: { id: "u-ana" } } as { user: { id: string } } | null,
  configured: true,
  isOwnedBy: vi.fn(async (_userId: string, _endpoint: string) => false),
  upsert: vi.fn(async (_input: unknown) => undefined),
  remove: vi.fn(async (_userId: string, _endpoint: string) => 1),
  limit: { allowed: true },
}))

vi.mock("@/lib/auth/can", () => ({
  requireAuth: vi.fn(async () => {
    if (!mocks.session) throw new Error("Unauthorized: not authenticated")
    return mocks.session
  }),
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/services/notifications", () => ({ markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn() }))
vi.mock("@/lib/push/webpush", () => ({
  isPushConfigured: () => mocks.configured,
  getVapidPublicKey: () => (mocks.configured ? "clave-publica" : null),
}))
vi.mock("@/lib/services/push-subscriptions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/push-subscriptions")>()),
  isPushEndpointOwnedBy: mocks.isOwnedBy,
  upsertPushSubscription: mocks.upsert,
  removePushSubscription: mocks.remove,
}))
vi.mock("@/lib/services/rate-limit", () => ({ consumeFixedWindowLimit: vi.fn(async () => mocks.limit) }))

import { getPushStatusAction, subscribePushAction, unsubscribePushAction } from "./actions"

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/mi-navegador"
const SUBSCRIPTION = { endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: "B".repeat(87), auth: "x".repeat(22) } }

describe("avisos al teléfono desde la campana (AV-6)", () => {
  beforeEach(() => {
    mocks.session = { user: { id: "u-ana" } }
    mocks.configured = true
    mocks.limit = { allowed: true }
    mocks.isOwnedBy.mockReset().mockResolvedValue(false)
    mocks.upsert.mockClear()
    mocks.remove.mockClear()
  })

  describe("getPushStatusAction", () => {
    it("dice si el servidor puede enviar y entrega la clave pública", async () => {
      const result = await getPushStatusAction(null)
      expect(result).toEqual({ ok: true, data: { enabled: true, publicKey: "clave-publica", registered: false } })
      expect(mocks.isOwnedBy).not.toHaveBeenCalled()
    })

    it("con el servidor sin claves VAPID: apagado y sin clave", async () => {
      mocks.configured = false
      expect(await getPushStatusAction(ENDPOINT)).toEqual({ ok: true, data: { enabled: false, publicKey: null, registered: false } })
      expect(mocks.isOwnedBy).not.toHaveBeenCalled()
    })

    it("dice si ESTE navegador ya está registrado a nombre de quien pregunta", async () => {
      mocks.isOwnedBy.mockResolvedValue(true)
      const result = await getPushStatusAction(ENDPOINT)
      expect(mocks.isOwnedBy).toHaveBeenCalledWith("u-ana", ENDPOINT)
      expect(result.data?.registered).toBe(true)
    })

    it("sin sesión no entrega nada", async () => {
      mocks.session = null
      const result = await getPushStatusAction(ENDPOINT)
      expect(result.ok).toBe(false)
      expect(result.data).toBeUndefined()
    })
  })

  describe("subscribePushAction", () => {
    it("guarda la suscripción a nombre de quien tiene la sesión, en el canal de la plataforma", async () => {
      const result = await subscribePushAction(SUBSCRIPTION)
      expect(result.ok).toBe(true)
      expect(mocks.upsert).toHaveBeenCalledWith({ userId: "u-ana", subscription: SUBSCRIPTION, channel: "platform" })
    })

    it("rechaza un endpoint fuera de la lista blanca de servicios de push (SSRF)", async () => {
      const result = await subscribePushAction({ ...SUBSCRIPTION, endpoint: "https://169.254.169.254/latest/meta-data" })
      expect(result.ok).toBe(false)
      expect(result.message).toMatch(/no admite/)
      expect(mocks.upsert).not.toHaveBeenCalled()
    })

    it("rechaza llaves mal formadas y campos de más", async () => {
      expect((await subscribePushAction({ ...SUBSCRIPTION, keys: { p256dh: "corta", auth: "x" } })).ok).toBe(false)
      expect((await subscribePushAction({ ...SUBSCRIPTION, userId: "u-otro" })).ok).toBe(false)
      expect((await subscribePushAction(null)).ok).toBe(false)
      expect(mocks.upsert).not.toHaveBeenCalled()
    })

    it("con el servidor sin claves VAPID no guarda nada", async () => {
      mocks.configured = false
      const result = await subscribePushAction(SUBSCRIPTION)
      expect(result.ok).toBe(false)
      expect(mocks.upsert).not.toHaveBeenCalled()
    })

    it("limita los cambios seguidos", async () => {
      mocks.limit = { allowed: false }
      expect((await subscribePushAction(SUBSCRIPTION)).ok).toBe(false)
      expect(mocks.upsert).not.toHaveBeenCalled()
    })

    it("sin sesión no guarda nada", async () => {
      mocks.session = null
      expect((await subscribePushAction(SUBSCRIPTION)).ok).toBe(false)
      expect(mocks.upsert).not.toHaveBeenCalled()
    })

    it("un fallo de base no filtra el detalle al cliente", async () => {
      mocks.upsert.mockRejectedValueOnce(Object.assign(new Error("Failed query: insert into push_subscriptions ..."), { query: "insert", cause: new Error("x") }))
      const result = await subscribePushAction(SUBSCRIPTION)
      expect(result.ok).toBe(false)
      expect(result.message).toBe("No se pudieron activar los avisos")
    })
  })

  describe("unsubscribePushAction", () => {
    it("da de baja el navegador de quien tiene la sesión", async () => {
      expect((await unsubscribePushAction(ENDPOINT)).ok).toBe(true)
      expect(mocks.remove).toHaveBeenCalledWith("u-ana", ENDPOINT)
    })

    it("sin endpoint o sin sesión no toca nada", async () => {
      expect((await unsubscribePushAction("")).ok).toBe(false)
      mocks.session = null
      expect((await unsubscribePushAction(ENDPOINT)).ok).toBe(false)
      expect(mocks.remove).not.toHaveBeenCalled()
    })
  })
})
