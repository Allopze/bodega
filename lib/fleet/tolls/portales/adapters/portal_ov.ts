import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { registrarDetalle } from "./evidencia"
import { inflateSync } from "node:zlib"
import type { APIResponse, Page } from "patchright"
import { parsearFechaHora, parsearMontoCLP } from "../dominio/formatos"
import { mensajeError } from "../dominio/errores"
import { normalizarPatente } from "../dominio/patentes"
import { desglosarRut, esEmail } from "../dominio/rut"
import { resolverCaptchaDeIngreso } from "../captcha/portal"
import { detectarProteccion } from "./anti_bot"
import { CORREGIR_CUENTA, ErrorEgresoBloqueado, IngresoPendienteError } from "./errores"
import type { AdapterConcesionaria, ContextoScraping, TransitoAdapter } from "./base"
import { marcarMetodoLogin } from "./sesion"
import { filtrarPorRangoFechas, pausaHumana, unirFuentes } from "./utilidades"

export interface ConfigPortalOv {
  clave: string
  nombre: string
  urlBase: string
  /** Mapa opcional de códigos numéricos de plaza a nombre legible (para reportes por patente). */
  plazasPorCodigo?: Record<string, string>
  /** Puente Industrial consulta por convenio y patente (`/account/transit`) y pide un código por correo al ingresar. */
  porConvenio?: boolean
  /**
   * El portal verifica cada ingreso (código por correo o CAPTCHA). Solo vale la sesión que
   * usa la propia página: nunca se ingresa ni se renueva por API. Por defecto, igual a `porConvenio`.
   */
  ingresoVerificado?: boolean
}

interface ConvenioOv {
  contractCode?: number | string | null
  vehicles?: { licensePlate?: string | null }[] | null
}

interface TransitoConvenioOv {
  licensePlate?: string | null
  entryDate?: string | null
  entryGate?: string | null
  category?: string | null
  documentNumber?: number | null
  transitRate?: number | null
}

interface TrafficOv {
  Plate?: string | null
  DateTime?: string | null
  Plaza?: string | null
  Direction?: string | null
  Category?: string | null
  Amount?: number | string | null
  InvoiceId?: string | null
}

interface FacturaOv {
  invoiceId?: string | null
  invoiceDate?: string | null
  amount?: number | string | null
  detTransitsFile?: string | null
  trafficFile?: string | null
  trafficList?: { Traffic?: TrafficOv[] | null } | null
}

interface RespuestaFacturasOv {
  from?: string
  to?: string
  contracts?: {
    accountId?: string
    invoices?: FacturaOv[]
  }[]
  invoices?: FacturaOv[]
}

interface ContratoConvenioOv {
  accountId: string
}

const CLAVE_TOKEN = "tokenOv"
const CLAVE_RELOGIN = "reloginOv"
/** Recorrer un mes toma unos 2 minutos, tanto en Puente Industrial como en Costa Arauco. */
const MINUTOS_MINIMOS_SESION = 4

/** Consultas de cartola simultáneas (la API tarda ~6 s por patente generando el PDF).
 *  Con 5 el portal devolvió errores de red en cadena y cortó la cartola; con 3 respondió 429
 *  en ráfaga. De a una no se dispara el límite y el costo extra (~2 min por mes) es menor
 *  que una cartola a medias. */
const CARTOLA_CONCURRENCIA_DEFECTO = 1
/** Anexos de factura que se descargan a la vez. */
const FACTURAS_CONCURRENCIA = 4
/** Si tantas cartolas seguidas fallan, el endpoint está caído: se detiene con aviso. */
const CARTOLA_MAX_FALLAS_SEGUIDAS = 6

function concurrenciaCartola(): number {
  const n = Number(process.env.CARTOLA_CONCURRENCIA ?? "")
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : CARTOLA_CONCURRENCIA_DEFECTO
}

async function ejecutarEnParalelo<T>(items: readonly T[], concurrencia: number, fn: (item: T) => Promise<void>): Promise<void> {
  let siguiente = 0
  const trabajador = async () => {
    while (siguiente < items.length) {
      const item = items[siguiente++]!
      await fn(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrencia, items.length) }, trabajador))
}

/**
 * Escribe el código de verificación en la pantalla del portal: un campo de 1 dígito por
 * dígito (Puente Industrial) o un único campo. Después pulsa "Verificar código".
 */
async function ingresarCodigoEnPantalla(page: Page, codigo: string): Promise<boolean> {
  try {
    const campos = page.locator('input[maxlength="1"]:visible')
    const cantidad = await campos.count().catch(() => 0)
    if (cantidad > 1) {
      await campos.first().click({ timeout: 3_000 })
      await page.keyboard.type(codigo, { delay: 60 })
      const escritos = await campos.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).join(""))
      if (escritos !== codigo) {
        for (let i = 0; i < Math.min(cantidad, codigo.length); i++) await campos.nth(i).fill(codigo[i]!)
      }
    } else if (cantidad === 1) {
      await campos.first().fill(codigo, { timeout: 3_000 })
    } else {
      const campo = page.locator('input[type="text"]:visible, input:not([type]):visible').first()
      await campo.fill(codigo, { timeout: 3_000 })
    }
    const boton = page.getByRole("button", { name: /verificar/i }).first()
    if ((await boton.count().catch(() => 0)) > 0) await boton.click({ timeout: 5_000 })
    else await page.getByText(/verificar c[óo]digo/i).first().click({ timeout: 5_000 })
    await new Promise((r) => setTimeout(r, 800))
    return true
  } catch {
    return false
  }
}

/**
 * Abre la oficina virtual con un error legible cuando el portal no responde. Un firewall que
 * descarta los paquetes (bloqueo de IP) se ve igual que un portal caído, así que no se
 * reintenta el timeout: solo se duplicaría la espera.
 */
async function abrirPortal(page: Page, url: string, nombre: string): Promise<void> {
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 })
  } catch (err) {
    throw new Error(
      `${nombre}: no se pudo abrir ${new URL(url).host} (${mensajeError(err)}). ` +
        `Si el portal abre desde otra red, puede estar bloqueando la conexión del servidor.`,
    )
  }
}

/**
 * Adapter parametrizado para la familia de Oficinas Virtuales SPA `ov.*`:
 *   - Autopista Costa Arauco (`https://ov.costarauco.cl/`)
 *   - Ruta Nahuelbuta (`https://ov.rutanahuelbuta.cl/`)
 *   - Puente Industrial Biobío (`https://ov.puenteindustrial.cl/`)
 *
 * Inicia sesión en el navegador, obtiene el token JWT y extrae los tránsitos desde
 * los documentos oficiales de detalle de factura (`_T.pdf`) y/o por patente (`download-plate-transits`).
 * Puente Industrial comparte el login, pero consulta por convenio y patente (`porConvenio`).
 */
async function escribirCredencialesPortalOv(page: Page, rut: string, clave: string): Promise<boolean> {
  const normalizarRut = (valor: string) => valor.replace(/[^0-9kK]/g, "").toLowerCase()
  for (let intento = 1; intento <= 4; intento++) {
    await page.fill('input[name="rut"]', rut, { timeout: 5_000 })
    await page.fill('input[name="password"]', clave, { timeout: 5_000 })
    await page.waitForTimeout(300)
    const [valorRut, valorClave] = await Promise.all([
      page.inputValue('input[name="rut"]', { timeout: 2_000 }).catch(() => ""),
      page.inputValue('input[name="password"]', { timeout: 2_000 }).catch(() => ""),
    ])
    if (normalizarRut(valorRut) === normalizarRut(rut) && valorClave === clave) {
      await page.waitForTimeout(500)
      const [rutEstable, claveEstable] = await Promise.all([
        page.inputValue('input[name="rut"]', { timeout: 2_000 }).catch(() => ""),
        page.inputValue('input[name="password"]', { timeout: 2_000 }).catch(() => ""),
      ])
      if (normalizarRut(rutEstable) === normalizarRut(rut) && claveEstable === clave) return true
    }
    await page.waitForTimeout(300 * intento)
  }
  return false
}

export class AdapterPortalOv implements AdapterConcesionaria {
  readonly clave: string
  readonly nombre: string
  readonly urlLogin: string

  private readonly urlBase: string
  private readonly plazasPorCodigo: Record<string, string>
  private readonly porConvenio: boolean
  private readonly ingresoVerificado: boolean

  constructor(cfg: ConfigPortalOv) {
    this.clave = cfg.clave
    this.nombre = cfg.nombre
    this.urlBase = cfg.urlBase.replace(/\/+$/, "")
    this.urlLogin = `${this.urlBase}/`
    this.plazasPorCodigo = cfg.plazasPorCodigo ?? {}
    this.porConvenio = cfg.porConvenio ?? false
    this.ingresoVerificado = cfg.ingresoVerificado ?? this.porConvenio
  }

  async login(ctx: ContextoScraping, usuario: string, clave: string): Promise<void> {
    if (esEmail(usuario)) {
      throw new Error(
        `${this.nombre} se ingresa con el RUT de la empresa y la cuenta guardada tiene un correo. ${CORREGIR_CUENTA}`,
      )
    }
    const rut = desglosarRut(usuario)
    if (!rut) {
      throw new Error(`${this.nombre}: el RUT de la cuenta no es válido. ${CORREGIR_CUENTA}`)
    }

    const { page } = ctx
    let tokenCapturado: string | null = null

    const onResponse = async (resp: { url(): string; status(): number; json(): Promise<unknown> }) => {
      // Con código por correo, lo que entrega el login antes de validarlo no es una sesión.
      if (!this.porConvenio && resp.url().includes("/api/auth/login") && resp.status() === 200) {
        try {
          const data = (await resp.json()) as { token?: string }
          if (data?.token) tokenCapturado = data.token
        } catch {
          // Ignorar si el cuerpo ya fue consumido
        }
      }
    }

    // Con ingreso verificado, vale el token que usa la propia página ya dentro de la cuenta.
    const onRequest = (req: { url(): string; headers(): Record<string, string> }) => {
      if (!this.ingresoVerificado || !page.url().includes("/mi-cuenta") || !req.url().startsWith(`${this.urlBase}/api/`)) return
      const jwt = /^Bearer (eyJ[\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers().authorization ?? "")?.[1]
      if (jwt) tokenCapturado = jwt
    }
    const esperarToken = async (ms: number) => {
      const limite = Date.now() + ms
      while (!tokenCapturado && Date.now() < limite) await new Promise((r) => setTimeout(r, 250))
    }
    // La SPA de Costa Arauco (Nuxt) no siempre consulta la API al abrir /mi-cuenta: el JWT
    // queda en localStorage y, sin petición, no hay encabezado Authorization que capturar.
    const tokenEnStorage = async (): Promise<string | null> => {
      const valor = await page
        .evaluate(() => {
          let crudo: string | null = null
          for (const clave of ["scrn-user-token", "user-token", "token"]) {
            const v = localStorage.getItem(clave)
            if (v) {
              crudo = v
              break
            }
          }
          if (!crudo) {
            for (let i = 0; i < localStorage.length; i++) {
              const clave = localStorage.key(i) ?? ""
              const v = clave ? localStorage.getItem(clave) : null
              if (v && /token/i.test(clave)) {
                crudo = v
                break
              }
            }
          }
          if (!crudo) return null
          let token = crudo.trim()
          // El portal guarda el JWT como string JSON (`"eyJ..."`); las comillas rompen el Bearer.
          if (token.startsWith('"') && token.endsWith('"')) {
            try {
              token = JSON.parse(token) as string
            } catch {
              token = token.slice(1, -1)
            }
          }
          return /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(token) ? token : null
        })
        .catch(() => null)
      return valor ?? null
    }
    const pantallaCodigo = page.getByText(/c[óo]digo de verificaci[óo]n/i).first()
    const pideCodigo = () => pantallaCodigo.isVisible().catch(() => false)

    page.on("response", onResponse)
    page.on("request", onRequest)
    try {
      if (this.ingresoVerificado) {
        // Una sesión todavía abierta evita repetir la verificación.
        await abrirPortal(page, `${this.urlBase}/mi-cuenta/`, this.nombre)
        await esperarToken(8_000)
        if (!tokenCapturado) tokenCapturado = await tokenEnStorage()
        if (!tokenCapturado || minutosRestantes(tokenCapturado) < MINUTOS_MINIMOS_SESION) {
          // Sin sesión útil se limpia lo guardado: el resto de una sesión vencida confunde al portal, que
          // entra a la cuenta por un instante antes de volver al formulario.
          if (tokenCapturado) ctx.log(`La sesión guardada de ${this.nombre} está vencida o por vencer; se ingresa de nuevo.`)
          tokenCapturado = null
          await page.evaluate(() => localStorage.clear()).catch(() => {})
          await page.goto("about:blank")
          await ctx.browserContext.clearCookies()
        }
        if (tokenCapturado) {
          ctx.sesion[CLAVE_TOKEN] = tokenCapturado
          marcarMetodoLogin(ctx, "reutilizada")
          ctx.log(`Sesión existente reutilizada en ${this.nombre}.`)
          return
        }
      }
      await abrirPortal(page, this.urlLogin, this.nombre)

      // Esperar a que cargue el formulario de login o el panel autenticado ("Estado de Cuenta").
      await Promise.race([
        page.waitForSelector('input[name="rut"]', { timeout: 20_000 }).catch(() => {}),
        page.locator("text=/Estado de Cuenta|Total Deuda/i").first().waitFor({ state: "visible", timeout: 20_000 }).catch(() => {}),
      ])

      const formularioLoginVisible = (await page.locator('input[name="rut"]').count().catch(() => 0)) > 0
      const enLogin = /login|iniciar/i.test(page.url()) || formularioLoginVisible

      // Con perfil persistente el portal puede abrir ya autenticado y redirigir a /mi-cuenta (sin formulario).
      if (page.url().includes("/mi-cuenta") && !enLogin) {
        if (this.ingresoVerificado) {
          await esperarToken(5_000)
          if (!tokenCapturado) tokenCapturado = await tokenEnStorage()
        } else {
          const r = await ctx.browserContext.request.post(`${this.urlBase}/api/auth/login/`, {
            data: { rut: rut.sinFormato, password: clave },
            timeout: 20_000,
          })
          if (r.ok()) {
            const body = (await r.json().catch(() => ({}))) as { token?: string }
            tokenCapturado = body.token ?? null
          }
        }
        if (!tokenCapturado) {
          throw new Error(`${this.nombre} tiene una sesión abierta, pero no se pudo obtener el token de API.`)
        }
        ctx.sesion[CLAVE_TOKEN] = tokenCapturado
        if (!this.ingresoVerificado) ctx.sesion[CLAVE_RELOGIN] = { rut: rut.sinFormato, clave }
        ctx.log(`Sesión existente reutilizada en ${this.nombre}.`)
        return
      }

      await page.waitForSelector('input[name="rut"]', { timeout: 20_000 })
      if (!(await escribirCredencialesPortalOv(page, rut.conGuion, clave))) {
        throw new Error(`${this.nombre}: el formulario de acceso no retuvo las credenciales (¿todavía estaba cargando?).`)
      }
      // Dar margen breve para que el widget de reCAPTCHA renderice y/o habilite el botón Ingresar.
      await new Promise((r) => setTimeout(r, 1_500))

      const inicioSolicitud = Date.now()
      const proteccion = await detectarProteccion(page)
      const botonDeshabilitado = await page.locator('button[type="submit"]').first().isDisabled().catch(() => false)
      let captchaResueltoLocal = false
      if (proteccion?.tipo === "recaptcha_v2" && proteccion.interactiva) {
        const res = await resolverCaptchaDeIngreso(ctx, { clave: this.clave, etiqueta: this.nombre })
        if (res.ok) {
          ctx.log(`${this.nombre}: CAPTCHA resuelto en local; enviando login…`)
          await page.click('button[type="submit"]', { timeout: 5_000 }).catch(() => {})
          await Promise.race([
            page.waitForURL("**/mi-cuenta/**", { timeout: 20_000 }).catch(() => {}),
            pantallaCodigo.waitFor({ state: "visible", timeout: 20_000 }).catch(() => {}),
          ])
          captchaResueltoLocal = true
        } else if (res.bloqueado) {
          throw new ErrorEgresoBloqueado(
            `${this.nombre}: Google bloqueó las consultas automatizadas al resolver el CAPTCHA; espera antes de reintentar.`,
          )
        }
      }
      if ((proteccion?.interactiva || botonDeshabilitado) && !captchaResueltoLocal) {
        const detalle = proteccion?.detalle ?? "verificación CAPTCHA"
        throw new IngresoPendienteError(`${this.nombre} pidió ${detalle} y el servicio no pudo resolverlo.`)
      } else if (!captchaResueltoLocal) {
        await page.click('button[type="submit"]', { timeout: 5_000 })
        await Promise.race([
          page.waitForURL("**/mi-cuenta/**", { timeout: 20_000 }).catch(() => {}),
          pantallaCodigo.waitFor({ state: "visible", timeout: 20_000 }).catch(() => {}),
        ])
      }

      if (await pideCodigo()) {
        // El código llega por correo: si el buzón IMAP está configurado se lee y se escribe solo.
        const desdeCodigo = new Date(inicioSolicitud - 15_000)
        const codigo = (await ctx.leerCodigoCorreo?.(desdeCodigo).catch((err: unknown) => {
          ctx.log(`No se pudo leer el correo de verificación: ${mensajeError(err)}`)
          return null
        })) ?? null
        if (codigo) {
          if (await ingresarCodigoEnPantalla(page, codigo)) {
            ctx.log(`Código de verificación de ${this.nombre} leído del correo.`)
            await Promise.race([
              page.waitForURL("**/mi-cuenta/**", { timeout: 20_000 }).catch(() => {}),
              pantallaCodigo.waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {}),
            ])
          } else {
            ctx.advertir(`No se pudo escribir el código de ${this.nombre} en la pantalla del portal.`)
          }
        }
        if (await pideCodigo()) {
          throw new IngresoPendienteError(
            codigo
              ? `${this.nombre} no aceptó el código que envió por correo.`
              : `${this.nombre} envió un código por correo y no se pudo leer. ` +
                `Revisa el buzón de códigos en Administración › Portales de peajes.`,
          )
        }
      }
      if (this.ingresoVerificado && page.url().includes("/mi-cuenta")) {
        await esperarToken(5_000)
        if (!tokenCapturado) {
          await page.goto(`${this.urlBase}/mi-cuenta/`, { waitUntil: "domcontentloaded", timeout: 30_000 })
          await esperarToken(10_000)
        }
      }

      const logueado =
        tokenCapturado !== null ||
        (page.url().includes("/mi-cuenta") && !/login|iniciar/i.test(page.url()) && (await page.locator('input[name="rut"]').count().catch(() => 0)) === 0)
      if (!logueado) {
        throw new Error(`No se pudo iniciar sesión en ${this.nombre}. Verifica el RUT (${rut.conGuion}) y la clave.`)
      }

      if (!tokenCapturado && !this.ingresoVerificado) {
        // Respaldo: obtener token desde la sesión de API con las mismas credenciales verificadas
        const r = await ctx.browserContext.request.post(`${this.urlBase}/api/auth/login/`, {
          data: { rut: rut.sinFormato, password: clave },
          timeout: 20_000,
        })
        if (r.ok()) {
          const body = (await r.json().catch(() => ({}))) as { token?: string }
          tokenCapturado = body.token ?? null
        }
      }

      if (!tokenCapturado) {
        throw new Error(`Sesión iniciada en ${this.nombre}, pero no se obtuvo el token de API para descargar tránsitos.`)
      }

      ctx.sesion[CLAVE_TOKEN] = tokenCapturado
      // El JWT de `ov.*` dura 15 minutos: se guardan los datos para renovarlo vía API si expira.
      // Con ingreso verificado no se renueva por API: sería entrar sin pasar por esa verificación.
      if (!this.ingresoVerificado) ctx.sesion[CLAVE_RELOGIN] = { rut: rut.sinFormato, clave }
      ctx.log(`Sesión iniciada correctamente en ${this.nombre}.`)
    } finally {
      page.off("response", onResponse)
      page.off("request", onRequest)
    }
  }

  async obtenerTransitos(ctx: ContextoScraping, desde: string, hasta: string): Promise<TransitoAdapter[]> {
    const token = ctx.sesion[CLAVE_TOKEN]
    if (typeof token !== "string" || !token) throw new Error(`No hay sesión activa para ${this.nombre}.`)
    const relogin = ctx.sesion[CLAVE_RELOGIN] as { rut: string; clave: string } | undefined
    const api = new ClienteApiOv(ctx, this.nombre, token, async () => {
      if (!relogin) return null
      const r = await ctx.browserContext.request.post(`${this.urlBase}/api/auth/login/`, {
        data: { rut: relogin.rut, password: relogin.clave },
        timeout: 20_000,
      })
      if (!r.ok()) return null
      const nuevo = ((await r.json().catch(() => ({}))) as { token?: string }).token ?? null
      if (nuevo) ctx.sesion[CLAVE_TOKEN] = nuevo
      return nuevo
    })
    if (this.porConvenio) return this.consultarPorConvenio(ctx, api, desde, hasta)

    const acumulados: TransitoAdapter[] = []
    /** Clave patente|fechaHora → nombre de plaza según el anexo de factura (para traducir códigos). */
    const plazaPorTransitoFacturado = new Map<string, string>()


    // 1. Facturas de contratos: los anexos `_T.pdf` traen el detalle oficial de tránsitos facturados
    const hastaBusqueda = desplazarDias(hasta, 65)
    let respFacturas = await api.get(
      `${this.urlBase}/api/account/contract/rut-contracts-invoices/?from=${desde}&to=${hastaBusqueda}`,
      30_000,
      // Si el endpoint filtrado falla (Ruta Nahuelbuta responde 500), no vale la pena
      // reintentarlo: el listado completo de 12 meses es el respaldo y se filtra localmente.
      1,
    )
    // La API a veces responde la consulta filtrada sin facturas (visto en producción): se reintenta
    // sin filtro, que devuelve los últimos 12 meses, y el filtro por fechas se aplica localmente.
    const cantidadFacturas = async (r: APIResponse) => {
      const d = (await r.json().catch(() => null)) as RespuestaFacturasOv | null
      if (!d) return 0
      return (d.invoices?.length ?? 0) + (d.contracts?.reduce((s, c) => s + (c.invoices?.length ?? 0), 0) ?? 0)
    }
    if (!respFacturas.ok() || (await cantidadFacturas(respFacturas)) === 0) {
      const sinFiltro = await api.get(`${this.urlBase}/api/account/contract/rut-contracts-invoices/`, 30_000)
      if (sinFiltro.ok() || !respFacturas.ok()) {
        if (respFacturas.ok()) ctx.log("El listado filtrado de facturas llegó vacío; se consultó el listado completo.")
        respFacturas = sinFiltro
      }
    }

    if (!respFacturas.ok()) {
      ctx.advertir(
        `No se pudo consultar el listado de facturas de ${this.nombre} (HTTP ${respFacturas.status()}); se usará solo la cartola por patente.`,
      )
    } else {
      const data = (await respFacturas.json()) as RespuestaFacturasOv
      const facturas = [
        ...(data.invoices ?? []),
        ...(data.contracts ?? []).flatMap((c) => c.invoices ?? []),
      ]
      const archivosVistos = new Set<string>()
      const facturasCandidatas: { folio: string | null; fecha: string; archivo: string; monto: number | null }[] = []

      // Algunos portales (Ruta Nahuelbuta) ya traen el detalle en `trafficList.Traffic`.
      const inline: TransitoAdapter[] = []
      const inlinePorFactura: TransitoAdapter[][] = []
      let facturasConInline = 0

      for (const inv of facturas) {
        const fechaIso = normalizarFechaCompacta(inv.invoiceDate)
        if (!fechaIso) { ctx.advertir("Factura con fecha ilegible."); continue }

        // Una factura emitida en `fechaIso` factura tránsitos anteriores (hasta ~65 días antes)
        const inicioEstimado = desplazarDias(fechaIso, -65)
        if (fechaIso < desde || inicioEstimado > hasta) continue

        const traffic = inv.trafficList?.Traffic ?? []
        if (traffic.length > 0) {
          facturasConInline++
          const filas = traffic.map(t => transitoDesdeTraffic(t, inv)).filter(t => t !== null)
          const descartadas = traffic.length - filas.length
          if (descartadas) ctx.advertir(`Factura ${inv.invoiceId}: ${descartadas} filas ilegibles.`)
          registrarDetalle(ctx, `Factura ${inv.invoiceId}`, desde, hasta, filtrarPorRangoFechas(filas, desde, hasta), JSON.stringify(inv), {descartadas, filasLeidas: traffic.length})
          inlinePorFactura.push(filas)
          continue
        }

        if (!inv.detTransitsFile) {
          // Puede cobrar solo intereses: el runner lo comprueba con el facturador y avisa si no es así.
          if (inv.invoiceId && ctx.registrarFuente) {
            registrarDetalle(ctx, `Factura ${inv.invoiceId} sin detalle`, desde, hasta, [], JSON.stringify(inv), {acreditaPeriodo: false, facturaSinDetalle: String(inv.invoiceId)})
          } else ctx.advertir(`Factura ${inv.invoiceId} sin detalle de tránsitos.`)
          continue
        }
        if (archivosVistos.has(inv.detTransitsFile)) continue
        archivosVistos.add(inv.detTransitsFile)
        facturasCandidatas.push({
          folio: inv.invoiceId ? String(inv.invoiceId).trim() : null,
          fecha: fechaIso,
          archivo: inv.detTransitsFile,
          monto: parsearMontoCLP(inv.amount ?? null),
        })
      }

      inline.push(...unirFuentes(inlinePorFactura).unicos)
      const inlineEnRango = filtrarPorRangoFechas(inline, desde, hasta)
      for (const t of inlineEnRango) {
        plazaPorTransitoFacturado.set(`${t.patente}|${t.fechaHora}`, t.puntoCobro)
      }
      acumulados.push(...inlineEnRango)
      if (facturasConInline > 0) {
        ctx.log(`Facturas con detalle inline: ${facturasConInline}; ${inlineEnRango.length} tránsitos en ${desde}..${hasta}.`)
      }

      ctx.log(`Facturas con anexo de tránsitos candidatas para ${desde}..${hasta}: ${facturasCandidatas.length}.`)

      let anexosConsultados = 0
      const procesarFactura = async (fac: (typeof facturasCandidatas)[number]): Promise<void> => {
        const etiqueta = fac.folio ?? fac.archivo
        const rPdf = await api.get(
          `${this.urlBase}/api/account/balance/${encodeURIComponent(fac.archivo)}/document/download`,
          45_000,
        )
        if (!rPdf.ok()) {
          ctx.advertir(`No se pudo descargar el anexo de tránsitos de la factura ${etiqueta} (HTTP ${rPdf.status()}).`)
          return
        }
        const buf = await rPdf.body()
        if (buf.length === 0) {
          ctx.advertir(`El anexo de tránsitos de la factura ${etiqueta} llegó vacío.`)
          return
        }

        writeFileSync(resolve(ctx.dirDescargas, nombreArchivoSeguro(fac.archivo)), buf)
        const { transitos: extraidos, totalesPorPatente, descartadas } = parsearPdfPortalOvDetallado(buf, this.plazasPorCodigo)
        if (extraidos.length === 0) {
          ctx.advertir(`El anexo de la factura ${etiqueta} no tiene tránsitos legibles (¿cambió el formato del PDF?).`)
          return
        }
        verificarCuadraturaPdf(ctx, `factura ${etiqueta}`, extraidos, totalesPorPatente)

        for (const t of extraidos) {
          plazaPorTransitoFacturado.set(`${t.patente}|${t.fechaHora}`, t.puntoCobro)
        }
        const enRango = filtrarPorRangoFechas(extraidos, desde, hasta).map((t) => ({
          ...t,
          documento: t.documento ?? fac.folio,
        }))
        ctx.log(`Factura ${etiqueta}: ${enRango.length} tránsitos en el periodo (${extraidos.length} en el anexo).`)
        if (descartadas) ctx.advertir(`Factura ${etiqueta}: ${descartadas} filas ilegibles.`)
        const montosImpresos = [...totalesPorPatente.values()]
        registrarDetalle(ctx, `Anexo ${etiqueta}`, desde, hasta, enRango, buf, {
          descartadas, filasLeidas: extraidos.length + descartadas,
          montoPortal: montosImpresos.length ? montosImpresos.reduce((s,m) => s+m,0) : undefined,
          montoComparado: extraidos.reduce((s,t) => s+t.monto,0),
        })
        anexosConsultados++
        acumulados.push(...enRango)
      }
      await ejecutarEnParalelo(facturasCandidatas, FACTURAS_CONCURRENCIA, procesarFactura)
      ctx.registrarControl?.({unidad: "Anexos de factura", esperados: facturasCandidatas.length, consultados: anexosConsultados})
    }

    // Una factura con una pasada el último día no prueba que todas las patentes estén facturadas.
    await this.consultarCartolaPorPatente(ctx, api, desde, hasta, acumulados, plazaPorTransitoFacturado)
    return acumulados
  }

  /** Recorre los convenios y sus patentes, de a una, con la misma consulta que usa "Mis tránsitos". */
  private async consultarPorConvenio(ctx: ContextoScraping, api: ClienteApiOv, desde: string, hasta: string): Promise<TransitoAdapter[]> {
    const rConv = await api.get(`${this.urlBase}/api/account/contract/`, 25_000)
    const convenios = rConv.ok() ? ((await rConv.json()) as ConvenioOv[]) : null
    if (!Array.isArray(convenios) || !convenios.length) {
      throw new Error(`${this.nombre} no entregó la lista de convenios (HTTP ${rConv.status()}).`)
    }
    const consultas: { convenio: string; patente: string }[] = []
    let conveniosLeidos = 0
    for (const c of convenios) {
      const patentes = (c.vehicles ?? []).map((v) => normalizarPatente(v.licensePlate))
      if (!c.contractCode || !patentes.length || patentes.some((p) => !p)) {
        ctx.advertir(`Convenio ${c.contractCode ?? "sin código"} sin listado verificable de patentes.`)
        continue
      }
      conveniosLeidos++
      for (const patente of patentes) consultas.push({ convenio: String(c.contractCode), patente: patente! })
    }
    ctx.registrarControl?.({ unidad: "Convenios", esperados: convenios.length, consultados: conveniosLeidos })
    ctx.log(`Consultando ${consultas.length} patentes en ${conveniosLeidos} convenios, de a una…`)

    const acumulados: TransitoAdapter[] = []
    let consultadas = 0
    for (const [i, { convenio, patente }] of consultas.entries()) {
      if (i > 0) await pausaHumana(1_000, 2_500)
      // El portal no incluye el día de `dateEnd`: se pide un día extra a cada lado y se filtra aquí.
      const url = `${this.urlBase}/api/account/transit/${encodeURIComponent(convenio)}?licensePlate=${patente}` +
        `&dateStart=${desplazarDias(desde, -1)}&dateEnd=${desplazarDias(hasta, 1)}&documentStatus=TODOS`
      const resp = await api.get(url, 30_000)
      const cuerpo = await resp.body()
      const filas = resp.ok() ? (JSON.parse(cuerpo.toString("utf8")) as unknown) : null
      if (!Array.isArray(filas)) {
        ctx.advertir(`No se pudieron consultar los tránsitos de ${patente} en el convenio ${convenio} (HTTP ${resp.status()}).`)
        continue
      }
      const leidas = filas.map((f) => transitoDesdeConvenio(f as TransitoConvenioOv)).filter((t) => t !== null)
      const descartadas = filas.length - leidas.length
      if (descartadas || leidas.some((t) => t.patente !== patente)) ctx.advertir(`Tránsitos de ${patente}: filas ilegibles o de otra patente.`)
      const enRango = filtrarPorRangoFechas(leidas, desde, hasta)
      registrarDetalle(ctx, `Convenio ${convenio} · ${patente}`, desde, hasta, enRango, cuerpo, {
        descartadas,
        // Con una lista vacía para esa patente y fechas, el portal muestra "No se registran tránsitos".
        ceroExplicito: descartadas === 0 && enRango.length === 0,
      })
      consultadas++
      acumulados.push(...enRango)
      if (consultadas % 10 === 0) ctx.log(`Tránsitos: ${consultadas}/${consultas.length} patentes, ${acumulados.length} pasadas.`)
    }
    ctx.registrarControl?.({ unidad: "Patentes por convenio", esperados: consultas.length, consultados: consultadas })
    ctx.log(`Tránsitos: ${consultadas}/${consultas.length} patentes, ${acumulados.length} pasadas.`)
    return acumulados
  }

  private async consultarCartolaPorPatente(
    ctx: ContextoScraping,
    api: ClienteApiOv,
    desde: string,
    hasta: string,
    acumulados: TransitoAdapter[],
    plazaPorTransitoFacturado: Map<string, string>,
  ): Promise<number> {
    const rConv = await api.get(`${this.urlBase}/api/account/contract/convenio`, 25_000)
    if (!rConv.ok()) {
      ctx.advertir(`No se pudo obtener la lista de contratos de ${this.nombre} (HTTP ${rConv.status()}); faltan los tránsitos no facturados.`)
      return 0
    }
    const contratos = (await rConv.json()) as ContratoConvenioOv[]
    const patentes = new Map<string, string[]>()
    let contratosConsultados = 0
    for (const c of contratos) {
      if (!c.accountId) { ctx.advertir("Contrato sin identificador."); continue }
      const rPl = await api.get(`${this.urlBase}/api/account/contract/plates/${encodeURIComponent(c.accountId)}`, 20_000)
      if (!rPl.ok()) {
        ctx.advertir(`No se pudieron obtener las patentes del contrato ${c.accountId} (HTTP ${rPl.status()}).`)
        continue
      }
      const listaPlacas = await rPl.json() as unknown
      if (Array.isArray(listaPlacas)) contratosConsultados++
      if (!Array.isArray(listaPlacas) || !listaPlacas.length) ctx.advertir(`Contrato ${c.accountId} sin listado verificable de patentes.`)
      for (const item of Array.isArray(listaPlacas) ? listaPlacas : []) {
        const placa = typeof item === "string" ? item : (item as { Plate?: string | null }).Plate
        const norm = normalizarPatente(placa)
        if (norm) patentes.set(norm, [...(patentes.get(norm) ?? []), c.accountId])
        else ctx.advertir(`Contrato ${c.accountId} con patente ilegible.`)
      }
    }
    ctx.registrarControl?.({unidad: "Contratos", esperados: contratos.length, consultados: contratosConsultados})
    if (patentes.size === 0) {
      ctx.advertir(`${this.nombre} no informó patentes en sus contratos; no se pudo consultar la cartola.`)
      return 0
    }

    const lista = [...patentes.keys()]
    const concurrencia = concurrenciaCartola()
    ctx.log(
      `Consultando cartola de tránsitos de ${lista.length} patentes (${concurrencia} a la vez; la concesionaria tarda ~6 s por patente)…`,
    )
    const delaCartola: TransitoAdapter[] = []
    const fallidas: string[] = []
    const inicio = Date.now()
    let siguiente = 0
    let terminadas = 0
    let conTransitos = 0
    let fallasSeguidas = 0
    let detenida = false

    const trabajador = async () => {
      while (!detenida && siguiente < lista.length) {
        const patente = lista[siguiente++]!
        let rTr: APIResponse | null = null
        let errorRed = ""
        // La SPA envía accountId junto a la patente; sin él la API responde 4xx.
        // El portal también devuelve 400 sueltos cuando limita por ráfaga: se reintenta una vez.
        for (let ronda = 0; ronda < 2; ronda++) {
          if (ronda > 0) await pausaHumana(3_000, 6_000)
          for (const accountId of patentes.get(patente) ?? []) {
            try {
              rTr = await api.post(
                `${this.urlBase}/api/account/contract/download-plate-transits`,
                { accountId, licensePlate: patente, startDate: desde, endDate: hasta },
                45_000,
                2,
              )
              errorRed = ""
            } catch (err) {
              if (err instanceof SesionRechazadaError) throw err
              rTr = null
              errorRed = err instanceof Error ? err.message.split("\n")[0]!.slice(0, 60) : "error"
              break
            }
            if (rTr.ok()) break
          }
          if (rTr?.ok() || rTr?.status() !== 400) break
        }
        if (rTr && rTr.ok()) {
          fallasSeguidas = 0
          const buf = await rTr.body()
          const detalle = parsearCartolaOv(buf, this.plazasPorCodigo, {patente, desde, hasta})
          const filas = filtrarPorRangoFechas(detalle.transitos, desde, hasta)
          if (detalle.descartadas || filas.length !== detalle.transitos.length || filas.some(t => t.patente !== patente)) {
            ctx.advertir(`Cartola ${patente}: filas ilegibles o fuera de la consulta.`)
          }
          const vacia = !detalle.transitos.length && !detalle.descartadas && !detalle.sinMovimientos && esCartolaJson(buf)
          const confirmacion = vacia ? await this.confirmarSinTransitos(api, patente, patentes.get(patente)!, desde, hasta) : null
          const sinMovimientos = detalle.sinMovimientos || confirmacion !== null
          if (!filas.length && !sinMovimientos) ctx.advertir(`Cartola ${patente} sin detalle ni declaración de cero movimientos.`)
          registrarDetalle(ctx, `Cartola ${patente}`, desde, hasta, filas, confirmacion ?? buf, {ceroExplicito: sinMovimientos, descartadas: detalle.descartadas})
          if (filas.length > 0) conTransitos++
          delaCartola.push(...filas)
        } else {
          const motivo = rTr ? `HTTP ${rTr.status()}` : errorRed || "error de red"
          fallidas.push(`${patente} (${motivo})`)
          if (fallidas.length <= 3) ctx.advertir(`No se pudo obtener la cartola de ${patente}: ${motivo}.`)
          if (++fallasSeguidas >= CARTOLA_MAX_FALLAS_SEGUIDAS) detenida = true
        }
        terminadas++
        if (terminadas % 10 === 0 || terminadas === lista.length) {
          const seg = Math.round((Date.now() - inicio) / 1000)
          const restante = Math.round(((Date.now() - inicio) / terminadas) * (lista.length - terminadas) / 1000)
          ctx.log(
            `Cartola: ${terminadas}/${lista.length} patentes (${conTransitos} con tránsitos, ${delaCartola.length} tránsitos) · ${seg} s` +
              (terminadas < lista.length ? ` · faltan ~${restante} s` : ""),
          )
        }
        await pausaHumana(1_000, 2_500)
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrencia, lista.length) }, trabajador))

    ctx.registrarControl?.({unidad: "Patentes de cartola", esperados: lista.length, consultados: terminadas - fallidas.length})
    if (detenida) {
      ctx.advertir(
        `La cartola por patente de ${this.nombre} dejó de responder (${CARTOLA_MAX_FALLAS_SEGUIDAS} fallas seguidas); ` +
          `se detuvo tras ${terminadas} de ${lista.length} patentes. Faltan tránsitos no facturados. ` +
          `Primeras fallas: ${fallidas.slice(0, 3).join(", ")}.`,
      )
    } else if (fallidas.length > 0) {
      ctx.advertir(
        `Falló la cartola de ${fallidas.length} de ${lista.length} patentes: ${fallidas.slice(0, 8).join(", ")}${fallidas.length > 8 ? "…" : ""}.`,
      )
    }

    // Aprender código de plaza → nombre cruzando cartola con anexos de factura (mismo tránsito)
    const plazaPorCodigoAprendida = new Map<string, string>()
    for (const t of delaCartola) {
      const codigo = String(t.raw.plaza ?? "")
      const nombre = plazaPorTransitoFacturado.get(`${t.patente}|${t.fechaHora}`)
      if (codigo && nombre && !plazaPorCodigoAprendida.has(codigo)) plazaPorCodigoAprendida.set(codigo, nombre)
    }

    const cartola = delaCartola.map(t => {
      const codigo = String(t.raw.plaza ?? "")
      const nombre = plazaPorCodigoAprendida.get(codigo)
      return nombre && !this.plazasPorCodigo[codigo] ? {...t, puntoCobro: nombre} : t
    })
    const unidos = unirFuentes([acumulados, cartola]).unicos
    const adicionales = unidos.length - acumulados.length
    acumulados.length = 0
    for (const t of unidos) acumulados.push(t)
    ctx.log(`Cartola: ${contratos.length} contratos, ${terminadas}/${lista.length} patentes consultadas, ${fallidas.length} fallidas.`)
    return adicionales
  }

  /**
   * La cartola vacía de Nahuelbuta no dice qué se consultó. "Mis tránsitos" sí: ante una lista vacía
   * muestra las fechas pedidas y "No se registran tránsitos para las fechas seleccionadas". Se repite
   * la consulta en cada convenio de la patente. Devuelve la evidencia, o null si alguno no lo confirma.
   */
  private async confirmarSinTransitos(api: ClienteApiOv, patente: string, convenios: string[], desde: string, hasta: string): Promise<string | null> {
    const consultas: { consulta: string; respuesta: unknown }[] = []
    for (const convenio of convenios) {
      await pausaHumana(800, 1_800)
      const consulta = `/api/account/transit/${encodeURIComponent(convenio)}?licensePlate=${patente}&dateStart=${desde}&dateEnd=${hasta}`
      try {
        const r = await api.get(`${this.urlBase}${consulta}`, 45_000)
        const respuesta = r.ok() ? ((await r.json()) as { trafficList?: unknown } | null) : null
        if (!Array.isArray(respuesta?.trafficList) || respuesta.trafficList.length) return null
        consultas.push({ consulta, respuesta })
      } catch (err) {
        if (err instanceof SesionRechazadaError) throw err
        return null
      }
    }
    return consultas.length ? JSON.stringify(consultas) : null
  }
}

/** Minutos que le quedan a un JWT. Sin vencimiento legible no se descarta: decide el servidor. */
function minutosRestantes(jwt: string): number {
  try {
    const { exp } = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown }
    return typeof exp === "number" ? (exp * 1000 - Date.now()) / 60_000 : Infinity
  } catch {
    return Infinity
  }
}

/** El servidor rechazó el token incluso después de renovarlo. */
class SesionRechazadaError extends Error {}

/**
 * Cliente HTTP para la API `ov.*` con reintentos ante 429/5xx/errores de red. Si el token
 * expira (401/403; dura 15 minutos) lo renueva una vez vía API y repite la petición; si aun así
 * es rechazado lanza error, para no reportar datos parciales como completos.
 */
class ClienteApiOv {
  private renovando: Promise<string | null> | null = null

  constructor(
    private readonly ctx: ContextoScraping,
    private readonly nombre: string,
    private token: string,
    private readonly renovarToken: () => Promise<string | null>,
  ) {}

  private headers(): Record<string, string> {
    return { Authorization: `Bearer ${this.token}` }
  }

  get(url: string, timeout: number, maxIntentos = 3): Promise<APIResponse> {
    return this.conReintentos(() => this.ctx.browserContext.request.get(url, { headers: this.headers(), timeout }), maxIntentos)
  }

  post(url: string, data: unknown, timeout: number, maxIntentos = 3): Promise<APIResponse> {
    return this.conReintentos(
      () => this.ctx.browserContext.request.post(url, { headers: this.headers(), data, timeout }),
      maxIntentos,
    )
  }

  /** Renueva el token una sola vez aunque varias peticiones en paralelo lo pidan a la vez. */
  private async renovar(tokenRechazado: string): Promise<boolean> {
    if (this.token !== tokenRechazado) return true // otra petición ya lo renovó
    this.renovando ??= this.renovarToken().finally(() => {
      this.renovando = null
    })
    const nuevo = await this.renovando
    if (!nuevo) return false
    this.token = nuevo
    this.ctx.log(`Token de sesión de ${this.nombre} renovado.`)
    return true
  }

  private async conReintentos(fn: () => Promise<APIResponse>, maxIntentos: number): Promise<APIResponse> {
    let renovado = false
    for (let intento = 1; ; intento++) {
      const tokenUsado = this.token
      let resp: APIResponse
      try {
        resp = await fn()
      } catch (err) {
        if (intento >= maxIntentos) throw err
        this.ctx.log(`Error de red con ${this.nombre}; reintentando (${intento}/${maxIntentos})…`)
        await new Promise((r) => setTimeout(r, intento * 2_000))
        continue
      }
      const status = resp.status()
      if (status === 401 || status === 403) {
        if (!renovado && (await this.renovar(tokenUsado))) {
          renovado = true
          intento--
          continue
        }
        throw new SesionRechazadaError(
          `${this.nombre} rechazó el token de sesión (HTTP ${status}) y no se pudo renovar. Vuelve a ejecutar la cuenta.`,
        )
      }
      if (status === 429) {
        // El portal limita por ráfaga, no por una consulta puntual: se insiste con espera
        // creciente (o `Retry-After`) en vez de abandonar a los 3 s con la cartola a medias.
        const intentosPermitidos = Math.max(maxIntentos, 8)
        if (intento < intentosPermitidos) {
          const retryAfter = Number(resp.headers()["retry-after"]) * 1000
          const espera = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : Math.min(intento * 15_000, 60_000)
          this.ctx.log(
            `${this.nombre} respondió HTTP 429; reintentando en ${Math.round(espera / 1000)} s (${intento}/${intentosPermitidos})…`,
          )
          await new Promise((r) => setTimeout(r, Math.min(espera, 60_000)))
          continue
        }
        return resp
      }
      if (status >= 500 && intento < maxIntentos) {
        const espera = Number(resp.headers()["retry-after"]) * 1000 || intento * 3_000
        this.ctx.log(`${this.nombre} respondió HTTP ${status}; reintentando en ${Math.round(espera / 1000)} s (${intento}/${maxIntentos})…`)
        await new Promise((r) => setTimeout(r, Math.min(espera, 30_000)))
        continue
      }
      return resp
    }
  }
}

/** La misma consulta autenticada por patente y fechas responde JSON en Nahuelbuta y PDF en Costa Arauco. */
interface ConsultaCartola { patente: string; desde: string; hasta: string }

const esCartolaJson = (buf: Buffer) => buf.toString("utf8", 0, 16).trimStart().startsWith("{")

export function parsearCartolaOv(buf: Buffer, plazas: Record<string,string> = {}, consulta?: ConsultaCartola): Pick<ResultadoPdfPortalOv, "transitos" | "descartadas" | "sinMovimientos"> {
  if (!esCartolaJson(buf)) return parsearPdfPortalOvDetallado(buf, plazas, consulta)
  const respuesta = JSON.parse(buf.toString("utf8")) as {trafficList?: unknown, trafficFile?: unknown}
  if (!Array.isArray(respuesta.trafficList)) throw new Error("La cartola JSON no contiene el listado de tránsitos.")
  const transitos = respuesta.trafficList.map(row => row && typeof row === "object" ? transitoDesdeTraffic(row, {}) : null)
    .filter((row): row is TransitoAdapter => row !== null)
  return { transitos, descartadas: respuesta.trafficList.length - transitos.length,
    // La referencia al archivo no acredita un cero ni su período: lo confirma "Mis tránsitos".
    sinMovimientos: false }
}

/** Convierte una fila de `/account/transit` (Puente Industrial). */
export function transitoDesdeConvenio(f: TransitoConvenioOv): TransitoAdapter | null {
  const patente = normalizarPatente(f.licensePlate)
  const fechaHora = parsearFechaHora(f.entryDate ?? "")
  const puntoCobro = String(f.entryGate ?? "").trim()
  const monto = f.transitRate
  if (!patente || !fechaHora || !puntoCobro || typeof monto !== "number" || !Number.isInteger(monto) || monto < 0) return null
  return {
    patente,
    patentePortal: f.licensePlate ?? patente,
    fechaHora,
    horaInformada: true,
    puntoCobro,
    sentido: /Sentido (\w+)/i.exec(puntoCobro)?.[1] ?? null,
    categoria: f.category ? String(f.category) : null,
    monto,
    documento: f.documentNumber ? String(f.documentNumber) : null,
    raw: f as unknown as Record<string, unknown>,
  }
}

/** Convierte un tránsito inline de `trafficList.Traffic` (formato de Ruta Nahuelbuta). */
function transitoDesdeTraffic(t: TrafficOv, inv: FacturaOv): TransitoAdapter | null {
  const patente = normalizarPatente(t.Plate)
  const fechaHora = normalizarFechaHoraCompacta(t.DateTime)
  const monto = parsearMontoCLP(t.Amount ?? null)
  const puntoCobro = String(t.Plaza ?? "").trim()
  if (!patente || !fechaHora || monto === null || !puntoCobro) return null
  return {
    patente,
    patentePortal: t.Plate ?? patente,
    fechaHora,
    horaInformada: true,
    puntoCobro,
    sentido: t.Direction ? String(t.Direction) : null,
    categoria: t.Category ? String(t.Category) : null,
    monto,
    documento: t.InvoiceId ? String(t.InvoiceId) : inv.invoiceId ? String(inv.invoiceId) : null,
    raw: t as unknown as Record<string, unknown>,
  }
}

/** `20261001083952` → `2026-10-01T08:39:52`. */
function normalizarFechaHoraCompacta(raw: string | null | undefined): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(raw ?? "").trim())
  return m ? parsearFechaHora(m.slice(1,4).join("-") + "T" + m.slice(4).join(":")) : null
}

/** Compara la suma de filas parseadas por patente con la línea "TOTAL PATENTE" del PDF. */
function verificarCuadraturaPdf(
  ctx: ContextoScraping,
  etiqueta: string,
  transitos: TransitoAdapter[],
  totalesPorPatente: Map<string, number>,
): void {
  if (totalesPorPatente.size === 0) return
  const sumas = new Map<string, number>()
  for (const t of transitos) sumas.set(t.patente, (sumas.get(t.patente) ?? 0) + t.monto)
  const descuadres: string[] = []
  for (const [patente, total] of totalesPorPatente) {
    const suma = sumas.get(patente) ?? 0
    if (suma !== total) descuadres.push(`${patente}: filas $${suma.toLocaleString("es-CL")} vs total $${total.toLocaleString("es-CL")}`)
  }
  if (descuadres.length > 0) {
    ctx.advertir(
      `Cuadratura con descuadre en ${etiqueta} (${descuadres.length} patente(s)): ${descuadres.slice(0, 5).join("; ")}${descuadres.length > 5 ? "…" : ""}.`,
    )
  } else {
    ctx.log(`Cuadratura OK en ${etiqueta}: ${totalesPorPatente.size} patente(s) calzan con su TOTAL PATENTE.`)
  }
}

export interface ResultadoPdfPortalOv {
  descartadas: number
  sinMovimientos: boolean
  transitos: TransitoAdapter[]
  /** Totales impresos en las líneas "TOTAL PATENTE : XXXX99  $ 28.800" del anexo de factura. */
  totalesPorPatente: Map<string, number>
}

/**
 * Extrae tránsitos desde los PDFs vectoriales (`iTextSharp`, `WinAnsiEncoding`) emitidos por `ov.*`,
 * soportando tanto:
 *  - Anexo de factura (`_T.pdf`: `DETALLE DE TRANSACCIÓN PATENTE: XXXX99` + filas `[Nº, Fecha, Plaza, Sentido, Monto]`)
 *  - Reporte por patente (`Transitos_XXXX99.pdf`: filas `[Fecha, Patente, Tag, Plaza, Sentido, Categoría, Monto, Facturado, Número folio]`)
 */
export function parsearPdfPortalOv(buf: Buffer, plazasPorCodigo: Record<string, string> = {}): TransitoAdapter[] {
  return parsearPdfPortalOvDetallado(buf, plazasPorCodigo).transitos
}

export function parsearPdfPortalOvDetallado(
  buf: Buffer,
  plazasPorCodigo: Record<string, string> = {},
  consulta?: ConsultaCartola,
): ResultadoPdfPortalOv {
  const streams = extraerStreamsTextoPdf(buf)
  const transitos: TransitoAdapter[] = []
  const totalesPorPatente = new Map<string, number>()
  let descartadas = 0
  let sinMovimientos = false
  const textoConsulta: string[] = []
  let documentoFactura: string | null = null
  let patenteSeccion: string | null = null
  let patenteImpresa: string | undefined

  for (const contenido of streams) {
    const tokens = extraerTokensPdfConCoordenadas(contenido)
    const lineas = agruparTokensEnLineas(tokens)

    for (const linea of lineas) {
      const textoLinea = linea.join(" ").trim()
      if (!textoLinea) continue
      if (consulta) textoConsulta.push(textoLinea)
      if (/^(?:no (?:hay|registra|existen|posee)|sin) (?:tr[aá]nsitos|movimientos)\b/i.test(textoLinea)) sinMovimientos = true

      const mFactura = /LISTADO DE TR[AÁ]NSITOS DE LA FACTURA\s+(?:\d+-)?([0-9A-Z]+)/i.exec(textoLinea)
      if (mFactura) {
        documentoFactura = mFactura[1]!.trim()
        continue
      }

      const mPatente = /DETALLE DE TRANSACCI[OÓ]N PATENTE:\s*([A-Z0-9-]+)/i.exec(textoLinea)
      if (mPatente) {
        patenteImpresa = mPatente[1]!
        patenteSeccion = normalizarPatente(patenteImpresa)
        continue
      }

      const mTotal = /^TOTAL\s+PATENTE\s*:?\s*([A-Z0-9-]+)/i.exec(textoLinea)
      if (mTotal) {
        const pat = normalizarPatente(mTotal[1]!)
        const ultimo = linea.length > 1 ? linea[linea.length - 1] : textoLinea.slice(mTotal[0].length)
        const monto = parsearMontoCLP(ultimo)
        if (pat && monto !== null) totalesPorPatente.set(pat, (totalesPorPatente.get(pat) ?? 0) + monto)
        continue
      }

      if (/^P[aá]gina\s+\d+/i.test(textoLinea)) continue

      // Caso B: fila de reporte por patente (contiene Fecha en col 0 y Patente en col 1)
      // ['30/09/2026 14:59:25', 'RBYD98', '22180221636', '02', 'Norte', 'Camión +2E', '13100', 'Sí', '0000348959']
      if (linea.length >= 6) {
        const fh = parsearFechaHora(linea[0])
        const pat = normalizarPatente(linea[1])
        if (fh && pat) {
          const codigoPlaza = (linea[3] ?? "").trim()
          const puntoCobro = plazasPorCodigo[codigoPlaza] ?? (codigoPlaza ? `Plaza ${codigoPlaza}` : "Pórtico s/i")
          const sentido = (linea[4] ?? "").trim() || null
          const categoria = (linea[5] ?? "").trim() || null
          const monto = parsearMontoCLP(linea[6])
          const facturado = (linea[7] ?? "").trim()
          const folio = (linea[8] ?? "").trim()
          if (monto !== null) {
            transitos.push({
              patente: pat,
              patentePortal: linea[1],
              fechaHora: fh,
              horaInformada: linea[0]!.includes(":"),
              puntoCobro,
              sentido,
              categoria,
              monto,
              documento: folio && !/^no$/i.test(facturado) ? folio : null,
              raw: {
                origen: "pdf_patente",
                tag: linea[2],
                plaza: codigoPlaza,
                facturado,
                folio: folio || null,
              },
            })
            continue
          }
        }
      }

      // Caso A: fila de anexo de factura `_T.pdf`
      // ['1', '01/09/2026 11:39:46', 'Chivilingo', 'Norte', '$ 15.700']
      if (patenteSeccion && linea.length >= 4 && /^\d+$/.test(linea[0]!.trim())) {
        const fh = parsearFechaHora(linea[1])
        const monto = parsearMontoCLP(linea[linea.length - 1])
        if (fh && monto !== null) {
          const puntoCobro = (linea[2] ?? "").trim() || "Pórtico s/i"
          const sentido = linea.length >= 5 ? (linea[3] ?? "").trim() || null : null
          transitos.push({
            patente: patenteSeccion,
            patentePortal: patenteImpresa,
            fechaHora: fh,
            horaInformada: linea[1]!.includes(":"),
            puntoCobro,
            sentido,
            categoria: null,
            monto,
            documento: documentoFactura,
            raw: {
              origen: "pdf_factura",
              correlativo: Number(linea[0]),
              factura: documentoFactura,
            },
          })
          continue
        }
      }
      if (/^\d+[/-]\d+[/-]\d+/.test(textoLinea) || (patenteSeccion && /^\d+\s/.test(textoLinea))) descartadas++
    }
  }

  if (consulta) {
    const texto = textoConsulta.join(" ").toUpperCase()
    const placa = texto.split(/[^A-Z0-9-]+/).some(p => normalizarPatente(p) === consulta.patente)
    const fechas = [consulta.desde, consulta.hasta].every(dia => {
      const cl = dia.split("-").reverse()
      return [dia,cl.join("/"),cl.join("-")].some(f => texto.includes(f))
    })
    // El PDF sin pasadas no trae una frase de "sin tránsitos": encabeza con el período y la
    // patente consultados y no lista filas. Eso acredita el cero igual que la frase.
    const listadoVacio = /LISTADO\s+TR[AÁ]NSITOS/i.test(texto)
    sinMovimientos = (sinMovimientos || listadoVacio) && placa && fechas && !transitos.length && !descartadas
  }
  return { transitos, totalesPorPatente, descartadas, sinMovimientos }
}

interface TokenPdf {
  x: number
  y: number
  orden: number
  texto: string
}

function extraerStreamsTextoPdf(buf: Buffer): string[] {
  const latin = buf.toString("latin1")
  const resultados: string[] = []
  let cursor = 0

  while (true) {
    const idxStream = latin.indexOf("stream", cursor)
    if (idxStream === -1) break
    let inicio = idxStream + 6
    if (latin[inicio] === "\r" && latin[inicio + 1] === "\n") inicio += 2
    else if (latin[inicio] === "\n" || latin[inicio] === "\r") inicio += 1

    const idxEnd = latin.indexOf("endstream", inicio)
    if (idxEnd === -1) break
    cursor = idxEnd + 9

    // Diccionario del objeto: desde el último "obj" antes del stream (evita mezclar con el objeto anterior)
    const idxObj = latin.lastIndexOf(" obj", idxStream)
    const cabeceraObj = latin.slice(idxObj !== -1 && idxStream - idxObj < 2_000 ? idxObj : Math.max(0, idxStream - 220), idxStream)
    if (/\/Subtype\s*\/Image/i.test(cabeceraObj)) continue

    const sub = buf.subarray(inicio, idxEnd)
    let decodificado = ""
    if (/\/FlateDecode/i.test(cabeceraObj)) {
      try {
        decodificado = inflateSync(sub).toString("latin1")
      } catch {
        decodificado = sub.toString("latin1")
      }
    } else {
      decodificado = sub.toString("latin1")
    }

    if (decodificado.includes("BT") && (decodificado.includes("Tj") || decodificado.includes("TJ"))) {
      resultados.push(decodificado)
    }
  }

  return resultados
}

function extraerTokensPdfConCoordenadas(stream: string): TokenPdf[] {
  const tokens: TokenPdf[] = []
  let orden = 0
  let enTexto = false
  let x = 0
  let y = 0

  // Tokenizador de una sola pasada: consume literales `(...)` completos para que palabras
  // como "DETALLE" o "TICKET" nunca se confundan con los operadores PDF `BT` / `ET`.
  const opRegex =
    /\(([^)\\]*(?:\\.[^)\\]*)*)\)\s*Tj|\[((?:\((?:\\.|[^\\)])*\)|[^\]])*)\]\s*TJ|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Td|\b(BT|ET)\b/g

  for (const m of stream.matchAll(opRegex)) {
    const opBloque = m[11]
    if (opBloque === "BT") {
      enTexto = true
      x = 0
      y = 0
      continue
    }
    if (opBloque === "ET") {
      enTexto = false
      continue
    }
    if (!enTexto) continue

    if (m[7] !== undefined && m[8] !== undefined) {
      x = Number(m[7])
      y = Number(m[8])
    } else if (m[9] !== undefined && m[10] !== undefined) {
      x += Number(m[9])
      y += Number(m[10])
    } else if (m[1] !== undefined) {
      const txt = decodificarLiteralPdf(m[1]).trim()
      if (txt) tokens.push({ x, y, orden: orden++, texto: txt })
    } else if (m[2] !== undefined) {
      const partes = Array.from(m[2].matchAll(/\(([^)\\]*(?:\\.[^)\\]*)*)\)/g), (p) =>
        decodificarLiteralPdf(p[1]!),
      )
      const txt = partes.join("").trim()
      if (txt) tokens.push({ x, y, orden: orden++, texto: txt })
    }
  }

  return tokens
}

const TOLERANCIA_LINEA_Y = 2.2

/**
 * Agrupa tokens en líneas por coordenada Y. Ordena con un comparador total (Y desc, X asc,
 * orden de aparición) y luego agrupa secuencialmente con tolerancia respecto de la primera
 * Y de cada línea, evitando el comparador no transitivo que podía desordenar filas.
 */
function agruparTokensEnLineas(tokens: TokenPdf[]): string[][] {
  if (tokens.length === 0) return []
  const ordenados = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x || a.orden - b.orden)

  const lineas: TokenPdf[][] = []
  for (const tok of ordenados) {
    const ultima = lineas[lineas.length - 1]
    if (ultima && Math.abs(ultima[0]!.y - tok.y) <= TOLERANCIA_LINEA_Y) {
      ultima.push(tok)
    } else {
      lineas.push([tok])
    }
  }

  return lineas.map((fila) => fila.sort((a, b) => a.x - b.x || a.orden - b.orden).map((t) => t.texto))
}

function decodificarLiteralPdf(raw: string): string {
  return raw.replace(/\\([0-7]{1,3}|[nrtbf()\\]|.)/g, (_, esc: string) => {
    if (/^[0-7]{1,3}$/.test(esc)) return String.fromCharCode(parseInt(esc, 8))
    switch (esc) {
      case "n":
        return "\n"
      case "r":
        return "\r"
      case "t":
        return "\t"
      case "b":
        return "\b"
      case "f":
        return "\f"
      default:
        return esc
    }
  })
}

function normalizarFechaCompacta(yyyymmdd: string | null | undefined): string | null {
  if (!yyyymmdd) return null
  const s = String(yyyymmdd).trim()
  if (/^\d{8}$/.test(s) && !s.startsWith("1970")) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s) && !s.startsWith("1970")) {
    return s.slice(0, 10)
  }
  return null
}

function nombreArchivoSeguro(nombre: string): string {
  return nombre.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 150) || "anexo.pdf"
}

export function desplazarDias(isoDate: string, dias: number): string {
  const [a, m, d] = isoDate.split("-").map(Number)
  const dt = new Date(Date.UTC(a!, m! - 1, d! + dias))
  return dt.toISOString().slice(0, 10)
}
