import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser } from "patchright"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import type { ContextoScraping } from "../adapters/base"
import { AdapterPortalOv } from "../adapters/portal_ov"
import { resolverCaptchaDeIngreso } from "../captcha/portal"
import { conNavegador } from "./navegador"

vi.mock("../captcha/portal", () => ({ resolverCaptchaDeIngreso: vi.fn() }))

/** Login de `ov.*` con código por correo: Chromium real y portal simulado, sin red. */
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwcnVlYmEifQ.firma-de-prueba"
/** Credencial que el portal entrega antes de validar el código: no debe usarse. */
const PROVISIONAL = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwcm92aXNpb25hbCJ9.firma-provisional"
let browser: Browser

beforeAll(async () => {
  if (conNavegador) browser = await chromium.launch({ headless: true })
})
afterAll(async () => {
  await browser?.close()
})

const jwtQueVenceEn = (min: number) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ exp: Math.round(Date.now() / 1000 + min * 60) })).toString("base64url")}.firma`

const PORTAL = `<!doctype html><body><main></main><script>
  const main = document.querySelector("main")
  const cuenta = () => {
    history.pushState({}, "", "/mi-cuenta/")
    main.innerHTML = "<h1>Estado de Cuenta</h1>"
    fetch("/api/account/resumen", { headers: { Authorization: "Bearer ${JWT}" } })
  }
  const codigo = () => {
    main.innerHTML = '<h1>Verificación de acceso</h1><p>Hemos enviado un código de verificación de 4 dígitos a tu correo electrónico.</p>' +
      '<input maxlength="1"><button type="button" id="verificar">Verificar código</button>'
    document.querySelector("#verificar").onclick = cuenta
  }
  const guardado = /sesion=([^;]+)/.exec(document.cookie)?.[1]
  if (guardado && location.pathname === "/mi-cuenta/") fetch("/api/account/resumen", { headers: { Authorization: "Bearer " + guardado } })
  else if (guardado) location.replace("/mi-cuenta/")
  else if (location.search === "?abierta") cuenta()
  else if (location.pathname === "/mi-cuenta/") location.replace("/")
  else {
    main.innerHTML = '<form><input name="rut"><input name="password" type="password"><button type="submit">Ingresar</button></form>'
    document.querySelector("form").onsubmit = async (e) => {
      e.preventDefault()
      await fetch("/api/auth/login/", { method: "POST", body: "{}" })
      codigo()
      fetch("/api/auth/estado", { headers: { Authorization: "Bearer ${PROVISIONAL}" } })
    }
  }
</script></body>`

async function preparar(opciones: { sesionAbierta?: boolean; codigo?: string | null }) {
  const browserContext = await browser.newContext()
  const page = await browserContext.newPage()
  let logins = 0
  const pedidos: Date[] = []
  await page.route("https://ov.test/**", async (route) => {
    const url = route.request().url()
    if (url.includes("/api/auth/login")) logins++
    if (url.includes("/api/auth/login")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ token: PROVISIONAL }) })
    if (url.includes("/api/")) return route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
    if (opciones.sesionAbierta && !url.includes("?abierta")) {
      return route.fulfill({ status: 200, contentType: "text/html", body: '<script>location.replace("/mi-cuenta/?abierta")</script>' })
    }
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: PORTAL })
  })
  const ctx = {
    cuenta: { id: "c", concesionaria: "puente_industrial", nombre: "Prueba" },
    page, browserContext, dirDescargas: tmpdir(), sesion: {} as Record<string, unknown>,
    log: () => {}, advertir: () => {}, guardarEvidencia: async () => null,
    leerCodigoCorreo: async (desde: Date) => {
      pedidos.push(desde)
      return opciones.codigo ?? null
    },
  } as unknown as ContextoScraping
  const adapter = new AdapterPortalOv({ clave: "puente_industrial", nombre: "Puente Industrial", urlBase: "https://ov.test", porConvenio: true })
  return { ctx, pedidos, logins: () => logins, ingresar: () => adapter.login(ctx, "11111111-1", "x"), cerrar: () => browserContext.close() }
}

describe.skipIf(!conNavegador)("código por correo en ov.*", () => {
  it("escribe el código que llegó por correo y usa la sesión que abre el portal, sin pedir otro", async () => {
    const p = await preparar({ codigo: "4" })
    await p.ingresar()
    expect(p.pedidos).toHaveLength(1)
    expect(p.ctx.sesion.tokenOv).toBe(JWT)
    expect(p.ctx.sesion.reloginOv).toBeUndefined()
    expect(p.logins()).toBe(1)
    await p.cerrar()
  }, 40_000)

  it("si el código no llega no entra, no culpa a la clave ni usa la credencial provisional", async () => {
    const p = await preparar({ codigo: null })
    await expect(p.ingresar()).rejects.toThrow(/envió un código por correo y no se pudo leer/)
    expect(p.ctx.sesion.tokenOv).toBeUndefined()
    expect(p.ctx.sesion.reloginOv).toBeUndefined()
    expect(p.logins()).toBe(1)
    await p.cerrar()
  }, 40_000)

  it("con la sesión abierta reutiliza el token de la página y no vuelve a ingresar", async () => {
    const p = await preparar({ sesionAbierta: true })
    await p.ingresar()
    expect(p.ctx.sesion.tokenOv).toBe(JWT)
    expect(p.ctx.sesion.reloginOv).toBeUndefined()
    expect(p.pedidos).toHaveLength(0)
    expect(p.logins()).toBe(0)
    await p.cerrar()
  }, 40_000)
})

describe.skipIf(!conNavegador)("código por correo leído automáticamente", () => {
  const PORTAL_4 = `<!doctype html><body><main></main><script>
    const main = document.querySelector("main")
    const cuenta = () => {
      history.pushState({}, "", "/mi-cuenta/")
      main.innerHTML = "<h1>Estado de Cuenta</h1>"
      fetch("/api/account/resumen", { headers: { Authorization: "Bearer ${JWT}" } })
    }
    main.innerHTML = '<form><input name="rut"><input name="password" type="password"><button type="submit">Ingresar</button></form>'
    document.querySelector("form").onsubmit = (e) => {
      e.preventDefault()
      main.innerHTML = '<h1>Verificación de acceso</h1><p>Hemos enviado un código de verificación de 4 dígitos a tu correo electrónico.</p>' +
        '<input maxlength="1"><input maxlength="1"><input maxlength="1"><input maxlength="1">' +
        '<button type="button" id="verificar">Verificar código</button>'
      document.querySelector("#verificar").onclick = () => {
        const digitos = [...document.querySelectorAll("input")].filter(i => i.name === "").map(i => i.value).join("")
        if (digitos === "4821") cuenta()
        else main.querySelector("h1").textContent = "Código incorrecto"
      }
    }
  </script></body>`

  it("escribe el código del correo y verifica sin pedir intervención", async () => {
    const browserContext = await browser.newContext()
    const page = await browserContext.newPage()
    await page.route("https://ov.test/**", (route) =>
      route.request().url().includes("/api/")
        ? route.fulfill({ contentType: "application/json", body: "{}" })
        : route.fulfill({ contentType: "text/html; charset=utf-8", body: PORTAL_4 }),
    )
    let desdePedido: Date | undefined
    const ctx = {
      cuenta: { id: "c", concesionaria: "puente_industrial", nombre: "Prueba" },
      page, browserContext, dirDescargas: tmpdir(), sesion: {} as Record<string, unknown>,
      log: () => {}, advertir: () => {}, guardarEvidencia: async () => null,
      leerCodigoCorreo: async (desde: Date) => {
        desdePedido = desde
        return "4821"
      },
    } as unknown as ContextoScraping
    const adapter = new AdapterPortalOv({
      clave: "puente_industrial",
      nombre: "Puente Industrial",
      urlBase: "https://ov.test",
      porConvenio: true,
    })
    await adapter.login(ctx, "11111111-1", "x")
    expect(ctx.sesion.tokenOv).toBe(JWT)
    expect(desdePedido).toBeInstanceOf(Date)
    await browserContext.close()
  }, 40_000)
})

describe.skipIf(!conNavegador)("sesión guardada por vencer", () => {
  it.each([[2, 1], [12, 0]])("con %i min restantes ingresa de nuevo %i vez", async (minutos, ingresos) => {
    const p = await preparar({ codigo: "4" })
    const guardado = jwtQueVenceEn(minutos)
    await p.ctx.browserContext.addCookies([{ name: "sesion", value: guardado, url: "https://ov.test" }])
    await p.ingresar()
    expect(p.logins()).toBe(ingresos)
    expect(p.pedidos).toHaveLength(ingresos)
    expect(p.ctx.sesion.tokenOv).toBe(ingresos ? JWT : guardado)
    await p.cerrar()
  }, 50_000)
})

describe.skipIf(!conNavegador)("CAPTCHA en el ingreso (Costa Arauco)", () => {
  /** Con una sesión vencida el portal entra a la cuenta por un instante y vuelve al formulario. */
  const portal = `<!doctype html><body><main></main><script>
    const main = document.querySelector("main")
    const cuenta = (t) => {
      history.pushState({}, "", "/mi-cuenta/")
      return fetch("/api/account/resumen", { headers: { Authorization: "Bearer " + t } })
    }
    const formulario = () => {
      history.pushState({}, "", "/")
      main.innerHTML = '<form><input name="rut"><input name="password" type="password"><button type="button" id="captcha">No soy un robot</button><div class="g-recaptcha" style="width:304px;height:78px;display:block"></div><button type="submit" disabled>Ingresar</button></form>'
      document.querySelector("#captcha").onclick = () => { document.querySelector("[type=submit]").disabled = false }
      document.querySelector("form").onsubmit = async (e) => {
        e.preventDefault()
        const { token } = await (await fetch("/api/auth/login", { method: "POST", body: "{}" })).json()
        localStorage.setItem("token", token)
        main.innerHTML = "<h1>Estado de Cuenta</h1>"
        cuenta(token)
      }
    }
    const guardado = localStorage.getItem("token")
    if (guardado) cuenta(guardado).then(() => setTimeout(formulario, 300))
    else formulario()
  </script></body>`

  it("con una sesión vencida guardada resuelve el CAPTCHA y no ingresa por API", async () => {
    const browserContext = await browser.newContext()
    const page = await browserContext.newPage()
    let logins = 0
    await page.route("https://ov.test/**", (route) => {
      const url = route.request().url()
      if (url.includes("/api/auth/login")) logins++
      return url.includes("/api/")
        ? route.fulfill({ contentType: "application/json", body: JSON.stringify(url.includes("login") ? { token: JWT } : {}) })
        : route.fulfill({ contentType: "text/html; charset=utf-8", body: portal })
    })
    await page.goto("https://ov.test/")
    await page.evaluate((t) => localStorage.setItem("token", t), jwtQueVenceEn(-60))
    vi.mocked(resolverCaptchaDeIngreso).mockImplementation(async () => {
      await page.click("#captcha")
      return { ok: true, bloqueado: false, via: "audio", intentado: true }
    })
    const ctx = {
      cuenta: { id: "c" }, page, browserContext, sesion: {} as Record<string, unknown>,
      log: () => {}, advertir: () => {},
    } as unknown as ContextoScraping
    await new AdapterPortalOv({ clave: "costa_arauco", nombre: "Costa Arauco", urlBase: "https://ov.test", ingresoVerificado: true }).login(ctx, "11111111-1", "x")
    expect(resolverCaptchaDeIngreso).toHaveBeenCalledTimes(1)
    expect(ctx.sesion).toMatchObject({ tokenOv: JWT })
    expect(ctx.sesion.reloginOv).toBeUndefined()
    expect(logins).toBe(1)
    await browserContext.close()
  }, 50_000)
})

describe.skipIf(!conNavegador)("tránsitos por convenio (Puente Industrial)", () => {
  const fila = (licensePlate: string, entryDate: string, transitRate: unknown = 2316) => ({
    licensePlate, entryDate, transitRate, entryGate: "P1 Puente Industrial Sentido NS", category: "Buses y Camiones", documentNumber: 0,
  })

  async function consultar(porPatente: Record<string, unknown>) {
    const urls: string[] = []
    const avisos: string[] = []
    const fuentes: { nombre: string; filas: number; ceroExplicito?: boolean }[] = []
    const controles: { unidad: string; esperados: number; consultados: number }[] = []
    const resp = (status: number, cuerpo: unknown) => ({
      ok: () => status === 200, status: () => status, headers: () => ({}), json: async () => cuerpo, body: async () => Buffer.from(JSON.stringify(cuerpo)),
    })
    const request = {
      get: async (url: string) => {
        urls.push(url)
        if (url.endsWith("/api/account/contract/")) {
          return resp(200, [{ contractCode: 11, vehicles: [{ licensePlate: "KXZD19" }] }, { contractCode: 22, vehicles: [{ licensePlate: "SZGB72" }] }])
        }
        const datos = porPatente[new URL(url).searchParams.get("licensePlate")!]
        return Array.isArray(datos) ? resp(200, datos) : resp(400, {})
      },
    }
    const ctx = {
      cuenta: { id: "c" }, browserContext: { request }, dirDescargas: mkdtempSync(join(tmpdir(), "peajes-pi-")), sesion: { tokenOv: JWT },
      log: () => {}, advertir: (m: string) => avisos.push(m),
      registrarFuente: (f: (typeof fuentes)[number]) => fuentes.push(f), registrarControl: (c: (typeof controles)[number]) => controles.push(c),
    } as unknown as ContextoScraping
    const adapter = new AdapterPortalOv({ clave: "puente_industrial", nombre: "Puente Industrial", urlBase: "https://ov.test", porConvenio: true })
    const ritmo = process.env.PEAJES_RITMO
    process.env.PEAJES_RITMO = "0.001"
    try {
      return { filas: await adapter.obtenerTransitos(ctx, "2026-11-01", "2026-11-30"), urls, avisos, fuentes, controles }
    } finally {
      if (ritmo === undefined) delete process.env.PEAJES_RITMO
      else process.env.PEAJES_RITMO = ritmo
    }
  }

  it("incluye el último día aunque el portal excluya la fecha final, y descarta los días vecinos", async () => {
    const r = await consultar({
      KXZD19: [fila("KXZD19", "2026-10-31 23:59:59"), fila("KXZD19", "2026-11-01 00:00:00"), fila("KXZD19", "2026-11-30 23:10:00")],
      SZGB72: [],
    })
    expect(r.urls[1]).toContain("/transit/11?licensePlate=KXZD19&dateStart=2026-10-31&dateEnd=2026-12-01&documentStatus=TODOS")
    expect(r.filas.map((f) => f.fechaHora)).toEqual(["2026-11-01T00:00:00", "2026-11-30T23:10:00"])
    expect(r.filas[0]).toMatchObject({ patente: "KXZD19", monto: 2316, sentido: "NS", documento: null })
    expect(r.fuentes.map((f) => [f.filas, f.ceroExplicito])).toEqual([[2, false], [0, true]])
    expect(r.controles.every((c) => c.esperados === c.consultados)).toBe(true)
    expect(r.avisos).toEqual([])
  })

  it("si el portal rechaza la sesión se detiene, sin ingresar por API", async () => {
    let ingresos = 0
    const rechazo = { ok: () => false, status: () => 401, headers: () => ({}), json: async () => ({}), body: async () => Buffer.from("{}") }
    const ctx = {
      cuenta: { id: "c" }, sesion: { tokenOv: JWT }, log: () => {}, advertir: () => {}, dirDescargas: tmpdir(),
      browserContext: { request: { get: async () => rechazo, post: async () => { ingresos++; return rechazo } } },
    } as unknown as ContextoScraping
    const adapter = new AdapterPortalOv({ clave: "puente_industrial", nombre: "Puente Industrial", urlBase: "https://ov.test", porConvenio: true })
    await expect(adapter.obtenerTransitos(ctx, "2026-11-01", "2026-11-30")).rejects.toThrow(/rechazó el token/)
    expect(ingresos).toBe(0)
  })

  it("avisa y no da por cero una patente rechazada o con filas ilegibles", async () => {
    const r = await consultar({ KXZD19: [fila("KXZD19", "2026-11-03 11:45:42", null)] })
    expect(r.filas).toHaveLength(0)
    expect(r.fuentes).toMatchObject([{ ceroExplicito: false }])
    expect(r.avisos.join(" ")).toMatch(/KXZD19: filas ilegibles.*SZGB72 en el convenio 22 \(HTTP 400\)/)
    expect(r.controles).toContainEqual({ unidad: "Patentes por convenio", esperados: 2, consultados: 1 })
  })
})
