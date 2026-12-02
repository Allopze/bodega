// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { saveAccount } from "../accounts"
import { VERSION_URL } from "../api"
import {
  UPDATE_ATTEMPT_KEY, UPDATE_RETRY_MS, applyUpdate, fetchPublishedVersion, isOtherBuild, isRetryBraked, refreshShell,
} from "../app-update"
import { account, freshDb, json } from "./fixtures"

const T0 = 1_800_000_000_000
const RUNNING = "0f9e8d7c6b5a"
const PUBLISHED = "8a1c2f3d4e5b"

const request = (fetchImpl: ReturnType<typeof vi.fn>) => ({ url: String(fetchImpl.mock.calls[0]?.[0]), init: fetchImpl.mock.calls[0]?.[1] as RequestInit })
/** Espera a que el hilo suelte lo pendiente de IndexedDB sin depender de los temporizadores (que algunas pruebas simulan). */
const until = async (condition: () => boolean) => { for (let turn = 0; turn < 200 && !condition(); turn++) await new Promise((resolve) => setImmediate(resolve)) }

beforeEach(async () => {
  await freshDb()
  sessionStorage.clear()
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  sessionStorage.clear()
  Reflect.deleteProperty(navigator, "serviceWorker")
})

describe("isOtherBuild", () => {
  it("cualquier diferencia cuenta, también volver a una versión anterior", () => {
    expect(isOtherBuild(RUNNING, PUBLISHED)).toBe(true)
    expect(isOtherBuild(PUBLISHED, RUNNING)).toBe(true)
    expect(isOtherBuild("2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z")).toBe(true)
  })

  it("la misma versión no es otra", () => {
    expect(isOtherBuild(RUNNING, RUNNING)).toBe(false)
  })

  it("`dev` nunca se actualiza, ni como la que corre ni como la publicada", () => {
    expect(isOtherBuild("dev", PUBLISHED)).toBe(false)
    expect(isOtherBuild(RUNNING, "dev")).toBe(false)
  })

  it("sin versión que comparar (vacía, nula) no hay actualización", () => {
    expect(isOtherBuild(RUNNING, null)).toBe(false)
    expect(isOtherBuild(RUNNING, undefined)).toBe(false)
    expect(isOtherBuild(RUNNING, "")).toBe(false)
    expect(isOtherBuild("", PUBLISHED)).toBe(false)
  })
})

describe("fetchPublishedVersion", () => {
  it("consulta la ruta de versión con el Bearer de la cuenta, sin caché y sin cookies, y entrega lo publicado", async () => {
    await saveAccount(account("u-1", { token: "token-de-ana" }))
    const fetchImpl = vi.fn(async () => json(200, { version: PUBLISHED }))
    expect(await fetchPublishedVersion("u-1", fetchImpl as unknown as typeof fetch)).toBe(PUBLISHED)
    const { url, init } = request(fetchImpl)
    expect(url).toBe(VERSION_URL)
    expect(url).toBe("/api/mantencion/sync/version")
    expect(init.method).toBe("GET")
    expect(init.headers).toEqual({ Authorization: "Bearer token-de-ana" })
    expect(init.cache).toBe("no-store")
    expect(init.credentials).toBe("omit")
  })

  it("acepta la hora del build como versión (un build sin sha)", async () => {
    await saveAccount(account("u-1"))
    const fetchImpl = vi.fn(async () => json(200, { version: "2026-12-02T10:00:00Z" }))
    expect(await fetchPublishedVersion("u-1", fetchImpl as unknown as typeof fetch)).toBe("2026-12-02T10:00:00Z")
  })

  it("sin una credencial vigente no consulta nada: cuenta ausente, vencida o que pide entrar de nuevo", async () => {
    const fetchImpl = vi.fn(async () => json(200, { version: PUBLISHED }))
    const run = () => fetchPublishedVersion("u-1", fetchImpl as unknown as typeof fetch)
    expect(await run()).toBeNull()
    await saveAccount(account("u-1", { expiresAt: new Date(Date.now() - 60_000).toISOString() }))
    expect(await run()).toBeNull()
    await saveAccount(account("u-1", { status: "needs_login" }))
    expect(await run()).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("sin señal no consulta", async () => {
    await saveAccount(account("u-1"))
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true })
    const fetchImpl = vi.fn(async () => json(200, { version: PUBLISHED }))
    expect(await fetchPublishedVersion("u-1", fetchImpl as unknown as typeof fetch)).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("401, 403, 429, 503, 500 y 404 dan null: una consulta fallida no es motivo para nada", async () => {
    await saveAccount(account("u-1"))
    for (const status of [401, 403, 404, 429, 500, 503]) {
      const fetchImpl = vi.fn(async () => json(status, { ok: false, code: "unauthorized", message: "no" }))
      expect(await fetchPublishedVersion("u-1", fetchImpl as unknown as typeof fetch), String(status)).toBeNull()
    }
  })

  it("la red caída da null, sin lanzar", async () => {
    await saveAccount(account("u-1"))
    const fetchImpl = vi.fn(async () => { throw new TypeError("Failed to fetch") })
    expect(await fetchPublishedVersion("u-1", fetchImpl as unknown as typeof fetch)).toBeNull()
  })

  it("un cuerpo que no es una versión da null: HTML, JSON ajeno, tipo equivocado o una cadena que no es un sha ni una hora", async () => {
    await saveAccount(account("u-1"))
    const bodies: Response[] = [
      new Response("<html>Bad gateway</html>", { status: 200, headers: { "content-type": "text/html" } }),
      new Response("", { status: 200 }),
      json(200, null),
      json(200, []),
      json(200, {}),
      json(200, { version: 12345 }),
      json(200, { version: null }),
      json(200, { version: "" }),
      json(200, { version: "x".repeat(41) }),
      json(200, { version: "con espacios" }),
      json(200, { version: "<script>" }),
    ]
    for (const body of bodies) {
      const fetchImpl = vi.fn(async () => body.clone())
      expect(await fetchPublishedVersion("u-1", fetchImpl as unknown as typeof fetch)).toBeNull()
    }
  })

  it("si no contesta en 10 s aborta la consulta y da null", async () => {
    await saveAccount(account("u-1"))
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    let aborted = false
    const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => { aborted = true; reject(new DOMException("Aborted", "AbortError")) })
    }))
    const result = fetchPublishedVersion("u-1", fetchImpl as unknown as typeof fetch)
    await until(() => fetchImpl.mock.calls.length > 0)
    await vi.advanceTimersByTimeAsync(9_900)
    expect(aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(aborted).toBe(true)
    expect(await result).toBeNull()
  })
})

describe("freno contra el bucle de recargas", () => {
  it("la misma versión no se reintenta antes de 10 minutos, otra versión sí y pasado el plazo también", async () => {
    const refresh = vi.fn(async () => false)
    expect(isRetryBraked(PUBLISHED, T0)).toBe(false)
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0, refresh })).toBe("not-saved")
    expect(isRetryBraked(PUBLISHED, T0 + UPDATE_RETRY_MS - 1)).toBe(true)
    expect(isRetryBraked("otra-version", T0 + 1_000)).toBe(false)
    expect(isRetryBraked(PUBLISHED, T0 + UPDATE_RETRY_MS)).toBe(false)
  })

  it("el intento se anota en sessionStorage ANTES de descargar: dos llamadas seguidas no pueden salir ambas", async () => {
    let anotadoAlDescargar: unknown = null
    const refresh = vi.fn(async () => {
      anotadoAlDescargar = sessionStorage.getItem(UPDATE_ATTEMPT_KEY)
      return false
    })
    const first = applyUpdate(PUBLISHED, () => true, { now: T0, refresh })
    const second = applyUpdate(PUBLISHED, () => true, { now: T0, refresh })
    expect(await second).toBe("braked")
    expect(await first).toBe("not-saved")
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(anotadoAlDescargar))).toEqual({ version: PUBLISHED, at: T0 })
  })

  it("un reloj que saltó para atrás también frena", async () => {
    await applyUpdate(PUBLISHED, () => true, { now: T0, refresh: async () => false })
    expect(isRetryBraked(PUBLISHED, T0 - 60_000)).toBe(true)
  })
})

describe("applyUpdate", () => {
  it("con el HTML nuevo guardado y sin nada abierto, recarga una sola vez; no vuelve a recargar si la versión sigue distinta (HTML viejo)", async () => {
    const reload = vi.fn()
    const refresh = vi.fn(async () => true)
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0, refresh, reload })).toBe("reloaded")
    expect(refresh).toHaveBeenCalledWith(PUBLISHED)
    expect(reload).toHaveBeenCalledTimes(1)
    // La página recargó, el servidor sigue entregando el HTML viejo y vuelve a ofrecer la misma versión: el freno corta el bucle.
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0 + 1_000, refresh, reload })).toBe("braked")
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0 + UPDATE_RETRY_MS - 1, refresh, reload })).toBe("braked")
    expect(reload).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(1)
    // Pasados los 10 minutos se puede intentar de nuevo.
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0 + UPDATE_RETRY_MS, refresh, reload })).toBe("reloaded")
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it("no recarga si canReload dice que no, y ni siquiera descarga ni anota el intento", async () => {
    const reload = vi.fn()
    const refresh = vi.fn(async () => true)
    expect(await applyUpdate(PUBLISHED, () => false, { now: T0, refresh, reload })).toBe("blocked")
    expect(refresh).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    expect(isRetryBraked(PUBLISHED, T0)).toBe(false)
  })

  it("si durante la descarga el mecánico abrió un registro, no recarga y libera el intento para el próximo regreso al inicio", async () => {
    const reload = vi.fn()
    const refresh = vi.fn(async () => true)
    const canReload = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
    expect(await applyUpdate(PUBLISHED, canReload, { now: T0, refresh, reload })).toBe("blocked")
    expect(reload).not.toHaveBeenCalled()
    expect(isRetryBraked(PUBLISHED, T0 + 1_000)).toBe(false)
    // Vuelve al inicio: ahora sí, sin esperar los 10 minutos.
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0 + 5_000, refresh, reload })).toBe("reloaded")
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it("no recarga si el worker responde ok:false (sesión vencida, deploy a medias, sin red) y el intento queda frenado 10 min", async () => {
    const reload = vi.fn()
    const refresh = vi.fn(async () => false)
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0, refresh, reload })).toBe("not-saved")
    expect(reload).not.toHaveBeenCalled()
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0 + 60_000, refresh, reload })).toBe("braked")
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("si el teléfono no deja guardar el freno, no arriesga un bucle: no descarga ni recarga", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("cuota", "QuotaExceededError") })
    const reload = vi.fn()
    const refresh = vi.fn(async () => true)
    expect(await applyUpdate(PUBLISHED, () => true, { now: T0, refresh, reload })).toBe("no-brake")
    expect(refresh).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})

describe("refreshShell", () => {
  /** Un worker activo que contesta por el puerto que recibe, como el de `public/mant-sw.js`. */
  function installWorker(reply: ((port: MessagePort) => void) | null) {
    const postMessage = vi.fn((_message: unknown, transfer: MessagePort[]) => { if (reply) reply(transfer[0]!) })
    const getRegistration = vi.fn(async () => ({ active: { postMessage } }))
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration }, configurable: true })
    return { postMessage, getRegistration }
  }

  it("le pide al worker del alcance de la app que guarde el HTML con la versión esperada, y da true si confirma", async () => {
    const worker = installWorker((port) => port.postMessage({ ok: true }))
    expect(await refreshShell(PUBLISHED)).toBe(true)
    expect(worker.getRegistration).toHaveBeenCalledWith("/m/mantencion")
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "refresh-shell", expected: PUBLISHED }, [expect.anything()])
  })

  it("false si el worker responde ok:false o algo que no es {ok:true}", async () => {
    for (const reply of [{ ok: false }, {}, null, { ok: "true" }]) {
      installWorker((port) => port.postMessage(reply))
      expect(await refreshShell(PUBLISHED)).toBe(false)
    }
  })

  it("false si el worker no contesta dentro del plazo (un worker anterior a esta función ignora el mensaje)", async () => {
    installWorker(null)
    expect(await refreshShell(PUBLISHED, 30)).toBe(false)
  })

  it("false sin worker activo, sin registro o en un navegador sin service workers", async () => {
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => ({ active: null }) }, configurable: true })
    expect(await refreshShell(PUBLISHED, 30)).toBe(false)
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => undefined }, configurable: true })
    expect(await refreshShell(PUBLISHED, 30)).toBe(false)
    Reflect.deleteProperty(navigator, "serviceWorker")
    expect(await refreshShell(PUBLISHED, 30)).toBe(false)
  })

  it("false, sin lanzar, si el navegador falla al buscar el registro", async () => {
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => { throw new Error("boom") } }, configurable: true })
    expect(await refreshShell(PUBLISHED, 30)).toBe(false)
  })
})
