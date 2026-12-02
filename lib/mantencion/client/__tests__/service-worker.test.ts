import { readFileSync } from "node:fs"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * `public/mant-sw.js` no es un módulo: se carga en un contexto aislado con un `self`, un `caches` y un
 * `fetch` falsos, y se dispara su evento `fetch` como lo haría el navegador (APP-7).
 */

const SOURCE = readFileSync(join(process.cwd(), "public/mant-sw.js"), "utf8")
const ORIGIN = "https://plataforma.test"
const APP = `${ORIGIN}/m/mantencion`
const LOGIN = `${ORIGIN}/m/mantencion/entrar`

type Handler = (event: unknown) => void
const html = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { "content-type": "text/html" }, ...init })

function loadWorker(fetchImpl: (input: unknown) => Promise<Response>) {
  const stores = new Map<string, Map<string, Response>>()
  const key = (request: unknown) => new URL(typeof request === "string" ? request : (request as { url: string }).url, ORIGIN).pathname
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>()
    stores.set(name, store)
    return {
      match: async (request: unknown) => store.get(key(request))?.clone(),
      put: async (request: unknown, response: Response) => { store.set(key(request), response) },
      keys: async () => [...store.keys()],
      delete: async (request: unknown) => store.delete(key(request)),
    }
  }
  const handlers: Record<string, Handler> = {}
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => { handlers[type] = handler },
    skipWaiting: () => undefined,
    clients: { claim: async () => undefined, matchAll: async () => [] },
  }
  runInNewContext(SOURCE, {
    self, caches: { open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name) },
    fetch: fetchImpl, URL, Response, Request, Promise, setTimeout, clearTimeout, Symbol, console,
  })
  const navigate = async (url: string) => {
    let responded: Promise<Response> | null = null
    const waits: Promise<unknown>[] = []
    handlers.fetch!({
      request: { method: "GET", mode: "navigate", url },
      respondWith: (promise: Promise<Response>) => { responded = promise },
      waitUntil: (promise: Promise<unknown>) => { waits.push(promise) },
    })
    return { response: responded as unknown as Promise<Response>, waits }
  }
  /** Un mensaje de la app al worker, con el puerto por donde espera la respuesta y `waitUntil`. Devuelve lo que el worker contestó. */
  const message = async (data: unknown) => {
    const replies: unknown[] = []
    const waits: Promise<unknown>[] = []
    handlers.message!({
      data,
      ports: [{ postMessage: (reply: unknown) => { replies.push(reply) } }],
      waitUntil: (promise: Promise<unknown>) => { waits.push(promise) },
    })
    await Promise.all(waits)
    return replies
  }
  const shell = async () => (await (await open("mant-shell-v2")).match(APP))?.text()
  return { navigate, message, shell, seedShell: async (body: string) => (await open("mant-shell-v2")).put(APP, html(body)) }
}

/** Una respuesta que pasó por una redirección (lo que ve el worker cuando la sesión venció y la app manda al login). */
const redirected = (response: Response) => Object.defineProperty(response, "redirected", { value: true })

describe("service worker: navegación a la app con tiempo máximo (APP-7)", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("con red sana entrega el HTML de la red y lo deja guardado", async () => {
    const worker = loadWorker(async () => html("de la red"))
    const { response } = await worker.navigate(APP)
    expect(await (await response).text()).toBe("de la red")
    expect(await worker.shell()).toBe("de la red")
  })

  it("wifi sin salida (el fetch se cuelga): a los 4,5 s abre el shell guardado y no se queda en blanco", async () => {
    const worker = loadWorker(() => new Promise<Response>(() => undefined))
    await worker.seedShell("guardado")
    const { response } = await worker.navigate(APP)
    let settled = false
    void response.then(() => { settled = true })
    await vi.advanceTimersByTimeAsync(4_400)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(await (await response).text()).toBe("guardado")
  })

  it("si vence el tiempo pero la red contesta después, el HTML nuevo queda guardado para la próxima", async () => {
    let release: (response: Response) => void = () => undefined
    const worker = loadWorker(() => new Promise<Response>((resolve) => { release = resolve }))
    await worker.seedShell("viejo")
    const { response, waits } = await worker.navigate(APP)
    await vi.advanceTimersByTimeAsync(4_600)
    expect(await (await response).text()).toBe("viejo")
    release(html("nuevo"))
    await Promise.all(waits)
    expect(await worker.shell()).toBe("nuevo")
  })

  it("sin shell guardado no hay nada mejor: sigue esperando a la red y entrega su respuesta", async () => {
    let release: (response: Response) => void = () => undefined
    const worker = loadWorker(() => new Promise<Response>((resolve) => { release = resolve }))
    const { response } = await worker.navigate(APP)
    await vi.advanceTimersByTimeAsync(10_000)
    release(html("tarde"))
    expect(await (await response).text()).toBe("tarde")
  })

  it("sin shell guardado y la red cae: responde el 503 de siempre", async () => {
    const worker = loadWorker(async () => { throw new TypeError("net") })
    const { response } = await worker.navigate(APP)
    expect((await response).status).toBe(503)
  })

  it("con un 5xx del servidor abre el shell guardado, como antes", async () => {
    const worker = loadWorker(async () => new Response("caído", { status: 502 }))
    await worker.seedShell("guardado")
    const { response } = await worker.navigate(APP)
    expect(await (await response).text()).toBe("guardado")
  })

  it("el login NO tiene tiempo máximo ni recibe el shell: espera a la red", async () => {
    let release: (response: Response) => void = () => undefined
    const worker = loadWorker(() => new Promise<Response>((resolve) => { release = resolve }))
    await worker.seedShell("sesión anterior")
    const { response } = await worker.navigate(LOGIN)
    let settled = false
    void response.then(() => { settled = true })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(settled).toBe(false)
    release(html("login"))
    expect(await (await response).text()).toBe("login")
  })

  it("el login sin red no recibe el shell guardado: 503", async () => {
    const worker = loadWorker(async () => { throw new TypeError("net") })
    await worker.seedShell("sesión anterior")
    const { response } = await worker.navigate(LOGIN)
    const result = await response
    expect(result.status).toBe(503)
    expect(await result.text()).not.toContain("sesión anterior")
  })
})

/**
 * `refresh-shell`: la app abierta detectó que el servidor publicó otra versión y pide guardar el HTML nuevo ANTES de
 * recargar. `ok` sólo si quedó guardado un HTML que trae esa versión; en cualquier otro caso el shell viejo se queda y
 * la app no recarga (sesión vencida, deploy a medias, red caída).
 */
describe("service worker: refresh-shell (actualización automática)", () => {
  const NEW_HTML = 'self.__next_f.push([1,"{\\"appVersion\\":\\"8a1c2f3d4e5b\\",\\"renderedAt\\":\\"2026-12-02T10:00:00.000Z\\"}"])'
  const OLD_HTML = NEW_HTML.replace("8a1c2f3d4e5b", "0f9e8d7c6b5a")

  it("guarda el HTML si trae la versión esperada y responde ok", async () => {
    const fetchImpl = vi.fn(async () => html(NEW_HTML))
    const worker = loadWorker(fetchImpl)
    await worker.seedShell(OLD_HTML)
    expect(await worker.message({ type: "refresh-shell", expected: "8a1c2f3d4e5b" })).toEqual([{ ok: true }])
    expect(await worker.shell()).toBe(NEW_HTML)
    // Descarga siempre de la red y con la sesión del navegador: nunca de un caché intermedio.
    expect(fetchImpl).toHaveBeenCalledWith("/m/mantencion", { credentials: "same-origin", cache: "no-store" })
  })

  it("deploy a medias: si el servidor aún entrega el HTML de la versión vieja, no lo guarda y responde ok:false", async () => {
    const worker = loadWorker(async () => html(OLD_HTML))
    await worker.seedShell("shell guardado")
    expect(await worker.message({ type: "refresh-shell", expected: "8a1c2f3d4e5b" })).toEqual([{ ok: false }])
    expect(await worker.shell()).toBe("shell guardado")
  })

  it("una redirección al login (sesión vencida) no se guarda como la app", async () => {
    const worker = loadWorker(async () => redirected(html("<h1>Entrar</h1> 8a1c2f3d4e5b")))
    await worker.seedShell("shell guardado")
    expect(await worker.message({ type: "refresh-shell", expected: "8a1c2f3d4e5b" })).toEqual([{ ok: false }])
    expect(await worker.shell()).toBe("shell guardado")
  })

  it("tampoco guarda un error del servidor, algo que no es HTML ni una red caída", async () => {
    for (const impl of [
      async () => new Response("caído 8a1c2f3d4e5b", { status: 502, headers: { "content-type": "text/html" } }),
      async () => new Response("{\"v\":\"8a1c2f3d4e5b\"}", { status: 200, headers: { "content-type": "application/json" } }),
      async () => { throw new TypeError("net") },
    ]) {
      const worker = loadWorker(impl)
      await worker.seedShell("shell guardado")
      expect(await worker.message({ type: "refresh-shell", expected: "8a1c2f3d4e5b" })).toEqual([{ ok: false }])
      expect(await worker.shell()).toBe("shell guardado")
    }
  })

  it("sin versión esperada no hay nada que comprobar: no guarda ni confirma (la app no recarga hacia un HTML cualquiera)", async () => {
    const fetchImpl = vi.fn(async () => html(NEW_HTML))
    const worker = loadWorker(fetchImpl)
    await worker.seedShell("shell guardado")
    for (const data of [{ type: "refresh-shell" }, { type: "refresh-shell", expected: "" }, { type: "refresh-shell", expected: 42 }]) {
      expect(await worker.message(data)).toEqual([{ ok: false }])
    }
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(await worker.shell()).toBe("shell guardado")
  })

  it("el aviso `precache` de siempre sigue guardando el HTML sin pedir versión", async () => {
    const worker = loadWorker(async () => html(OLD_HTML))
    expect(await worker.message({ type: "precache", urls: [] })).toEqual([])
    expect(await worker.shell()).toBe(OLD_HTML)
  })

  describe("con la red colgada", () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it("a los 15 s el worker contesta ok:false (la app espera 20 s) y deja el shell como estaba", async () => {
      const worker = loadWorker(() => new Promise<Response>(() => undefined))
      await worker.seedShell("shell guardado")
      const replied = worker.message({ type: "refresh-shell", expected: "8a1c2f3d4e5b" })
      await vi.advanceTimersByTimeAsync(14_900)
      let settled = false
      void replied.then(() => { settled = true })
      await vi.advanceTimersByTimeAsync(0)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(200)
      expect(await replied).toEqual([{ ok: false }])
      expect(await worker.shell()).toBe("shell guardado")
    })
  })
})
