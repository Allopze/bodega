import { IngresoPendienteError } from "./errores"
import { parsearFechaHora, sumarDias } from "../dominio/formatos"
import { desglosarRut } from "../dominio/rut"
import { extraerTransitosPostLogin } from "./asistente_extraccion"
import { registrarCeroPorConfirmar } from "./evidencia"
import { enviarLogin, rellenarCredenciales } from "./login_flujo"
import { intentarReutilizarSesion, marcarMetodoLogin } from "./sesion"
import { pausaHumana, unirFuentes } from "./utilidades"
import type { AdapterConcesionaria, ContextoScraping, TransitoAdapter } from "./base"

const MAX_PAGINAS_BOLETAS = 10

/**
 * Adapter para Autopista Vespucio Norte (`https://www.vespucionorte.cl/`).
 *
 * Abre el acceso "OFICINA VIRTUAL" (`#login-btn`), prellena `#login-rut` y `#login-pass`,
 * y envía el formulario. El portal usa reCAPTCHA v3/invisible: no se pausa por detectarlo;
 * solo se pide intervención si el acceso no se completa.
 */
export class AdapterVespucioNorte implements AdapterConcesionaria {
  readonly clave = "vespucio_norte"
  readonly nombre = "Autopista Vespucio Norte"
  readonly urlLogin: string
  private readonly urlSesion: string

  constructor(urlLogin = "https://www.vespucionorte.cl/") {
    this.urlLogin = urlLogin
    this.urlSesion = new URL("/VirtualOffice/ActualizarDatos?Length=5", urlLogin).toString()
  }

  async login(ctx: ContextoScraping, usuario: string, clave: string): Promise<void> {
    const { page } = ctx
    const rut = desglosarRut(usuario)?.conGuion ?? usuario.trim()

    // La home logueada muestra el nombre de la empresa en la barra superior,
    // aunque no tenga un enlace "Cerrar sesión" visible.
    const haySesionVespucio = async () =>
      (await page
        .locator("a:visible, span:visible, h1:visible, h2:visible")
        .filter({ hasText: /servicios industriales|CERRAR SESION|Cerrar sesión/i })
        .count()
        .catch(() => 0)) > 0

    if (
      await intentarReutilizarSesion(ctx, {
        url: this.urlLogin,
        urlSesion: this.urlSesion,
        patronSesion: /\/VirtualOffice\//i,
        selectorFormulario: "#login-pass",
        nombre: this.nombre,
        senalSesion: haySesionVespucio,
      })
    ) {
      return
    }

    const inputRut = page.locator("#login-rut")
    let formularioVisible = await inputRut.isVisible()
    if (!formularioVisible && !await haySesionVespucio()) {
      // El modal lo abre el JS del portal, que a veces carga después del DOM. El botón se
      // renderiza como «Cargando…» y puede quedar sin caja (0×0): ahí el clic normal no
      // procede y solo responde un clic por DOM. Se reintenta antes de pedir intervención.
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {})
      const boton = page.locator("#login-btn").first()
      if (await boton.count().catch(() => 0)) {
        await boton.locator("#login-btn-spinner").waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {})
        for (let intento = 0; intento < 2 && !formularioVisible; intento++) {
          if (!(await boton.click({ timeout: 5_000 }).then(() => true, () => false))) {
            await boton.evaluate((el) => (el as HTMLElement).click()).catch(() => {})
          }
          formularioVisible = await inputRut
            .waitFor({ state: "visible", timeout: 5_000 })
            .then(() => true, () => false)
        }
      }
      if (!formularioVisible) {
        // La home también se sirve sin `#login-btn`, pero con el modal de acceso en el DOM.
        await page
          .locator("#login-form")
          .evaluate((form) => {
            const modal = form.closest(".modal") as HTMLElement | null
            if (!modal) return
            modal.classList.add("show")
            modal.style.display = "block"
            modal.removeAttribute("aria-hidden")
            document.body.classList.add("modal-open")
          })
          .catch(() => {})
        formularioVisible = await inputRut
          .waitFor({ state: "visible", timeout: 5_000 })
          .then(() => true, () => false)
      }
      if (!formularioVisible) ctx.log("El acceso a la oficina virtual no abrió el formulario.")
    }

    // Si el modal no aparece y la página ya muestra "CERRAR SESION", la sesión
    // del perfil sigue viva aunque el chequeo HTTP no la haya detectado.
    if (!formularioVisible && (await haySesionVespucio())) {
      marcarMetodoLogin(ctx, "reutilizada")
      ctx.log(`Sesión existente reutilizada en ${this.nombre}.`)
      return
    }

    if (!formularioVisible) {
      throw new IngresoPendienteError(`${this.nombre} no abrió el formulario de ingreso.`)
    }

    await inputRut.waitFor({ state: "visible", timeout: 15_000 })

    await rellenarCredenciales(ctx, {
      selectorUsuario: "#login-rut",
      usuario: rut,
      selectorClave: "#login-pass",
      clave,
    })

    ctx.log(`Credenciales prellenadas en ${this.nombre}; enviando login…`)
    await enviarLogin(ctx, {
      nombre: this.nombre,
      selectorFormulario: "#login-pass",
      enviar: () => page.locator("#login-submit").click({ timeout: 5_000 }),
      urlExito: /\/VirtualOffice\//i,
    })

    ctx.log(`Sesión activa en ${this.nombre} (${page.url()}).`)
  }

  async obtenerTransitos(ctx: ContextoScraping, desde: string, hasta: string): Promise<TransitoAdapter[]> {
    const { page } = ctx

    // El login aterriza en "Actualiza tus datos"; los tránsitos están en la
    // Oficina Virtual, dentro del formulario POST /VirtualOffice/BoletasConsumo.
    await page
      .goto(new URL("/VirtualOffice", this.urlLogin).toString(), { waitUntil: "commit", timeout: 20_000 })
      .catch(() => {})
    await page.waitForSelector('form[action*="BoletasConsumo"]', { timeout: 15_000 }).catch(() => {})

    const formBoletas = page.locator('form[action*="BoletasConsumo"]').first()
    if ((await formBoletas.count().catch(() => 0)) > 0) {
      const navegacion = page
        .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 20_000 })
        .catch(() => {})
      await formBoletas.locator('button[type="submit"]').first().click({ timeout: 5_000 }).catch(() => {})
      await navegacion
      await page.waitForLoadState("domcontentloaded", { timeout: 15_000 }).catch(() => {})
    }

    // La página abre vacía: hasta elegir el número de cliente no carga boletas ni tránsitos.
    const clientes = await this.clientesDisponibles(ctx)
    const fuentes: TransitoAdapter[][] = []
    let consultados = 0
    for (const cliente of clientes) {
      if (cliente && !(await this.seleccionarCliente(ctx, cliente))) {
        ctx.advertir(`No se pudo seleccionar el cliente ${cliente} en ${this.nombre}.`)
        continue
      }
      consultados++
      const etiqueta = cliente || "cliente único"

      if (await this.abrirPestana(ctx, "facturados", '#facturado-list, [href="#facturado"], [data-target="#facturado"]')) {
        await this.registrarBoletas(ctx, desde, hasta, etiqueta)
      }
      if (!await this.abrirPestana(ctx, "no facturados", '#no-facturado-list, [href="#no-facturado"], [data-target="#no-facturado"]')) continue
      fuentes.push(
        await extraerTransitosPostLogin(ctx, desde, hasta, {
          textosMenuTransitos: [],
          menuObligatorio: false,
          sinFiltroDeFechas: true,
          etiquetaFuente: `No facturados ${etiqueta}`,
          alSinMovimientos: (mensaje) => registrarCeroPorConfirmar(ctx, `No facturados ${etiqueta}`, desde, hasta, mensaje),
        }),
      )
    }

    ctx.registrarControl?.({ unidad: "Clientes", esperados: Math.max(1, clientes.length), consultados })

    return unirFuentes(fuentes).unicos
  }

  /** Números de cliente del selector de la oficina virtual (sin el texto de ayuda inicial). */
  private async clientesDisponibles(ctx: ContextoScraping): Promise<string[]> {
    const selects = await ctx.page
      .locator("select")
      .evaluateAll((els) =>
        els.map((e) => [...(e as HTMLSelectElement).options].map((o) => (o as HTMLOptionElement).value || (o.textContent ?? "").trim())),
      )
      .catch(() => [] as string[][])
    for (const opciones of selects) {
      const numeros = opciones.filter((o) => /^\d{9,}$/.test(o))
      if (numeros.length > 0) return numeros
    }
    return [""]
  }

  private async seleccionarCliente(ctx: ContextoScraping, cliente: string): Promise<boolean> {
    const selects = ctx.page.locator("select")
    const total = await selects.count().catch(() => 0)
    for (let i = 0; i < total; i++) {
      const select = selects.nth(i)
      const opciones = await select
        .locator("option")
        .evaluateAll((els) => els.map((o) => ({ valor: (o as HTMLOptionElement).value, texto: (o.textContent ?? "").trim() })))
        .catch(() => [] as { valor: string; texto: string }[])
      const opcion = opciones.find((o) => o.valor === cliente || o.texto === cliente)
      if (!opcion) continue
      const destino = opcion.valor || { label: opcion.texto }
      const ok = await select.selectOption(destino, { timeout: 8_000 }).then(() => true, () => false)
      if (ok) {
        await ctx.page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {})
        await pausaHumana(1_000, 2_000)
      }
      return ok
    }
    return false
  }

  private async abrirPestana(ctx: ContextoScraping, tipo: string, selector: string): Promise<boolean> {
    const pestana = ctx.page.locator(selector).first()
    const visible = await pestana
      .waitFor({ state: "visible", timeout: 10_000 })
      .then(() => true, () => false)
    if (!visible) {
      ctx.advertir(`No se encontró la vista de tránsitos ${tipo}.`)
      return false
    }
    await pestana.click({ timeout: 5_000 }).catch(() => {})
    await pausaHumana(400, 700)
    const finCarga = Date.now() + 15_000
    while (
      Date.now() < finCarga &&
      (await ctx.page.getByText(/Cargando\.\.\./i).first().isVisible().catch(() => false))
    ) {
      await new Promise((r) => setTimeout(r, 300))
    }
    await ctx.page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {})
    await pausaHumana(400, 800)
    return true
  }

  /**
   * "Boletas y consumo facturado" lista boletas mensuales, sin pasadas a la vista. Casi todas cobran
   * solo el arriendo del TAG: el facturador dice si alguna cobra peajes y debe tenerlas todas. Si
   * alguna cobra peajes, los montos no cuadran y la cuenta queda pendiente, porque falta su detalle.
   */
  private async registrarBoletas(ctx: ContextoScraping, desde: string, hasta: string, cliente: string): Promise<void> {
    const tabla = ctx.page
      .locator("#tablaBoletas:visible, table:visible")
      .filter({ has: ctx.page.locator("th", { hasText: /emisi[oó]n/i }) })
      .first()
    const boletas: { folio: string; emision: string }[] = []
    for (let n = 1; n <= MAX_PAGINAS_BOLETAS; n++) {
      const filas = await tabla.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].slice(0, 2).map((c) => (c.textContent ?? "").trim()))).catch(() => [])
      // La celda de emisión trae una fecha máquina (`20261209`) pegada a la visible (`09-12-2026`).
      const leidas = filas.map(([folio = "", emision = ""]) => {
        const fecha = /(\d{2}-\d{2}-\d{4})/.exec(emision)?.[1] ?? /(\d{4}-\d{2}-\d{2})/.exec(emision)?.[1] ?? emision
        return { folio: folio.trim(), emision: parsearFechaHora(fecha)?.slice(0, 10) ?? "" }
      })
      if (!leidas.length || leidas.some((b) => !/^\d+$/.test(b.folio) || !b.emision)) {
        ctx.advertir(`No se pudo leer la lista de boletas de Vespucio Norte (${cliente}).`)
        return
      }
      boletas.push(...leidas)
      if (boletas.some((b, i) => i > 0 && b.emision > boletas[i - 1]!.emision)) {
        ctx.advertir("La lista de boletas de Vespucio Norte no viene ordenada por fecha de emisión.")
        return
      }
      if (boletas.at(-1)!.emision < desde) break
      const siguiente = ctx.page.locator(".paginate_button.next:not(.disabled):visible, .page-item.next:not(.disabled):visible").first()
      if (!(await siguiente.count())) break
      await pausaHumana(800, 1_600)
      await siguiente.click({ timeout: 5_000 })
      await pausaHumana(400, 800)
    }
    // Misma ventana que revisa el control del facturador.
    const delMes = boletas.filter((b) => b.emision >= desde && b.emision <= sumarDias(hasta, 45))
    ctx.log(`Boletas emitidas desde ${desde}: ${delMes.map((b) => b.folio).join(", ") || "ninguna"}.`)
    registrarCeroPorConfirmar(ctx, "Boletas emitidas", desde, hasta, JSON.stringify(boletas), delMes.map((b) => b.folio))
  }
}
