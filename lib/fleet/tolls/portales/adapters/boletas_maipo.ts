import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { DIR_DATA } from "../config"
import { cubrePeriodo } from "../dominio/cobertura"
import { fechaEnChile, parsearFechaHora, parsearMontoCLP, sumarDias } from "../dominio/formatos"
import { normalizarPatente } from "../dominio/patentes"
import type { ContextoScraping, TransitoAdapter } from "./base"
import { registrarDetalle } from "./evidencia"
import { textoPdf } from "./facturas_isa"
import { pausaHumana } from "./utilidades"

/** Una boleta puede cubrir dos meses y emitirse casi dos meses después: 95 días alcanzan para ambos casos. */
const DIAS_EMISION = 95
/** Las boletas del mes se emiten entre el día 4 y el 7 del siguiente. Antes del 10, un mes sin boleta no prueba nada. */
const DIAS_ESPERA_CERO = 10
const MAX_PAGINAS = 40
const COLUMNAS = "Patente|Fecha|Hora|Punto Cobro|Sentido|Via|Categoría|Monto"

export interface ContratoMaipo {
  id: string
  /** Número de cliente que aparece en el portal y en el PDF, por ejemplo `0020078023530001`. */
  numero: string
}

interface Documento {
  tipo: string
  folio: string
  emision: string
  urlPdf: string
}

export interface ResumenBoleta {
  folio: string | null
  cliente: string | null
  desde: string | null
  hasta: string | null
  /** Suma de los cargos de peaje, sin intereses, cobranza ni saldo anterior. `null` si algún cargo no se reconoce. */
  peajes: number | null
}

interface BoletaLeida {
  documento: Documento
  resumen: ResumenBoleta
  filas: string[][]
}

const PEAJE = /peaje|tr[aá]nsito/i
const RECARGO = /inter[eé]s|cobranza/i

/** Lee del PDF oficial el cliente, el período y los peajes cobrados. */
export function leerResumenBoleta(texto: string): ResumenBoleta {
  const periodo = /(\d{2}-\d{2}-\d{4}) al (\d{2}-\d{2}-\d{4})\s*Per[ií]odo de Facturaci[oó]n/i.exec(texto)
  const dia = (v: string | undefined) => (v ? (parsearFechaHora(v)?.slice(0, 10) ?? null) : null)
  const bloque = /^CARGOS EXENTOS DE IVA\s*\n([\s\S]*?)^TOTAL EXENTO\s+(-?[\d.]+)\s*$/m.exec(texto)
  const cargos = (bloque?.[1] ?? "").split("\n").filter((l) => l.trim()).map((l) => {
    const m = /^(.*?)\s+(-?[\d.]+)\s*$/.exec(l)
    return { concepto: m?.[1] ?? l, monto: m ? parsearMontoCLP(m[2]) : null }
  })
  const conocidos = cargos.every((c) => c.monto !== null && (PEAJE.test(c.concepto) || RECARGO.test(c.concepto)))
  const cuadra = conocidos && cargos.reduce((s, c) => s + c.monto!, 0) === parsearMontoCLP(bloque?.[2])
  return {
    folio: /N°\s*([\d.]+)/.exec(texto)?.[1]?.replace(/\./g, "") ?? null,
    cliente: /N[uú]mero de Cliente:\s*(\d+)/i.exec(texto)?.[1] ?? null,
    desde: dia(periodo?.[1]),
    hasta: dia(periodo?.[2]),
    peajes: bloque && cuadra ? cargos.filter((c) => !RECARGO.test(c.concepto)).reduce((s, c) => s + c.monto!, 0) : null,
  }
}

const clp = (n: number) => `$${n.toLocaleString("es-CL")}`
const sumar = (filas: TransitoAdapter[]) => filas.reduce((s, t) => s + t.monto, 0)
/** El portal informa los segundos en la consulta de tránsitos, pero no en las boletas. */
const clavePasada = (t: TransitoAdapter) => [t.patente, t.fechaHora.slice(0, 16), t.monto].join("|")

function aTransito(celdas: string[], folio: string): TransitoAdapter | null {
  const [patentePortal = "", fecha = "", hora = "", puntoCobro = "", sentido = "", via = "", categoria = "", valor = ""] = celdas
  const patente = normalizarPatente(patentePortal)
  const fechaHora = /^\d{2}:\d{2}/.test(hora) ? parsearFechaHora(fecha, hora) : null
  const monto = parsearMontoCLP(valor)
  if (celdas.length !== 8 || !patente || !fechaHora || !puntoCobro || monto === null) return null
  return {
    patente, patentePortal, fechaHora, horaInformada: true, puntoCobro, sentido: sentido || null, categoria: categoria || null,
    monto, documento: folio, raw: { patente: patentePortal, fecha, hora, puntoCobro, sentido, via, categoria, monto: valor },
  }
}

/** Un cero informado por la consulta de tránsitos, que en este portal no repite las fechas pedidas. */
export interface CeroInformado {
  etiqueta: string
  desde: string
  hasta: string
  mensaje: string
}

/**
 * Lee las boletas y facturas de Ruta del Maipo para respaldar la consulta de tránsitos.
 *
 * La consulta dice "no posee tránsitos" sin indicar el período, así que por sí sola no acredita
 * un mes en cero. Las boletas traen cliente, período y cada pasada: si ambas fuentes coinciden,
 * el mes queda respaldado, y si la consulta omite pasadas, se toman de la boleta.
 *
 * Una boleta emitida no cambia: las leídas sin avisos se guardan y no se vuelven a pedir.
 */
export class BoletasMaipo {
  private esperadas = 0
  private leidas = 0
  private pendientes: BoletaLeida[] | null = null

  constructor(
    private readonly ctx: ContextoScraping,
    private readonly raiz: string,
    private readonly contratos: ContratoMaipo[],
    private readonly desde: string,
    private readonly hasta: string,
    private readonly hoy = fechaEnChile(),
    private readonly dir = resolve(DIR_DATA, "facturas", ctx.cuenta.id),
  ) {
    mkdirSync(this.dir, { recursive: true })
  }

  /** Cruza la consulta de un contrato con sus boletas y acredita los ceros que ambas confirman. Devuelve fuentes por unir. */
  async respaldar(
    contrato: ContratoMaipo,
    consulta: { noFacturadas: TransitoAdapter[]; facturadas: TransitoAdapter[]; ceros: CeroInformado[] },
  ): Promise<TransitoAdapter[][]> {
    const { ctx, desde, hasta } = this
    let conAvisos = false
    const advertir = (m: string) => { conAvisos = true; ctx.advertir(m) }

    const boletas = await this.leerContrato(contrato, advertir)
    const porClave = new Map<string, TransitoAdapter[]>()
    for (const t of boletas.flatMap((b) => this.enPeriodo(b))) porClave.set(clavePasada(t), [...(porClave.get(clavePasada(t)) ?? []), t])
    const cruzar = (filas: TransitoAdapter[]) => filas.map((t) => {
      const boleta = porClave.get(clavePasada(t))?.shift()
      return boleta ? { ...t, documento: boleta.documento } : t
    })
    const facturadas = cruzar(consulta.facturadas), noFacturadas = cruzar(consulta.noFacturadas)
    const soloBoleta = [...porClave.values()].flat()

    const sinBoleta = facturadas.filter((t) => !t.documento)
    if (sinBoleta.length) advertir(`Contrato ${contrato.numero}: ${sinBoleta.length} pasadas facturadas por ${clp(sumar(sinBoleta))} no aparecen en sus boletas.`)
    if (soloBoleta.length) {
      const periodos = boletas.map((b) => ({ desde: b.resumen.desde ?? "", hasta: b.resumen.hasta ?? "", respaldo: b.documento.folio, nombre: "", filas: 0, descartadas: 0, monto: 0 }))
      const texto = `Contrato ${contrato.numero}: ${soloBoleta.length} pasadas por ${clp(sumar(soloBoleta))} están en sus boletas y no en la consulta de tránsitos`
      if (cubrePeriodo(periodos, desde, hasta)) ctx.log(`${texto}; se toman de las boletas.`)
      else advertir(`${texto}, y las boletas no cubren todo el mes.`)
    } else if (consulta.ceros.length && this.hoy < sumarDias(hasta, DIAS_ESPERA_CERO)) {
      advertir(`Contrato ${contrato.numero}: sin movimientos, pero la boleta del mes aún puede emitirse. Vuelve a consultar desde el ${sumarDias(hasta, DIAS_ESPERA_CERO)}.`)
    } else if (!conAvisos) {
      for (const cero of consulta.ceros) {
        registrarDetalle(ctx, `${cero.etiqueta} · Consulta sin movimientos, confirmada con las boletas`, cero.desde, cero.hasta, [],
          JSON.stringify({ mensaje: cero.mensaje, contrato: contrato.numero, consultado: this.hoy, boletas: boletas.map((b) => b.resumen) }), { ceroExplicito: true })
      }
    }
    return [noFacturadas, facturadas, soloBoleta]
  }

  /** Informa las boletas impagas de clientes que el portal no permite consultar y cierra el control de lectura. */
  async terminar(): Promise<void> {
    const { ctx, desde, hasta } = this
    const visibles = new Set(this.contratos.map((c) => c.numero))
    for (const { documento: d, resumen: r } of await this.leerPendientes()) {
      if (r.cliente && visibles.has(r.cliente)) continue
      if (!r.cliente || !r.desde || !r.hasta || r.peajes === null) {
        ctx.advertir(`No se pudo leer el cliente, el período o los peajes de la boleta ${d.folio}, pendiente de pago.`)
        continue
      }
      const delMes = r.desde <= hasta && r.hasta >= desde
      if (delMes && r.peajes > 0) {
        ctx.advertir(`La boleta ${d.folio} cobra ${clp(r.peajes)} en peajes al cliente ${r.cliente}, que no aparece en el portal. Falta su detalle.`)
        continue
      }
      ctx.log(`El cliente ${r.cliente} no aparece en el portal. Su boleta ${d.folio} (${r.desde} a ${r.hasta}) cobra ${clp(r.peajes)} en peajes` +
        (delMes ? "." : "; no se puede saber si tuvo pasadas en este mes."))
      registrarDetalle(ctx, `Boleta ${d.folio} · cliente ${r.cliente}, no visible en el portal`, r.desde, r.hasta, [], JSON.stringify({ documento: d, resumen: r }), { acreditaPeriodo: false })
    }
    ctx.registrarControl?.({ unidad: "Boletas", esperados: this.esperadas, consultados: this.leidas })
  }

  private enPeriodo(b: BoletaLeida): TransitoAdapter[] {
    return b.filas.map((f) => aTransito(f, b.documento.folio)!)
      .filter((t) => t.fechaHora.slice(0, 10) >= this.desde && t.fechaHora.slice(0, 10) <= this.hasta)
  }

  private async leerContrato(contrato: ContratoMaipo, advertir: (m: string) => void): Promise<BoletaLeida[]> {
    const pendientes = (await this.leerPendientes()).filter((p) => p.resumen.cliente === contrato.numero).map((p) => p.documento)
    const listados = await this.listar(contrato, advertir)
    const limite = sumarDias(this.hasta, DIAS_EMISION)
    const documentos = [...listados, ...pendientes.filter((p) => !listados.some((d) => d.folio === p.folio))]
      .filter((d) => d.emision >= this.desde && d.emision <= limite)
    this.esperadas += documentos.length

    const boletas: BoletaLeida[] = []
    for (const d of documentos) {
      const boleta = await this.leerBoleta(d, contrato, advertir)
      if (!boleta) continue
      this.leidas++
      boletas.push(boleta)
      const { resumen: r } = boleta, enRango = this.enPeriodo(boleta), total = sumar(boleta.filas.map((f) => aTransito(f, d.folio)!))
      registrarDetalle(this.ctx, `Boleta ${d.folio} · contrato ${contrato.numero}`, r.desde!, r.hasta!, enRango, JSON.stringify(boleta), {
        filasLeidas: boleta.filas.length, montoPortal: r.peajes!, montoComparado: total,
      })
      this.ctx.log(`Boleta ${d.folio} (${r.desde} a ${r.hasta}): ${boleta.filas.length} pasadas por ${clp(r.peajes!)}, ${enRango.length} en el período.`)
    }
    if (!documentos.length) this.ctx.log(`Contrato ${contrato.numero}: sin boletas emitidas entre ${this.desde} y ${limite < this.hoy ? limite : this.hoy}.`)
    return boletas
  }

  /** Boletas del contrato, de la más nueva a la más antigua, hasta pasar el inicio del mes. */
  private async listar(contrato: ContratoMaipo, advertir: (m: string) => void): Promise<Documento[]> {
    const { page } = this.ctx
    const url = `${this.raiz}/privado/pago-de-documentos/ver-todos-los-documentos`
    await pausaHumana(1_000, 2_500)
    await this.abrir(url)
    const selector = page.locator("#convenioID")
    if ((await selector.inputValue({ timeout: 15_000 })) !== contrato.id) {
      const navegacion = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => null)
      await selector.selectOption(contrato.id, { timeout: 5_000 })
      await navegacion
      if (!page.url().includes("ver-todos-los-documentos")) await this.abrir(url)
      if ((await selector.inputValue({ timeout: 15_000 })) !== contrato.id) throw new Error(`No se pudo elegir el contrato ${contrato.numero} para leer sus boletas.`)
    }

    const documentos: Documento[] = []
    for (let n = 1; n <= MAX_PAGINAS; n++) {
      const enlaces = await page.locator("#documentos_emitidos tbody a[href*='/descarga/']").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))
      if (!enlaces.length) {
        if (n === 1 && /no posee documentos asociados/i.test(await page.locator("body").innerText())) return []
        throw new Error("Ruta del Maipo no mostró la lista de boletas.")
      }
      documentos.push(...enlaces.map(leerEnlace))
      if (documentos.at(-1)!.emision < this.desde) break
      const siguiente = page.locator("[wire\\:click^='nextPage(']:visible").first()
      if (!(await siguiente.count())) break
      await pausaHumana(1_500, 3_000)
      await siguiente.click({ timeout: 10_000 })
      await page.waitForFunction((previo) => {
        const a = document.querySelector<HTMLAnchorElement>("#documentos_emitidos tbody a[href*='/descarga/']")
        return a && a.href !== previo
      }, enlaces[0]!, { timeout: 15_000 })
    }
    if (documentos.some((d, i) => i > 0 && d.emision > documentos[i - 1]!.emision)) advertir(`Contrato ${contrato.numero}: la lista de boletas no viene ordenada por fecha; puede faltar alguna.`)
    return documentos
  }

  private async leerBoleta(d: Documento, contrato: ContratoMaipo, advertir: (m: string) => void): Promise<BoletaLeida | null> {
    const guardada = this.recuperar(d)
    if (guardada) return guardada
    const resumen = await this.leerPdf(d)
    if (!resumen?.desde || !resumen.hasta || resumen.peajes === null) {
      advertir(`Boleta ${d.folio}: el PDF no permite leer el período o el total de peajes.`)
      return null
    }
    if (resumen.cliente !== contrato.numero) {
      advertir(`Boleta ${d.folio}: el PDF es del cliente ${resumen.cliente ?? "sin número"} y no del contrato ${contrato.numero}.`)
      return null
    }
    const filas = resumen.peajes === 0 ? [] : await this.leerDetalle(d)
    const pasadas = filas?.map((f) => aTransito(f, d.folio))
    if (!pasadas || pasadas.some((t) => t === null) || sumar(pasadas as TransitoAdapter[]) !== resumen.peajes) {
      advertir(`Boleta ${d.folio}: el detalle ${pasadas ? "no suma los" : "no se pudo leer; faltan"} ${clp(resumen.peajes)} en peajes del PDF.`)
      return null
    }
    const boleta: BoletaLeida = { documento: d, resumen, filas: filas! }
    // El JSON se escribe al final y de una vez: si existe, la boleta está completa.
    const base = join(this.dir, `${d.tipo}-${d.folio}.json`)
    writeFileSync(`${base}.tmp`, JSON.stringify(boleta), { mode: 0o600 })
    renameSync(`${base}.tmp`, base)
    return boleta
  }

  private recuperar(d: Documento): BoletaLeida | null {
    const ruta = join(this.dir, `${d.tipo}-${d.folio}.json`)
    if (!existsSync(ruta)) return null
    try {
      const b = JSON.parse(readFileSync(ruta, "utf8")) as BoletaLeida
      return b.documento.urlPdf === d.urlPdf && b.resumen.peajes !== null ? b : null
    } catch {
      return null
    }
  }

  /** Boletas impagas que el resumen muestra para toda la cuenta, sea cual sea el contrato elegido. */
  private async leerPendientes(): Promise<BoletaLeida[]> {
    if (this.pendientes) return this.pendientes
    await this.abrir(`${this.raiz}/privado/resumen-cuenta`)
    const enlaces = await this.ctx.page.locator("a[href*='/consultar-boleta/descarga/']").evaluateAll((as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).href))])
    this.pendientes = []
    for (const documento of enlaces.map(leerEnlace)) {
      this.pendientes.push({ documento, filas: [], resumen: (await this.leerPdf(documento)) ?? { folio: documento.folio, cliente: null, desde: null, hasta: null, peajes: null } })
    }
    return this.pendientes
  }

  private async leerPdf(d: Documento): Promise<ResumenBoleta | null> {
    await pausaHumana(1_000, 2_500)
    const respuesta = await this.ctx.browserContext.request.get(d.urlPdf, { timeout: 30_000 })
    const datos = respuesta.ok() ? await respuesta.body() : Buffer.alloc(0)
    if (datos.subarray(0, 5).toString("latin1") !== "%PDF-") return null
    writeFileSync(join(this.dir, `${d.tipo}-${d.folio}.pdf`), datos, { mode: 0o600 })
    const resumen = leerResumenBoleta(await textoPdf(datos))
    return resumen.folio === d.folio ? resumen : null
  }

  private async leerDetalle(d: Documento): Promise<string[][] | null> {
    const { page } = this.ctx
    await pausaHumana(1_500, 3_500)
    await this.abrir(`${this.raiz}/privado/pago-de-documentos/detalle-documento/${d.tipo}/${d.folio}`)
    const tabla = page.locator("table", { has: page.locator("th", { hasText: /punto cobro/i }) }).last()
    if (!await tabla.locator("tbody tr").first().waitFor({ state: "attached", timeout: 20_000 }).then(() => true, () => false)) return null
    if (!(await page.locator("body").innerText()).includes(d.folio)) return null
    const filas = await tabla.locator("tr").evaluateAll((trs) =>
      trs.map((tr) => [...tr.querySelectorAll("td,th")].map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())))
    return filas[0]?.join("|") === COLUMNAS ? filas.slice(1) : null
  }

  private async abrir(url: string): Promise<void> {
    const respuesta = await this.ctx.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 })
    const estado = respuesta?.status() ?? 0
    if (estado === 403 || estado === 429) throw new Error(`Ruta del Maipo limitó las consultas (HTTP ${estado}). Se detiene la lectura; las boletas ya leídas quedan guardadas.`)
    if (estado >= 400) throw new Error(`Ruta del Maipo respondió HTTP ${estado} al abrir ${new URL(url).pathname}.`)
  }
}

/** Enlace oficial al PDF: `/consultar-boleta/descarga/BE/42383789/06-10-2026/3663200`. */
function leerEnlace(url: string): Documento {
  const m = /\/descarga\/([A-Z]+)\/(\d+)\/(\d{2}-\d{2}-\d{4})\//.exec(url)
  const emision = m && parsearFechaHora(m[3])?.slice(0, 10)
  if (!m || !emision) throw new Error("Ruta del Maipo cambió los enlaces de sus boletas.")
  return { tipo: m[1]!, folio: m[2]!, emision, urlPdf: url }
}
