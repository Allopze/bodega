import { unirFuentes } from "./utilidades"
import { dividirRangoFechas } from "../dominio/formatos"
import { desglosarRut } from "../dominio/rut"
import { extraerTransitosPostLogin } from "./asistente_extraccion"
import { BoletasMaipo, type CeroInformado, type ContratoMaipo } from "./boletas_maipo"
import { obtenerTransitosDesdeFacturas } from "./facturas_isa"
import { enviarLogin, rellenarCredenciales } from "./login_flujo"
import { intentarReutilizarSesion } from "./sesion"
import { pausaHumana } from "./utilidades"
import type { AdapterConcesionaria, ContextoScraping, TransitoAdapter } from "./base"

export interface ConfigIsaVias {
  clave: string
  nombre: string
  urlLogin: string
  /** Ruta que solo responde con sesión activa (por defecto `/privado/resumen-cuenta`). */
  urlSesion?: string
  /**
   * `simple`: una consulta de tránsitos por rango (Ruta Sur).
   * `maipo`: el portal exige elegir contrato y tipo (facturados/no facturados); sus boletas respaldan el resultado.
   */
  variante?: "simple" | "maipo"
  /** Pulsar "Consultar" después de setear las fechas (Ruta Sur descarga directo). */
  consultarAntesDeDescargar?: boolean
}

/**
 * Adapter parametrizado para las Oficinas Virtuales de ISA Vías (Laravel Livewire):
 *   - Ruta Sur Chillán–Collipulli (`https://oficina-virtual.rutasur.cl/`)
 *   - Ruta del Maipo Santiago–Talca (`https://taginterurbano.rutamaipo.cl/`)
 *
 * Ambos portales usan reCAPTCHA v3 invisible: el token se genera al cargar la página
 * y no requiere ningún clic. El adapter rellena las credenciales, envía el formulario
 * y solo pide intervención si el acceso no se completa.
 */
export class AdapterIsaVias implements AdapterConcesionaria {
  readonly clave: string
  readonly nombre: string
  readonly urlLogin: string
  private readonly urlSesion: string
  private readonly urlTransitos: string
  private readonly cfg: ConfigIsaVias

  constructor(cfg: ConfigIsaVias) {
    this.cfg = cfg
    this.clave = cfg.clave
    this.nombre = cfg.nombre
    this.urlLogin = cfg.urlLogin
    this.urlSesion = cfg.urlSesion ?? new URL("/privado/resumen-cuenta", cfg.urlLogin).toString()
    this.urlTransitos = new URL("/privado/transitos", cfg.urlLogin).toString()
  }

  async login(ctx: ContextoScraping, usuario: string, clave: string): Promise<void> {
    const { page } = ctx
    const rut = desglosarRut(usuario)?.conGuion ?? usuario.trim()

    if (
      await intentarReutilizarSesion(ctx, {
        url: this.urlLogin,
        urlSesion: this.urlSesion,
        patronSesion: /\/privado\//,
        selectorFormulario: "#currentPassword",
        nombre: this.nombre,
      })
    ) {
      return
    }

    await page.waitForSelector("#rutCliente", { timeout: 15_000 })

    // Livewire sincroniza el estado al recibir eventos `input`
    await rellenarCredenciales(ctx, {
      selectorUsuario: "#rutCliente",
      usuario: rut,
      selectorClave: "#currentPassword",
      clave,
      eventosInput: true,
    })

    ctx.log(`Credenciales prellenadas en ${this.nombre}; enviando login…`)
    await enviarLogin(ctx, {
      nombre: this.nombre,
      selectorFormulario: "#currentPassword",
      enviar: () => page.locator('button[type="submit"]').first().click(),
      urlExito: /\/privado\//i,
    })

    ctx.log(`Sesión activa en ${this.nombre} (${page.url()}).`)
  }

  async obtenerTransitos(ctx: ContextoScraping, desde: string, hasta: string): Promise<TransitoAdapter[]> {
    const tramos = dividirRangoFechas(desde, hasta, 30)
    const acumulados: TransitoAdapter[] = []

    if (this.cfg.variante === "maipo") {
      const contratos = await this.leerContratos(ctx)
      const boletas = new BoletasMaipo(ctx, new URL(this.urlLogin).origin, contratos, desde, hasta)
      const fuentes: TransitoAdapter[][] = []
      let consultas = 0
      for (const contrato of contratos) {
        const ceros: CeroInformado[] = []
        const porTipo = { noFacturadas: [] as TransitoAdapter[][], facturadas: [] as TransitoAdapter[][] }
        for (const tipo of ["0", "1"] as const) {
          for (const tramo of tramos) {
            porTipo[tipo === "0" ? "noFacturadas" : "facturadas"].push(await this.consultarMaipo(ctx, contrato.id, tipo, tramo, ceros))
            consultas++
          }
        }
        fuentes.push(...await boletas.respaldar(contrato, {
          noFacturadas: unirFuentes(porTipo.noFacturadas).unicos, facturadas: unirFuentes(porTipo.facturadas).unicos, ceros,
        }))
      }
      await boletas.terminar()
      ctx.registrarControl?.({unidad: "Consultas de contrato, tipo y tramo", esperados: contratos.length * 2 * tramos.length, consultados: consultas})
      return unirFuentes(fuentes).unicos
    }

    await this.abrirPaginaTransitos(ctx, "#fechaDesde")
    if ((await ctx.page.locator("#fechaDesde:visible").count()) === 0) {
      ctx.log("La consulta de tránsitos del portal no responde; se lee el detalle de las facturas.")
      return obtenerTransitosDesdeFacturas(ctx, new URL("/privado/documentos", this.cfg.urlLogin).toString(), desde, hasta)
    }
    for (const tramo of tramos) {
      await this.abrirPaginaTransitos(ctx, "#fechaDesde")
      if (tramos.length > 1) ctx.log(`Consultando tránsitos ${tramo.desde} a ${tramo.hasta}…`)
      const inicio = Date.now()
      const parcial = await extraerTransitosPostLogin(ctx, tramo.desde, tramo.hasta, {
        // `abrirPaginaTransitos` ya dejó el formulario a la vista: pulsar el menú
        // "Tránsitos" recarga la sección y cuesta ~1 min por consulta.
        textosMenuTransitos: [],
        formatoFechaTexto: "dd-mm-aaaa",
        consultarAntesDeDescargar: this.cfg.consultarAntesDeDescargar ?? true,
      })
      ctx.log(`${tramo.desde}..${tramo.hasta}: ${parcial.length} tránsito(s) en ${Math.round((Date.now() - inicio) / 1000)} s.`)
      acumulados.push(...parcial)
    }

    ctx.registrarControl?.({unidad: "Tramos de fechas", esperados: tramos.length, consultados: tramos.length})
    return acumulados
  }

  /**
   * Una consulta de contrato, tipo y tramo. A veces el portal vuelve a otro contrato o tipo al
   * consultar: ese resultado se descarta y se repite una vez antes de dejar el aviso.
   */
  private async consultarMaipo(
    ctx: ContextoScraping, contrato: string, tipo: "0" | "1", tramo: { desde: string; hasta: string }, ceros: CeroInformado[],
  ): Promise<TransitoAdapter[]> {
    const etiquetaTipo = tipo === "0" ? "no facturados" : "facturados"
    const etiqueta = `Contrato ${contrato} · ${etiquetaTipo}`
    for (let intento = 1; ; intento++) {
      ctx.log(`Consultando contrato ${contrato} (${etiquetaTipo}) ${tramo.desde} a ${tramo.hasta}…`)
      const pendientes: (() => void)[] = []
      const ctxConsulta: ContextoScraping = {
        ...ctx,
        advertir: (m) => pendientes.push(() => ctx.advertir(m)),
        registrarFuente: ctx.registrarFuente && ((f, filas) => pendientes.push(() => ctx.registrarFuente!(f, filas))),
      }
      await this.prepararConsultaMaipo(ctxConsulta, contrato, tipo)
      const inicio = Date.now()
      const parcial = await extraerTransitosPostLogin(ctxConsulta, tramo.desde, tramo.hasta, {
        etiquetaFuente: etiqueta,
        textosMenuTransitos: [],
        formatoFechaTexto: "dd-mm-aaaa",
        consultarAntesDeDescargar: true,
        alSinMovimientos: (mensaje) => pendientes.push(() => ceros.push({ etiqueta, ...tramo, mensaje })),
      })
      const seleccionado = await ctx.page.locator("#convenioID").inputValue({timeout: 2000}).catch(() => "")
      const tipoActual = await ctx.page.locator("#tipoTransito").inputValue({timeout: 2000}).catch(() => "")
      const cambio = seleccionado !== contrato || tipoActual !== tipo
      if (cambio && intento === 1) {
        ctx.log("La consulta cambió de contrato o tipo de tránsito; se repite.")
        await pausaHumana(2_000, 4_000)
        continue
      }
      for (const aplicar of pendientes) aplicar()
      if (cambio) ctx.advertir("La consulta cambió de contrato o tipo de tránsito.")
      ctx.log(`Contrato ${contrato} (${etiquetaTipo}) ${tramo.desde}..${tramo.hasta}: ${parcial.length} tránsito(s) en ${Math.round((Date.now() - inicio) / 1000)} s.`)
      return parcial
    }
  }

  /** Reutiliza la página si ya muestra el formulario; si no, navega a la sección de tránsitos. */
  private async abrirPaginaTransitos(ctx: ContextoScraping, selectorFormulario: string): Promise<void> {
    const visible = `${selectorFormulario}:visible`
    if ((await ctx.page.locator(visible).count().catch(() => 0)) > 0) return
    const respuesta = await ctx.page.goto(this.urlTransitos, { waitUntil: "commit", timeout: 15_000 }).catch(() => null)
    if (respuesta && respuesta.status() >= 500) return
    await ctx.page.waitForSelector(visible, { timeout: 15_000 }).catch(() => {})
    await pausaHumana(600, 1_000)
  }

  /**
   * Deja el formulario listo para consultar (contrato y tipo). Evita el segundo `goto`
   * cuando el submit del contrato ya vuelve a la página de tránsitos, y reutiliza el
   * formulario si la consulta anterior lo dejó en pantalla.
   */
  private async prepararConsultaMaipo(ctx: ContextoScraping, contrato: string, tipo: string): Promise<void> {
    await this.abrirPaginaTransitos(ctx, "#transitoDesde")

    const selectContrato = ctx.page.locator("#convenioID")
    if ((await selectContrato.count().catch(() => 0)) > 0) {
      const actual = await selectContrato.inputValue().catch(() => "")
      if (contrato && actual !== contrato) {
        const navegacion = ctx.page
          .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 })
          .catch(() => null)
        await selectContrato.selectOption(contrato, { timeout: 5_000 }).catch(() => {})
        await navegacion
        // El submit del layout puede salir de tránsitos: si el formulario no quedó, se vuelve.
        if ((await ctx.page.locator("#tipoTransito").count().catch(() => 0)) === 0) {
          await ctx.page.goto(this.urlTransitos, { waitUntil: "commit", timeout: 15_000 }).catch(() => {})
        }
      }
    }

    if (!contrato || await selectContrato.inputValue().catch(() => "") !== contrato) ctx.advertir("Contrato de la consulta sin verificar.")
    const selectTipo = ctx.page.locator("#tipoTransito")
    await selectTipo.waitFor({ state: "attached", timeout: 15_000 }).catch(() => {})
    if ((await selectTipo.count().catch(() => 0)) > 0) {
      const actualTipo = await selectTipo.inputValue().catch(() => "")
      if (actualTipo !== tipo) await selectTipo.selectOption(tipo, { timeout: 5_000 }).catch(() => {})
    }
    if (await selectTipo.inputValue().catch(() => "") !== tipo) ctx.advertir("Tipo de tránsito sin verificar.")
    await ctx.page.waitForSelector("#transitoDesde", { timeout: 15_000 }).catch(() => {})
    await pausaHumana(400, 800)
  }

  private async leerContratos(ctx: ContextoScraping): Promise<ContratoMaipo[]> {
    await this.abrirPaginaTransitos(ctx, "#convenioID")
    const contratos = await ctx.page
      .locator("#convenioID option")
      .evaluateAll((els) => els.map((e) => ({ id: (e as HTMLOptionElement).value, numero: /\d+/.exec(e.textContent ?? "")?.[0] ?? "" })))
      .catch(() => [] as ContratoMaipo[])
    const validos = contratos.filter((c) => c.id && c.numero)
    if (!validos.length) throw new Error(`${this.nombre} no mostró la lista de contratos.`)
    return validos
  }
}
