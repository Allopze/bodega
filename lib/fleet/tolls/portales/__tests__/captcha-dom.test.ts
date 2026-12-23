import { chromium, type Browser, type Page } from "patchright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { esperarAudioEnPagina, estadoAudio, leerToken, reiniciarCaptcha } from "../captcha/recaptcha_v2"
import { conNavegador } from "./navegador"

const TOKEN = "a".repeat(40)

let browser: Browser
let page: Page

beforeAll(async () => {
  if (conNavegador) browser = await chromium.launch({ headless: true })
  page = await browser.newPage()
}, 30_000)

afterAll(async () => {
  await page?.close().catch(() => {})
  await browser?.close().catch(() => {})
}, 30_000)

describe.skipIf(!conNavegador)("lectura y reseteo del token de reCAPTCHA en el DOM", () => {
  describe("leerToken", () => {
    it("devuelve el token de un textarea con id g-recaptcha-response-1 aunque el textarea principal esté vacío", async () => {
      await page.setContent(
        `<textarea name="g-recaptcha-response"></textarea><textarea id="g-recaptcha-response-1">${TOKEN}</textarea>`,
      )
      expect(await leerToken(page)).toBe(TOKEN)
    })

    it("devuelve el token de un input[name=g-recaptcha-response] con valor largo", async () => {
      const otro = "b".repeat(40)
      await page.setContent(
        `<textarea name="g-recaptcha-response">corto</textarea><input name="g-recaptcha-response" value="${otro}">`,
      )
      expect(await leerToken(page)).toBe(otro)
    })

    it("devuelve cadena vacía cuando todos los valores son cortos y no hay grecaptcha", async () => {
      await page.setContent(
        `<textarea name="g-recaptcha-response">corto</textarea>` +
          `<input name="g-recaptcha-response" value="1234567890">` +
          `<textarea id="g-recaptcha-response-1">tambien-corto</textarea>`,
      )
      expect(await leerToken(page)).toBe("")
    })
  })

  describe("panel de audio", () => {
    it("detecta el estado listo cuando el panel expone el enlace de descarga", async () => {
      const otra = await browser.newPage()
      try {
        await otra.route("https://www.google.com/recaptcha/api2/bframe*", (route) =>
          route.fulfill({
            contentType: "text/html",
            body: `<a class="rc-audiochallenge-tdownload-link" href="https://www.google.com/audio.mp3?p=1">audio</a>`,
          }),
        )
        await otra.route("https://www.google.com/", (route) =>
          route.fulfill({
            contentType: "text/html",
            body: `<iframe src="https://www.google.com/recaptcha/api2/bframe?v=1"></iframe>`,
          }),
        )
        await otra.goto("https://www.google.com/")
        const frame = otra.frames().find((f) => f.url().includes("bframe"))
        expect(frame).toBeTruthy()
        expect(await estadoAudio(frame!)).toEqual({
          estado: "listo",
          url: "https://www.google.com/audio.mp3?p=1",
        })
      } finally {
        await otra.close().catch(() => {})
      }
    })

    it("relee el bframe vigente cuando reCAPTCHA lo reemplaza al pulsar audio", async () => {
      const otra = await browser.newPage()
      try {
        await otra.route("https://www.google.com/recaptcha/api2/bframe*", (route) => {
          const v = new URL(route.request().url()).searchParams.get("v")
          if (v === "2") {
            return route.fulfill({
              contentType: "text/html",
              body: `<a class="rc-audiochallenge-tdownload-link" href="https://www.google.com/audio.mp3?p=1">audio</a>`,
            })
          }
          return route.fulfill({
            contentType: "text/html",
            body: `<button id="audio-button" onclick="const n = document.createElement('iframe'); n.src = '/recaptcha/api2/bframe?v=2'; window.frameElement.replaceWith(n)">audio</button>`,
          })
        })
        await otra.route("https://www.google.com/", (route) =>
          route.fulfill({
            contentType: "text/html",
            body: `<iframe src="https://www.google.com/recaptcha/api2/bframe?v=1"></iframe>`,
          }),
        )

        await otra.goto("https://www.google.com/")
        const viejo = otra.frames().find((f) => f.url().includes("bframe"))
        expect(viejo).toBeTruthy()
        await viejo!.locator("#audio-button").click().catch(() => {})
        await otra.waitForFunction(() =>
          [...document.querySelectorAll("iframe")].some((f) => (f as HTMLIFrameElement).src.includes("v=2")),
        )

        const panel = await esperarAudioEnPagina(otra, 5_000)
        expect(panel).toEqual({ estado: "listo", url: "https://www.google.com/audio.mp3?p=1" })
      } finally {
        await otra.close().catch(() => {})
      }
    })
  })

  describe("reiniciarCaptcha", () => {
    it("limpia todos los campos de respuesta del widget", async () => {
      await page.setContent(
        `<textarea name="g-recaptcha-response">${TOKEN}</textarea>` +
          `<input name="g-recaptcha-response" value="${TOKEN}">` +
          `<textarea id="g-recaptcha-response-1">${TOKEN}</textarea>`,
      )

      await reiniciarCaptcha(page)

      expect(await page.inputValue('textarea[name="g-recaptcha-response"]')).toBe("")
      expect(await page.inputValue('input[name="g-recaptcha-response"]')).toBe("")
      expect(await page.inputValue("#g-recaptcha-response-1")).toBe("")
    })

    it("no lanza cuando window.grecaptcha no existe", async () => {
      await page.setContent("<div>sin widget de reCAPTCHA</div>")
      await expect(reiniciarCaptcha(page)).resolves.toBeUndefined()
    })
  })
})
