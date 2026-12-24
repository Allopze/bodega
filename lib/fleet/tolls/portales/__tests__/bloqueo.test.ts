import { EventEmitter } from "node:events"
import type { Page } from "patchright"
import { describe, expect, it } from "vitest"
import { vigilarBloqueo } from "../navegador/bloqueo"

function pagina() {
  const principal = {}
  const eventos = Object.assign(new EventEmitter(), { mainFrame: () => principal })
  const pedir = (op: { method?: string; frame?: object; navegacion?: boolean; error?: string } = {}) => {
    const pedido = {
      isNavigationRequest: () => op.navegacion ?? true,
      frame: () => op.frame ?? principal,
      method: () => op.method ?? "GET",
      failure: () => (op.error ? { errorText: op.error } : null),
    }
    eventos.emit("request", pedido)
    return {
      responde: (status: number) => eventos.emit("response", { request: () => pedido, status: () => status }),
      falla: () => eventos.emit("requestfailed", pedido),
    }
  }
  return { pedir, cerrado: vigilarBloqueo(eventos as unknown as Page) }
}

describe("portal que no le abre a esta conexión", () => {
  it("lo está si la última página no responde, falla o es rechazada", () => {
    const { pedir, cerrado } = pagina()
    expect(cerrado()).toBe(false)
    const primera = pedir()
    expect(cerrado()).toBe(true)
    primera.responde(200)
    expect(cerrado()).toBe(false)
    pedir({ error: "net::ERR_CONNECTION_TIMED_OUT" }).falla()
    expect(cerrado()).toBe(true)
    for (const [status, esperado] of [[403, true], [429, true], [404, false], [500, false]] as const) {
      pedir().responde(status)
      expect(cerrado(), String(status)).toBe(esperado)
    }
  })

  it("no lo está si rechaza el formulario enviado, un recurso o un marco", () => {
    const { pedir, cerrado } = pagina()
    pedir().responde(200)
    pedir({ navegacion: false }).responde(403)
    pedir({ frame: {} }).responde(403)
    expect(cerrado()).toBe(false)
    const envio = pedir({ method: "POST" })
    expect(cerrado()).toBe(false)
    envio.responde(403)
    expect(cerrado()).toBe(false)
  })

  it("una página que cancela el navegador no cuenta como rechazo", () => {
    const { pedir, cerrado } = pagina()
    pedir({ error: "net::ERR_ABORTED" }).falla()
    expect(cerrado()).toBe(false)
  })
})
