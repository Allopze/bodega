import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { extractText, getDocumentProxy } from "unpdf"
import { DIR_DATA } from "../config"
import { parsearFechaHora, parsearMontoCLP, sumarDias } from "../dominio/formatos"
import { normalizarPatente } from "../dominio/patentes"
import type { ContextoScraping, TransitoAdapter } from "./base"
import { registrarDetalle } from "./evidencia"
import { pausaHumana } from "./utilidades"

/**
 * Días después del período en que se siguen leyendo facturas. Ruta Sur factura cerca del
 * día 10 del mes siguiente y cobra algunas pasadas un ciclo más tarde: 65 días cubren ambos.
 */
const DIAS_FACTURACION = 65

interface DocumentoPortal {
  url: string
  folio: string
  tipo: string
  emision: string
  monto: number
}

export interface ResumenFactura {
  folio: string | null
  desde: string | null
  hasta: string | null
  /** Suma de los cargos `TRANSITO…`, sin intereses ni saldo anterior. */
  peajes: number | null
}

/** Lee del PDF oficial el folio, el período facturado y el cargo por tránsitos. */
export function leerResumenFactura(texto: string): ResumenFactura {
  const periodo = /PER[IÍ]ODO DE FACTURACI[OÓ]N\s+(\d{2}-\d{2}-\d{4})\s+al\s+(\d{2}-\d{2}-\d{4})/i.exec(texto)
  const cargos = [...texto.matchAll(/^TRANSITO\w*[ \t]+(-?\$[ \t]*-?[\d.]+)[ \t]*$/gm)].map((m) => parsearMontoCLP(m[1]))
  return {
    folio: /N°\s*(\d+)/.exec(texto)?.[1] ?? null,
    desde: periodo ? (parsearFechaHora(periodo[1])?.slice(0, 10) ?? null) : null,
    hasta: periodo ? (parsearFechaHora(periodo[2])?.slice(0, 10) ?? null) : null,
    peajes: cargos.length && cargos.every((c) => c !== null) ? cargos.reduce<number>((s, c) => s + c!, 0) : null,
  }
}

/** Factura leída completa. Es la evidencia que se sella y lo que se guarda para no volver a pedirla. */
interface FacturaLeida {
  documento: DocumentoPortal
  /** Hash del PDF oficial. */
  pdf: string | null
  resumen: ResumenFactura | null
  filas: FilaPortal[]
}

type FilaPortal = Record<"patente" | "fecha" | "hora" | "puntoCobro" | "categoria" | "monto", string>

class ConsultaLimitadaError extends Error {}

/**
 * Obtiene las pasadas desde "Documentos de cobro" cuando la consulta de tránsitos no está
 * disponible. Cada factura se acepta solo si su detalle está completo (numeración corrida)
 * y suma el cargo `TRANSITO` del PDF; el período se acredita con el que declara ese PDF.
 *
 * Una factura emitida no cambia: las aceptadas se guardan en `dirFacturas` y no se vuelven a
 * pedir al portal, ni en otro mes ni al retomar una consulta interrumpida.
 */
export async function obtenerTransitosDesdeFacturas(
  ctx: ContextoScraping,
  urlDocumentos: string,
  desde: string,
  hasta: string,
  dirFacturas = resolve(DIR_DATA, "facturas", ctx.cuenta.id),
): Promise<TransitoAdapter[]> {
  mkdirSync(dirFacturas, { recursive: true })
  const limite = sumarDias(hasta, DIAS_FACTURACION)
  const documentos = (await listarDocumentos(ctx, urlDocumentos))
    .filter((d) => d.emision >= desde && d.emision <= limite)
    .map((doc) => ({ doc, guardada: recuperar(dirFacturas, doc) }))
  const guardadas = documentos.filter((d) => d.guardada).length
  ctx.log(`Documentos de cobro emitidos entre ${desde} y ${limite}: ${documentos.length} (${guardadas} ya leídos antes).`)

  const pasadas: TransitoAdapter[] = []
  const atrasadas = new Map<string, { n: number; monto: number }>()
  let leidos = 0
  for (const { doc, guardada } of documentos) {
    const factura = guardada ?? (await leerFactura(ctx, doc, dirFacturas))
    if (!factura) continue
    leidos++
    if (factura.filas.length === 0) continue
    const { resumen } = factura
    if (guardada && factura.pdf) copyFileSync(join(dirFacturas, `${doc.folio}.pdf`), join(ctx.dirDescargas, factura.pdf))

    const filas = factura.filas.map((f) => aTransito(f, doc.folio)!)
    const enRango = filas.filter((t) => t.fechaHora.slice(0, 10) >= desde && t.fechaHora.slice(0, 10) <= hasta)
    registrarDetalle(ctx, `Factura ${doc.folio}`, resumen?.desde ?? desde, resumen?.hasta ?? hasta, enRango, JSON.stringify(factura), {
      acreditaPeriodo: Boolean(resumen?.desde && resumen.hasta),
      filasLeidas: filas.length,
      montoPortal: resumen?.peajes ?? undefined,
      montoComparado: sumar(filas),
    })
    for (const t of filas) {
      if (!resumen?.desde || t.fechaHora.slice(0, 10) >= resumen.desde) continue
      const mes = t.fechaHora.slice(0, 7)
      const v = atrasadas.get(mes) ?? { n: 0, monto: 0 }
      atrasadas.set(mes, { n: v.n + 1, monto: v.monto + t.monto })
    }
    ctx.log(`Factura ${doc.folio} (${resumen?.desde ?? "?"} a ${resumen?.hasta ?? "?"}): ${filas.length} pasadas, ${enRango.length} en el período.`)
    pasadas.push(...enRango)
  }
  ctx.registrarControl?.({ unidad: "Facturas", esperados: documentos.length, consultados: leidos })
  for (const [mes, v] of [...atrasadas].sort()) {
    ctx.log(`Cobro atrasado: ${v.n} pasadas de ${mes} por $${v.monto.toLocaleString("es-CL")} vienen en facturas de un período posterior.`)
  }
  return pasadas
}

const sumar = (filas: TransitoAdapter[]) => filas.reduce((s, t) => s + t.monto, 0)

/** Lee la factura en el portal y la guarda si no dejó ningún aviso. `null` si no se pudo leer. */
async function leerFactura(ctxBase: ContextoScraping, doc: DocumentoPortal, dirFacturas: string): Promise<FacturaLeida | null> {
  let conAvisos = false
  const ctx: ContextoScraping = { ...ctxBase, advertir: (m) => { conAvisos = true; ctxBase.advertir(m) } }
  await pausaHumana(4_000, 9_000)
  const filas = await leerDetalle(ctx, doc)
  if (!filas) return null
  if (filas.length === 0 && !esCobro(doc)) {
    const factura = { documento: doc, pdf: null, resumen: null, filas }
    if (!conAvisos) guardar(dirFacturas, factura)
    return factura
  }

  await pausaHumana(1_000, 2_500)
  const datos = await descargarPdf(ctx, doc)
  const leido = datos ? leerResumenFactura(await textoPdf(datos)) : null
  const resumen = leido?.folio === doc.folio ? leido : null
  const pdf = datos && createHash("sha256").update(datos).digest("hex")
  const factura: FacturaLeida = { documento: doc, pdf, resumen, filas }
  if (filas.length === 0) {
    // Una factura solo de intereses no trae pasadas; si cobra peajes, falta su detalle.
    if (!resumen || resumen.peajes) {
      ctx.advertir(`Factura ${doc.folio} por $${doc.monto.toLocaleString("es-CL")} sin detalle de tránsitos en el portal.`)
      return null
    }
  } else if (!resumen?.desde || !resumen.hasta || resumen.peajes === null) {
    ctx.advertir(`Factura ${doc.folio}: el PDF no permite acreditar el período ni el total de peajes.`)
  }
  if (datos) writeFileSync(join(ctx.dirDescargas, pdf!), datos, { mode: 0o600 })
  if (!conAvisos && cuadra(factura)) guardar(dirFacturas, factura, datos!)
  return factura
}

/** El detalle legible suma los peajes del PDF; un documento sin pasadas no tiene qué sumar. */
function cuadra({ documento, resumen, filas }: FacturaLeida): boolean {
  const pasadas = filas.map((f) => aTransito(f, documento.folio))
  return pasadas.every((t) => t !== null) && (filas.length === 0 || sumar(pasadas) === resumen?.peajes)
}

function guardar(dir: string, factura: FacturaLeida, pdf?: Buffer): void {
  const base = join(dir, factura.documento.folio)
  if (pdf) writeFileSync(`${base}.pdf`, pdf, { mode: 0o600 })
  // El JSON se escribe al final y de una vez: si existe, la factura está completa.
  writeFileSync(`${base}.json.tmp`, JSON.stringify(factura), { mode: 0o600 })
  renameSync(`${base}.json.tmp`, `${base}.json`)
}

/** Factura ya aceptada, solo si sigue coincidiendo con lo que muestra el portal. */
function recuperar(dir: string, doc: DocumentoPortal): FacturaLeida | null {
  const base = join(dir, doc.folio)
  try {
    const factura = JSON.parse(readFileSync(`${base}.json`, "utf8")) as FacturaLeida
    const { tipo, emision, monto } = factura.documento
    const vigente = tipo === doc.tipo && emision === doc.emision && monto === doc.monto
    return vigente && cuadra(factura) && (!factura.pdf || existsSync(`${base}.pdf`)) ? factura : null
  } catch {
    return null
  }
}

const esCobro = (doc: DocumentoPortal) => /^FACTURA|^BOLETA/i.test(doc.tipo)

async function listarDocumentos(ctx: ContextoScraping, url: string): Promise<DocumentoPortal[]> {
  await ctx.page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 })
  await ctx.page.waitForSelector("a[href*='detalle-documento']", { state: "attached", timeout: 15_000 }).catch(() => {})
  const filas = await ctx.page.locator("tr:has(a[href*='detalle-documento'])").evaluateAll((trs) =>
    trs.map((tr) => ({
      url: (tr.querySelector("a[href*='detalle-documento']") as HTMLAnchorElement).href,
      celdas: [...tr.querySelectorAll("td")].map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim()),
    })),
  )
  if (filas.length === 0) throw new Error("El portal no mostró documentos de cobro.")
  return filas.map(({ url, celdas }) => {
    const [folio = "", tipo = "", emision = ""] = celdas
    const fecha = parsearFechaHora(emision)?.slice(0, 10)
    const monto = parsearMontoCLP(celdas.find((c) => c.startsWith("$")))
    if (!/^\d+$/.test(folio) || !fecha || monto === null) throw new Error("La lista de documentos de cobro cambió de formato.")
    return { url, folio, tipo, emision: fecha, monto }
  })
}

/** Todas las filas del documento, `[]` si el portal declara que no tiene tránsitos o `null` si no se pudo leer. */
async function leerDetalle(ctx: ContextoScraping, doc: DocumentoPortal): Promise<FilaPortal[] | null> {
  const filas: string[][] = []
  let paginas = 1
  for (let n = 1; n <= paginas; n++) {
    const pagina = await abrirPagina(ctx, doc, n, filas.length + 1)
    if (pagina === "sin_transitos") {
      // Una rebaja sin detalle podría corresponder a peajes: solo se descarta si su glosa es de intereses.
      const glosa = /GLOSA([\s\S]*?)Este documento/i.exec(await ctx.page.locator("body").innerText())?.[1] ?? ""
      if (!esCobro(doc) && !/inter[eé]s/i.test(glosa)) {
        ctx.advertir(`${doc.tipo} ${doc.folio} por $${doc.monto.toLocaleString("es-CL")} sin detalle por patente. Revisar si rebaja peajes.`)
      }
      return []
    }
    if (!pagina) {
      ctx.advertir(`Factura ${doc.folio}: no se pudo leer la página ${n} de ${paginas} del detalle.`)
      return null
    }
    filas.push(...pagina.filas)
    paginas = Math.max(paginas, pagina.ultima)
    if (n % 10 === 0) ctx.log(`Factura ${doc.folio}: página ${n} de ${paginas}…`)
  }
  if (filas.some((f, i) => f.length !== 7 || Number(f[0]) !== i + 1)) {
    ctx.advertir(`Factura ${doc.folio}: el detalle no tiene numeración corrida (${filas.length} filas).`)
    return null
  }
  const leidas = filas.map(([, patente = "", fecha = "", hora = "", puntoCobro = "", categoria = "", monto = ""]) => (
    { patente, fecha, hora, puntoCobro, categoria, monto }))
  const legibles = leidas.filter((f) => aTransito(f, doc.folio))
  if (legibles.length < leidas.length) ctx.advertir(`Factura ${doc.folio}: ${leidas.length - legibles.length} filas ilegibles.`)
  return legibles
}

/**
 * Muestra una página del detalle a un ritmo pausado. Avanza con el botón "siguiente" del portal,
 * que actualiza solo la tabla, y recarga la página únicamente si ese paso no responde.
 */
async function abrirPagina(
  ctx: ContextoScraping, doc: DocumentoPortal, n: number, primeraFila: number,
): Promise<{ filas: string[][]; ultima: number } | "sin_transitos" | null> {
  for (let intento = 1; intento <= 2; intento++) {
    try {
      if (intento > 1) await pausaHumana(10_000, 20_000)
      else if (n > 1) await pausaHumana(2_000, 5_000)
      if (n > 1 && intento === 1) {
        await ctx.page.locator("[wire\\:click^='nextPage(']:visible").first().click({ timeout: 10_000 })
      } else {
        const respuesta = await ctx.page.goto(n > 1 ? `${doc.url}?page=${n}` : doc.url, { waitUntil: "domcontentloaded", timeout: 20_000 })
        const estado = respuesta?.status() ?? 0
        if (estado === 403 || estado === 429) throw new ConsultaLimitadaError(`El portal limitó las consultas (HTTP ${estado}). Se detiene la lectura; las facturas ya leídas quedan guardadas.`)
      }
      const estado = await ctx.page.waitForFunction(
        (primera) => {
          if (/no presenta tr[aá]nsitos asociados/i.test(document.body.innerText)) return "sin_transitos"
          const tabla = [...document.querySelectorAll("table")].filter((t) => /punto de cobro/i.test(t.tHead?.textContent ?? "")).at(-1)
          return Number(tabla?.tBodies[0]?.rows[0]?.cells[0]?.textContent) >= primera ? "tabla" : null
        },
        primeraFila,
        { timeout: 15_000 },
      )
      if ((await estado.jsonValue()) === "sin_transitos") return "sin_transitos"
      const tabla = ctx.page.locator("table", { has: ctx.page.locator("th", { hasText: /punto de cobro/i }) }).last()
      const filas = await tabla.locator("tbody tr").evaluateAll((trs) =>
        trs.map((tr) => [...tr.querySelectorAll("td,th")].map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim())),
      )
      const ultima = await ctx.page.locator("[wire\\:click^='gotoPage(']").evaluateAll((els) =>
        Math.max(1, ...els.map((e) => Number(/gotoPage\((\d+)/.exec(e.getAttribute("wire:click") ?? "")?.[1] ?? 1))),
      )
      return { filas, ultima }
    } catch (err) {
      if (err instanceof ConsultaLimitadaError) throw err
      if (intento === 2) ctx.log(`Detalle sin respuesta: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
    }
  }
  return null
}

function aTransito(raw: FilaPortal, folio: string): TransitoAdapter | null {
  const patente = normalizarPatente(raw.patente)
  const fechaHora = parsearFechaHora(raw.fecha, raw.hora)
  const monto = parsearMontoCLP(raw.monto)
  if (!patente || !fechaHora || !raw.hora || monto === null || !raw.puntoCobro) return null
  return {
    patente, patentePortal: raw.patente, fechaHora, horaInformada: true, puntoCobro: raw.puntoCobro,
    categoria: raw.categoria || null, monto, documento: folio, raw,
  }
}

async function descargarPdf(ctx: ContextoScraping, doc: DocumentoPortal): Promise<Buffer | null> {
  const espera = ctx.page.waitForEvent("download", { timeout: 20_000 }).catch(() => null)
  await ctx.page.locator("button", { hasText: /descargar pdf/i }).first().click({ timeout: 10_000 }).catch(() => {})
  const descarga = await espera
  const ruta = await descarga?.path().catch(() => null)
  if (!ruta) return null
  const datos = readFileSync(ruta)
  if (datos.subarray(0, 5).toString("latin1") === "%PDF-") return datos
  ctx.log(`Factura ${doc.folio}: la descarga no es un PDF.`)
  return null
}

export async function textoPdf(datos: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(datos))
  try {
    return (await extractText(pdf, { mergePages: true })).text
  } finally {
    await pdf.loadingTask.destroy()
  }
}
