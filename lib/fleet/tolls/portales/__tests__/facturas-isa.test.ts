import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser } from "patchright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { ContextoScraping, TransitoAdapter } from "../adapters/base"
import { leerResumenFactura, obtenerTransitosDesdeFacturas } from "../adapters/facturas_isa"
import type { ControlCobertura, FuentePeaje } from "../dominio/cobertura"
import { crearPdf } from "./pdf"
import { conNavegador } from "./navegador"

/** Portal ficticio de "Documentos de cobro" servido sin red. */
const PORTAL = "https://portal.test/privado/"
let browser: Browser
const carpetas: string[] = []

beforeAll(async () => {
  if (conNavegador) browser = await chromium.launch({ headless: true })
})
afterAll(async () => {
  await browser?.close()
  for (const c of carpetas) rmSync(c, { recursive: true, force: true })
})

interface Documento {
  folio: string
  tipo?: string
  emision: string
  monto: string
  paginas: string[][]
  /** Texto cuando el documento no trae tabla. */
  sinTabla?: string
  pdf?: string[]
}

const fila = (n: number, patente: string, fecha: string, monto: string) =>
  `<tr><td>${n}</td><td>${patente}</td><td>${fecha}</td><td>10:00:0${n}</td><td>Plaza Uno TRONCAL</td><td>Camión de 2 ejes</td><td>${monto}</td></tr>`

const pdfFactura = (folio: string, transito: string) => [
  "FACTURA NO AFECTA O", "EXENTA ELECTRÓNICA", `N°${folio}`, "PERÍODO DE FACTURACIÓN 01-11-2026 al 30-11-2026",
  "INTERESES_POR_MORA $ 50", `TRANSITO $ ${transito}`, "Saldo Anterior $9.999",
]

function carpeta(): string {
  const dir = mkdtempSync(join(tmpdir(), "peajes-fact-"))
  carpetas.push(dir)
  return dir
}

interface OpcionesLectura { dirFacturas?: string; siguienteRoto?: boolean; limitarDesdePagina?: number }

async function leer(documentos: Documento[], { dirFacturas = carpeta(), ...portal }: OpcionesLectura = {}) {
  const dirDescargas = carpeta()
  const visitas: string[] = []
  const browserContext = await browser.newContext({ acceptDownloads: true })
  await browserContext.route("**/*", (ruta) => {
    const url = new URL(ruta.request().url())
    const doc = documentos.find((d) => url.pathname.endsWith(`/detalle-documento/${d.folio}`))
    const pagina = Number(url.searchParams.get("page") ?? 1)
    if (doc) visitas.push(`${doc.folio}:${pagina}`)
    if (doc && pagina >= (portal.limitarDesdePagina ?? Infinity)) return ruta.fulfill({ status: 429, body: "Too Many Requests" })
    const cuerpo = doc ? detalle(doc, pagina, portal.siguienteRoto) : listado(documentos)
    return ruta.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><body>${cuerpo}</body>` })
  })
  const logs: string[] = [], avisos: string[] = [], fuentes: FuentePeaje[] = [], controles: ControlCobertura[] = []
  const ctx: ContextoScraping = {
    cuenta: { id: "cta", concesionaria: "ruta_sur", nombre: "Prueba" },
    page: await browserContext.newPage(), browserContext, dirDescargas, sesion: {},
    log: (m) => logs.push(m),
    advertir: (m) => avisos.push(m),
    registrarFuente: (f) => fuentes.push(f),
    registrarControl: (c) => controles.push(c),
    guardarEvidencia: async () => null,
  }
  try {
    const pasadas: TransitoAdapter[] = await obtenerTransitosDesdeFacturas(ctx, `${PORTAL}documentos`, "2026-11-01", "2026-11-30", dirFacturas)
    return { pasadas, logs, avisos, fuentes, controles, visitas, dirDescargas }
  } finally {
    await browserContext.close()
  }
}

const listado = (docs: Documento[]) => `<table><tbody>${docs.map((d) =>
  `<tr><td><a href="${PORTAL}detalle-documento/${d.folio}">${d.folio}</a></td><td>${d.tipo ?? "FACTURA_EXENTA"}</td><td>${d.emision}</td>
   <td>04-01-2027</td><td></td><td>PENDIENTE_PAGO</td><td>${d.monto}</td><td><a href="${PORTAL}detalle-documento/${d.folio}">Ver detalle</a></td></tr>`).join("")}</tbody></table>`

/** Como el portal real: "siguiente" cambia la tabla sin recargar y `?page=` abre una página directa. */
function detalle(d: Documento, pagina: number, siguienteRoto = false): string {
  const pdf = `data:application/pdf;base64,${crearPdf(d.pdf ?? []).toString("base64")}`
  const boton = `<button onclick="const a=document.createElement('a');a.download='f.pdf';a.href='${pdf}';a.click()">Descargar PDF</button>`
  if (d.sinTabla) return `<p>Preguntas sobre intereses</p><p>${d.sinTabla}</p><p>Este documento no presenta tránsitos asociados.</p>${boton}`
  const paginas = d.paginas.map((_, i) => `<button wire:click="gotoPage(${i + 1}, 'page')">${i + 1}</button>`).join("")
  return `<table><tr><td>Datos</td></tr></table>
    <table><thead><tr><th>#</th><th>Patente</th><th>Fecha</th><th>Hora</th><th>Punto de cobro</th><th>Categoría</th><th>Monto</th></tr></thead>
    <tbody id="filas">${(d.paginas[pagina - 1] ?? []).join("")}</tbody></table>${paginas}${boton}
    <button wire:click="nextPage('page')" onclick="siguiente()">›</button>
    <script>const paginas = ${JSON.stringify(d.paginas.map((p) => p.join("")))}; let actual = ${pagina - 1}
      function siguiente() { ${siguienteRoto ? "return" : 'document.getElementById("filas").innerHTML = paginas[++actual]'} }</script>`
}

const completa: Documento = {
  folio: "1001", emision: "10-12-2026", monto: "$14.350",
  paginas: [
    [fila(1, "AAAA11", "02-11-2026", "10.800"), fila(2, "AAAA11", "30-10-2026", "2.700")],
    [fila(3, "BBBB22", "30-11-2026", "800")],
  ],
  pdf: pdfFactura("1001", "14.300"),
}

describe.skipIf(!conNavegador)("facturas de ISA Vías (Chromium real, sin red)", () => {
  it("lee todas las páginas, filtra por fecha de pasada y acredita el período con el PDF", async () => {
    const r = await leer([
      completa,
      { folio: "3001", tipo: "NOTA_CREDITO", emision: "17-11-2026", monto: "$199", paginas: [], sinTabla: "Glosa Correccion intereses 202610" },
      { folio: "9001", emision: "10-10-2026", monto: "$1", paginas: [[fila(1, "AAAA11", "01-09-2026", "1")]] },
    ])
    expect(r.avisos).toEqual([])
    expect(r.pasadas.map((t) => [t.patente, t.fechaHora, t.monto, t.documento])).toEqual([
      ["AAAA11", "2026-11-02T10:00:01", 10800, "1001"],
      ["BBBB22", "2026-11-30T10:00:03", 800, "1001"],
    ])
    expect(r.fuentes).toHaveLength(1)
    expect(r.fuentes[0]).toMatchObject({
      desde: "2026-11-01", hasta: "2026-11-30", acreditaPeriodo: true, cuadratura: "cuadra",
      filas: 2, filasLeidas: 3, monto: 11600, montoPortal: 14300, montoComparado: 14300,
    })
    expect(r.controles).toEqual([{ unidad: "Facturas", esperados: 2, consultados: 2 }])
    expect(r.logs.some((m) => m.includes("Cobro atrasado: 1 pasadas de 2026-10 por $2.700"))).toBe(true)
    expect(r.visitas).toEqual(["1001:1", "3001:1"])
  })

  it("no vuelve a pedir una factura aceptada y repite la que cambió en el portal", async () => {
    const dirFacturas = carpeta()
    const primera = await leer([completa], { dirFacturas })
    const segunda = await leer([completa], { dirFacturas })
    expect(segunda.visitas).toEqual([])
    expect(segunda.pasadas).toEqual(primera.pasadas)
    expect(segunda.fuentes).toEqual(primera.fuentes)
    expect(segunda.controles).toEqual(primera.controles)
    const { pdf } = JSON.parse(readFileSync(join(segunda.dirDescargas, segunda.fuentes[0]!.respaldo), "utf8")) as { pdf: string }
    expect(readFileSync(join(segunda.dirDescargas, pdf)).subarray(0, 5).toString()).toBe("%PDF-")
    expect((await leer([{ ...completa, monto: "$99.999" }], { dirFacturas })).visitas).toEqual(["1001:1"])
  })

  it("no guarda una factura con avisos", async () => {
    const dirFacturas = carpeta()
    await leer([{ ...completa, pdf: pdfFactura("1001", "20.000") }], { dirFacturas })
    expect((await leer([completa], { dirFacturas })).visitas).toEqual(["1001:1"])
  })

  it("se detiene si el portal limita las consultas y conserva lo ya leído", async () => {
    const dirFacturas = carpeta()
    const corta: Documento = { folio: "1000", emision: "10-12-2026", monto: "$800", paginas: [[fila(1, "AAAA11", "03-11-2026", "800")]], pdf: pdfFactura("1000", "800") }
    await expect(leer([corta, completa], { dirFacturas, siguienteRoto: true, limitarDesdePagina: 2 })).rejects.toThrow("HTTP 429")
    expect((await leer([corta, completa], { dirFacturas })).visitas).toEqual(["1001:1"])
  }, 40_000)

  it("no acepta una factura cuyo detalle no suma los peajes del PDF", async () => {
    const r = await leer([{ ...completa, pdf: pdfFactura("1001", "20.000") }])
    expect(r.avisos).toEqual(["La suma del detalle de Factura 1001 difiere del total de peajes del portal."])
  })

  it("no da por leída una factura con filas faltantes", async () => {
    const r = await leer([{ ...completa, paginas: [completa.paginas[0]!, [fila(4, "BBBB22", "30-11-2026", "800")]] }])
    expect(r.pasadas).toEqual([])
    expect(r.avisos[0]).toContain("numeración corrida")
    expect(r.controles).toEqual([{ unidad: "Facturas", esperados: 1, consultados: 0 }])
  })

  it("no acredita el período con el PDF de otro documento y avisa rebajas que no son de intereses", async () => {
    const r = await leer([
      { ...completa, pdf: pdfFactura("9999", "14.300") },
      { folio: "3002", tipo: "NOTA_CREDITO", emision: "17-11-2026", monto: "$5.000", paginas: [], sinTabla: "Glosa Anulación de pasadas" },
    ])
    expect(r.avisos).toHaveLength(2)
    expect(r.avisos[0]).toContain("no permite acreditar")
    expect(r.avisos[1]).toContain("NOTA_CREDITO 3002")
    expect(r.fuentes[0]).toMatchObject({ acreditaPeriodo: false })
  })

  it("acepta una factura que solo cobra intereses y avisa si cobra peajes sin detalle", async () => {
    const soloInteres = { folio: "4001", emision: "10-12-2026", monto: "$50", paginas: [], sinTabla: "Factura", pdf: ["N°4001", "INTERESES_POR_MORA $ 50"] }
    const conPeajes = { folio: "4002", emision: "10-12-2026", monto: "$1.000", paginas: [], sinTabla: "Factura", pdf: pdfFactura("4002", "950") }
    const r = await leer([soloInteres, conPeajes])
    expect(r.avisos).toEqual(["Factura 4002 por $1.000 sin detalle de tránsitos en el portal."])
    expect(r.controles).toEqual([{ unidad: "Facturas", esperados: 2, consultados: 1 }])
  })
})

describe.skipIf(!conNavegador)("resumen del PDF", () => {
  it("suma los cargos por tránsito e ignora intereses y saldo anterior", () => {
    expect(leerResumenFactura([...pdfFactura("7", "1.000"), "TRANSITO_INFRACTOR $ 250"].join("\n"))).toEqual({
      folio: "7", desde: "2026-11-01", hasta: "2026-11-30", peajes: 1250,
    })
  })
  it("no inventa datos si el formato cambia", () => {
    expect(leerResumenFactura("Factura sin campos conocidos")).toEqual({ folio: null, desde: null, hasta: null, peajes: null })
  })
})
