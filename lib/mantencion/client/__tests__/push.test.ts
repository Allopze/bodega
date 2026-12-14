// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest"
import { clearPushOwner, getPushConfig, PUSH_URL, readPushOwner, registerPush, unregisterPush, writePushOwner } from "../push"

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const fetchReturning = (response: Response | Error) => vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
  if (response instanceof Error) throw response
  return response
}) as unknown as typeof fetch & ReturnType<typeof vi.fn>

describe("avisos al teléfono de la app: llamadas al servidor (AV-5)", () => {
  it("GET: lee si el servidor puede enviar y la clave pública, con la credencial del dispositivo y sin cookies", async () => {
    const fetchImpl = fetchReturning(json({ enabled: true, publicKey: "clave" }))
    expect(await getPushConfig("token-secreto", fetchImpl)).toEqual({ kind: "ok", value: { enabled: true, publicKey: "clave" } })
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe(PUSH_URL)
    expect(init).toMatchObject({ method: "GET", credentials: "omit", cache: "no-store", headers: { Authorization: "Bearer token-secreto" } })
  })

  it("un cuerpo que no es lo esperado no se da por bueno", async () => {
    expect(await getPushConfig("t", fetchReturning(json({ nada: 1 })))).toMatchObject({ kind: "error" })
    expect(await getPushConfig("t", fetchReturning(new Response("<html>", { status: 200 })))).toMatchObject({ kind: "error" })
  })

  it("401: la credencial venció o la revocaron (hay que entrar de nuevo)", async () => {
    const result = await getPushConfig("t", fetchReturning(json({ ok: false, code: "device_revoked", message: "Jefatura desconectó este teléfono." }, 401)))
    expect(result).toEqual({ kind: "auth", message: "Jefatura desconectó este teléfono." })
  })

  it("sin señal: error con el texto de la app, sin lanzar", async () => {
    expect(await getPushConfig("t", fetchReturning(new TypeError("Failed to fetch")))).toEqual({ kind: "error", message: "Sin señal o la plataforma no responde." })
  })

  it("POST: manda la suscripción tal cual y sólo da por hecho el alta si el servidor confirma `ok: true`", async () => {
    const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p", auth: "a" } }
    const fetchImpl = fetchReturning(json({ ok: true }))
    expect(await registerPush("token", subscription, fetchImpl)).toEqual({ kind: "ok", value: true })
    const [, init] = fetchImpl.mock.calls[0]!
    expect(init).toMatchObject({ method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer token" } })
    expect(JSON.parse(init!.body as string)).toEqual(subscription)
    // Un 200 de un proxy o de una página de error no es un alta.
    expect(await registerPush("token", subscription, fetchReturning(json({})))).toMatchObject({ kind: "error" })
  })

  it("un rechazo del servidor llega con su mensaje", async () => {
    const result = await registerPush("t", {}, fetchReturning(json({ ok: false, code: "invalid", message: "Este navegador usa un servicio de avisos que la plataforma no admite." }, 422)))
    expect(result).toEqual({ kind: "error", message: "Este navegador usa un servicio de avisos que la plataforma no admite." })
  })

  it("DELETE: da de baja el teléfono por su endpoint", async () => {
    const fetchImpl = fetchReturning(json({ ok: true }))
    expect(await unregisterPush("token", "https://fcm.googleapis.com/fcm/send/x", fetchImpl)).toEqual({ kind: "ok", value: true })
    const [, init] = fetchImpl.mock.calls[0]!
    expect(init).toMatchObject({ method: "DELETE" })
    expect(JSON.parse(init!.body as string)).toEqual({ endpoint: "https://fcm.googleapis.com/fcm/send/x" })
  })
})

describe("marca de a nombre de quién quedó la suscripción de este teléfono", () => {
  beforeEach(() => localStorage.clear())

  it("se guarda, se lee y se borra", () => {
    expect(readPushOwner()).toBeNull()
    writePushOwner("u1")
    expect(readPushOwner()).toBe("u1")
    writePushOwner("u2")
    expect(readPushOwner()).toBe("u2")
    clearPushOwner()
    expect(readPushOwner()).toBeNull()
  })

  it("sin almacenamiento disponible no lanza", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado") })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado") })
    expect(readPushOwner()).toBeNull()
    expect(() => writePushOwner("u1")).not.toThrow()
    vi.restoreAllMocks()
  })
})
