// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const accounts = vi.hoisted(() => ({ getAccount: vi.fn(async (_userId: string): Promise<{ token: string } | null> => null) }))
vi.mock("../accounts", () => ({ getAccount: accounts.getAccount }))

import { clearPushOwner, getPushConfig, PUSH_URL, readPushOwner, registerPush, releaseMantPush, unregisterPush, writePushOwner } from "../push"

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

/** Un teléfono con push: la app del mecánico tiene su worker registrado y, si se pide, una suscripción. */
function phoneWith(subscription: { endpoint: string; unsubscribe: () => Promise<boolean> } | null) {
  const getRegistration = vi.fn(async (_scope?: string) => ({ pushManager: { getSubscription: async () => subscription } }))
  Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration }, configurable: true })
  Object.defineProperty(window, "PushManager", { value: class {}, configurable: true })
  Object.defineProperty(window, "Notification", { value: class {}, configurable: true })
  return { getRegistration }
}

describe("cambiar de cuenta o salir: los avisos al teléfono de quien se va (AV-5)", () => {
  const ENDPOINT = "https://fcm.googleapis.com/fcm/send/telefono-del-mecanico"
  let unsubscribed: string[]
  const subscription = () => ({ endpoint: ENDPOINT, unsubscribe: async () => { unsubscribed.push("navegador"); return true } })

  beforeEach(() => {
    localStorage.clear()
    unsubscribed = []
    accounts.getAccount.mockReset().mockImplementation(async (userId: string) => ({ token: `token-de-${userId}` }))
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })))
  })
  afterEach(() => { vi.unstubAllGlobals() })

  const lastCall = () => vi.mocked(fetch).mock.calls.at(-1) as [string, RequestInit]

  it("quita la suscripción del teléfono, borra la marca y da de baja en el servidor con la credencial de quien la activó", async () => {
    const { getRegistration } = phoneWith(subscription())
    writePushOwner("u-ana")

    // Se va Beto (la cuenta activa), pero los avisos eran de Ana: se da de baja con la credencial de Ana.
    await releaseMantPush("u-beto")

    expect(getRegistration).toHaveBeenCalledWith("/m/mantencion")
    expect(unsubscribed).toEqual(["navegador"])
    expect(readPushOwner()).toBeNull()
    const [url, init] = lastCall()
    expect(url).toBe(PUSH_URL)
    expect(init).toMatchObject({ method: "DELETE", headers: { Authorization: "Bearer token-de-u-ana" } })
    expect(JSON.parse(init.body as string)).toEqual({ endpoint: ENDPOINT })
  })

  it("sin marca, usa la credencial de la cuenta que se va", async () => {
    phoneWith(subscription())
    await releaseMantPush("u-beto")
    expect(lastCall()[1]).toMatchObject({ method: "DELETE", headers: { Authorization: "Bearer token-de-u-beto" } })
  })

  it("sin suscripción en el teléfono no hay nada que dar de baja", async () => {
    phoneWith(null)
    writePushOwner("u-ana")
    await releaseMantPush("u-ana")
    expect(fetch).not.toHaveBeenCalled()
    expect(readPushOwner()).toBeNull()
  })

  it("si no se sabe de quién eran, igual la quita del teléfono (el servicio de push la dará de baja solo)", async () => {
    phoneWith(subscription())
    await releaseMantPush(null)
    expect(unsubscribed).toEqual(["navegador"])
    expect(fetch).not.toHaveBeenCalled()
  })

  it("si la cuenta ya no está en el teléfono, quita la suscripción y no llama al servidor", async () => {
    phoneWith(subscription())
    accounts.getAccount.mockResolvedValue(null)
    await releaseMantPush("u-ana")
    expect(unsubscribed).toEqual(["navegador"])
    expect(fetch).not.toHaveBeenCalled()
  })

  it("en un navegador sin push no toca nada", async () => {
    const getRegistration = vi.fn()
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration }, configurable: true })
    delete (window as unknown as Record<string, unknown>).PushManager
    delete (window as unknown as Record<string, unknown>).Notification
    await releaseMantPush("u-ana")
    expect(getRegistration).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it("sin señal o con un error del servidor no lanza: el cambio de cuenta sigue", async () => {
    phoneWith(subscription())
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch") }))
    await expect(releaseMantPush("u-ana")).resolves.toBeUndefined()
    expect(unsubscribed).toEqual(["navegador"])

    phoneWith(subscription())
    accounts.getAccount.mockRejectedValue(new Error("IndexedDB bloqueado"))
    await expect(releaseMantPush("u-ana")).resolves.toBeUndefined()
  })

  it("si el servidor no contesta, no bloquea: sigue al vencer el tope de tiempo", async () => {
    phoneWith(subscription())
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)))
    const started = Date.now()
    await releaseMantPush("u-ana", 30)
    expect(Date.now() - started).toBeLessThan(1_000)
    expect(unsubscribed).toEqual(["navegador"])
  })
})
