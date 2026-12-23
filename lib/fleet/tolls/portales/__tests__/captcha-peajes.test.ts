import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser, type BrowserContext, type Page } from "patchright"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { ContextoScraping } from "../adapters/base"
import { AdapterPortalOv } from "../adapters/portal_ov"
import { resolverCaptchaDeIngreso } from "../captcha/portal"
import { conNavegador } from "./navegador"

vi.mock("../captcha/portal", () => ({ resolverCaptchaDeIngreso: vi.fn() }))

const RAIZ = "https://ov.test"
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwcnVlYmEifQ.firma-de-prueba"

const LOGIN = `<!doctype html><body><main>
  <form>
    <input name="rut">
    <input name="password" type="password">
    <div class="g-recaptcha" style="width:304px;height:78px;display:block">
      <iframe src="${RAIZ}/recaptcha/api2/anchor?k=prueba&size=normal" style="width:304px;height:78px;border:0"></iframe>
    </div>
    <button type="submit">Ingresar</button>
  </form>
</main><script>
  document.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault()
    const r = await fetch("/api/auth/login/", { method: "POST", body: "{}" })
    const data = await r.json()
    localStorage.setItem("token", data.token)
    await new Promise((listo) => setTimeout(listo, 200))
    location.href = "/mi-cuenta/"
  })
</script></body>`

const CUENTA = `<!doctype html><body><h1>Estado de Cuenta</h1><a href="/salir">Cerrar sesión</a></body>`
const ANCLA = `<!doctype html><body><div id="recaptcha-anchor" class="recaptcha-checkbox" style="width:24px;height:24px;display:block"></div></body>`

let browser: Browser
let browserContext: BrowserContext
let page: Page
let dir = ""

beforeAll(async () => {
  if (conNavegador) browser = await chromium.launch({ headless: true })
})

afterAll(async () => {
  await browser?.close()
})

beforeEach(async () => {
  if (!conNavegador) return
  dir = mkdtempSync(join(tmpdir(), "captcha-peajes-"))
  vi.stubEnv("PEAJES_RITMO", "0.001")
  vi.stubEnv("CAPTCHA_LOCAL", "auto")
  vi.mocked(resolverCaptchaDeIngreso).mockReset()
  browserContext = await browser.newContext()
  page = await browserContext.newPage()
  // El portal carga reCAPTCHA desde Google: en el test no debe salir a la red.
  await page.route("https://www.google.com/**", (r) => r.abort())
  await page.route(`${RAIZ}/**`, (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.startsWith("/api/auth/login")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ token: JWT }) })
    }
    if (url.pathname.startsWith("/recaptcha/api2/anchor")) {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: ANCLA })
    }
    if (url.pathname.startsWith("/mi-cuenta")) {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: CUENTA })
    }
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: LOGIN })
  })
})

afterEach(async () => {
  await browserContext?.close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

function contexto() {
  const ctx = {
    cuenta: { id: "costa_arauco", concesionaria: "costa_arauco", nombre: "Prueba" },
    page,
    browserContext,
    dirDescargas: dir,
    sesion: {} as Record<string, unknown>,
    log: () => {},
    advertir: () => {},
    guardarEvidencia: async () => null,
  } as unknown as ContextoScraping
  return { ctx }
}

const crearAdapter = () =>
  new AdapterPortalOv({
    clave: "costa_arauco",
    nombre: "Costa Arauco",
    urlBase: RAIZ,
    ingresoVerificado: false,
  })

describe.skipIf(!conNavegador)("CAPTCHA local en el login de Costa Arauco (AdapterPortalOv)", () => {
  it("resuelve el reCAPTCHA v2 localmente, pulsa submit y entra", async () => {
    vi.mocked(resolverCaptchaDeIngreso).mockResolvedValue({ ok: true, bloqueado: false, via: "audio", intentado: true })
    const c = contexto()

    await crearAdapter().login(c.ctx, "11111111-1", "secreto")

    expect(vi.mocked(resolverCaptchaDeIngreso)).toHaveBeenCalledTimes(1)
    const llamada = vi.mocked(resolverCaptchaDeIngreso).mock.calls[0]
    expect(llamada?.[0]).toBe(c.ctx)
    expect(llamada?.[1]).toMatchObject({ clave: "costa_arauco", etiqueta: "Costa Arauco" })
    expect(c.ctx.sesion.tokenOv).toBe(JWT)
    expect(new URL(page.url()).pathname).toBe("/mi-cuenta/")
  }, 20_000)

  it("si el motor local no lo resuelve, no insiste y lo informa", async () => {
    vi.mocked(resolverCaptchaDeIngreso).mockResolvedValue({ ok: false, bloqueado: false, via: null, intentado: true })
    const c = contexto()
    await expect(crearAdapter().login(c.ctx, "11111111-1", "secreto")).rejects.toThrow(/no pudo resolverlo/)
    expect(vi.mocked(resolverCaptchaDeIngreso)).toHaveBeenCalledTimes(1)
    expect(c.ctx.sesion.tokenOv).toBeUndefined()
  }, 20_000)

  it("si Google bloquea, informa el bloqueo", async () => {
    vi.mocked(resolverCaptchaDeIngreso).mockResolvedValue({ ok: false, bloqueado: true, via: null, intentado: true })
    const c = contexto()

    await expect(crearAdapter().login(c.ctx, "11111111-1", "secreto")).rejects.toThrow(/Google bloque/i)
  }, 20_000)
})
