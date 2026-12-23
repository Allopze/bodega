import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser, type BrowserContext, type Page } from "patchright"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { ContextoScraping } from "../adapters/base"
import { IngresoPendienteError } from "../adapters/errores"
import { AdapterGrupoCostanera } from "../adapters/grupo_costanera"
import { AdapterVespucioNorte } from "../adapters/vespucio_norte"
import type { ControlCobertura, FuentePeaje } from "../dominio/cobertura"
import { conNavegador } from "./navegador"

/** Portales de Santiago simulados sin red. La verificación solo la completa la persona. */
const RAIZ = "https://santiago.test"
let browser: Browser, browserContext: BrowserContext, page: Page, dir = ""

beforeAll(async () => { if (conNavegador) browser = await chromium.launch({ headless: true }) })
afterAll(async () => { await browser?.close() })
beforeEach(async () => {
  if (!conNavegador) return
  dir = mkdtempSync(join(tmpdir(), "santiago-"))
  vi.stubEnv("PEAJES_RITMO", "0.001")
  browserContext = await browser.newContext()
  page = await browserContext.newPage()
})
afterEach(async () => {
  await browserContext?.close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

const servir = (html: (ruta: string) => string) => page.route(`${RAIZ}/**`, (r) =>
  r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><body>${html(new URL(r.request().url()).pathname)}</body>` }))

function contexto() {
  const avisos: string[] = [], fuentes: FuentePeaje[] = [], controles: ControlCobertura[] = []
  const ctx = {
    cuenta: { id: "santiago_prueba" }, page, browserContext, sesion: {}, dirDescargas: dir,
    log: () => {}, advertir: (m: string) => avisos.push(m), registrarFuente: (f: FuentePeaje) => fuentes.push(f), registrarControl: (c: ControlCobertura) => controles.push(c),
  } as unknown as ContextoScraping
  return { ctx, avisos, fuentes, controles }
}

describe.skipIf(!conNavegador)("ingreso que el portal no deja completar", () => {
  it("Costanera Norte y Vespucio Sur lo informan sin culpar a la clave", async () => {
    await servir(() => `<script>window.turnstile = {}</script><form action="/sucursal_virtual/login.html"><input id="RUT"><input id="RUTDV"><input id="PASSWORD" type="password"><button id="send">Ingresar</button></form>`)
    await page.goto(`${RAIZ}/sucursal_virtual/login.html`)
    const adapter = new AdapterGrupoCostanera({ clave: "costanera_norte", nombre: "Costanera", urlLogin: `${RAIZ}/sucursal_virtual/login.html` })
    await expect(adapter.login(contexto().ctx, "11111111-1", "x")).rejects.toBeInstanceOf(IngresoPendienteError)
  }, 60_000)

  it("Vespucio Norte también", async () => {
    await servir(() => `<form action="/"><input id="login-rut"><input id="login-pass" type="password"><button id="login-submit">Ingresar</button></form>`)
    await page.goto(`${RAIZ}/`)
    await expect(new AdapterVespucioNorte(`${RAIZ}/`).login(contexto().ctx, "11111111-1", "x")).rejects.toBeInstanceOf(IngresoPendienteError)
  }, 60_000)
})

describe.skipIf(!conNavegador)("consulta de Vespucio Norte", () => {
  const fila = ([folio, emision]: string[]) => `<tr><td>${folio}</td><td>${emision}</td><td>26-10-2026</td><td>$12.590</td><td>PAGADO</td></tr>`
  const portal = (boletas: string[][], clientes = ["001100313959"]) => servir((ruta) => ruta.endsWith("BoletasConsumo")
    ? `<select>${clientes.map((c) => `<option>${c}</option>`).join("")}</select><select><option>10</option></select>
       <a id="facturado-list" onclick="ver(true)">Boletas y consumo facturado</a><a id="no-facturado-list" onclick="ver(false)">Tránsitos no facturados</a>
       <table id="t"><thead><tr><th>BOLETA</th><th>EMISIÓN</th><th>VENCIMIENTO</th><th>MONTO</th><th>ESTADO</th></tr></thead><tbody>${boletas.map(fila).join("")}</tbody></table>
       <p id="m" hidden>Actualmente este documento no posee movimientos no facturados.</p>
       <script>function ver(f) { document.querySelector("#t").hidden = !f; document.querySelector("#m").hidden = f }</script>`
    : `<form action="/VirtualOffice/BoletasConsumo" method="post"><button type="submit">Boletas</button></form>`)
  const consultar = async () => {
    const c = contexto()
    const pasadas = await new AdapterVespucioNorte(`${RAIZ}/`).obtenerTransitos(c.ctx, "2026-09-01", "2026-09-30")
    return { ...c, pasadas }
  }

  it("deja el mes en cero por confirmar e informa las boletas que debe tener el facturador", async () => {
    await portal([["5366474", "09-12-2026"], ["5366473", "09-10-2026"], ["5302292", "09-09-2026"], ["5241659", "10-08-2026"]])
    const r = await consultar()
    expect(r.pasadas).toEqual([])
    expect(r.avisos).toEqual([])
    expect(r.fuentes.map((f) => [f.nombre.split(" · ")[0], f.ceroPorConfirmar, f.documentosPortal])).toEqual([
      ["Boletas emitidas", true, ["5366473", "5302292"]], ["No facturados 001100313959", true, undefined]])
    expect(r.fuentes.some((f) => f.ceroExplicito)).toBe(false)
    expect(r.controles).toEqual([{ unidad: "Clientes", esperados: 1, consultados: 1 }])
  }, 30_000)

  it("consulta todos los clientes y avisa si no puede leer las boletas", async () => {
    await portal([["Sin datos", ""]], ["001100313959", "001100313960"])
    const r = await consultar()
    expect(r.avisos).toEqual([
      "No se pudo leer la lista de boletas de Vespucio Norte (001100313959).",
      "No se pudo leer la lista de boletas de Vespucio Norte (001100313960).",
    ])
    expect(r.controles).toEqual([{ unidad: "Clientes", esperados: 2, consultados: 2 }])
  }, 30_000)
})
