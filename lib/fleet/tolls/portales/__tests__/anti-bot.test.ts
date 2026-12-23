import { chromium, type Browser, type Page } from "patchright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { detectarProteccion, esCaptchaInteractivo } from "../adapters/anti_bot"
import { conNavegador } from "./navegador"

let browser: Browser
let page: Page

beforeAll(async () => {
  if (conNavegador) browser = await chromium.launch({ headless: true })
  page = await browser.newPage()
})

afterAll(async () => {
  await browser?.close()
})

async function clasificar(html: string) {
  await page.setContent(html, { waitUntil: "domcontentloaded" })
  return detectarProteccion(page)
}

describe.skipIf(!conNavegador)("clasificación de protección anti-bot", () => {
  it("reconoce reCAPTCHA v3 por el script render y el token oculto, y NO lo marca interactivo", async () => {
    const p = await clasificar(
      `<script src="https://www.google.com/recaptcha/api.js?render=test"></script>
       <input type="hidden" name="g-recaptcha-response">`,
    )
    expect(p?.tipo).toBe("recaptcha_v3")
    expect(p?.interactiva).toBe(false)
    expect(esCaptchaInteractivo(p)).toBe(false)
  })

  it("reconoce un reCAPTCHA v2 visible como interactivo", async () => {
    const p = await clasificar(`<div class="g-recaptcha" data-sitekey="x" style="width:304px;height:78px;display:block"></div>`)
    expect(p?.tipo).toBe("recaptcha_v2")
    expect(p?.interactiva).toBe(true)
    expect(esCaptchaInteractivo(p)).toBe(true)
  })

  it("no confunde el botón invisible de Vespucio Norte con un v2 interactivo", async () => {
    const p = await clasificar(
      `<button class="g-recaptcha" data-sitekey="x" data-callback="loginForm" data-action="submit"
               style="width:120px;height:40px">Ingresar</button>
       <input type="hidden" name="g-recaptcha-response">`,
    )
    expect(p?.tipo).toBe("recaptcha_v3")
    expect(p?.interactiva).toBe(false)
  })

  it("detecta Turnstile sin pausar antes del envío", async () => {
    const p = await clasificar(`<div class="turnstile-container" data-sitekey="x" style="width:300px;height:65px"></div>`)
    expect(p?.tipo).toBe("turnstile")
    expect(p?.interactiva).toBe(false)
  })

  it("detecta hCaptcha y SliderCaptcha como interactivos", async () => {
    const h = await clasificar(`<div class="h-captcha" style="width:300px;height:78px;display:block"></div>`)
    expect(h?.tipo).toBe("hcaptcha")
    expect(h?.interactiva).toBe(true)

    const s = await clasificar(`<div class="slidercaptcha" style="width:300px;height:50px;display:block"></div>`)
    expect(s?.tipo).toBe("slider")
    expect(s?.interactiva).toBe(true)
  })

  it("devuelve null cuando no hay protección visible", async () => {
    const p = await clasificar(`<div>Ingreso normal</div>`)
    expect(p).toBeNull()
  })
})
