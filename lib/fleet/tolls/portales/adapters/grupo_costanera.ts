import { desglosarRut } from "../dominio/rut"
import { CORREGIR_CUENTA } from "./errores"
import { registrarCeroPorConfirmar } from "./evidencia"
import { framesActivos } from "./sesion"
import { pausaHumana, unirFuentes } from "./utilidades"
import { extraerTransitosPostLogin, intentarNavegarMenu } from "./asistente_extraccion"
import { enviarLogin } from "./login_flujo"
import { intentarReutilizarSesion } from "./sesion"
import type { AdapterConcesionaria, ContextoScraping, TransitoAdapter } from "./base"

export interface ConfigGrupoCostanera {
  clave: string
  nombre: string
  urlLogin: string
  /** Panel que solo responde con sesión activa (por defecto `/convenios.dll/paneldecontrol`). */
  urlSesion?: string
}

interface ConvenioPortal {
  valor: string
  etiqueta: string
}

/** Sólo se llega aquí con la sesión iniciada: sin ella el portal responde 401 o 403. */
const PANEL = /\/convenios\.dll\/paneldecontrol/i

/** Con la clave aceptada, `dologin` devuelve este formulario con el código de sesión y lo envía al panel. */
const PASO_AL_PANEL = 'form[action*="paneldecontrol" i]:has(input[name="CodigoSesion"])'

/** El filtro de fechas del portal: dos inputs (visibles u ocultos) o un par de `type=date`. */
const SELECTOR_FILTRO_FECHAS = 'input[name*="fechadesde" i], input[name*="fechahasta" i], input[type="date"]'

async function conveniosDelPanel(ctx: ContextoScraping): Promise<ConvenioPortal[]> {
  for (const frame of framesActivos(ctx)) {
    const select = frame.locator('select[name="Convenio"]').first()
    if ((await select.count().catch(() => 0)) === 0) continue
    const opciones = await select
      .locator("option")
      .evaluateAll((els) => els.map((o) => ({ valor: (o as HTMLOptionElement).value, etiqueta: (o.textContent ?? "").trim() })))
      .catch(() => [])
    if (opciones.length > 0) return opciones
  }
  return []
}

async function seleccionarConvenio(ctx: ContextoScraping, convenio: ConvenioPortal): Promise<boolean> {
  for (const frame of framesActivos(ctx)) {
    const select = frame.locator('select[name="Convenio"]').first()
    if ((await select.count().catch(() => 0)) === 0) continue
    const ok = await select.selectOption(convenio.valor, { timeout: 8_000 }).then(() => true, () => false)
    if (ok) {
      // Algunos convenios recargan el panel: pulsar el menú antes de esa recarga pierde la navegación.
      await pausaHumana(300, 600)
      await ctx.page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {})
    }
    return ok
  }
  return false
}

async function hayFiltroDeFechas(ctx: ContextoScraping): Promise<boolean> {
  for (const frame of framesActivos(ctx)) {
    if ((await frame.locator(SELECTOR_FILTRO_FECHAS).count().catch(() => 0)) > 0) return true
  }
  return false
}

/** Convenio que la página declara en su formulario, para no atribuir filas al convenio equivocado. */
async function convenioEnPagina(ctx: ContextoScraping): Promise<string | null> {
  for (const frame of framesActivos(ctx)) {
    const valor = await frame.locator('input[name="Convenio"]').first().inputValue({ timeout: 500 }).catch(() => null)
    if (valor) return valor.trim()
  }
  return null
}

/**
 * Adapter parametrizado para el motor `convenios.dll` de Grupo Costanera:
 *   - Costanera Norte (`https://www.costaneranorte.cl/sucursal_virtual/login.html`)
 *   - Autopista Vespucio Sur (`https://oficina.vespuciosur.cl/sucursal_virtual/login.html`)
 *
 * Ambos portales dividen el RUT en `#RUT` (cuerpo) + `#RUTDV` (dígito verificador) y están
 * protegidos por Cloudflare Turnstile. El portal renderiza el widget recién al pulsar
 * "Ingresar"; si el challenge managed pasa, el formulario se envía solo. Solo se pide
 * intervención si después del envío sigue el formulario y no hay sesión.
 *
 * La cuenta opera con **varios convenios** y el panel arranca en el primero, que puede no
 * tener movimientos desde hace años. Por eso se recorren todos: en cada uno se consulta
 * "Tránsitos no facturados" (pasadas aún sin boleta) y la cartola en su pestaña "Tránsitos"
 * (pasadas ya facturadas, con el folio del comprobante). Los meses sin movimientos se
 * confirman con el facturador, porque el portal no repite las fechas consultadas.
 */
export class AdapterGrupoCostanera implements AdapterConcesionaria {
  readonly clave: string
  readonly nombre: string
  readonly urlLogin: string
  private readonly urlSesion: string

  constructor(cfg: ConfigGrupoCostanera) {
    this.clave = cfg.clave
    this.nombre = cfg.nombre
    this.urlLogin = cfg.urlLogin
    this.urlSesion = cfg.urlSesion ?? new URL("/convenios.dll/paneldecontrol", cfg.urlLogin).toString()
  }

  async login(ctx: ContextoScraping, usuario: string, clave: string): Promise<void> {
    const { page } = ctx
    const rut = desglosarRut(usuario)
    if (!rut) {
      throw new Error(
        `${this.nombre}: el RUT de la cuenta no es válido. ${CORREGIR_CUENTA}`,
      )
    }

    if (
      await intentarReutilizarSesion(ctx, {
        url: this.urlLogin,
        urlSesion: this.urlSesion,
        patronSesion: PANEL,
        selectorFormulario: "#PASSWORD",
        nombre: this.nombre,
      })
    ) {
      return
    }

    await page.waitForSelector("#RUT", { timeout: 15_000 })
    await page.fill("#RUT", rut.cuerpo, { timeout: 5_000 })
    await page.fill("#RUTDV", rut.dv, { timeout: 5_000 })
    await page.fill("#PASSWORD", clave, { timeout: 5_000 })

    // El portal renderiza Turnstile recién al enviar, pero su `submit()` avisa si el script
    // de Cloudflare aún no cargó. Se le da margen; el flujo de envío igual espera el token.
    const turnstileListo = await page
      .waitForFunction("typeof turnstile !== 'undefined'", undefined, { timeout: 10_000 })
      .then(() => true)
      .catch(() => false)
    if (!turnstileListo) ctx.log("Turnstile aún no expuso el objeto global; se envía igual…")

    let panelPedido = false
    page.on("request", (pedido) => {
      panelPedido ||= PANEL.test(pedido.url())
    })

    ctx.log(`Credenciales prellenadas (${rut.conPuntosYGuion}); enviando login…`)
    await enviarLogin(ctx, {
      nombre: this.nombre,
      selectorFormulario: "#PASSWORD",
      // Dentro del formulario: el «Volver» de la página de error también se llama `#send`.
      enviar: () => page.click("form:has(#PASSWORD) #send", { timeout: 10_000 }),
      // `dologin` todavía no es el panel: se comprueba más abajo, y un aviso aquí dejaría incompleta la consulta.
      urlExito: /\/convenios\.dll\/(paneldecontrol|dologin)/i,
      // Cloudflare deja el widget para después del primer envío: hay que esperar el token y reenviar.
      turnstileDiferido: true,
    })

    // Si el portal rechaza el ingreso, `dologin` muestra su página de error, que tiene un enlace a `logout` y por eso
    // `enviarLogin` la toma por una sesión abierta. Aquí se espera lo que llegue primero: el panel o ese error.
    const rechazo = page.locator("#error_msg").first()
    const esperarRespuesta = (timeout: number) =>
      Promise.race([
        page.waitForURL(PANEL, { timeout }).catch(() => {}),
        rechazo.waitFor({ timeout }).catch(() => {}),
      ])
    await esperarRespuesta(8_000)
    if (!PANEL.test(page.url())) {
      // La página intermedia pasa al panel en `window.onload`, que no llega si algo no termina de bajar. La clave ya fue
      // aceptada: basta con enviar su formulario. Si el panel ya se pidió, el portal está lento y sólo queda esperar.
      const paso = page.locator(PASO_AL_PANEL).first()
      if (!panelPedido && (await paso.count().catch(() => 0)) > 0) {
        ctx.log(`${this.nombre} aceptó la clave, pero su página no pasó al panel; se abre desde aquí…`)
        await paso.evaluate((form) => (form as HTMLFormElement).submit(), undefined, { timeout: 5_000 }).catch(() => {})
      }
      await esperarRespuesta(20_000)
    }
    if (!PANEL.test(page.url())) {
      const motivo = (await rechazo.innerText({ timeout: 1_000 }).catch(() => "")).replace(/\s+/g, " ").trim()
      if (motivo) throw new Error(`${this.nombre}: el portal no dejó ingresar y respondió «${motivo.slice(0, 300)}»`)
      if (panelPedido) throw new Error(`${this.nombre}: el portal aceptó la clave, pero su panel no respondió. Reintenta más tarde.`)
      throw new Error(`${this.nombre}: el login no llegó al panel (quedó en ${page.url()}).`)
    }

    ctx.log(`Sesión activa en ${this.nombre} (${page.url()}).`)
  }

  async obtenerTransitos(ctx: ContextoScraping, desde: string, hasta: string): Promise<TransitoAdapter[]> {
    const convenios = await conveniosDelPanel(ctx)
    // Sin selector de convenio se consulta el que traiga la sesión (comportamiento anterior).
    const lista: ConvenioPortal[] = convenios.length > 0 ? convenios : [{ valor: "", etiqueta: "" }]
    if (convenios.length > 1) ctx.log(`${this.nombre}: revisando ${convenios.length} convenios…`)

    const fuentes: TransitoAdapter[][] = []
    for (const convenio of lista) {
      const etiqueta = convenio.etiqueta || "convenio actual"
      if (convenio.valor && !(await seleccionarConvenio(ctx, convenio))) {
        ctx.advertir(`No se pudo seleccionar el convenio ${etiqueta} en ${this.nombre}.`)
        continue
      }

      // 1. Pasadas todavía sin factura (VerConsumos).
      if (await this.abrirVista(ctx, ["Tránsitos no facturados"], convenio)) {
        fuentes.push(
          await extraerTransitosPostLogin(ctx, desde, hasta, {
            textosMenuTransitos: [],
            menuObligatorio: false,
            etiquetaFuente: `No facturado ${etiqueta}`,
            textosBotonDescarga: /^\s*»?\s*csv\s*$/i,
            alSinMovimientos: (mensaje) => registrarCeroPorConfirmar(ctx, `No facturado ${etiqueta}`, desde, hasta, mensaje),
          }),
        )
      }

      await this.volverAlPanel(ctx)

      // 2. Pasadas facturadas: la cartola las lista en su pestaña "Tránsitos".
      if (await this.abrirVista(ctx, ["Cartola/Detalle de transacciones", "Tránsitos"], convenio, { pasos: true })) {
        fuentes.push(
          await extraerTransitosPostLogin(ctx, desde, hasta, {
            textosMenuTransitos: [],
            menuObligatorio: false,
            etiquetaFuente: `Cartola ${etiqueta}`,
            textosBotonDescarga: /^\s*descargar\s*$/i,
            alSinMovimientos: (mensaje) => registrarCeroPorConfirmar(ctx, `Cartola ${etiqueta}`, desde, hasta, mensaje),
          }),
        )
      }

      await this.volverAlPanel(ctx)
    }

    return unirFuentes(fuentes).unicos
  }

  /**
   * Abre una vista y confirma que quedó en el convenio pedido y con su filtro de fechas. Si la
   * navegación se pierde (el panel se recarga al cambiar de convenio), vuelve al panel,
   * reselecciona el convenio y la reintenta una vez. Con `pasos`, los textos se pulsan en
   * orden: menú y después pestaña.
   */
  private async abrirVista(
    ctx: ContextoScraping,
    textos: string[],
    convenio: ConvenioPortal,
    opciones: { pasos?: boolean } = {},
  ): Promise<boolean> {
    const abrir = async (): Promise<boolean> => {
      if (opciones.pasos) {
        for (const texto of textos) {
          if (!(await intentarNavegarMenu(ctx, [texto]))) return false
        }
      } else if (!(await intentarNavegarMenu(ctx, textos))) return false

      if (!(await hayFiltroDeFechas(ctx))) return false
      if (!convenio.valor) return true
      const actual = await convenioEnPagina(ctx)
      if (actual && actual !== convenio.valor) {
        ctx.log(`La vista abrió el convenio ${actual} en vez de ${convenio.etiqueta}; se reintenta.`)
        return false
      }
      return true
    }

    if (await abrir()) return true
    await this.volverAlPanel(ctx)
    if (convenio.valor) await seleccionarConvenio(ctx, convenio)
    if (await abrir()) return true
    ctx.advertir(`No se pudo abrir "${textos.join(" → ")}" del convenio ${convenio.etiqueta} con su filtro de fechas.`)
    return false
  }

  /** Vuelve al panel de control, donde vive el selector de convenio. */
  private async volverAlPanel(ctx: ContextoScraping): Promise<void> {
    const conSelect = async () =>
      (await conveniosDelPanel(ctx).catch(() => [])).length > 0 || (await ctx.page.locator('select[name="Convenio"]').count().catch(() => 0)) > 0

    if (await conSelect()) return
    await intentarNavegarMenu(ctx, ["Volver"])
    for (let i = 0; i < 10 && !(await conSelect()); i++) await new Promise((r) => setTimeout(r, 500))
    if (await conSelect()) return
    await ctx.page.goto(this.urlSesion, { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => {})
  }
}
