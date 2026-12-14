import { createECDH, randomBytes } from "node:crypto"
import { generateRequestDetails, generateVAPIDKeys } from "web-push"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Contra el paquete `web-push` REAL (sin simularlo): las claves que genera `npx web-push generate-vapid-keys` son las
 * que `webpush.ts` acepta, y las opciones con que se envía (TTL, urgencia, tope de socket) son las que el paquete admite
 * y las que arma en la petición. No sale nada a la red: `generateRequestDetails` sólo construye la petición cifrada.
 */

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/services/push-subscriptions", () => ({ deletePushSubscriptionById: vi.fn() }))

import { getVapidPublicKey, isPushConfigured, resetPushStateForTests } from "@/lib/push/webpush"
import { PUSH_TTL_SECONDS } from "@/lib/push/urgent"

const b64url = (buffer: Buffer) => buffer.toString("base64url")

/** Las llaves que el navegador entrega al suscribirse: P-256 sin comprimir (65 bytes) y un secreto de 16 bytes. */
function browserSubscription() {
  const ecdh = createECDH("prime256v1")
  ecdh.generateKeys()
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/telefono-de-prueba",
    keys: { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(randomBytes(16)) },
  }
}

describe("web-push real", () => {
  beforeEach(() => { vi.unstubAllEnvs(); resetPushStateForTests() })
  afterEach(() => { vi.unstubAllEnvs(); resetPushStateForTests() })

  it("las claves de `generate-vapid-keys` y un sujeto `mailto:` dejan el envío encendido", () => {
    const keys = generateVAPIDKeys()
    vi.stubEnv("VAPID_PUBLIC_KEY", keys.publicKey)
    vi.stubEnv("VAPID_PRIVATE_KEY", keys.privateKey)
    vi.stubEnv("VAPID_SUBJECT", "mailto:ti@chome.cl")
    expect(isPushConfigured()).toBe(true)
    expect(getVapidPublicKey()).toBe(keys.publicKey)
  })

  it("un sujeto `https:` también vale; uno que no es URL ni correo, no", () => {
    const keys = generateVAPIDKeys()
    vi.stubEnv("VAPID_PUBLIC_KEY", keys.publicKey)
    vi.stubEnv("VAPID_PRIVATE_KEY", keys.privateKey)
    vi.stubEnv("VAPID_SUBJECT", "https://chome.cl/contacto")
    expect(isPushConfigured()).toBe(true)

    resetPushStateForTests()
    vi.stubEnv("VAPID_SUBJECT", "ti@chome.cl")
    expect(isPushConfigured()).toBe(false)
  })

  it("claves que no son VAPID dejan el envío apagado (no rompe el arranque)", () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "no-es-una-clave")
    vi.stubEnv("VAPID_PRIVATE_KEY", "tampoco")
    vi.stubEnv("VAPID_SUBJECT", "mailto:ti@chome.cl")
    expect(isPushConfigured()).toBe(false)
    expect(getVapidPublicKey()).toBeNull()
  })

  it("la petición que se arma con nuestras opciones lleva TTL, urgencia alta, cifrado aes128gcm y VAPID", () => {
    const keys = generateVAPIDKeys()
    const request = generateRequestDetails(
      browserSubscription(),
      JSON.stringify({ v: 1, kind: "ppa_stopped", title: "PPA detenido", body: "Revisa", url: "/prevencion/ppa/1", tag: "ppa:stopped:1" }),
      { TTL: PUSH_TTL_SECONDS, urgency: "high", timeout: 8_000, vapidDetails: { subject: "mailto:ti@chome.cl", publicKey: keys.publicKey, privateKey: keys.privateKey } },
    )
    expect(request.method).toBe("POST")
    expect(request.headers).toMatchObject({ TTL: PUSH_TTL_SECONDS, Urgency: "high", "Content-Encoding": "aes128gcm" })
    expect(String(request.headers.Authorization)).toMatch(/^vapid t=/)
    // El mensaje viaja cifrado: el texto no aparece en claro en el cuerpo.
    expect(Buffer.isBuffer(request.body)).toBe(true)
    expect(request.body!.toString("utf8")).not.toContain("PPA detenido")
  })
})
