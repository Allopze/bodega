import type { Frame, Page } from "patchright"
import { haySesionGuardada } from "../navegador/lanzador"
import type { ContextoScraping } from "./base"
import { pausaHumana } from "./utilidades"

export type MetodoLogin = "reutilizada" | "automatica"

/** Deja registrado cómo se obtuvo la sesión para el registro del servicio. */
export function marcarMetodoLogin(ctx: ContextoScraping, metodo: MetodoLogin): void {
  ctx.sesion.metodoLogin = metodo
}

export function leerMetodoLogin(ctx: ContextoScraping): MetodoLogin {
  const valor = ctx.sesion.metodoLogin
  return valor === "reutilizada" ? valor : "automatica"
}

// "Bienvenido" y "Mi cuenta" aparecen en pantallas públicas: solo se usan señales fuertes
// de sesión para no saltarse el login por un falso positivo.
const TEXTO_SESION = /cerrar\s+sesi[oó]n|^\s*salir\s*$|log\s*-?\s*out|mis\s+datos|mis\s+tr[aá]nsitos/i

const TEXTO_ERROR_LOGIN =
  /clave\s+incorrecta|contrase[ñn]a\s+incorrecta|usuario\s+no\s+existe|rut\s+no\s+existe|credenciales\s+inv[áa]lidas|error\s+de\s+autenticaci[óo]n|acceso\s+denegado|ha\s+ocurrido\s+un\s+error/i

/** Páginas abiertas del contexto (la más reciente primero: la oficina virtual suele abrirse en pestaña nueva). */
export function paginasActivas(ctx: ContextoScraping): Page[] {
  const paginas = ctx.browserContext.pages().filter((p) => !p.isClosed())
  if (paginas.length === 0 && !ctx.page.isClosed()) return [ctx.page]
  return paginas.reverse()
}

export function framesActivos(ctx: ContextoScraping): Frame[] {
  return paginasActivas(ctx).flatMap((p) => p.frames().filter((f) => !f.isDetached()))
}

/** Busca evidencia positiva de sesión iniciada (enlace "Cerrar sesión", "Mi cuenta", etc.) en todas las pestañas. */
export async function haySenalSesionIniciada(ctx: ContextoScraping): Promise<boolean> {
  const porTexto = 'a:visible, button:visible, [role="menuitem"]:visible, span:visible, h1:visible, h2:visible'
  const porHref =
    'a[href*="logout" i], a[href*="logoff" i], a[href*="salir" i], a[href*="cerrarsesion" i], a[href*="cerrar_sesion" i]'

  for (const frame of framesActivos(ctx)) {
    const texto = frame.locator(porTexto).filter({ hasText: TEXTO_SESION })
    if ((await texto.count().catch(() => 0)) > 0) return true
    const href = frame.locator(porHref)
    if ((await href.count().catch(() => 0)) > 0) return true
  }
  return false
}

export async function formularioVisible(page: Page, selector: string): Promise<boolean> {
  if (page.isClosed()) return false
  const loc = page.locator(`${selector}:visible`)
  return (await loc.count().catch(() => 0)) > 0
}

/** Espera una señal positiva de sesión en cualquiera de las pestañas abiertas. */
export async function esperarSesion(
  ctx: ContextoScraping,
  opciones: { timeoutMs?: number; intervaloMs?: number } = {},
): Promise<boolean> {
  const timeoutMs = opciones.timeoutMs ?? 30_000
  const intervaloMs = opciones.intervaloMs ?? 800
  const inicio = Date.now()
  while (Date.now() - inicio < timeoutMs) {
    if (await haySenalSesionIniciada(ctx)) return true
    await new Promise((r) => setTimeout(r, intervaloMs))
  }
  return false
}

/** Devuelve el mensaje de error de login visible, si lo hay. */
export async function mensajeErrorLogin(ctx: ContextoScraping): Promise<string | null> {
  for (const frame of framesActivos(ctx)) {
    const texto = await frame.locator("body").innerText({ timeout: 1_000 }).catch(() => "")
    const encontrado = texto.match(TEXTO_ERROR_LOGIN)
    if (encontrado) return encontrado[0]
  }
  return null
}

/**
 * Verifica el inicio de sesión. Si el formulario de acceso sigue visible, el login no
 * se completó (se lanza un error claro, con el mensaje del portal si lo hay). Si el
 * formulario desapareció pero no hay señal de sesión, se avisa y se continúa.
 */
export async function verificarSesionIniciada(
  ctx: ContextoScraping,
  opciones: { nombre: string; selectorFormulario: string; urlExito?: RegExp },
): Promise<void> {
  if (await formularioVisible(ctx.page, opciones.selectorFormulario)) {
    const error = await mensajeErrorLogin(ctx)
    if (error) {
      throw new Error(`${opciones.nombre}: ${error}. Verifica el RUT y la clave.`)
    }
    throw new Error(`El navegador sigue en el formulario de acceso de ${opciones.nombre}. Verifica el RUT y la clave.`)
  }

  // Algunos portales no tienen un enlace "Cerrar sesión" reconocible: la URL
  // del panel autenticado es una señal suficiente.
  if (opciones.urlExito?.test(ctx.page.url())) return

  if (await haySenalSesionIniciada(ctx)) return

  // El POST de login puede quedar en la URL intermedia (`dologin`) mientras redirige.
  // Se da un margen para ver el panel antes de avisar: un aviso aquí degrada la cobertura.
  const fin = Date.now() + 5_000
  while (Date.now() < fin) {
    if (opciones.urlExito?.test(ctx.page.url())) return
    if (await haySenalSesionIniciada(ctx)) return
    await new Promise((r) => setTimeout(r, 400))
  }

  const error = await mensajeErrorLogin(ctx)
  if (error) {
    throw new Error(`${opciones.nombre}: ${error}. Verifica el RUT y la clave.`)
  }

  ctx.advertir(
    `No se pudo confirmar automáticamente la sesión en ${opciones.nombre}; ` +
      `se continuó porque el formulario de acceso ya no está visible.`,
  )
}

/**
 * Si el perfil persistente ya tiene una sesión válida, navega al portal y lo detecta
 * antes de volver a escribir credenciales. Devuelve true si hay que saltarse el login.
 */
export async function intentarReutilizarSesion(
  ctx: ContextoScraping,
  opciones: {
    url: string
    selectorFormulario: string
    nombre: string
    /** URL que solo responde con sesión activa (ej. el resumen de cuenta). */
    urlSesion?: string
    /** Patrón que debe cumplir la URL final para considerar la sesión válida. */
    patronSesion?: RegExp
    /** Señal específica del portal (texto/selector visible) para confirmar la sesión. */
    senalSesion?: () => Promise<boolean>
  },
): Promise<boolean> {
  if (!ctx.page || ctx.page.isClosed()) return false

  // Comprobación sin navegar la página principal: un request con las cookies del
  // contexto no dispara Turnstile ni ensucia el login posterior. En un perfil nuevo
  // no hay nada que reutilizar: se evita el request para no despertar el challenge.
  if (opciones.urlSesion && opciones.patronSesion && haySesionGuardada(ctx.cuenta.id)) {
    try {
      const resp = await ctx.browserContext.request.get(opciones.urlSesion, { timeout: 20_000 })
      const cuerpo = await resp.text().catch(() => "")
      const pareceLogin = /acceso\s+denegado|no\s+tiene\s+permiso|iniciar\s+sesi[oó]n|ingres[ae]\s+tu\s+rut|ingres[ae]\s+a\s+tu\s+cuenta/i
      const haySesion = resp.ok() && opciones.patronSesion.test(resp.url()) && !pareceLogin.test(cuerpo)

      if (haySesion) {
        await ctx.page.goto(opciones.urlSesion, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {})
        marcarMetodoLogin(ctx, "reutilizada")
        ctx.log(`Sesión existente reutilizada en ${opciones.nombre}.`)
        return true
      }
    } catch {
      // Sin red o sin cookies: se sigue por el login normal
    }

    await ctx.page.goto(opciones.url, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {})
    await pausaHumana(600, 1_000)

    // El request HTTP puede no ver la sesión (TLS/WAF), pero el navegador ya estar
    // autenticado. En ese caso el formulario no está visible y hay señal de sesión.
    if (opciones.senalSesion && (await opciones.senalSesion().catch(() => false))) {
      marcarMetodoLogin(ctx, "reutilizada")
      ctx.log(`Sesión existente reutilizada en ${opciones.nombre}.`)
      return true
    }
    if (!(await formularioVisible(ctx.page, opciones.selectorFormulario)) && (await haySenalSesionIniciada(ctx))) {
      marcarMetodoLogin(ctx, "reutilizada")
      ctx.log(`Sesión existente reutilizada en ${opciones.nombre}.`)
      return true
    }
    return false
  }

  await ctx.page.goto(opciones.url, { waitUntil: "domcontentloaded", timeout: 30_000 })
  await pausaHumana(600, 1_000)

  if (opciones.senalSesion && (await opciones.senalSesion().catch(() => false))) {
    marcarMetodoLogin(ctx, "reutilizada")
    ctx.log(`Sesión existente reutilizada en ${opciones.nombre}.`)
    return true
  }
  if (await formularioVisible(ctx.page, opciones.selectorFormulario)) return false
  if (!(await haySenalSesionIniciada(ctx))) return false

  marcarMetodoLogin(ctx, "reutilizada")
  ctx.log(`Sesión existente reutilizada en ${opciones.nombre}.`)
  return true
}
