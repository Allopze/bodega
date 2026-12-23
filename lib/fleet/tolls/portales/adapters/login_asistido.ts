import { desglosarRut, type RutDesglosado } from "../dominio/rut"
import { extraerTransitosPostLogin } from "./asistente_extraccion"
import { CORREGIR_CUENTA } from "./errores"
import { enviarLogin, rellenarCredenciales } from "./login_flujo"
import { intentarReutilizarSesion } from "./sesion"
import type { AdapterConcesionaria, ContextoScraping, TransitoAdapter } from "./base"

export interface ConfigLoginAsistido {
  clave: string
  nombre: string
  urlLogin: string
  /** Selector del campo RUT/usuario. */
  selectorRut: string
  /** Selector del campo clave. */
  selectorClave: string
  /** Selector del botón "Ingresar". */
  selectorEnviar: string
  /** Formato del RUT que espera el portal (según el placeholder del campo). */
  formatoRut: keyof Pick<RutDesglosado, "sinFormato" | "conGuion" | "conPuntosYGuion">
  /** Textos de menú hacia el detalle de tránsitos, en orden de preferencia. */
  textosMenuTransitos?: string[]
}

/**
 * Adapter genérico para oficinas virtuales con formulario RUT + clave protegido por
 * reCAPTCHA v3 (invisible). No se pausa por detectar el script: se rellena, se envía y
 * solo se pide intervención si el acceso no se completa.
 *
 * Usado por Survías (Laravel, `#rut_login`) y Ruta del Itata / RutaPass (Django, `#username`).
 * Selectores verificados contra las páginas públicas de login (noviembre 2026).
 */
export class AdapterLoginAsistido implements AdapterConcesionaria {
  readonly clave: string
  readonly nombre: string
  readonly urlLogin: string

  constructor(private readonly cfg: ConfigLoginAsistido) {
    this.clave = cfg.clave
    this.nombre = cfg.nombre
    this.urlLogin = cfg.urlLogin
  }

  async login(ctx: ContextoScraping, usuario: string, clave: string): Promise<void> {
    const { page } = ctx
    const rut = desglosarRut(usuario)
    if (!rut) {
      throw new Error(`${this.nombre}: el RUT de la cuenta no es válido. ${CORREGIR_CUENTA}`)
    }

    if (
      await intentarReutilizarSesion(ctx, {
        url: this.urlLogin,
        selectorFormulario: this.cfg.selectorClave,
        nombre: this.nombre,
      })
    ) {
      return
    }

    await page.waitForSelector(this.cfg.selectorRut, { timeout: 15_000 })

    await rellenarCredenciales(ctx, {
      selectorUsuario: this.cfg.selectorRut,
      usuario: rut[this.cfg.formatoRut],
      selectorClave: this.cfg.selectorClave,
      clave,
      eventosInput: true,
    })

    ctx.log(`Credenciales prellenadas en ${this.nombre}; enviando login…`)
    await enviarLogin(ctx, {
      nombre: this.nombre,
      selectorFormulario: this.cfg.selectorClave,
      enviar: () => page.locator(this.cfg.selectorEnviar).first().click(),
    })

    ctx.log(`Sesión activa en ${this.nombre} (${page.url()}).`)
  }

  async obtenerTransitos(ctx: ContextoScraping, desde: string, hasta: string): Promise<TransitoAdapter[]> {
    return extraerTransitosPostLogin(ctx, desde, hasta, {
      textosMenuTransitos: this.cfg.textosMenuTransitos,
      formatoFechaTexto: "dd/mm/aaaa",
    })
  }
}
