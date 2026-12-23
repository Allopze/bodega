import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser, type BrowserContext, type Page } from "patchright"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { ContextoScraping } from "../adapters/base"
import { IngresoPendienteError } from "../adapters/errores"
import { enviarLogin } from "../adapters/login_flujo"
import { leerMetodoLogin } from "../adapters/sesion"
import { resolverCaptchaDeIngreso } from "../captcha/portal"
import { conNavegador } from "./navegador"

vi.mock("../captcha/portal", () => ({ resolverCaptchaDeIngreso: vi.fn() }))

const RAIZ = "https://verificacion.test"
let browser: Browser, browserContext: BrowserContext, page: Page, dir = ""

beforeAll(async () => { if (conNavegador) browser = await chromium.launch({ headless: true }) })
afterAll(async () => { await browser?.close() })
beforeEach(async () => {
  if (!conNavegador) return
  dir = mkdtempSync(join(tmpdir(), "verificacion-"))
  vi.stubEnv("PEAJES_RITMO", "0.001")
  vi.stubEnv("CAPTCHA_LOCAL", "auto")
  vi.mocked(resolverCaptchaDeIngreso).mockReset()
  browserContext = await browser.newContext()
  page = await browserContext.newPage()
  // Los portales cargan reCAPTCHA desde Google: en el test no debe salir a la red.
  await page.route("https://www.google.com/**", (r) => r.abort())
})
afterEach(async () => {
  await browserContext?.close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

function contexto() {
  const ctx = {
    cuenta: { id: "verificacion_prueba" }, page, browserContext, sesion: {}, dirDescargas: dir, log: () => {}, advertir: () => {},
  } as unknown as ContextoScraping
  return { ctx }
}

const contador = `<input id="contador" value="0"><script>
  const sumar = () => { const c = document.querySelector("#contador"); c.value = String(Number(c.value) + 1) }
</script>`
const formulario = `<form action="/login"><input id="RUT"><input id="RUTDV"><input id="PASSWORD" type="password"><button id="send" type="button">Ingresar</button></form>`
const panel = "<body><a>Cerrar sesión</a></body>"

describe.skipIf(!conNavegador)("Cloudflare Turnstile diferido", () => {
  it("espera el token y reenvía el formulario sin intervención", async () => {
    await page.route(`${RAIZ}/**`, (r) => {
      const ruta = new URL(r.request().url()).pathname
      if (ruta === "/panel") return r.fulfill({ contentType: "text/html", body: panel })
      return r.fulfill({
        contentType: "text/html",
        body: `<!doctype html><body>${formulario}${contador}<script>
          document.querySelector("#send").addEventListener("click", () => {
            sumar()
            if (Number(document.querySelector("#contador").value) > 1) { location.href = "${RAIZ}/panel"; return }
            const caja = document.createElement("div")
            caja.className = "cf-turnstile"
            document.body.append(caja)
            const campo = document.createElement("input")
            campo.type = "hidden"
            campo.name = "cf-turnstile-response"
            document.body.append(campo)
            setTimeout(() => { campo.value = "0".repeat(40) }, 150)
          })
        </script></body>`,
      })
    })

    const c = contexto()
    await page.goto(`${RAIZ}/login`)
    await enviarLogin(c.ctx, {
      nombre: "Costanera de prueba",
      selectorFormulario: "#PASSWORD",
      enviar: () => page.click("#send"),
      urlExito: /\/panel/,
      timeoutMs: 900,
      turnstileDiferido: true,
      esperaTurnstileMs: 1_500,
    })

    expect(leerMetodoLogin(c.ctx)).toBe("automatica")
    expect(new URL(page.url()).pathname).toBe("/panel")
  }, 30_000)

  it("detecta el token cuando el portal solo lo expone por turnstile.getResponse()", async () => {
    await page.route(`${RAIZ}/**`, (r) => {
      if (new URL(r.request().url()).pathname === "/panel") return r.fulfill({ contentType: "text/html", body: panel })
      return r.fulfill({
        contentType: "text/html",
        body: `<!doctype html><body>${formulario}${contador}<script>
          let token = ""
          window.turnstile = { getResponse: () => token }
          document.querySelector("#send").addEventListener("click", () => {
            sumar()
            if (Number(document.querySelector("#contador").value) > 1) { location.href = "${RAIZ}/panel"; return }
            const caja = document.createElement("div")
            caja.className = "turnstile-container"
            document.body.append(caja)
            setTimeout(() => { token = "1".repeat(40) }, 150)
          })
        </script></body>`,
      })
    })

    const c = contexto()
    await page.goto(`${RAIZ}/login`)
    await enviarLogin(c.ctx, {
      nombre: "Costanera de prueba",
      selectorFormulario: "#PASSWORD",
      enviar: () => page.click("#send"),
      urlExito: /\/panel/,
      timeoutMs: 900,
      turnstileDiferido: true,
      esperaTurnstileMs: 1_500,
    })

    expect(new URL(page.url()).pathname).toBe("/panel")
  }, 30_000)

  it("informa que no pudo entrar cuando Cloudflare no entrega el token", async () => {
    await page.route(`${RAIZ}/**`, (r) => {
      if (new URL(r.request().url()).pathname === "/panel") return r.fulfill({ contentType: "text/html", body: panel })
      return r.fulfill({
        contentType: "text/html",
        body: `<!doctype html><body>${formulario}${contador}<script>
          document.querySelector("#send").addEventListener("click", () => {
            sumar()
            if (document.querySelector(".cf-turnstile")) return
            const caja = document.createElement("div")
            caja.className = "cf-turnstile"
            document.body.append(caja)
          })
        </script></body>`,
      })
    })

    const c = contexto()
    await page.goto(`${RAIZ}/login`)
    await expect(enviarLogin(c.ctx, {
      nombre: "Costanera de prueba",
      selectorFormulario: "#PASSWORD",
      enviar: () => page.click("#send"),
      urlExito: /\/panel/,
      timeoutMs: 900,
      turnstileDiferido: true,
      esperaTurnstileMs: 1_200,
    })).rejects.toBeInstanceOf(IngresoPendienteError)
  }, 30_000)
})

describe.skipIf(!conNavegador)("reCAPTCHA v3 invisible", () => {
  const conV3 = (alEnviar: string) => page.route(`${RAIZ}/**`, (r) => {
    const ruta = new URL(r.request().url()).pathname
    if (ruta === "/panel") return r.fulfill({ contentType: "text/html", body: panel })
    return r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><body>${formulario}${contador}
        <input type="hidden" name="g-recaptcha-response">
        <script src="https://www.google.com/recaptcha/api.js?render=clave"></script>
        <script>
          document.querySelector("#send").addEventListener("click", () => {
            sumar()
            const enviados = Number(document.querySelector("#contador").value)
            ${alEnviar}
          })
        </script></body>`,
    })
  })

  it("reintenta el envío antes de darse por vencido", async () => {
    await conV3("")
    const c = contexto()

    await page.goto(`${RAIZ}/login`)
    const error = await enviarLogin(c.ctx, {
      nombre: "Vespucio Norte de prueba",
      selectorFormulario: "#PASSWORD",
      enviar: () => page.click("#send"),
      timeoutMs: 700,
    }).catch((err: Error) => err)

    expect(error).toBeInstanceOf(IngresoPendienteError)
    // El envío inicial más los dos reintentos del flujo invisible.
    expect(await page.inputValue("#contador")).toBe("3")
  }, 30_000)

  it("entra solo cuando un reintento deja la sesión iniciada", async () => {
    await conV3(`if (enviados > 1) location.href = "${RAIZ}/panel"`)
    const c = contexto()

    await page.goto(`${RAIZ}/login`)
    await enviarLogin(c.ctx, {
      nombre: "Vespucio Norte de prueba",
      selectorFormulario: "#PASSWORD",
      enviar: () => page.click("#send"),
      urlExito: /\/panel/,
      timeoutMs: 700,
    })

    expect(leerMetodoLogin(c.ctx)).toBe("automatica")
    expect(new URL(page.url()).pathname).toBe("/panel")
  }, 30_000)
})

describe.skipIf(!conNavegador)("reCAPTCHA v2 interactivo con solver local", () => {
  const conV2 = () => page.route(`${RAIZ}/**`, (r) => {
    const ruta = new URL(r.request().url()).pathname
    if (ruta === "/panel") return r.fulfill({ contentType: "text/html", body: panel })
    return r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><body>${formulario}${contador}
        <div class="g-recaptcha" style="width:304px;height:78px;display:block"></div>
        <script>
          document.querySelector("#send").addEventListener("click", () => {
            sumar()
            if (Number(document.querySelector("#contador").value) > 1) {
              location.href = "${RAIZ}/panel"
            }
          })
        </script></body>`,
    })
  })

  it("resuelve el reCAPTCHA v2 con el motor local y entra", async () => {
    vi.mocked(resolverCaptchaDeIngreso).mockResolvedValue({ ok: true, bloqueado: false, via: "audio", intentado: true })
    await conV2()
    const c = contexto()

    await page.goto(`${RAIZ}/login`)
    await enviarLogin(c.ctx, {
      nombre: "Costanera de prueba",
      selectorFormulario: "#PASSWORD",
      enviar: () => page.click("#send"),
      urlExito: /\/panel/,
      timeoutMs: 900,
    })

    expect(vi.mocked(resolverCaptchaDeIngreso)).toHaveBeenCalledTimes(1)
    const llamada = vi.mocked(resolverCaptchaDeIngreso).mock.calls[0]
    expect(llamada?.[0]).toBe(c.ctx)
    expect(llamada?.[1]).toMatchObject({ clave: "verificacion_prueba", etiqueta: "Costanera de prueba" })
    expect(leerMetodoLogin(c.ctx)).toBe("automatica")
    expect(new URL(page.url()).pathname).toBe("/panel")
  }, 30_000)

  it("si el motor local no lo resuelve, lo informa sin insistir", async () => {
    vi.mocked(resolverCaptchaDeIngreso).mockResolvedValue({ ok: false, bloqueado: false, via: null, intentado: true })
    await conV2()
    await page.goto(`${RAIZ}/login`)
    await expect(
      enviarLogin(contexto().ctx, {
        nombre: "Costanera de prueba",
        selectorFormulario: "#PASSWORD",
        enviar: () => page.click("#send"),
        timeoutMs: 900,
      }),
    ).rejects.toBeInstanceOf(IngresoPendienteError)
    expect(vi.mocked(resolverCaptchaDeIngreso)).toHaveBeenCalledTimes(1)
  }, 30_000)

  it("si Google bloquea, lo informa", async () => {
    vi.mocked(resolverCaptchaDeIngreso).mockResolvedValue({ ok: false, bloqueado: true, via: null, intentado: true })
    await conV2()
    const c = contexto()

    await page.goto(`${RAIZ}/login`)
    await expect(
      enviarLogin(c.ctx, {
        nombre: "Costanera de prueba",
        selectorFormulario: "#PASSWORD",
        enviar: () => page.click("#send"),
        timeoutMs: 900,
      }),
    ).rejects.toThrow(/Google bloque/)

  }, 30_000)
})
