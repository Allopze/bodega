import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  configured: true,
  publicKey: "clave-publica-de-prueba" as string | null,
  upsertPushSubscription: vi.fn(async (_input: unknown) => undefined),
  removePushSubscription: vi.fn(async (_userId: string, _endpoint: string) => 1),
  limit: { allowed: true },
  auth: null as null | { ok: true; context: object } | { ok: false; failure: { status: number; code: string; message: string } },
}))

vi.mock("@/lib/push/webpush", () => ({
  isPushConfigured: () => mocks.configured,
  getVapidPublicKey: () => (mocks.configured ? mocks.publicKey : null),
}))
// El esquema y la lista blanca son los reales; sólo se simula la base.
vi.mock("@/lib/services/push-subscriptions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/push-subscriptions")>()),
  upsertPushSubscription: mocks.upsertPushSubscription,
  removePushSubscription: mocks.removePushSubscription,
}))
vi.mock("@/lib/services/rate-limit", () => ({ consumeFixedWindowLimit: vi.fn(async () => mocks.limit) }))
// `authenticateSyncRequest` real: sin Bearer corta antes de tocar la base. Para el caso con credencial se reemplaza el resultado.
vi.mock("@/lib/services/mantencion/sync-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/mantencion/sync-auth")>()
  return {
    ...actual,
    authenticateSyncRequest: vi.fn(async (request: Request, options: { pathname: string }) => mocks.auth ?? actual.authenticateSyncRequest(request, options)),
  }
})

import { authenticateSyncRequest } from "@/lib/services/mantencion/sync-auth"
import { DELETE, GET, POST } from "./route"

const URL_PUSH = "http://localhost/api/mantencion/push"
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/telefono-del-mecanico"
const SUBSCRIPTION = { endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: "B".repeat(87), auth: "x".repeat(22) } }
const CONTEXT = { viewer: { userId: "u-mec" }, userName: "Mecánico", deviceId: "tel-credencial", credentialId: "cred-1" }
const bearer = { authorization: "Bearer token-de-prueba", "content-type": "application/json" }
const send = (method: "POST" | "DELETE", body: unknown, headers: Record<string, string> = bearer) =>
  new Request(URL_PUSH, { method, headers, body: JSON.stringify(body) })

describe("/api/mantencion/push", () => {
  beforeEach(() => {
    mocks.configured = true
    mocks.publicKey = "clave-publica-de-prueba"
    mocks.limit = { allowed: true }
    mocks.auth = { ok: true, context: CONTEXT }
    mocks.upsertPushSubscription.mockClear()
    mocks.removePushSubscription.mockClear()
    vi.mocked(authenticateSyncRequest).mockClear()
  })

  it("sin Bearer contesta 401 y no toca nada (la cookie del navegador no autentica esta ruta)", async () => {
    mocks.auth = null
    for (const response of [
      await GET(new Request(URL_PUSH, { headers: { cookie: "authjs.session-token=cualquiera" } })),
      await POST(send("POST", SUBSCRIPTION, { "content-type": "application/json" })),
      await DELETE(send("DELETE", { endpoint: ENDPOINT }, { "content-type": "application/json" })),
    ]) {
      expect(response.status).toBe(401)
      expect(response.headers.get("www-authenticate")).toContain("Bearer")
    }
    expect(mocks.upsertPushSubscription).not.toHaveBeenCalled()
    expect(mocks.removePushSubscription).not.toHaveBeenCalled()
  })

  it("autentica con su propia ruta: así valen el permiso de la app, el interruptor del módulo y el límite de tasa", async () => {
    await GET(new Request(URL_PUSH, { headers: bearer }))
    expect(authenticateSyncRequest).toHaveBeenCalledWith(expect.any(Request), { pathname: "/api/mantencion/push" })
  })

  it("GET entrega si el servidor puede enviar y la clave pública, sin caché", async () => {
    const response = await GET(new Request(URL_PUSH, { headers: bearer }))
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ enabled: true, publicKey: "clave-publica-de-prueba" })

    mocks.configured = false
    expect(await (await GET(new Request(URL_PUSH, { headers: bearer }))).json()).toEqual({ enabled: false, publicKey: null })
  })

  describe("POST", () => {
    it("da de alta la suscripción a nombre de quien llama, en el teléfono de su credencial (no el del cuerpo)", async () => {
      const response = await POST(send("POST", { ...SUBSCRIPTION, deviceId: "otro-telefono" }))
      // El esquema es estricto: un campo de más (`deviceId`) se rechaza en vez de ignorarse.
      expect(response.status).toBe(422)

      const ok = await POST(send("POST", SUBSCRIPTION))
      expect(ok.status).toBe(200)
      expect(await ok.json()).toEqual({ ok: true })
      expect(mocks.upsertPushSubscription).toHaveBeenCalledTimes(1)
      expect(mocks.upsertPushSubscription).toHaveBeenCalledWith({
        userId: "u-mec",
        subscription: SUBSCRIPTION,
        channel: "mant_app",
        deviceId: "tel-credencial",
      })
    })

    it("rechaza un endpoint fuera de la lista blanca (SSRF) con 422 y no guarda nada", async () => {
      const response = await POST(send("POST", { ...SUBSCRIPTION, endpoint: "https://169.254.169.254/latest/meta-data" }))
      expect(response.status).toBe(422)
      expect(await response.json()).toMatchObject({ ok: false, code: "invalid", field: "endpoint" })
      expect(mocks.upsertPushSubscription).not.toHaveBeenCalled()
    })

    it("rechaza llaves mal formadas", async () => {
      const response = await POST(send("POST", { ...SUBSCRIPTION, keys: { p256dh: "corta", auth: "x" } }))
      expect(response.status).toBe(422)
      expect(mocks.upsertPushSubscription).not.toHaveBeenCalled()
    })

    it("con el servidor sin claves VAPID contesta 503 y no guarda nada", async () => {
      mocks.configured = false
      const response = await POST(send("POST", SUBSCRIPTION))
      expect(response.status).toBe(503)
      expect(mocks.upsertPushSubscription).not.toHaveBeenCalled()
    })

    it("limita los cambios seguidos (429)", async () => {
      mocks.limit = { allowed: false }
      const response = await POST(send("POST", SUBSCRIPTION))
      expect(response.status).toBe(429)
      expect(mocks.upsertPushSubscription).not.toHaveBeenCalled()
    })

    it("un fallo de base contesta 500 genérico, sin el detalle", async () => {
      mocks.upsertPushSubscription.mockRejectedValueOnce(new Error("password authentication failed"))
      const response = await POST(send("POST", SUBSCRIPTION))
      expect(response.status).toBe(500)
      expect(JSON.stringify(await response.json())).not.toContain("password")
    })

    it("un fallo de autenticación (403, 429, módulo apagado 503) llega tal cual", async () => {
      for (const failure of [
        { status: 403, code: "forbidden", message: "Tu cuenta no tiene permiso para usar la app del mecánico." },
        { status: 503, code: "error", message: "La mantención está inactiva temporalmente." },
      ]) {
        mocks.auth = { ok: false, failure }
        expect((await POST(send("POST", SUBSCRIPTION))).status).toBe(failure.status)
      }
      expect(mocks.upsertPushSubscription).not.toHaveBeenCalled()
    })
  })

  describe("DELETE", () => {
    it("da de baja el teléfono de quien llama", async () => {
      const response = await DELETE(send("DELETE", { endpoint: ENDPOINT }))
      expect(response.status).toBe(200)
      expect(mocks.removePushSubscription).toHaveBeenCalledWith("u-mec", ENDPOINT)
    })

    it("sin endpoint es un 422", async () => {
      const response = await DELETE(send("DELETE", {}))
      expect(response.status).toBe(422)
      expect(mocks.removePushSubscription).not.toHaveBeenCalled()
    })
  })
})
