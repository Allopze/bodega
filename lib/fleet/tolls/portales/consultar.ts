import { mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import type { BrowserContext, Page } from "patchright"
import type { ContextoScraping, TransitoAdapter } from "./adapters/base"
import { ErrorEgresoBloqueado, IngresoPendienteError } from "./adapters/errores"
import { cuentaDe, type Portal } from "./adapters/registro"
import { leerMetodoLogin } from "./adapters/sesion"
import { unirFuentes } from "./adapters/utilidades"
import { armarLote } from "./armar-lote"
import { DIR_DATA } from "./config"
import { compararConcesionaria, motivoSinRespaldo } from "./control"
import { leerCodigoVerificacion, type ConfigCorreoImap } from "./correo/codigo"
import { cubrePeriodo, type CobroRepetido, type ControlCobertura, type FuentePeaje, type IntentoCuenta } from "./dominio/cobertura"
import { mensajeError, motivoLegible } from "./dominio/errores"
import { fechaEnChile, rangoDeMes } from "./dominio/formatos"
import { folioComparable, type Dte } from "./dte"
import { vigilarBloqueo } from "./navegador/bloqueo"
import { abrirContextoCuenta, borrarPerfil, guardarStorageState, prepararPerfil } from "./navegador/lanzador"

/** Tiempo que se espera el correo con el código de ingreso. */
const ESPERA_CODIGO_MS = 120_000

export interface OpcionesConsulta {
  portal: Portal
  /** Mes `AAAA-MM`. */
  periodo: string
  credenciales: { usuario: string; clave: string }
  buzon: ConfigCorreoImap | null
  /** Facturas de compra que la concesionaria emitió en la ventana del mes. Se piden sólo si hacen falta. */
  leerFacturas: () => Promise<Dte[]>
  /** Carpeta única de esta consulta, para descargas y evidencia. */
  id: string
  log: (mensaje: string) => void
  /** Salida de respaldo por la que navega; sin ella, sale por la red del servidor. */
  proxy?: string
  /** Sólo comprueba que el usuario y la clave sirven: ingresa desde cero y no lee cobros. */
  soloIngreso?: boolean
  /** Al abortarla se cierra el navegador y la consulta termina enseguida. */
  detener?: AbortSignal
  /** Recibe cómo se veía el portal cuando la consulta falló. */
  guardarCaptura?: (jpeg: Buffer) => Promise<void>
}

export interface ResultadoConsulta {
  intento: IntentoCuenta
  /** Motivo por el que la consulta no terminó, o null si terminó (con o sin avisos). */
  error: string | null
  /** No se pudo ingresar: repetir con otros meses sólo arriesga bloquear la cuenta. */
  sinIngreso: boolean
  /** El portal o Google no le abrieron a esta conexión: desde otra dirección puede resultar. */
  bloqueado: boolean
}

/**
 * Consulta un mes en el portal de una concesionaria: ingresa, lee el detalle y arma el lote.
 *
 * Nunca lanza por un fallo del portal: devuelve la cobertura `fallida` con lo que alcanzó a leer.
 * Cualquier aviso deja la cobertura en `incompleta`, que no reemplaza a una consulta aceptada.
 */
export async function consultarCuenta(op: OpcionesConsulta): Promise<ResultadoConsulta> {
  const { portal, periodo, log } = op
  const { desde, hasta } = rangoDeMes(periodo)
  const cuentaId = cuentaDe(portal)
  const destino = { concesionaria: portal.clave, cuentaId, desde, hasta }
  const dirDescargas = resolve(DIR_DATA, "consultas", op.id)
  mkdirSync(dirDescargas, { recursive: true })

  const avisos: string[] = []
  const fuentes: FuentePeaje[] = []
  const filasPorFuente: TransitoAdapter[][] = []
  const controles: ControlCobertura[] = []
  const cobrosRepetidos: CobroRepetido[] = []
  const advertir = (mensaje: string) => {
    avisos.push(mensaje)
    log(`AVISO: ${mensaje}`)
  }
  let consultadaEl = fechaEnChile()
  let context: BrowserContext | null = null
  let page: Page | null = null
  let ingreso = false
  let portalCerrado = () => false

  const cerrar = () => void context?.close().catch(() => {})
  op.detener?.addEventListener("abort", cerrar, { once: true })

  try {
    // Con la sesión anterior abierta el portal no pediría la clave, y la prueba no probaría nada.
    if (op.soloIngreso) borrarPerfil(cuentaId)
    prepararPerfil(cuentaId, op.credenciales.usuario, op.credenciales.clave)
    const abierto = await abrirContextoCuenta(cuentaId, { concesionaria: portal.clave, dirDescargas, proxy: op.proxy })
    context = abierto.context
    op.detener?.throwIfAborted()
    log(`Navegador abierto (${abierto.motor}).`)
    page = context.pages()[0] ?? (await context.newPage())
    portalCerrado = vigilarBloqueo(page)
    const { buzon } = op
    const remitente = portal.remitenteCodigo
    const ctx: ContextoScraping = {
      cuenta: { id: cuentaId, concesionaria: portal.clave, nombre: portal.nombre },
      page,
      browserContext: context,
      dirDescargas,
      sesion: {},
      registrarControl: (control) => controles.push(control),
      registrarFuente: (fuente, filas) => {
        fuentes.push(fuente)
        filasPorFuente.push(filas)
      },
      log,
      advertir,
      leerCodigoCorreo:
        buzon && remitente
          ? (enviadoDesde) =>
              leerCodigoVerificacion(buzon, { desde: enviadoDesde, remitentes: [remitente], esperaMs: ESPERA_CODIGO_MS })
          : undefined,
      guardarEvidencia: (etiqueta) => guardarEvidencia(page, dirDescargas, etiqueta),
    }

    const adapter = portal.crear()
    await adapter.login(ctx, op.credenciales.usuario, op.credenciales.clave)
    ingreso = true
    await guardarStorageState(context, cuentaId).catch(() => {})
    log(`Ingreso: sesión ${leerMetodoLogin(ctx) === "reutilizada" ? "reutilizada" : "nueva"}.`)

    if (op.soloIngreso) {
      const vacio: IntentoCuenta = { cuentaId, consultadaEl, cobertura: "incompleta", fuentes, avisos, transitos: [], cobrosRepetidos }
      return { intento: vacio, error: null, sinIngreso: false, bloqueado: false }
    }

    consultadaEl = fechaEnChile()
    const crudos = await adapter.obtenerTransitos(ctx, desde, hasta)
    const ceroExplicito =
      fuentes.every((f) => f.filas === 0 && f.descartadas === 0) &&
      cubrePeriodo(fuentes.filter((f) => f.ceroExplicito || f.ceroPorConfirmar), desde, hasta)
    const transitos = armarLote(crudos, destino, advertir, log, ceroExplicito, {
      facturasCuadradas: filasPorFuente.filter((_, i) => fuentes[i]?.cuadratura === "cuadra"),
      registrar: (repetido) => cobrosRepetidos.push(repetido),
    })

    if (!cubrePeriodo(fuentes, desde, hasta)) advertir("Sin respaldo verificable para todos los días del período.")
    for (const control of controles) {
      if (control.consultados !== control.esperados) advertir(`${control.unidad}: ${control.consultados} de ${control.esperados}.`)
    }
    if (fuentes.some((f) => f.descartadas > 0)) advertir("Una fuente contiene filas de detalle descartadas.")

    if (fuentes.some((f) => f.ceroPorConfirmar)) {
      const caso = "El portal informó que no hay movimientos sin indicar el período"
      const motivo = await op.leerFacturas().then(
        (dtes) => motivoSinRespaldo(periodo, dtes, { transitos, fuentes, cobrosRepetidos }, ceroExplicito),
        (err: unknown) => `no se pudieron leer sus facturas de compra: ${mensajeError(err)}`,
      )
      if (motivo) advertir(`${caso} y ${motivo}`)
      else log(`${caso}; sus facturas de compra respaldan el resultado.`)
    }
    const sinDetalle = fuentes.flatMap((f) => f.facturaSinDetalle ?? [])
    if (sinDetalle.length) {
      // Sin facturas legibles nada queda explicado por omisión: cada folio deja su aviso.
      const sinPeajes = await op.leerFacturas().then(
        (dtes) => new Set(compararConcesionaria(periodo, dtes, { transitos: [], fuentes: [], cobrosRepetidos: [] }).sinPeajes),
        () => new Set<string>(),
      )
      for (const folio of sinDetalle) {
        if (sinPeajes.has(folioComparable(folio))) log(`Factura ${folio} sin detalle: según su XML no cobra peajes.`)
        else advertir(`Factura ${folio} sin detalle de tránsitos.`)
      }
    }

    const cobertura = avisos.length ? "incompleta" : transitos.length ? "completa" : "sin_movimientos_confirmado"
    log(`${transitos.length} pasadas leídas (${cobertura}).`)
    return {
      intento: { cuentaId, consultadaEl, cobertura, fuentes, avisos, transitos, cobrosRepetidos },
      error: null,
      sinIngreso: false,
      bloqueado: false,
    }
  } catch (err) {
    const bloqueado = err instanceof ErrorEgresoBloqueado || (!ingreso && portalCerrado())
    if (!op.detener?.aborted) {
      log(`Error: ${mensajeError(err)}`)
      await guardarEvidencia(page, dirDescargas, "error")
      await capturar(page, op.guardarCaptura)
    }
    const transitos = armarLote(unirFuentes(filasPorFuente).unicos, destino, (m) => avisos.push(m), log, true)
    return {
      intento: { cuentaId, consultadaEl, cobertura: "fallida", fuentes, avisos, transitos, cobrosRepetidos: [] },
      error: motivoLegible(err),
      sinIngreso: !ingreso || err instanceof ErrorEgresoBloqueado || err instanceof IngresoPendienteError,
      bloqueado,
    }
  } finally {
    op.detener?.removeEventListener("abort", cerrar)
    await context?.close().catch(() => {})
  }
}

/** Sólo lo que se ve en la ventana: alcanza para entender la falla y pesa poco. */
async function capturar(page: Page | null, guardar: OpcionesConsulta["guardarCaptura"]): Promise<void> {
  if (!guardar || !page || page.isClosed()) return
  await page
    .screenshot({ type: "jpeg", quality: 60, timeout: 10_000 })
    .then(guardar)
    .catch(() => {})
}

async function guardarEvidencia(page: Page | null, dir: string, etiqueta: string): Promise<string | null> {
  if (!page || page.isClosed()) return null
  const base = resolve(dir, etiqueta)
  await page.screenshot({ path: `${base}.png`, fullPage: true, timeout: 10_000 }).catch(() => {})
  const html = await page.content().catch(() => "")
  if (html) writeFileSync(`${base}.html`, html, { encoding: "utf8", mode: 0o600 })
  return `${base}.png`
}
