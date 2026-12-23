import { registrarDetalle } from "./evidencia"
import { basename, resolve } from "node:path"
import { readFileSync } from "node:fs"
import type { ResultadoParseoPortal } from "./utilidades"
import type { Download, Frame, Locator, Page } from "patchright"
import type { ContextoScraping, TransitoAdapter } from "./base"
import { extraerTransitosDeJson } from "./json_transitos"
import { framesActivos } from "./sesion"
import {
  COLUMNAS_COMUNES,
  filtrarPorRangoFechas,
  FormatoNoSoportadoError,
  parsearArchivoPortal,
  parsearFilasTabulares,
  pausaHumana,
  unirFuentes,
  type MapeoColumnasPortal,
} from "./utilidades"
import { mensajeError } from "../dominio/errores"

export interface OpcionesExtraccionPortal {
  menuObligatorio?: boolean
  etiquetaFuente?: string
  /** Textos de enlaces o pestañas para llegar a la sección de tránsitos tras el login (en orden de preferencia). */
  textosMenuTransitos?: string[]
  /** Textos de botones/enlaces que disparan la descarga Excel/CSV de tránsitos. */
  textosBotonDescarga?: RegExp
  /** Formato preferido para inputs de texto de fecha ("dd/mm/aaaa" o "dd-mm-aaaa"). */
  formatoFechaTexto?: "dd/mm/aaaa" | "dd-mm-aaaa"
  /**
   * Pulsar "Consultar/Buscar" después de setear las fechas. Algunos portales Livewire
   * rompen la página al hacerlo; ahí conviene setear fechas y descargar directo.
   */
  consultarAntesDeDescargar?: boolean
  /** La vista no tiene filtro de fechas porque lista todo lo que hay (por ejemplo, lo no facturado). */
  sinFiltroDeFechas?: boolean
  /**
   * Recibe el mensaje "sin movimientos" cuando la consulta quedó bien hecha, pero el portal no repite
   * el período. Quien lo reciba debe confirmarlo con otra fuente. Sin esta función queda como aviso.
   */
  alSinMovimientos?: (mensaje: string) => void
  /** Mapeo opcional de columnas si el portal usa encabezados particulares. */
  mapeoColumnas?: MapeoColumnasPortal
}

const REGEX_BOTON_DESCARGA_DEFECTO =
  /descargar\s+tr[aá]nsitos|exportar.*excel|descargar.*excel|bajar.*excel|exportar.*csv|descargar.*detalle|^\s*»?\s*excel\s*$|^\s*»?\s*csv\s*$/i

const REGEX_PAGINA_SIGUIENTE = /^\s*(siguiente|sig\.?|next|›|»|>|>>)\s*$/i

const MAX_PAGINAS_TABLA = 60
/** Máximo de botones de descarga que se pulsan automáticamente. */
const MAX_CLICS_DESCARGA = 12
/** Tras este número de clics seguidos sin descarga se deja de probar botones. */
const MAX_CLICS_SIN_DESCARGA = 3

/**
 * Extrae tránsitos tras haber iniciado sesión en una oficina virtual (compatible con documentos
 * normales, SPAs y portales clásicos con `<frameset>` / `<iframe>` como `convenios.dll`):
 *  1. Registra un capturador de descargas en TODAS las pestañas del contexto (incluye popups).
 *  2. Navega a la sección de tránsitos si encuentra un enlace candidato.
 *  3. Rellena filtros de fecha `[desde, hasta]` si están visibles y ejecuta la búsqueda.
 *  4. Intenta descargar el archivo Excel/CSV oficial o leer la tabla HTML de detalle (con paginación).
 *  5. Si no lo logra, termina con error: un portal que cambió no es un mes en cero.
 */
export async function extraerTransitosPostLogin(
  ctx: ContextoScraping,
  desde: string,
  hasta: string,
  opciones: OpcionesExtraccionPortal = {},
): Promise<TransitoAdapter[]> {
  const { dirDescargas } = ctx
  let filtroComprobado = false
  const etiqueta = opciones.etiquetaFuente ?? "Consulta de tránsitos"
  const mapeo = opciones.mapeoColumnas ?? COLUMNAS_COMUNES
  const archivosDescargados: string[] = []
  const promesasGuardado: Promise<void>[] = []
  const respuestasJson: unknown[] = []
  const promesasJson: Promise<void>[] = []
  let descargasIniciadas = 0

  const capturarDescarga = (dl: Download) => {
    descargasIniciadas++
    const p = (async () => {
      const nombre = dl.suggestedFilename() || `descarga_${Date.now()}.xlsx`
      if (/\.pdf$/i.test(nombre)) {
        ctx.log(`Ignorando archivo PDF (${nombre}); se requiere detalle en Excel/CSV o tabla.`)
        return
      }
      const destino = resolve(dirDescargas, `${Date.now()}_${nombre.replace(/[^a-zA-Z0-9._() -]/g, "_")}`)
      await dl.saveAs(destino)
      archivosDescargados.push(destino)
      ctx.log(`Archivo capturado: ${nombre}`)
    })().catch((err) => {
      ctx.advertir(`No se pudo guardar una descarga: ${mensajeError(err)}`)
    })
    promesasGuardado.push(p)
  }

  const capturarRespuesta = (resp: { headers(): Record<string, string>; url(): string; json(): Promise<unknown> }) => {
    const tipo = (resp.headers()["content-type"] ?? "").toLowerCase()
    if (!tipo.includes("json")) return
    if (!/transit|consumo|detalle|movimiento|invoice|factura|peaje|convenio/i.test(resp.url())) return
    const p = resp
      .json()
      .then((cuerpo) => {
        if (cuerpo) respuestasJson.push(cuerpo)
      })
      .catch(() => {})
    promesasJson.push(p)
  }

  const fuentesJson = async (): Promise<TransitoAdapter[][]> => {
    await Promise.all(promesasJson)
    return respuestasJson.map((json) => extraerTransitosDeJson(json)).filter((f) => f.length > 0)
  }

  const paginasEscuchadas = new Set<Page>()
  const escucharPagina = (p: Page) => {
    if (paginasEscuchadas.has(p)) return
    paginasEscuchadas.add(p)
    p.on("download", capturarDescarga)
    p.on("response", capturarRespuesta)
  }
  for (const p of ctx.browserContext.pages()) escucharPagina(p)
  escucharPagina(ctx.page)
  ctx.browserContext.on("page", escucharPagina)

  /** Cada fuente es un archivo o una tabla; se unen sin duplicar solapes (ver `unirFuentes`). */
  const finalizar = (fuentes: TransitoAdapter[][], origen: string): TransitoAdapter[] => {
    const { unicos: todos, duplicados } = unirFuentes(fuentes)
    const unicos = filtrarPorRangoFechas(todos, desde, hasta)
    if (duplicados > 0) ctx.log(`Se descartaron ${duplicados} tránsitos repetidos entre archivos/tablas.`)
    ctx.log(`${unicos.length} tránsitos del periodo obtenidos desde ${origen}.`)
    if (unicos.length === 0) {
      ctx.advertir(`Se obtuvo ${origen}, pero no contiene tránsitos entre ${desde} y ${hasta}. Verifica que sea el detalle correcto.`)
    }
    if (ctx.registrarFuente && !filtroComprobado) ctx.advertir("El portal no confirmó los filtros de fecha.")
    if (!archivosDescargados.length || !origen.includes("archivo")) {
      registrarDetalle(ctx, `${etiqueta} · ${origen}`, desde, hasta, unicos, JSON.stringify(fuentes))
    }
    return unicos
  }

  try {
    // 1. Navegar al menú de tránsitos si procede
    const textosMenu = opciones.textosMenuTransitos ?? [
      "Detalle de tránsitos",
      "Mis tránsitos",
      "Consulta de tránsitos",
      "Tránsitos",
      "Detalle de consumos",
      "Consumos",
      "Tránsitos no facturados",
    ]
    const abrio = await intentarNavegarMenu(ctx, textosMenu)
    if (opciones.menuObligatorio && !abrio) { ctx.advertir(`Sección no encontrada: ${textosMenu.join(", ")}.`); return [] }

    // 2. Intentar aplicar filtro de fechas [desde, hasta]
    filtroComprobado = opciones.sinFiltroDeFechas || await intentarFiltrarFechas(
      ctx,
      desde,
      hasta,
      opciones.formatoFechaTexto ?? "dd/mm/aaaa",
      opciones.consultarAntesDeDescargar ?? true,
    )

    /**
     * El portal puede informar explícitamente que no hay tránsitos: es un resultado válido
     * (0 tránsitos con aviso), no una extracción fallida. Se exige que la consulta haya
     * aplicado el período para no confundirlo con una página vacía sin filtrar.
     */
    const manejarCero = (mensaje: string): void => {
      // Exigir que el propio resultado identifique las fechas, aparte de los controles de entrada.
      const fechas = [desde, hasta].every(f => [f, formatearFechaChilena(f, "/"), formatearFechaChilena(f, "-")].some(v => mensaje.includes(v)))
      if (filtroComprobado && fechas) registrarDetalle(ctx, [opciones.etiquetaFuente, "Consulta sin movimientos"].filter(Boolean).join(" · "), desde, hasta, [], mensaje, {ceroExplicito: true})
      else if (filtroComprobado && opciones.alSinMovimientos) opciones.alSinMovimientos(mensaje)
      else ctx.advertir("Mensaje sin movimientos sin confirmación del período consultado.")
      ctx.log(`El portal informa que no hay tránsitos en ${desde}..${hasta}.`)
    }

    // 2.5 Con el período ya filtrado, un mensaje de "sin movimientos" evita descargar en vano:
    // el archivo vendría vacío y el botón de descarga puede no responder.
    const ceroTrasFiltro = filtroComprobado ? await mensajeSinDatos(ctx) : null
    if (ceroTrasFiltro) {
      manejarCero(ceroTrasFiltro)
      return []
    }

    // 3. Botones de descarga oficial Excel/CSV: se juntan TODOS los archivos con tránsitos
    //    (ej. un botón "Descargar detalle" por factura o contrato)
    const regexDescarga = opciones.textosBotonDescarga ?? REGEX_BOTON_DESCARGA_DEFECTO
    const desdeDescarga = await intentarDescargasAutomaticas(ctx, regexDescarga, mapeo, {
      archivosDescargados,
      promesasGuardado,
      contarIniciadas: () => descargasIniciadas,
      registrarArchivo: (ruta, res) => {
        const filas = filtrarPorRangoFechas(res.transitos, desde, hasta)
        registrarDetalle(ctx, `${etiqueta} · ${basename(ruta)}`, desde, hasta, filas, readFileSync(ruta), {
          descartadas: res.erroresFila?.length ?? 0, filasLeidas: res.transitos.length + (res.erroresFila?.length ?? 0),
        })
      },
    })
    if (desdeDescarga.length > 0) return finalizar(desdeDescarga, `${desdeDescarga.length} archivo(s) de descarga automática`)

    // 4. Intentar leer tabla HTML de detalle directamente (recorriendo la paginación)
    const desdeTabla = await leerTablasDetalle(ctx, mapeo)
    if (desdeTabla.length > 0) return finalizar(desdeTabla, "la tabla HTML en pantalla")

    // 5. Respuestas JSON que el portal ya haya cargado (API interna)
    const desdeJson = await fuentesJson()
    if (desdeJson.length > 0) {
      ctx.advertir("Las respuestas JSON detectadas no acreditan que se obtuvo todo el listado.")
      return finalizar(desdeJson, `${desdeJson.length} respuesta(s) JSON del portal`)
    }

    // 6. El portal puede informar explícitamente que no hay tránsitos: es un
    // resultado válido (0 tránsitos con aviso), no una extracción fallida.
    const mensajeCero = await mensajeSinDatos(ctx)
    if (mensajeCero) {
      manejarCero(mensajeCero)
      return []
    }

    throw new Error(`No se encontró la descarga ni la tabla de tránsitos en ${ctx.cuenta.nombre}; puede haber cambiado el portal.`)
  } finally {
    ctx.browserContext.off("page", escucharPagina)
    for (const p of paginasEscuchadas) {
      p.off("download", capturarDescarga)
      p.off("response", capturarRespuesta)
    }
  }
}

/** Algunos portales muestran un estado vacío explícito en vez de una tabla con filas. */
async function mensajeSinDatos(ctx: ContextoScraping): Promise<string | null> {
  const patron =
    /no\s+hay\s+tr[aá]nsitos|no\s+hay\s+consumos|no\s+se\s+encontraron\s+(tr[aá]nsitos|registros|resultados)|sin\s+(tr[aá]nsitos|registros|resultados|datos|movimientos)\s*(registrados)?|no\s+registra\s+(tr[aá]nsitos|consumos)|no\s+posee\s+(movimientos|tr[aá]nsitos|consumos|registros)|no\s+presenta\s+(movimientos|tr[aá]nsitos|consumos)|no\s+existen\s+(movimientos|tr[aá]nsitos|consumos)/i

  for (const frame of framesActivos(ctx)) {
    const texto = await frame.locator("body").innerText({ timeout: 1_000 }).catch(() => "")
    const linea = texto.split(/\n/).find(l => patron.test(l))
    if (linea) return linea.trim()
  }
  return null
}

/**
 * Abre una sección del portal pulsando el enlace o pestaña cuyo texto coincida exactamente.
 * Se exporta porque los portales con menús propios (convenios.dll) lo resuelven antes de
 * entregarle la página al extractor.
 */
export async function intentarNavegarMenu(ctx: ContextoScraping, candidatos: string[]): Promise<boolean> {
  for (const texto of candidatos) {
    const regex = new RegExp(`^\\s*${escaparRegex(texto)}\\s*$`, "i")
    for (const frame of framesActivos(ctx)) {
      const loc = frame
        .locator(`a:visible, button:visible, [role="menuitem"]:visible, [role="tab"]:visible`)
        .filter({ hasText: regex })
        .first()
      if ((await loc.count().catch(() => 0)) > 0) {
        ctx.log(`Abriendo sección "${texto}"…`)
        if (!await loc.click({ timeout: 5_000 }).then(() => true, () => false)) continue
        await frame.page().waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {})
        await pausaHumana(500, 1000)
        return true
      }
    }
  }
  return false
}

const SELECTOR_FECHA_DESDE = [
  "desde",
  "fechaini",
  "fecha_ini",
  "fechainicio",
  "fecha_inicio",
  "fechadesde",
  "fecha_desde",
  "inicio",
]
  .flatMap((k) => [`input:visible[name*="${k}" i]`, `input:visible[id*="${k}" i]`])
  .concat([
    'input:visible[placeholder*="desde" i]',
    // Portales clásicos con fecha en input oculto y etiqueta visible (ej. convenios.dll)
    'input[name*="fechadesde" i]',
    'input[id*="fechadesde" i]',
    'input[name*="fecha_desde" i]',
    'input[id*="fecha_desde" i]',
  ])
  .join(", ")

const SELECTOR_FECHA_HASTA = [
  "hasta",
  "fechafin",
  "fecha_fin",
  "fechatermino",
  "fecha_termino",
  "fechahasta",
  "fecha_hasta",
  "termino",
]
  .flatMap((k) => [`input:visible[name*="${k}" i]`, `input:visible[id*="${k}" i]`])
  .concat([
    'input:visible[placeholder*="hasta" i]',
    'input[name*="fechahasta" i]',
    'input[id*="fechahasta" i]',
    'input[name*="fecha_hasta" i]',
    'input[id*="fecha_hasta" i]',
  ])
  .join(", ")

async function intentarFiltrarFechas(
  ctx: ContextoScraping,
  desde: string,
  hasta: string,
  formatoTexto: "dd/mm/aaaa" | "dd-mm-aaaa",
  consultar = true,
): Promise<boolean> {
  const desdeFmt = formatearFechaChilena(desde, formatoTexto === "dd-mm-aaaa" ? "-" : "/")
  const hastaFmt = formatearFechaChilena(hasta, formatoTexto === "dd-mm-aaaa" ? "-" : "/")

  for (const frame of framesActivos(ctx)) {
    const inputsDate = frame.locator('input[type="date"]:visible')
    if ((await inputsDate.count().catch(() => 0)) >= 2) {
      await inputsDate.nth(0).fill(desde, { timeout: 3_000 }).catch(() => {})
      await inputsDate.nth(1).fill(hasta, { timeout: 3_000 }).catch(() => {})
      const coincide = await inputsDate.nth(0).inputValue() === desde && await inputsDate.nth(1).inputValue() === hasta
      ctx.log(`Filtro de fechas aplicado (${desde} a ${hasta}).`)
      return coincide && (!consultar || await clickBotonBuscarSiExiste(frame))
    }

    const inputDesde = frame.locator(SELECTOR_FECHA_DESDE).first()
    const inputHasta = frame.locator(SELECTOR_FECHA_HASTA).first()
    if ((await inputDesde.count().catch(() => 0)) > 0 && (await inputHasta.count().catch(() => 0)) > 0) {
      const tipoDesde = await inputDesde.getAttribute("type", { timeout: 2_000 }).catch(() => null)
      await rellenarInputFecha(inputDesde, tipoDesde === "date" ? desde : desdeFmt)
      await rellenarInputFecha(inputHasta, tipoDesde === "date" ? hasta : hastaFmt)
      // Portales como convenios.dll muestran la fecha en una etiqueta aparte.
      // En el resto no existe: comprobar antes evita 30 s de espera por etiqueta.
      const divDesde = frame.locator("#divFechaDesde")
      if ((await divDesde.count().catch(() => 0)) > 0) {
        await divDesde
          .evaluate((el, v) => (el.textContent = String(v)), desdeFmt, { timeout: 1_000 })
          .catch(() => {})
      }
      const divHasta = frame.locator("#divFechaHasta")
      if ((await divHasta.count().catch(() => 0)) > 0) {
        await divHasta
          .evaluate((el, v) => (el.textContent = String(v)), hastaFmt, { timeout: 1_000 })
          .catch(() => {})
      }
      const coincide = await inputDesde.inputValue() === (tipoDesde === "date" ? desde : desdeFmt) &&
        await inputHasta.inputValue() === (tipoDesde === "date" ? hasta : hastaFmt)
      ctx.log(`Filtro de fechas aplicado (${desdeFmt} a ${hastaFmt}).`)
      return coincide && (!consultar || await clickBotonBuscarSiExiste(frame))
    }
  }
  return false
}

async function rellenarInputFecha(loc: Locator, valor: string): Promise<void> {
  const esOculto = await loc
    .evaluate((el) => (el as HTMLInputElement).type === "hidden", undefined, { timeout: 2_000 })
    .catch(() => false)
  if (esOculto) {
    await loc
      .evaluate((el, v) => {
        const input = el as HTMLInputElement
        input.value = String(v)
        input.dispatchEvent(new Event("input", { bubbles: true }))
        input.dispatchEvent(new Event("change", { bubbles: true }))
      }, valor, { timeout: 2_000 })
      .catch(() => {})
    return
  }

  await loc.click({ timeout: 3_000 }).catch(() => {})
  await loc.fill(valor, { timeout: 3_000 }).catch(() => {})
  // `fill` ya dispara input/change; el dispatch explícito es un refuerzo y no debe
  // esperar 30 s si el formulario se re-renderiza.
  await loc.dispatchEvent("change", undefined, { timeout: 1_000 }).catch(() => {})
  await loc.press("Tab", { timeout: 1_000 }).catch(() => {})
}

async function clickBotonBuscarSiExiste(frame: Frame): Promise<boolean> {
  const btn = frame
    .locator('button:visible, input[type="submit"]:visible, input[type="button"]:visible, a.btn:visible, a:visible')
    .filter({ hasText: /^\s*(buscar|consultar|filtrar|ver\s+tr[aá]nsitos|ver\s+listado)\s*$/i })
    .first()
  if ((await btn.count().catch(() => 0)) > 0) {
    const navegacion = frame
      .page()
      .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 12_000 })
      .catch(() => {})
    if (!await btn.click({ timeout: 5_000 }).then(() => true, () => false)) return false
    await Promise.race([
      navegacion,
      frame.page().waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {}),
    ])
    await pausaHumana(600, 1200)
    return true
  }
  return false
}

interface EstadoDescargas {
  registrarArchivo: (ruta: string, res: ResultadoParseoPortal) => void
  archivosDescargados: string[]
  promesasGuardado: Promise<void>[]
  contarIniciadas: () => number
}

/**
 * Pulsa los botones candidatos de descarga (hasta `MAX_CLICS_DESCARGA`) y junta TODOS los
 * archivos que contengan tránsitos: cubre portales con un botón de detalle por factura o
 * contrato. Un PDF o un archivo de resumen se ignora y se sigue con el siguiente botón; los
 * solapes (ej. "Exportar Excel" y "Exportar CSV" del mismo listado) los resuelve `unirFuentes`.
 */
async function intentarDescargasAutomaticas(
  ctx: ContextoScraping,
  patron: RegExp,
  mapeo: MapeoColumnasPortal,
  estado: EstadoDescargas,
): Promise<TransitoAdapter[][]> {
  const fuentes: TransitoAdapter[][] = []
  let clics = 0
  let seguidosSinDescarga = 0
  const hrefsPulsados = new Set<string>()

  for (const frame of framesActivos(ctx)) {
    const candidatos = frame
      .locator('a:visible, button:visible, input[type="button"]:visible, input[type="submit"]:visible')
      .filter({ hasText: patron })

    const n = await candidatos.count().catch(() => 0)
    for (let i = 0; i < n; i++) {
      if (clics >= MAX_CLICS_DESCARGA || seguidosSinDescarga >= MAX_CLICS_SIN_DESCARGA) break
      const el = candidatos.nth(i)
      const href = (await el.getAttribute("href").catch(() => null)) ?? ""
      if (/\.pdf($|\?)/i.test(href)) continue
      if (href && !href.startsWith("javascript") && href !== "#") {
        if (hrefsPulsados.has(href)) continue
        hrefsPulsados.add(href)
      }
      clics++

      const antesIniciadas = estado.contarIniciadas()
      const antesArchivos = estado.archivosDescargados.length
      await el.click({ timeout: 5_000 }).catch(() => {})
      const inicioEspera = Date.now()
      while (estado.contarIniciadas() === antesIniciadas && Date.now() - inicioEspera < 10_000) {
        await new Promise((r) => setTimeout(r, 300))
      }
      await Promise.all(estado.promesasGuardado)
      const nuevos = estado.archivosDescargados.slice(antesArchivos)
      if (estado.contarIniciadas() === antesIniciadas) {
        ctx.advertir("Un botón de descarga no entregó el archivo solicitado.")
        seguidosSinDescarga++
        continue
      }
      seguidosSinDescarga = 0
      if (nuevos.length === 0) continue // fue un PDF ignorado

      for (const f of await parsearMultiplesArchivos(ctx, nuevos, mapeo, estado.registrarArchivo)) {
        if (f.length > 0) fuentes.push(f)
      }
      await pausaHumana(400, 800)
    }
  }
  if (clics >= MAX_CLICS_DESCARGA) {
    ctx.advertir(`Se alcanzó el máximo de ${MAX_CLICS_DESCARGA} descargas automáticas; puede haber más archivos sin descargar.`)
  }
  return fuentes
}

/**
 * Lee las tablas de detalle (con columna de pórtico) de todas las pestañas, recorriendo la
 * paginación. Devuelve una fuente por frame (todas sus páginas) para unirlas sin duplicar.
 */
async function leerTablasDetalle(ctx: ContextoScraping, mapeo: MapeoColumnasPortal): Promise<TransitoAdapter[][]> {
  const fuentes: TransitoAdapter[][] = []
  for (const frame of framesActivos(ctx)) {
    // Si el portal recarga el formulario, nunca mezclar resultados de otra consulta.
    const filtros = () => frame.locator(
      '#convenioID, #tipoTransito, input[type="date"]:visible, ' + SELECTOR_FECHA_DESDE + ', ' + SELECTOR_FECHA_HASTA,
    ).evaluateAll(els => JSON.stringify(els.map(e => [e.id, (e as HTMLInputElement).value]))).catch(() => null)
    const originales = await filtros()
    const verificar = async () => {
      if (!originales || await filtros() !== originales) throw new Error("Cambió el contrato, tipo o período durante la paginación.")
    }
    const acumulados: TransitoAdapter[] = []
    let primera = await leerTablasDeFrame(frame, mapeo, ctx)
    if (primera.length === 0) continue

    if (await intentarMostrarTodasLasFilas(frame)) {
      await verificar()
      const ampliada = await leerTablasDeFrame(frame, mapeo, ctx)
      if (ampliada.length >= primera.length) primera = ampliada
    }
    acumulados.push(...primera)

    let firmaAnterior = firmaTransitos(primera)
    let paginas = 1
    while (paginas < MAX_PAGINAS_TABLA) {
      const siguiente = await botonPaginaSiguiente(frame)
      if (!siguiente) break
      await siguiente.click({ timeout: 5_000 }).catch(() => {})
      await frame.page().waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {})
      await pausaHumana(400, 900)
      await verificar()
      const pagina = await leerTablasDeFrame(frame, mapeo, ctx)
      const firma = firmaTransitos(pagina)
      if (pagina.length === 0 || firma === firmaAnterior) {
        ctx.advertir("La página siguiente del detalle llegó vacía o repetida.")
        break
      }
      acumulados.push(...pagina)
      firmaAnterior = firma
      paginas++
    }
    if (paginas > 1) ctx.log(`Tabla de tránsitos leída en ${paginas} páginas.`)
    if (paginas >= MAX_PAGINAS_TABLA) {
      ctx.advertir(`La tabla de tránsitos tiene más de ${MAX_PAGINAS_TABLA} páginas; puede estar incompleta.`)
    }
    fuentes.push(acumulados)
  }
  return fuentes
}

async function leerTablasDeFrame(frame: Frame, mapeo: MapeoColumnasPortal, ctx: ContextoScraping): Promise<TransitoAdapter[]> {
  const tablas = await frame
    .$$eval("table:visible", (els) =>
      els.map((t) =>
        Array.from(t.querySelectorAll("tr"), (tr) =>
          Array.from(tr.querySelectorAll("th, td"), (c) => (c.textContent ?? "").trim()),
        ),
      ),
    )
    .catch(() => [] as string[][][])
  const res: TransitoAdapter[] = []
  for (const filas of tablas) {
    const tabla = parsearFilasTabulares(filas, mapeo, { requierePuntoCobro: true })
    for (const error of tabla.erroresFila ?? []) ctx.advertir(error)
    res.push(...tabla.transitos)
  }
  return res
}

/** Si hay un selector "Mostrar N filas", elige la opción más grande o "Todos". */
async function intentarMostrarTodasLasFilas(frame: Frame): Promise<boolean> {
  const selects = frame.locator(
    '.dataTables_length select:visible, .dt-length select:visible, .pagination select:visible, select[name$="_length"]:visible',
  )
  const n = await selects.count().catch(() => 0)
  for (let i = 0; i < n; i++) {
    const sel = selects.nth(i)
    const tabla = await sel.getAttribute("aria-controls").catch(() => null)
    if (tabla && !await frame.locator("table:visible").evaluateAll((els, id) => els.some(e => e.id === id), tabla)) continue
    const opciones = await sel
      .evaluate((el) => Array.from((el as HTMLSelectElement).options, (o) => ({ value: o.value, text: o.text.trim() })))
      .catch(() => [] as { value: string; text: string }[])
    if (opciones.length < 2) continue
    const esPaginador = opciones.every((o) => /^(\d+|todos|todas|all|-1)$/i.test(o.text) || /^-?\d+$/.test(o.value))
    if (!esPaginador) continue
    const todos = opciones.find((o) => /^(todos|todas|all)$/i.test(o.text) || o.value === "-1")
    const mayor = todos ?? opciones.reduce((a, b) => (Number(b.text) > Number(a.text) ? b : a))
    await sel.selectOption(mayor.value, { timeout: 5_000 }).catch(() => {})
    await frame.page().waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {})
    await pausaHumana(400, 800)
    return true
  }
  return false
}

async function botonPaginaSiguiente(frame: Frame): Promise<Locator | null> {
  const candidatos = [
    frame.locator('a:visible, button:visible').filter({ hasText: REGEX_PAGINA_SIGUIENTE }),
    frame.locator('[aria-label*="siguiente" i]:visible, [aria-label*="next" i]:visible, a[rel="next"]:visible'),
  ]
  for (const loc of candidatos) {
    const n = await loc.count().catch(() => 0)
    for (let i = 0; i < n; i++) {
      const el = loc.nth(i)
      const deshabilitado = await el
        .evaluate((e) => {
          const h = e as HTMLElement
          return (
            h.hasAttribute("disabled") ||
            h.getAttribute("aria-disabled") === "true" ||
            /\bdisabled\b/.test(h.className) ||
            /\bdisabled\b/.test(h.parentElement?.className ?? "")
          )
        })
        .catch(() => true)
      if (!deshabilitado) return el
    }
  }
  return null
}

function firmaTransitos(ts: TransitoAdapter[]): string {
  return ts
    .slice(0, 5)
    .map((t) => `${t.patente}|${t.fechaHora}|${t.monto}`)
    .join(";") + `#${ts.length}`
}

async function parsearMultiplesArchivos(
  ctx: ContextoScraping,
  rutas: string[],
  mapeo: MapeoColumnasPortal,
  /** En modo "auto" un archivo sin tránsitos solo se registra (puede ser un PDF/resumen y se prueba otro botón). */
  registrar?: EstadoDescargas["registrarArchivo"],
): Promise<TransitoAdapter[][]> {
  const todos: TransitoAdapter[][] = []
  for (const ruta of rutas) {
    const nombre = ruta.split(/[\\/]/).pop() ?? ruta
    try {
      const res = await parsearArchivoPortal(ruta, mapeo)
      registrar?.(ruta, res)
      for (const adv of res.erroresFila ?? []) ctx.advertir(`${nombre}: ${adv}`)
      for (const adv of res.advertencias.slice(0, 3)) ctx.log(`Aviso parseo (${nombre}): ${adv}`)
      if (res.transitos.length === 0) {
        ctx.advertir(`El archivo ${nombre} no contiene tránsitos legibles${res.advertencias[0] ? `: ${res.advertencias[0]}` : "."}`)
      }
      todos.push(res.transitos)
    } catch (err) {
      const msg = mensajeError(err)
      if (err instanceof FormatoNoSoportadoError) ctx.advertir(`${nombre}: ${msg}`)
      else ctx.advertir(`No se pudo leer ${nombre}: ${msg}`)
    }
  }
  return todos
}

function formatearFechaChilena(isoDate: string, sep: "/" | "-"): string {
  const [a, m, d] = isoDate.split("-")
  return `${d}${sep}${m}${sep}${a}`
}

function escaparRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
