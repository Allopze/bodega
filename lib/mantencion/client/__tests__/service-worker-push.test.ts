import { readFileSync } from "node:fs"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import { describe, expect, it, vi } from "vitest"

/**
 * Avisos push en `public/mant-sw.js` (AV-5): se carga el worker en un contexto aislado y se disparan sus eventos
 * `push` y `notificationclick` como lo haría el navegador. También fija que NO se tocó `VERSION` (cambiarla vacía
 * las cachés de la app y un teléfono sin señal se quedaría sin ella).
 */

const SOURCE = readFileSync(join(process.cwd(), "public/mant-sw.js"), "utf8")
const ORIGIN = "https://plataforma.test"

type Handler = (event: unknown) => void
interface FakeClient { url: string; focus: ReturnType<typeof vi.fn>; navigate?: ReturnType<typeof vi.fn> }

function loadWorker(windows: FakeClient[] = []) {
  const handlers: Record<string, Handler> = {}
  const shown: Array<{ title: string; options: Record<string, unknown> }> = []
  const opened: string[] = []
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => { handlers[type] = handler },
    skipWaiting: () => undefined,
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }) } },
    clients: {
      claim: async () => undefined,
      matchAll: async () => windows,
      openWindow: async (url: string) => { opened.push(url) },
    },
  }
  runInNewContext(SOURCE, {
    self, caches: { open: async () => ({}), keys: async () => [], delete: async () => true },
    fetch: async () => new Response(""), URL, Response, Request, Promise, setTimeout, clearTimeout, Symbol, console,
  })
  const push = async (payload: unknown, opts: { raw?: boolean } = {}) => {
    const waits: Promise<unknown>[] = []
    handlers.push!({
      data: payload === undefined ? null : { json: () => (opts.raw ? JSON.parse(payload as string) : payload) },
      waitUntil: (promise: Promise<unknown>) => { waits.push(promise) },
    })
    await Promise.all(waits)
  }
  const click = async (data: unknown) => {
    const waits: Promise<unknown>[] = []
    const closed = vi.fn()
    handlers.notificationclick!({
      notification: { data, close: closed },
      waitUntil: (promise: Promise<unknown>) => { waits.push(promise) },
    })
    await Promise.all(waits)
    return { closed }
  }
  return { handlers, shown, opened, push, click }
}

const windowAt = (path: string, withNavigate = true): FakeClient => {
  const client: FakeClient = { url: `${ORIGIN}${path}`, focus: vi.fn() }
  client.focus.mockImplementation(async () => client)
  if (withNavigate) client.navigate = vi.fn(async () => client)
  return client
}

describe("service worker de la app: avisos push (AV-5)", () => {
  it("no cambia la `VERSION` de las cachés", () => {
    expect(SOURCE).toMatch(/^const VERSION = "v2"$/m)
  })

  describe("push", () => {
    it("muestra el aviso con su texto, su agrupador y el enlace a la OT", async () => {
      const worker = loadWorker()
      await worker.push({ v: 1, kind: "ot_assigned", title: "Se te asignó la orden de trabajo OT-BIO-0007", body: "KA-135 · Camión", url: "/m/mantencion?ot=abc123", tag: "mant-ot:abc123:assigned:2" })
      expect(worker.shown).toHaveLength(1)
      expect(worker.shown[0]).toMatchObject({
        title: "Se te asignó la orden de trabajo OT-BIO-0007",
        options: { body: "KA-135 · Camión", tag: "mant-ot:abc123:assigned:2", icon: "/mant-icon-192.png", data: { url: "/m/mantencion?ot=abc123" } },
      })
    })

    it("siempre muestra algo, aunque el mensaje no se entienda (el navegador lo exige)", async () => {
      for (const bad of [undefined, null, "texto suelto", 42, {}]) {
        const worker = loadWorker()
        await worker.push(bad)
        expect(worker.shown).toHaveLength(1)
        expect(worker.shown[0]!.title).toBe("Tienes un aviso nuevo")
        expect(worker.shown[0]!.options).toMatchObject({ data: { url: "/m/mantencion" } })
      }
      const worker = loadWorker()
      await worker.push("{no es json", { raw: true })
      expect(worker.shown).toHaveLength(1)
    })

    it("un enlace que no es una ruta propia cae a la app (nada puede abrir otro sitio desde el aviso)", async () => {
      for (const url of ["https://evil.example/x", "//evil.example/x", "javascript:alert(1)", "\\\\evil", 7, null]) {
        const worker = loadWorker()
        await worker.push({ v: 1, title: "x", body: "y", url, tag: "t" })
        expect(worker.shown[0]!.options).toMatchObject({ data: { url: "/m/mantencion" } })
      }
    })

    it("el analizador de URL quita tabuladores y saltos de línea: «/\\t/evil.com» no termina en «//evil.com»", async () => {
      for (const url of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\t\t/evil.com/x?y=1", "/\r\n/evil.com"]) {
        const worker = loadWorker()
        await worker.push({ v: 1, title: "x", body: "y", url, tag: "t" })
        expect(worker.shown[0]!.options, JSON.stringify(url)).toMatchObject({ data: { url: "/m/mantencion" } })
      }
      // Una ruta propia con un carácter que el analizador normaliza sigue valiendo, ya normalizada.
      const worker = loadWorker()
      await worker.push({ v: 1, title: "x", body: "y", url: "/m/mant\tencion?ot=abc123", tag: "t" })
      expect(worker.shown[0]!.options).toMatchObject({ data: { url: "/m/mantencion?ot=abc123" } })
    })

    it("acota el largo de lo que muestra", async () => {
      const worker = loadWorker()
      await worker.push({ title: "T".repeat(500), body: "b".repeat(900), url: "/m/mantencion", tag: "g".repeat(200) })
      expect(worker.shown[0]!.title).toHaveLength(120)
      expect((worker.shown[0]!.options.body as string)).toHaveLength(200)
      expect((worker.shown[0]!.options.tag as string)).toHaveLength(64)
    })
  })

  describe("al tocar el aviso", () => {
    it("cierra la notificación y, sin la app abierta, abre una ventana en la OT", async () => {
      const worker = loadWorker([])
      const { closed } = await worker.click({ url: "/m/mantencion?ot=abc123" })
      expect(closed).toHaveBeenCalledTimes(1)
      expect(worker.opened).toEqual([`${ORIGIN}/m/mantencion?ot=abc123`])
    })

    it("con la app abierta reutiliza esa ventana y la lleva a la OT", async () => {
      const open = windowAt("/m/mantencion")
      const worker = loadWorker([open])
      await worker.click({ url: "/m/mantencion?ot=abc123" })
      expect(open.focus).toHaveBeenCalledTimes(1)
      expect(open.navigate).toHaveBeenCalledWith(`${ORIGIN}/m/mantencion?ot=abc123`)
      expect(worker.opened).toEqual([])
    })

    it("si la ventana ya está en esa OT sólo la enfoca", async () => {
      const open = windowAt("/m/mantencion?ot=abc123")
      const worker = loadWorker([open])
      await worker.click({ url: "/m/mantencion?ot=abc123" })
      expect(open.focus).toHaveBeenCalledTimes(1)
      expect(open.navigate).not.toHaveBeenCalled()
      expect(worker.opened).toEqual([])
    })

    it("un enlace de la plataforma de PC no se carga encima de la app abierta: abre otra ventana", async () => {
      const open = windowAt("/m/mantencion")
      const worker = loadWorker([open])
      await worker.click({ url: "/mantencion/notas-pedido/np-1" })
      expect(open.navigate).not.toHaveBeenCalled()
      expect(open.focus).not.toHaveBeenCalled()
      expect(worker.opened).toEqual([`${ORIGIN}/mantencion/notas-pedido/np-1`])
    })

    it("ignora las ventanas de la plataforma que no son la app y, si la ventana de la app no responde, abre otra", async () => {
      const dashboard = windowAt("/dashboard")
      const dead = windowAt("/m/mantencion")
      dead.focus.mockRejectedValue(new Error("sin respuesta"))
      const worker = loadWorker([dashboard, dead])
      await worker.click({ url: "/m/mantencion?ot=abc123" })
      expect(dashboard.focus).not.toHaveBeenCalled()
      expect(worker.opened).toEqual([`${ORIGIN}/m/mantencion?ot=abc123`])
    })

    it("un aviso sin datos o con un enlace ajeno abre la app, no otro sitio", async () => {
      for (const data of [undefined, null, {}, { url: "https://evil.example" }, { url: "//evil.example" }, { url: "/\t/evil.com" }, { url: "/\n/evil.com" }]) {
        const worker = loadWorker([])
        await worker.click(data)
        expect(worker.opened).toEqual([`${ORIGIN}/m/mantencion`])
      }
    })
  })
})
