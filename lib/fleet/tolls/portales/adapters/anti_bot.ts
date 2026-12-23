import type { Page } from "patchright"

export type TipoProteccion = "recaptcha_v3" | "recaptcha_v2" | "turnstile" | "hcaptcha" | "slider"

export interface Proteccion {
  tipo: TipoProteccion
  /** true solo si hace falta que una persona interactúe antes de enviar el formulario. */
  interactiva: boolean
  detalle: string
}

/**
 * Clasifica la protección anti-bot visible en la página.
 *
 * Importante: reCAPTCHA v3 es invisible y NO requiere interacción. Tampoco se pausa
 * por la sola presencia de Turnstile: el widget se renderiza al enviar el formulario y
 * puede auto-pasar. La decisión de pausar se toma después del submit, cuando no hay
 * navegación ni señal de sesión.
 *
 * El callback de `page.evaluate` no debe contener funciones auxiliares nombradas:
 * `tsx`/esbuild inyecta `__name(...)` en ellas y el navegador no tiene ese helper.
 */
export async function detectarProteccion(page: Page): Promise<Proteccion | null> {
  return page.evaluate((): Proteccion | null => {
    if (
      document.querySelector(
        ".cf-turnstile, .turnstile-container, script[src*='challenges.cloudflare.com/turnstile']",
      )
    ) {
      return { tipo: "turnstile", interactiva: false, detalle: "Cloudflare Turnstile" }
    }

    if (document.querySelector(".slidercaptcha, #slidercaptcha, .slidercaptcha-container")) {
      return { tipo: "slider", interactiva: true, detalle: "SliderCaptcha" }
    }

    const hcaptcha = document.querySelector(".h-captcha, iframe[src*='hcaptcha.com']") as HTMLElement | null
    if (hcaptcha) {
      const r = hcaptcha.getBoundingClientRect()
      const s = getComputedStyle(hcaptcha)
      const visible = r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0"
      return { tipo: "hcaptcha", interactiva: visible, detalle: "hCaptcha" }
    }

    const v2Iframe = Array.from(document.querySelectorAll("iframe[src*='recaptcha/api2/anchor']")).find((el) => {
      const html = el as HTMLElement
      const r = html.getBoundingClientRect()
      const s = getComputedStyle(html)
      const visible = r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0"
      return (el.getAttribute("src") ?? "").includes("size=normal") && visible
    })
    const v2Widget = Array.from(document.querySelectorAll(".g-recaptcha")).find((el) => {
      const html = el as HTMLElement
      if (html.tagName === "BUTTON") return false
      const r = html.getBoundingClientRect()
      const s = getComputedStyle(html)
      const visible = r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0"
      return html.getAttribute("data-size") !== "invisible" && visible
    })
    if (v2Iframe || v2Widget) {
      return { tipo: "recaptcha_v2", interactiva: true, detalle: "Google reCAPTCHA v2" }
    }

    const v3Script = Array.from(document.querySelectorAll("script[src*='recaptcha/api.js']")).some((el) =>
      (el.getAttribute("src") ?? "").includes("render="),
    )
    const v3Badge = Array.from(document.querySelectorAll("iframe[src*='recaptcha/api2/anchor']")).some((el) =>
      (el.getAttribute("src") ?? "").includes("size=invisible"),
    )
    const v3Token = document.querySelector("input[name='g-recaptcha-response'], textarea[name='g-recaptcha-response']")
    if (v3Script || v3Badge || v3Token) {
      return { tipo: "recaptcha_v3", interactiva: false, detalle: "Google reCAPTCHA v3 (invisible)" }
    }

    return null
  })
}

export function esCaptchaInteractivo(proteccion: Proteccion | null): boolean {
  return Boolean(proteccion?.interactiva)
}
