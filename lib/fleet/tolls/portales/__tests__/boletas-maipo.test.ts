import { mkdtempSync, rmSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser } from "patchright"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { ContextoScraping, TransitoAdapter } from "../adapters/base"
import { BoletasMaipo, leerResumenBoleta, type CeroInformado } from "../adapters/boletas_maipo"
import { unirFuentes } from "../adapters/utilidades"
import type { ControlCobertura, FuentePeaje } from "../dominio/cobertura"
import { crearPdf } from "./pdf"
import { conNavegador } from "./navegador"

const RNUT = { id: "1", numero: "0020000000000001" }, COMERCIAL = { id: "2", numero: "01300000000001" }
const OCULTO = "01300000000002"
let browser: Browser, servidor: Server, raiz = "", dir = ""

interface Boleta { folio: string; contrato: string; emision: string; periodo: [string, string]; cargos: [string, string][]; filas?: string[][] }
let boletas: Boleta[] = [], pendientes: string[] = [], elegido = "1", visitas: string[] = []

const enlace = (b: Boleta) => `/consultar-boleta/descarga/BE/${b.folio}/${b.emision}/100`
const total = (b: Boleta) => b.cargos.reduce((s, [, m]) => s + Number(m.replace(/\./g, "")), 0).toLocaleString("es-CL")
const pdf = (b: Boleta) => crearPdf([
  `${b.periodo[0]} al ${b.periodo[1]}Periodo de Facturación`, "Saldo Anterior 9.999", "CARGOS EXENTOS DE IVA", ...b.cargos.map(([c, m]) => `${c} ${m}`),
  `TOTAL EXENTO ${total(b)}`, "BOLETA NO AFECTA O EXENTA", `N° ${b.folio}`, `Número de Cliente: ${b.contrato}`, "$ 0",
])

function pagina(ruta: string): string {
  const selector = `<form action="/privado/cambio-convenio" method="post"><select name="convenioID" id="convenioID" onchange="this.form.submit()">
    ${[RNUT, COMERCIAL].map((c) => `<option value="${c.id}" ${c.id === elegido ? "selected" : ""}>${c.numero} - CUENTA</option>`).join("")}</select></form>`
  if (ruta.includes("resumen-cuenta")) return selector + pendientes.map((f) => `<a href="${enlace(boletas.find((b) => b.folio === f)!)}">BE ${f}</a>`).join("")
  if (ruta.includes("detalle-documento")) {
    const b = boletas.find((x) => ruta.endsWith(x.folio))!
    const tabla = `<p>Boleta Electrónica: ${b.folio}</p><table><thead><tr>${["Patente", "Fecha", "Hora", "Punto Cobro", "Sentido", "Via", "Categoría", "Monto"].map((c) => `<th>${c}</th>`).join("")}</tr></thead>
      <tbody>${(b.filas ?? []).map((f) => `<tr>${f.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`
    return `${selector}<main></main><script>setTimeout(() => { document.querySelector("main").innerHTML = ${JSON.stringify(tabla)} }, 100)</script>`
  }
  const numero = elegido === "1" ? RNUT.numero : COMERCIAL.numero
  const suyas = boletas.filter((b) => b.contrato === numero && !pendientes.includes(b.folio))
  if (!suyas.length) return `${selector}<table id="documentos_emitidos"><tbody></tbody></table><p>No posee documentos asociados a la búsqueda.</p>`
  const filas = suyas.map((b) => `<tr><td>1</td><td><a href="${enlace(b)}">${b.folio}</a></td></tr>`)
  const paginas = Array.from({ length: Math.ceil(filas.length / 2) }, (_, i) => filas.slice(i * 2, i * 2 + 2).join(""))
  return `${selector}<table id="documentos_emitidos"><tbody>${paginas[0]}</tbody></table>${paginas.length > 1 ? `<button wire:click="nextPage('page')" onclick="siguiente(this)">›</button>` : ""}
    <script>const paginas = ${JSON.stringify(paginas)}; let n = 0
      function siguiente(b) { document.querySelector("tbody").innerHTML = paginas[++n]; if (n === paginas.length - 1) b.remove() }</script>`
}

beforeAll(async () => {
  if (conNavegador) browser = await chromium.launch({ headless: true })
  servidor = createServer((req, res) => {
    const ruta = req.url!
    if (req.method === "POST") {
      let cuerpo = ""
      req.on("data", (d) => { cuerpo += d }).on("end", () => { elegido = new URLSearchParams(cuerpo).get("convenioID")!; res.writeHead(302, { location: req.headers.referer! }).end() })
      return
    }
    if (/descarga|detalle/.test(ruta)) visitas.push(ruta.includes("descarga") ? `pdf ${ruta.split("/")[4]}` : `detalle ${ruta.split("/").at(-1)}`)
    if (ruta.includes("/descarga/")) return void res.writeHead(200, { "content-type": "application/pdf" }).end(pdf(boletas.find((b) => ruta === enlace(b))!))
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><body>${pagina(ruta)}</body>`)
  })
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r))
  raiz = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
})
afterAll(async () => {
  await browser?.close()
  await new Promise((r) => servidor.close(r))
})
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boletas-maipo-"))
  vi.stubEnv("PEAJES_RITMO", "0.001")
  boletas = []; pendientes = []; elegido = "1"; visitas = []
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

const cero = (etiqueta: string): CeroInformado => ({ etiqueta, desde: "2026-09-01", hasta: "2026-09-30", mensaje: "No posee tránsitos" })
/** Pasada como la entrega la consulta de tránsitos: con segundos y con el nombre de la plaza. */
const pasada = (patente: string, fechaHora: string, monto: number): TransitoAdapter =>
  ({ patente, fechaHora, horaInformada: true, puntoCobro: "Quinta", monto, documento: null, raw: {} })
const filaBoleta = (patente: string, fecha: string, hora: string, monto: string) => [patente, fecha, hora, "RDM-QTA PP2SN", "Sur - Norte", "0", "2", monto]

type Consulta = Partial<Record<"noFacturadas" | "facturadas", TransitoAdapter[]>> & { ceros?: CeroInformado[] }
async function respaldar(consultas: [typeof RNUT, Consulta][], hoy = "2026-12-22") {
  const browserContext = await browser.newContext()
  const avisos: string[] = [], logs: string[] = [], fuentes: FuentePeaje[] = [], controles: ControlCobertura[] = []
  const ctx = {
    cuenta: { id: "c" }, page: await browserContext.newPage(), browserContext, dirDescargas: dir, sesion: {},
    log: (m: string) => logs.push(m), advertir: (m: string) => avisos.push(m),
    registrarFuente: (f: FuentePeaje) => fuentes.push(f), registrarControl: (c: ControlCobertura) => controles.push(c),
  } as unknown as ContextoScraping
  try {
    const lector = new BoletasMaipo(ctx, raiz, [RNUT, COMERCIAL], "2026-09-01", "2026-09-30", hoy, join(dir, "facturas"))
    const partes: TransitoAdapter[][] = []
    for (const [contrato, c] of consultas) partes.push(...await lector.respaldar(contrato, { noFacturadas: [], facturadas: [], ceros: [], ...c }))
    await lector.terminar()
    return { pasadas: unirFuentes(partes).unicos, avisos, logs, fuentes, controles }
  } finally {
    await browserContext.close()
  }
}

/** Boleta de dos meses, como la real de agosto y septiembre. */
const bimestral = (): Boleta => ({
  folio: "42383789", contrato: COMERCIAL.numero, emision: "06-10-2026", periodo: ["01-08-2026", "30-09-2026"],
  cargos: [["Peajes Interurbanos TAG del Período", "8.500"], ["Intereses Exentos", "83"]],
  filas: [filaBoleta("AAAA11", "16-09-2026", "14:41", "3.800"), filaBoleta("AAAA11", "15-09-2026", "11:04", "3.800"), filaBoleta("BBBB22", "20-08-2026", "16:31", "900")],
})

describe.skipIf(!conNavegador)("boletas de Ruta del Maipo (Chromium real, portal local)", () => {
  it("cruza las pasadas con su boleta sin duplicarlas y acredita el contrato en cero", async () => {
    boletas = [bimestral()]
    const consultas: [typeof RNUT, Consulta][] = [
      [RNUT, { ceros: [cero("Contrato 1 · no facturados"), cero("Contrato 1 · facturados")] }],
      [COMERCIAL, { facturadas: [pasada("AAAA11", "2026-09-15T11:04:49", 3800), pasada("AAAA11", "2026-09-16T14:41:41", 3800)], ceros: [cero("Contrato 2 · no facturados")] }],
    ]
    const r = await respaldar(consultas)
    expect(r.avisos).toEqual([])
    expect(r.pasadas.map((t) => [t.fechaHora, t.puntoCobro, t.documento])).toEqual([
      ["2026-09-15T11:04:49", "Quinta", "42383789"], ["2026-09-16T14:41:41", "Quinta", "42383789"]])
    expect(r.fuentes.filter((f) => f.ceroExplicito).map((f) => f.nombre.split(" · Consulta")[0])).toEqual(["Contrato 1 · no facturados", "Contrato 1 · facturados", "Contrato 2 · no facturados"])
    expect(r.fuentes.find((f) => f.nombre.startsWith("Boleta"))).toMatchObject({ filas: 2, filasLeidas: 3, montoPortal: 8500, cuadratura: "cuadra", desde: "2026-08-01", hasta: "2026-09-30" })
    expect(r.controles).toEqual([{ unidad: "Boletas", esperados: 1, consultados: 1 }])
    expect(visitas).toEqual(["pdf 42383789", "detalle 42383789"])

    visitas = []
    expect((await respaldar(consultas)).pasadas).toEqual(r.pasadas)
    expect(visitas).toEqual([])
  }, 30_000)

  it("toma de la boleta las pasadas que la consulta no muestra y recorre la lista hasta el mes pedido", async () => {
    const otra = (folio: string, emision: string, periodo: [string, string]): Boleta => ({ folio, contrato: COMERCIAL.numero, emision, periodo, cargos: [["Intereses Exentos", "10"]] })
    boletas = [otra("900", "06-12-2026", ["01-11-2026", "30-11-2026"]), otra("901", "06-11-2026", ["01-10-2026", "31-10-2026"]), bimestral(), otra("902", "06-08-2026", ["01-07-2026", "31-07-2026"]), otra("903", "06-07-2026", ["01-06-2026", "30-06-2026"])]
    const r = await respaldar([[COMERCIAL, { ceros: [cero("Contrato 2 · facturados")] }]])
    expect(r.avisos).toEqual([])
    expect(r.pasadas.map((t) => [t.fechaHora, t.monto, t.documento, t.sentido])).toEqual([
      ["2026-09-16T14:41:00", 3800, "42383789", "Sur - Norte"], ["2026-09-15T11:04:00", 3800, "42383789", "Sur - Norte"]])
    expect(r.fuentes.some((f) => f.ceroExplicito)).toBe(false)
    expect(r.controles).toEqual([{ unidad: "Boletas", esperados: 3, consultados: 3 }])
    expect(visitas.filter((v) => v.startsWith("detalle"))).toEqual(["detalle 42383789"])
  }, 30_000)

  it("informa al cliente que el portal no muestra y solo bloquea si cobra peajes del mes", async () => {
    const oculta = (periodo: [string, string], cargos: [string, string][]): Boleta => ({ folio: "44023329", contrato: OCULTO, emision: "22-12-2026", periodo, cargos })
    boletas = [oculta(["01-10-2026", "31-10-2026"], [["Intereses Exentos", "161"]])]
    pendientes = ["44023329"]
    const otroMes = await respaldar([[RNUT, { ceros: [cero("Contrato 1 · facturados")] }]])
    expect(otroMes.avisos).toEqual([])
    expect(otroMes.logs.join("\n")).toContain(`El cliente ${OCULTO} no aparece en el portal. Su boleta 44023329 (2026-10-01 a 2026-10-31) cobra $0 en peajes; no se puede saber`)
    expect(otroMes.fuentes.at(-1)).toMatchObject({ nombre: `Boleta 44023329 · cliente ${OCULTO}, no visible en el portal`, acreditaPeriodo: false, filas: 0 })

    boletas = [oculta(["01-09-2026", "30-09-2026"], [["Peajes Interurbanos TAG del Período", "3.800"]])]
    expect((await respaldar([[RNUT, { ceros: [cero("Contrato 1 · facturados")] }]])).avisos).toEqual([
      `La boleta 44023329 cobra $3.800 en peajes al cliente ${OCULTO}, que no aparece en el portal. Falta su detalle.`])
  }, 30_000)

  it("no acredita el cero si la boleta no cuadra, si aún puede emitirse o si falta una pasada facturada", async () => {
    boletas = [{ ...bimestral(), filas: bimestral().filas!.slice(1) }]
    const ceros = [cero("Contrato 2 · facturados")]
    const descuadre = await respaldar([[COMERCIAL, { ceros }]])
    expect(descuadre.avisos).toEqual(["Boleta 42383789: el detalle no suma los $8.500 en peajes del PDF."])
    boletas = []
    const temprano = await respaldar([[COMERCIAL, { ceros }]], "2026-10-03")
    expect(temprano.avisos).toEqual([expect.stringContaining("aún puede emitirse. Vuelve a consultar desde el 2026-10-10")])
    const sinBoleta = await respaldar([[COMERCIAL, { facturadas: [pasada("AAAA11", "2026-09-15T11:04:49", 3800)], ceros }]])
    expect(sinBoleta.avisos).toEqual([expect.stringContaining("1 pasadas facturadas por $3.800 no aparecen en sus boletas")])
    for (const r of [descuadre, temprano, sinBoleta]) expect(r.fuentes.some((f) => f.ceroExplicito)).toBe(false)
  }, 30_000)

  it("no da por leído un PDF con un cargo desconocido o un total que no suma", () => {
    const texto = (cargo: string, suma: string) => `01-10-2026 al 31-10-2026Periodo de Facturación\nCARGOS EXENTOS DE IVA\nPeajes Interurbanos TAG del Período 1.000\n${cargo}\nTOTAL EXENTO ${suma}\nN° 44.023.329\nNúmero de Cliente: 0130\n`
    expect(leerResumenBoleta(texto("Intereses Exentos 161", "1.161"))).toEqual({ folio: "44023329", cliente: "0130", desde: "2026-10-01", hasta: "2026-10-31", peajes: 1000 })
    expect(leerResumenBoleta(texto("Gastos Cobranza 161", "1.161")).peajes).toBe(1000)
    expect(leerResumenBoleta(texto("Ajuste especial 161", "1.161")).peajes).toBeNull()
    expect(leerResumenBoleta(texto("Intereses Exentos 161", "2.000")).peajes).toBeNull()
  })
})
