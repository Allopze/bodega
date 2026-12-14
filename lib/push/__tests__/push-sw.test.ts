import { readFileSync } from "node:fs"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import { describe, expect, it, vi } from "vitest"

/**
 * `public/push-sw.js` (AV-6) no es un módulo: se carga en un contexto aislado y se disparan sus eventos como lo haría el
 * navegador. Lo que más importa: NO tiene `fetch` (no puede intercambiar ni romper nada de la plataforma), siempre
 * muestra algo ante un push (el navegador lo exige) y nunca abre un enlace ajeno.
 */

const SOURCE = readFileSync(join(process.cwd(), "public/push-sw.js"), "utf8")
const ORIGIN = "https://plataforma.test"

type Handler = (event: unknown) => void
interface FakeClient { url: string; focus: ReturnType<typeof vi.fn>; navigate: ReturnType<typeof vi.fn> }

function loadWorker(windows: FakeClient[] = []) {
  const handlers: Record<string, Handler> = {}
  const shown: Array<{ title: string; options: Record<string, unknown> }> = []
  const opened: string[] = []
  const claimed = vi.fn(async () => undefined)
  const skipped = vi.fn()
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => { handlers[type] = handler },
    skipWaiting: skipped,
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }) } },
    clients: { claim: claimed, matchAll: async () => windows, openWindow: async (url: string) => { opened.push(url) } },
  }
  runInNewContext(SOURCE, { self, URL, Promise, console })
  const wait = async (fire: (waitUntil: (promise: Promise<unknown>) => void) => void) => {
    const waits: Promise<unknown>[] = []
    fire((promise) => { waits.push(promise) })
    await Promise.all(waits)
  }
  return {
    handlers, shown, opened, claimed, skipped,
    push: (payload: unknown, raw = false) => wait((waitUntil) => handlers.push!({
      data: payload === undefined ? null : { json: () => (raw ? JSON.parse(payload as string) : payload) },
      waitUntil,
    })),
    click: async (data: unknown) => {
      const closed = vi.fn()
      await wait((waitUntil) => handlers.notificationclick!({ notification: { data, close: closed }, waitUntil }))
      return { closed }
    },
  }
}

const windowAt = (path: string): FakeClient => {
  const client: FakeClient = { url: `${ORIGIN}${path}`, focus: vi.fn(), navigate: vi.fn() }
  client.focus.mockImplementation(async () => client)
  return client
}

describe("service worker de avisos de la plataforma (AV-6)", () => {
  it("no tiene manejador `fetch`: no intercepta, guarda ni sirve nada", () => {
    expect(SOURCE).not.toMatch(/addEventListener\(\s*["']fetch["']/)
    const worker = loadWorker()
    expect(Object.keys(worker.handlers).sort()).toEqual(["activate", "install", "notificationclick", "push"])
  })

  it("se activa de inmediato y toma las páginas de su alcance que aún no tenían worker", async () => {
    const worker = loadWorker()
    worker.handlers.install!({})
    expect(worker.skipped).toHaveBeenCalledTimes(1)
    const waits: Promise<unknown>[] = []
    worker.handlers.activate!({ waitUntil: (promise: Promise<unknown>) => { waits.push(promise) } })
    await Promise.all(waits)
    expect(worker.claimed).toHaveBeenCalledTimes(1)
  })

  describe("push", () => {
    it("muestra el aviso con su texto, su agrupador y su enlace", async () => {
      const worker = loadWorker()
      await worker.push({ v: 1, kind: "permit_stopped", title: "Permiso de trabajo suspendido", body: "PT-0007 · El trabajo debe detenerse.", url: "/prevencion/permisos/p7", tag: "permit:suspended:p7:3" })
      expect(worker.shown).toEqual([{
        title: "Permiso de trabajo suspendido",
        options: { body: "PT-0007 · El trabajo debe detenerse.", tag: "permit:suspended:p7:3", data: { url: "/prevencion/permisos/p7" } },
      }])
    })

    it("siempre muestra algo, aunque el mensaje no se entienda (el navegador lo exige)", async () => {
      for (const bad of [undefined, null, "texto suelto", 42, {}]) {
        const worker = loadWorker()
        await worker.push(bad)
        expect(worker.shown).toHaveLength(1)
        expect(worker.shown[0]!.title).toBe("Tienes un aviso nuevo")
        expect(worker.shown[0]!.options).toMatchObject({ data: { url: "/dashboard" } })
      }
      const worker = loadWorker()
      await worker.push("{no es json", true)
      expect(worker.shown).toHaveLength(1)
    })

    it("un enlace que no es una ruta propia cae al inicio (nada puede abrir otro sitio desde el aviso)", async () => {
      for (const url of ["https://evil.example/x", "//evil.example/x", "javascript:alert(1)", "\\\\evil", 7, null]) {
        const worker = loadWorker()
        await worker.push({ v: 1, title: "x", body: "y", url, tag: "t" })
        expect(worker.shown[0]!.options).toMatchObject({ data: { url: "/dashboard" } })
      }
    })

    it("el analizador de URL quita tabuladores y saltos de línea: «/\\t/evil.com» no termina en «//evil.com»", async () => {
      for (const url of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\t\t/evil.com/x?y=1", "/\r\n/evil.com"]) {
        const worker = loadWorker()
        await worker.push({ v: 1, title: "x", body: "y", url, tag: "t" })
        expect(worker.shown[0]!.options, JSON.stringify(url)).toMatchObject({ data: { url: "/dashboard" } })
      }
      // Una ruta propia con un carácter que el analizador normaliza sigue valiendo, ya normalizada.
      const worker = loadWorker()
      await worker.push({ v: 1, title: "x", body: "y", url: "/prevencion/per\tmisos/p1?a=1#b", tag: "t" })
      expect(worker.shown[0]!.options).toMatchObject({ data: { url: "/prevencion/permisos/p1?a=1#b" } })
    })

    it("acota el largo de lo que muestra", async () => {
      const worker = loadWorker()
      await worker.push({ title: "T".repeat(500), body: "b".repeat(900), url: "/dashboard", tag: "g".repeat(200) })
      expect(worker.shown[0]!.title).toHaveLength(120)
      expect((worker.shown[0]!.options.body as string)).toHaveLength(200)
      expect((worker.shown[0]!.options.tag as string)).toHaveLength(64)
    })
  })

  describe("al tocar el aviso", () => {
    it("cierra la notificación y abre el enlace en una ventana nueva", async () => {
      const worker = loadWorker([])
      const { closed } = await worker.click({ url: "/prevencion/ppa/ppa-1" })
      expect(closed).toHaveBeenCalledTimes(1)
      expect(worker.opened).toEqual([`${ORIGIN}/prevencion/ppa/ppa-1`])
    })

    it("nunca cambia la página de una ventana abierta (podría tener un formulario a medio llenar)", async () => {
      const other = windowAt("/solicitudes/nueva")
      const worker = loadWorker([other])
      await worker.click({ url: "/prevencion/ppa/ppa-1" })
      expect(other.navigate).not.toHaveBeenCalled()
      expect(other.focus).not.toHaveBeenCalled()
      expect(worker.opened).toEqual([`${ORIGIN}/prevencion/ppa/ppa-1`])
    })

    it("si ya hay una ventana en ese mismo enlace, la enfoca en vez de abrir otra", async () => {
      const same = windowAt("/prevencion/ppa/ppa-1")
      const worker = loadWorker([windowAt("/dashboard"), same])
      await worker.click({ url: "/prevencion/ppa/ppa-1" })
      expect(same.focus).toHaveBeenCalledTimes(1)
      expect(worker.opened).toEqual([])
    })

    it("si esa ventana ya no responde, abre otra", async () => {
      const dead = windowAt("/prevencion/ppa/ppa-1")
      dead.focus.mockRejectedValue(new Error("sin respuesta"))
      const worker = loadWorker([dead])
      await worker.click({ url: "/prevencion/ppa/ppa-1" })
      expect(worker.opened).toEqual([`${ORIGIN}/prevencion/ppa/ppa-1`])
    })

    it("un aviso sin datos o con un enlace ajeno abre el inicio, no otro sitio", async () => {
      for (const data of [undefined, null, {}, { url: "https://evil.example" }, { url: "//evil.example" }, { url: "/\t/evil.com" }, { url: "/\n/evil.com" }]) {
        const worker = loadWorker([])
        await worker.click(data)
        expect(worker.opened).toEqual([`${ORIGIN}/dashboard`])
      }
    })
  })
})
