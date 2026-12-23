import { writeFileSync } from "node:fs"
import { IngresoPendienteError } from "./errores"
import { registrarDetalle } from "./evidencia"
import { resolve } from "node:path"
import { parsearFechaHora } from "../dominio/formatos"
import { desglosarRut } from "../dominio/rut"
import { detectarProteccion } from "./anti_bot"
import { intentarReutilizarSesion } from "./sesion"
import type { AdapterConcesionaria, ContextoScraping, TransitoAdapter } from "./base"
import { filtrarPorRangoFechas, parsearArchivoPortal, pausaHumana, unirFuentes } from "./utilidades"
import { mensajeError } from "../dominio/errores"

const BASE_URL = "https://oficinavirtual.vallesdelbiobio.cl"

interface FacturaValles {
  periodoIni: string
  periodoFin: string
  fechaEmision: string | null
  periodoTexto: string
  montoTexto: string
  nroDocumento: string
  excelUrl: string
}

/**
 * Adapter real para Autopista Valles del Biobío (`https://oficinavirtual.vallesdelbiobio.cl/`).
 *
 * Soporta tanto períodos ya facturados (`/Documento/Index` → `DownloadDetalleTransitoExcel`)
 * como tránsitos aún no facturados del mes en curso (`/Transito/DownloadDocumentoDetalleTotalTransitosNoFacturados`).
 */
export class AdapterVallesBiobio implements AdapterConcesionaria {
  readonly clave = "valles_biobio"
  readonly nombre = "Valles del Biobío (Concepción–Cabrero)"
  readonly urlLogin: string
  private readonly urlBase: string

  constructor(urlBase = BASE_URL) {
    this.urlBase = urlBase.replace(/\/+$/, "")
    this.urlLogin = `${this.urlBase}/`
  }

  async login(ctx: ContextoScraping, usuario: string, clave: string): Promise<void> {
    const { page } = ctx
    const rut = desglosarRut(usuario)?.sinFormato ?? usuario.trim()

    if (
      await intentarReutilizarSesion(ctx, {
        url: this.urlLogin,
        selectorFormulario: "#RUT",
        nombre: this.nombre,
      })
    ) {
      return
    }

    await navegarConReintento5xx(ctx, this.urlLogin)
    await page.fill("#RUT", rut, { timeout: 5_000 })
    await page.fill("#Contrasenia", clave, { timeout: 5_000 })

    const proteccion = await detectarProteccion(page)
    if (proteccion?.interactiva) {
      throw new IngresoPendienteError(`${this.nombre} pidió ${proteccion.detalle} y el servicio no pudo resolverlo.`)
    }
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle", timeout: 30_000 }).catch(() => {}),
      page.click("#btnGuardar", { timeout: 5_000 }),
    ])

    if ((await page.locator("#RUT:visible").count()) > 0) {
      const msgError = await page
        .locator(".validation-summary-errors, .field-validation-error, .alert-danger")
        .first()
        .innerText()
        .catch(() => "")
      throw new Error(
        `No se pudo iniciar sesión en ${this.nombre}${msgError ? `: ${msgError.trim()}` : " (verifica RUT sin guion y clave)"}.`,
      )
    }

    ctx.log("Sesión iniciada correctamente en Valles del Biobío.")
  }

  async obtenerTransitos(ctx: ContextoScraping, desde: string, hasta: string): Promise<TransitoAdapter[]> {
    const { dirDescargas } = ctx
    /** Una fuente por factura + una para no facturados (se unen sin duplicar solapes). */
    const fuentes: TransitoAdapter[][] = []

    // 1. Consultar todas las facturas emitidas (recorriendo la paginación de la grilla)
    const facturas = await this.listarFacturas(ctx)
    for (const f of facturas) {
      if ((!parsearFechaHora(f.periodoIni) || !parsearFechaHora(f.periodoFin) || f.periodoIni > f.periodoFin) && (!f.fechaEmision || f.fechaEmision >= desde)) ctx.advertir(`Factura ${f.nroDocumento} sin período verificable.`)
    }
    const facturasSolapadas = facturas.filter((f) => f.periodoIni <= hasta && f.periodoFin >= desde)

    ctx.log(`Facturas encontradas: ${facturas.length} total, ${facturasSolapadas.length} coinciden con ${desde}..${hasta}.`)
    if (facturas.length === 0) {
      ctx.advertir(
        "La grilla de facturas de Valles del Biobío llegó vacía (¿tardó en cargar o cambió el portal?); solo se consultan tránsitos no facturados.",
      )
    }

    for (const fac of facturasSolapadas) {
      await pausaHumana(1_500, 4_000)
      ctx.log(`Descargando Excel de factura N° ${fac.nroDocumento} (${fac.periodoTexto}, ${fac.montoTexto})…`)
      const resp = await getConReintento5xx(ctx, fac.excelUrl, 150_000)
      if (!resp.ok()) {
        throw new Error(`Error HTTP ${resp.status()} al descargar factura ${fac.nroDocumento} en Valles del Biobío.`)
      }
      const buf = await resp.body()
      writeFileSync(resolve(dirDescargas, `DetalleTransitos_${fac.nroDocumento.replace(/[^\w-]/g, "_")}.xlsx`), buf)

      let parseado
      try {
        parseado = await parsearArchivoPortal(buf)
      } catch (err) {
        throw new Error(
          `El detalle de la factura ${fac.nroDocumento} no se pudo leer: ${mensajeError(err)}`,
        )
      }
      for (const error of parseado.erroresFila ?? []) ctx.advertir(`Factura ${fac.nroDocumento}: ${error}`)
      for (const adv of parseado.advertencias.slice(0, 3)) {
        ctx.log(`Aviso factura ${fac.nroDocumento}: ${adv}`)
      }
      if (parseado.transitos.length === 0) {
        ctx.advertir(`El Excel de la factura N° ${fac.nroDocumento} no trae tránsitos legibles (¿cambió el formato?).`)
        continue
      }
      const delRango = filtrarPorRangoFechas(parseado.transitos, desde, hasta).map((t) => ({
        ...t,
        documento: t.documento ?? fac.nroDocumento,
      }))
      ctx.log(`Factura N° ${fac.nroDocumento}: ${delRango.length} tránsitos dentro del rango.`)
      const inicio = fac.periodoIni > desde ? fac.periodoIni : desde
      const fin = fac.periodoFin < hasta ? fac.periodoFin : hasta
      if (delRango.some(t => t.fechaHora.slice(0,10) < inicio || t.fechaHora.slice(0,10) > fin)) {
        ctx.advertir("La factura contiene pasadas fuera de su período declarado.")
      }
      registrarDetalle(ctx, "Factura " + fac.nroDocumento, inicio, fin, delRango, buf, {
        descartadas: parseado.erroresFila?.length ?? 0, filasLeidas: parseado.transitos.length + (parseado.erroresFila?.length ?? 0),
      })
      fuentes.push(delRango)
    }

    // Consultar también la cartola pendiente: la fecha de emisión no acredita cobertura por pasada.
    {
      ctx.log("Descargando tránsitos aún no facturados…")
      const urlNoFact = `${this.urlBase}/Transito/DownloadDocumentoDetalleTotalTransitosNoFacturados?file=ex&`
      const resp = await getConReintento5xx(ctx, urlNoFact, 90_000)
      if (!resp.ok()) {
        ctx.advertir(`No se pudo descargar el detalle de tránsitos no facturados (HTTP ${resp.status()}).`)
      } else {
        const buf = await resp.body()
        if (buf.length > 0) {
          writeFileSync(resolve(dirDescargas, "DetalleTransitosNoFacturados.xlsx"), buf)
          try {
            const parseado = await parsearArchivoPortal(buf)
            const delRango = filtrarPorRangoFechas(parseado.transitos, desde, hasta)
            ctx.log(`No facturados: ${delRango.length} tránsitos dentro del rango (${parseado.transitos.length} totales).`)
            for (const error of parseado.erroresFila ?? []) ctx.advertir(`No facturados: ${error}`)
            registrarDetalle(ctx, "No facturados", desde, hasta, delRango, buf, {
              // La descarga global no identifica el rango que cubre.
              acreditaPeriodo: false,
              descartadas: parseado.erroresFila?.length ?? 0,
              filasLeidas: parseado.transitos.length + (parseado.erroresFila?.length ?? 0),
            })
            const motivo = parseado.advertencias[0]
            if (!parseado.transitos.length && !parseado.tienePuntoCobro) {
              ctx.advertir(`El detalle de no facturados no se pudo interpretar: ${motivo}`)
            }
            fuentes.push(delRango)
          } catch (err) {
            ctx.advertir(`El detalle de no facturados no se pudo leer: ${mensajeError(err)}`)
          }
        } else ctx.advertir("La descarga de no facturados llegó vacía.")
      }
    }

    const { unicos, duplicados } = unirFuentes(fuentes)
    if (duplicados > 0) ctx.log(`Se descartaron ${duplicados} tránsitos repetidos entre facturas y no facturados.`)
    return unicos
  }

  /** Lee la grilla `/Documento/Index` completa: intenta "mostrar todos" y si no, recorre las páginas. */
  private async listarFacturas(ctx: ContextoScraping): Promise<FacturaValles[]> {
    const { page } = ctx
    await navegarConReintento5xx(ctx, `${this.urlBase}/Documento/Index`)
    await page
      .locator('#grid-data tbody tr a[href*="DownloadDetalleTransitoExcel"]')
      .first()
      .waitFor({ state: "attached", timeout: 20_000 })
      .catch(() => {})

    const porNumero = new Map<string, FacturaValles>()
    const info = page.locator(".infos").first()
    const maxPaginas = 40
    for (let pagina = 1; pagina <= maxPaginas; pagina++) {
      const texto = await info.textContent({timeout: 5000}).catch(() => "")
      const contador = /([\d.]+)\s+a\s+([\d.]+)\s+de\s+([\d.]+)\s+registros/i.exec(texto ?? "")
      const facturas = extraerFacturasDesdeHtmlValles(await page.content(), this.urlBase)
      for (const f of facturas) porNumero.set(f.nroDocumento, f)
      if (!contador) { ctx.advertir("La grilla no informó la cantidad total de documentos."); break }
      const fin = Number(contador[2]!.replaceAll(".", ""))
      const total = Number(contador[3]!.replaceAll(".", ""))
      if (fin === total) {
        ctx.registrarControl?.({unidad: "Documentos de la grilla", esperados: total, consultados: porNumero.size})
        if (porNumero.size !== total) ctx.advertir(`Se identificaron ${porNumero.size} de ${total} documentos de la grilla.`)
        break
      }
      if (pagina === maxPaginas) { ctx.advertir("Se alcanzó el límite de páginas de facturas."); break }
      const siguiente = page.locator('.pagination li.next:not(.disabled) a').first()
      await siguiente.click({timeout: 5000})
      const avanzo = await page.waitForFunction(anterior => {
        const texto = document.querySelector(".infos")?.textContent ?? ""
        return texto !== anterior && !!document.querySelector('#grid-data tbody a[href*="DownloadDetalleTransitoExcel"]')
      }, texto, {timeout: 15000}).then(() => true, () => false)
      if (!avanzo) { ctx.advertir("La página siguiente de facturas llegó repetida."); break }
    }
    return [...porNumero.values()]
  }
}

export function extraerFacturasDesdeHtmlValles(html: string, urlBase = BASE_URL): FacturaValles[] {
  const facturas: FacturaValles[] = []
  const tbodyMatch = /<table[^>]*id=["']grid-data["'][\s\S]*?<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(html)
  const fuente = tbodyMatch ? tbodyMatch[1]! : html

  for (const tr of fuente.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const trHtml = tr[1]!
    const hrefMatch = /href=["']([^"']*DownloadDetalleTransitoExcel\?NroDocElectronico=([^"'&]+)[^"']*)["']/i.exec(trHtml)
    if (!hrefMatch) continue

    const celdas = Array.from(trHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi), (m) =>
      m[1]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    )
    const periodoTexto = celdas[0] ?? ""
    const montoTexto = celdas[2] ?? ""
    const nroDocumento = (celdas[4] || hrefMatch[2] || "").trim()

    const mPeriodo = /(\d{2})-(\d{2})-(\d{4})\s*-\s*(\d{2})-(\d{2})-(\d{4})/.exec(periodoTexto)
    const emision = /^(\d{2})-(\d{2})-(\d{4})$/.exec(celdas[1] ?? "")
    const fechaEmision = emision ? `${emision[3]}-${emision[2]}-${emision[1]}` : null

    const periodoIni = mPeriodo ? `${mPeriodo[3]}-${mPeriodo[2]}-${mPeriodo[1]}` : ""
    const periodoFin = mPeriodo ? `${mPeriodo[6]}-${mPeriodo[5]}-${mPeriodo[4]}` : ""
    const excelUrl = new URL(hrefMatch[1]!.replace(/&amp;/g, "&"), `${urlBase}/Documento/Index`).toString()

    facturas.push({ fechaEmision, periodoIni, periodoFin, periodoTexto, montoTexto, nroDocumento, excelUrl })
  }

  return facturas
}

async function navegarConReintento5xx(ctx: ContextoScraping, url: string, maxIntentos = 3): Promise<void> {
  for (let intento = 1; intento <= maxIntentos; intento++) {
    const resp = await ctx.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 })
    const status = resp?.status() ?? 200
    const textoBody = await ctx.page.locator("body").innerText().catch(() => "")
    if (status < 500 && !/service unavailable/i.test(textoBody)) {
      await ctx.page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {})
      return
    }
    if (intento < maxIntentos) {
      ctx.log(`Servidor de Valles del Biobío respondió ${status} (no disponible); reintentando (${intento}/${maxIntentos})…`)
      await new Promise((r) => setTimeout(r, intento * 2_500))
    } else {
      throw new Error(`Servidor de Valles del Biobío temporalmente no disponible (HTTP ${status}).`)
    }
  }
}

async function getConReintento5xx(ctx: ContextoScraping, url: string, timeout: number, maxIntentos = 3) {
  let ultimaResp = await ctx.browserContext.request.get(url, { timeout })
  for (let intento = 1; intento < maxIntentos && ultimaResp.status() >= 500; intento++) {
    ctx.log(`Respuesta HTTP ${ultimaResp.status()} desde Valles del Biobío; reintentando (${intento}/${maxIntentos})…`)
    await new Promise((r) => setTimeout(r, intento * 2_500))
    ultimaResp = await ctx.browserContext.request.get(url, { timeout })
  }
  return ultimaResp
}
