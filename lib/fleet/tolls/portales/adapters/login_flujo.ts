import type { Page } from "patchright"
import { resolverCaptchaDeIngreso } from "../captcha/portal"
import type { ContextoScraping } from "./base"
import { detectarProteccion } from "./anti_bot"
import { ErrorEgresoBloqueado, IngresoPendienteError } from "./errores"
import {
  esperarSesion,
  formularioVisible,
  haySenalSesionIniciada,
  marcarMetodoLogin,
  mensajeErrorLogin,
  verificarSesionIniciada,
} from "./sesion"

export interface OpcionesCredenciales {
  selectorUsuario: string
  usuario: string
  selectorClave: string
  clave: string
  /** Livewire y algunos portales solo sincronizan el estado al recibir `input`. */
  eventosInput?: boolean
}

/** Rellena usuario y clave; opcionalmente dispara `input` para frameworks reactivos. */
export async function rellenarCredenciales(ctx: ContextoScraping, opciones: OpcionesCredenciales): Promise<void> {
  const { page } = ctx
  const inputUsuario = page.locator(opciones.selectorUsuario)
  await inputUsuario.click({ timeout: 5_000 })
  await inputUsuario.fill(opciones.usuario, { timeout: 5_000 })
  if (opciones.eventosInput) await inputUsuario.dispatchEvent("input")

  const inputClave = page.locator(opciones.selectorClave)
  await inputClave.click({ timeout: 5_000 })
  await inputClave.fill(opciones.clave, { timeout: 5_000 })
  if (opciones.eventosInput) await inputClave.dispatchEvent("input")
}

/**
 * Intenta clickear el checkbox de Turnstile dentro del iframe de Cloudflare.
 * No resuelve el challenge: solo hace el clic que haría una persona. Si Cloudflare
 * decide pedir algo más, la consulta termina con un error claro.
 */
async function intentarClickTurnstile(ctx: ContextoScraping): Promise<boolean> {
  const frames = ctx.browserContext
    .pages()
    .filter((p) => !p.isClosed())
    .flatMap((p) => p.frames())
    .filter((f) => !f.isDetached() && f.url().includes("challenges.cloudflare.com"))

  for (const frame of frames) {
    const checkbox = frame.locator('input[type="checkbox"], [role="checkbox"]').first()
    if ((await checkbox.count().catch(() => 0)) > 0) {
      await checkbox.click({ timeout: 4_000 }).catch(() => {})
      return true
    }

    const label = frame.locator("label").first()
    if ((await label.count().catch(() => 0)) > 0) {
      await label.click({ timeout: 4_000 }).catch(() => {})
      return true
    }

    const body = frame.locator("body")
    const caja = await body.boundingBox().catch(() => null)
    if (caja && caja.width > 0 && caja.height > 0) {
      await body
        .click({
          position: { x: Math.min(30, caja.width / 2), y: Math.min(30, caja.height / 2) },
          timeout: 4_000,
        })
        .catch(() => {})
      return true
    }
  }
  return false
}

/** Busca el widget de Turnstile en el documento o en un iframe de Cloudflare. */
async function apareceTurnstile(page: Page, timeoutMs: number): Promise<boolean> {
  const fin = Date.now() + timeoutMs
  while (Date.now() < fin) {
    if (page.isClosed()) return false
    const enDocumento = await page
      .evaluate(() =>
        Boolean(
          document.querySelector(".cf-turnstile, .turnstile-container") ??
            document.querySelector("script[src*='challenges.cloudflare.com/turnstile']"),
        ),
      )
      .catch(() => false)
    if (enDocumento) return true
    if (page.frames().some((f) => !f.isDetached() && f.url().includes("challenges.cloudflare.com"))) return true
    await new Promise((r) => setTimeout(r, 500))
  }
  return false
}

/**
 * Espera a que Cloudflare entregue el token del challenge.
 *
 * Los portales usan `render=explicit`, así que el token puede quedar solo en
 * `turnstile.getResponse()`. Ese global vive en el mundo principal de la página: se sondea
 * con `waitForFunction` (main world) y no con `evaluate`, que Patchright aísla.
 *
 * El widget se renderiza tarde y puede pedir un clic: mientras no haya token se reintenta
 * el checkbox del iframe (como mucho dos veces, para no insistir sobre un challenge en curso).
 */
async function esperarTokenTurnstile(page: Page, timeoutMs: number, ctx?: ContextoScraping): Promise<boolean> {
  const espera = page
    .waitForFunction(
      () => {
        const campo = document.querySelector('input[name="cf-turnstile-response"], textarea[name="cf-turnstile-response"]')
        if (campo instanceof HTMLInputElement || campo instanceof HTMLTextAreaElement) {
          if (campo.value.length > 20) return true
        }
        const turnstile = (window as unknown as { turnstile?: { getResponse?: () => string | undefined } }).turnstile
        if (typeof turnstile?.getResponse === "function") {
          try {
            return (turnstile.getResponse() ?? "").length > 20
          } catch {
            return false
          }
        }
        return false
      },
      undefined,
      { timeout: timeoutMs, polling: 500 },
    )
    .then(() => true as const)
    .catch(() => false as const)

  if (!ctx) return espera

  let clics = 0
  const intervalo = Math.min(3_000, timeoutMs)
  for (let transcurrido = 0; transcurrido < timeoutMs; transcurrido += intervalo) {
    const r = await Promise.race([espera, new Promise<"espera">((res) => setTimeout(() => res("espera"), intervalo))])
    if (r !== "espera") return r
    if (clics < 2 && (await intentarClickTurnstile(ctx))) clics++
  }
  return false
}

export interface OpcionesEnvioLogin {
  nombre: string
  /** Selector que identifica el formulario de acceso (si sigue visible, no se entró). */
  selectorFormulario: string
  /** Acción que envía el formulario (clic en "Ingresar"). */
  enviar: () => Promise<void>
  timeoutMs?: number
  /** URL del panel autenticado, si el portal no tiene una señal de sesión clara. */
  urlExito?: RegExp
  /**
   * El portal renderiza Cloudflare Turnstile recién al enviar el formulario. El primer POST
   * sale sin token y el portal lo descarta: hay que esperar el token y volver a enviar.
   */
  turnstileDiferido?: boolean
  /** Tope de espera del widget y de su token (por defecto 20 s y 25 s). */
  esperaTurnstileMs?: number
}

/**
 * Envía el login y espera la navegación o una señal de sesión.
 *
 * No pausa por detectar un widget: reCAPTCHA v3 es invisible y Turnstile puede
 * auto-pasar al enviar. Los resolvers solo entran si, después del envío, el formulario
 * sigue visible y no hay sesión.
 */
export async function enviarLogin(ctx: ContextoScraping, opciones: OpcionesEnvioLogin): Promise<void> {
  const { page } = ctx
  const timeoutMs = opciones.timeoutMs ?? 30_000
  marcarMetodoLogin(ctx, "automatica")

  // La promesa de navegación se registra ANTES del clic para no perder una navegación rápida.
  const navegacion = page
    .waitForNavigation({ waitUntil: "domcontentloaded", timeout: timeoutMs })
    .then(() => "nav" as const)
    .catch(() => "timeout" as const)

  await opciones.enviar()

  await Promise.race([
    navegacion,
    esperarSesion(ctx, { timeoutMs }).then((ok) => (ok ? ("sesion" as const) : ("timeout" as const))),
  ])

  // Margen para que el DOM de la nueva página (o del modal que se cierra) se asiente.
  await new Promise((r) => setTimeout(r, 600))

  if (await haySenalSesionIniciada(ctx)) {
    await verificarSesionIniciada(ctx, {
      nombre: opciones.nombre,
      selectorFormulario: opciones.selectorFormulario,
      urlExito: opciones.urlExito,
    })
    return
  }

  const error = await mensajeErrorLogin(ctx)
  if (error) throw new Error(`${opciones.nombre}: ${error}. Verifica el RUT y la clave.`)

  if (!(await formularioVisible(page, opciones.selectorFormulario))) {
    await verificarSesionIniciada(ctx, {
      nombre: opciones.nombre,
      selectorFormulario: opciones.selectorFormulario,
      urlExito: opciones.urlExito,
    })
    return
  }

  const proteccion = await detectarProteccion(page)

  const entrarYConfirmar = async (): Promise<boolean> => {
    const nav = page
      .waitForNavigation({ waitUntil: "domcontentloaded", timeout: timeoutMs })
      .then(() => true)
      .catch(() => false)
    await opciones.enviar().catch(() => {})
    await Promise.race([nav, esperarSesion(ctx, { timeoutMs })])
    await new Promise((r) => setTimeout(r, 600))
    return (await haySenalSesionIniciada(ctx)) || !(await formularioVisible(page, opciones.selectorFormulario))
  }

  if (proteccion?.tipo === "recaptcha_v2" && proteccion.interactiva) {
    const res = await resolverCaptchaDeIngreso(ctx, {
      clave: ctx.cuenta.id,
      etiqueta: opciones.nombre,
    })
    if (res.ok) {
      ctx.log(`${opciones.nombre}: CAPTCHA resuelto en local; reenviando el login…`)
      if (await entrarYConfirmar()) {
        marcarMetodoLogin(ctx, "automatica")
        await verificarSesionIniciada(ctx, {
          nombre: opciones.nombre,
          selectorFormulario: opciones.selectorFormulario,
          urlExito: opciones.urlExito,
        })
        return
      }
    } else if (res.bloqueado) {
      throw new ErrorEgresoBloqueado(
        `${opciones.nombre}: Google bloqueó las consultas automatizadas al resolver el CAPTCHA; espera antes de reintentar.`,
      )
    }
  }

  /**
   * Cloudflare Turnstile se renderiza al enviar el formulario: el primer POST sale sin
   * `cf-turnstile-response` y el portal lo descarta en silencio. Cuando Cloudflare entrega
   * el token hay que reenviar; sin este segundo envío el portal queda esperando para siempre.
   */
  if (opciones.turnstileDiferido || proteccion?.tipo === "turnstile") {
    const esperaWidget = opciones.esperaTurnstileMs ?? (opciones.turnstileDiferido ? 20_000 : 6_000)
    if (await apareceTurnstile(page, esperaWidget)) {
      const click = await intentarClickTurnstile(ctx)
      if (click) ctx.log("Se clickeó el checkbox de Turnstile automáticamente…")
      const conToken = await esperarTokenTurnstile(page, opciones.esperaTurnstileMs ?? 25_000, ctx)

      // El portal puede enviar el formulario por su cuenta al recibir el token.
      if (await haySenalSesionIniciada(ctx)) {
        marcarMetodoLogin(ctx, "automatica")
        await verificarSesionIniciada(ctx, {
          nombre: opciones.nombre,
          selectorFormulario: opciones.selectorFormulario,
          urlExito: opciones.urlExito,
        })
        return
      }

      if (conToken) {
        ctx.log("Turnstile entregó el token; reenviando el formulario…")
        if (await entrarYConfirmar()) {
          marcarMetodoLogin(ctx, "automatica")
          ctx.log("Turnstile pasó automáticamente.")
          await verificarSesionIniciada(ctx, {
            nombre: opciones.nombre,
            selectorFormulario: opciones.selectorFormulario,
            urlExito: opciones.urlExito,
          })
          return
        }
      } else {
        ctx.log("Turnstile no entregó el token.")
      }
    }
  }

  /**
   * reCAPTCHA v3 es invisible y puntúa cada envío: el token se regenera en cada clic, así que
   * se reintenta un par de veces antes de darse por vencido.
   */
  if (proteccion?.tipo === "recaptcha_v3" && !proteccion.interactiva) {
    for (let intento = 0; intento < 2; intento++) {
      await new Promise((r) => setTimeout(r, 1_200))
      if (await entrarYConfirmar()) {
        marcarMetodoLogin(ctx, "automatica")
        await verificarSesionIniciada(ctx, {
          nombre: opciones.nombre,
          selectorFormulario: opciones.selectorFormulario,
          urlExito: opciones.urlExito,
        })
        return
      }
    }
    ctx.log("reCAPTCHA v3 no dejó pasar el envío automático; el portal puntuó bajo la conexión.")
  }

  throw new IngresoPendienteError(
    `${opciones.nombre} no dejó completar el ingreso${proteccion ? ` (${proteccion.detalle})` : ""}.`,
  )
}
