import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  class WebPushError extends Error {
    statusCode: number
    constructor(message: string, statusCode: number) {
      super(message)
      this.name = "WebPushError"
      this.statusCode = statusCode
    }
  }
  return {
    WebPushError,
    sendNotification: vi.fn(),
    setVapidDetails: vi.fn(),
    deleteById: vi.fn(async (_id: string) => undefined),
    warn: vi.fn(),
    error: vi.fn(),
  }
})

vi.mock("web-push", () => ({
  sendNotification: mocks.sendNotification,
  setVapidDetails: mocks.setVapidDetails,
  WebPushError: mocks.WebPushError,
}))
vi.mock("@/lib/services/push-subscriptions", () => ({ deletePushSubscriptionById: mocks.deleteById }))
vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.warn, error: mocks.error, info: vi.fn() } }))

import { getVapidPublicKey, isPushConfigured, PUSH_SEND_TIMEOUT_MS, resetPushStateForTests, sendPush } from "@/lib/push/webpush"
import { PUSH_TTL_SECONDS, type PushMessage } from "@/lib/push/urgent"

const target = {
  id: "sub-1",
  userId: "u-1",
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  p256dh: "p".repeat(87),
  auth: "a".repeat(22),
  channel: "platform" as const,
}
const message: PushMessage = { kind: "ppa_stopped", title: "PPA detenido", body: "Revisa", url: "/prevencion/ppa/1", tag: "ppa:stopped:1" }

function withKeys() {
  vi.stubEnv("VAPID_PUBLIC_KEY", "clave-publica")
  vi.stubEnv("VAPID_PRIVATE_KEY", "clave-privada")
  vi.stubEnv("VAPID_SUBJECT", "mailto:ti@chome.cl")
}

describe("envoltorio de web-push", () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
    resetPushStateForTests()
    mocks.sendNotification.mockResolvedValue({ statusCode: 201, body: "", headers: {} })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  describe("sin claves VAPID", () => {
    it.each([
      ["la pública", "VAPID_PUBLIC_KEY"],
      ["la privada", "VAPID_PRIVATE_KEY"],
      ["el sujeto", "VAPID_SUBJECT"],
    ])("no envía nada si falta %s y no lanza", async (_name, missing) => {
      withKeys()
      vi.stubEnv(missing, "")
      expect(isPushConfigured()).toBe(false)
      await expect(sendPush(target, message)).resolves.toBe("disabled")
      expect(mocks.sendNotification).not.toHaveBeenCalled()
      expect(getVapidPublicKey()).toBeNull()
    })

    it("avisa en el log una sola vez, aunque se intente enviar muchas", async () => {
      for (let i = 0; i < 5; i++) await sendPush(target, message)
      expect(isPushConfigured()).toBe(false)
      expect(mocks.warn).toHaveBeenCalledTimes(1)
      expect(String(mocks.warn.mock.calls[0]![0])).toContain("VAPID")
    })

    it("claves que el paquete rechaza dejan el envío apagado y lo dicen una vez", async () => {
      withKeys()
      mocks.setVapidDetails.mockImplementationOnce(() => { throw new Error("Vapid subject is not a valid URL") })
      expect(isPushConfigured()).toBe(false)
      expect(isPushConfigured()).toBe(false)
      await expect(sendPush(target, message)).resolves.toBe("disabled")
      expect(mocks.sendNotification).not.toHaveBeenCalled()
      expect(mocks.error).toHaveBeenCalledTimes(1)
    })
  })

  describe("con claves", () => {
    beforeEach(withKeys)

    it("valida las claves una vez y expone la pública para los navegadores", () => {
      expect(isPushConfigured()).toBe(true)
      expect(getVapidPublicKey()).toBe("clave-publica")
      expect(mocks.setVapidDetails).toHaveBeenCalledTimes(1)
      expect(mocks.setVapidDetails).toHaveBeenCalledWith("mailto:ti@chome.cl", "clave-publica", "clave-privada")
    })

    it("envía el mensaje cifrado con TTL corto, urgencia alta y tope de socket", async () => {
      await expect(sendPush(target, message)).resolves.toBe("sent")
      expect(mocks.sendNotification).toHaveBeenCalledTimes(1)
      const [subscription, payload, options] = mocks.sendNotification.mock.calls[0]!
      expect(subscription).toEqual({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } })
      expect(JSON.parse(payload as string)).toEqual({ v: 1, ...message })
      expect(options).toMatchObject({ TTL: PUSH_TTL_SECONDS, urgency: "high", timeout: expect.any(Number) })
    })

    it.each([
      ["un host fuera de la lista", "https://evil.example/fcm/send/abc"],
      ["http en claro", "http://fcm.googleapis.com/fcm/send/abc"],
      ["la metadata de la nube", "https://169.254.169.254/latest"],
    ])("no le habla a %s (SSRF)", async (_name, endpoint) => {
      await expect(sendPush({ ...target, endpoint }, message)).resolves.toBe("blocked")
      expect(mocks.sendNotification).not.toHaveBeenCalled()
    })

    it.each([404, 410])("un %s del servicio de push borra la suscripción", async (statusCode) => {
      mocks.sendNotification.mockRejectedValueOnce(new mocks.WebPushError("Received unexpected response code", statusCode))
      await expect(sendPush(target, message)).resolves.toBe("gone")
      expect(mocks.deleteById).toHaveBeenCalledWith("sub-1")
    })

    it("si el borrado de la suscripción muerta falla, el envío igual no lanza", async () => {
      mocks.sendNotification.mockRejectedValueOnce(new mocks.WebPushError("gone", 410))
      mocks.deleteById.mockRejectedValueOnce(new Error("db caída"))
      await expect(sendPush(target, message)).resolves.toBe("gone")
      expect(mocks.error).toHaveBeenCalled()
    })

    it.each([400, 401, 403, 413, 429, 500, 503])("un %s no borra la suscripción", async (statusCode) => {
      mocks.sendNotification.mockRejectedValueOnce(new mocks.WebPushError("Received unexpected response code", statusCode))
      await expect(sendPush(target, message)).resolves.toBe("rejected")
      expect(mocks.deleteById).not.toHaveBeenCalled()
    })

    it("un fallo de red no lanza ni borra", async () => {
      mocks.sendNotification.mockRejectedValueOnce(new Error("ECONNRESET"))
      await expect(sendPush(target, message)).resolves.toBe("failed")
      expect(mocks.deleteById).not.toHaveBeenCalled()
    })

    it("un servicio de push que no contesta se corta al vencer el tiempo", async () => {
      vi.useFakeTimers()
      mocks.sendNotification.mockReturnValueOnce(new Promise(() => undefined))
      const pending = sendPush(target, message)
      await vi.advanceTimersByTimeAsync(PUSH_SEND_TIMEOUT_MS + 1)
      await expect(pending).resolves.toBe("failed")
      expect(mocks.deleteById).not.toHaveBeenCalled()
    })
  })
})
