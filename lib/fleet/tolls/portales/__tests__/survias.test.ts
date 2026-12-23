import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { ContextoScraping } from "../adapters/base"
import { portalDeCuenta } from "../adapters/registro"
import { AdapterLoginAsistido } from "../adapters/login_asistido"
import { parsearTransitosSurvias } from "../adapters/survias"
import type { ControlCobertura, FuentePeaje } from "../dominio/cobertura"

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "survias-"))
  vi.stubEnv("PEAJES_RITMO", "0.001")
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

type Fila = [patente: string, fecha: string, hora: string, punto: string, monto: string]
const CONVENIOS = { "11": ["AAAA11", "BBBB22"], "22": [], "33": ["CCCC33"] } as Record<string, string[]>

function pagina(convenio: string, consulta?: { patente: string; desde: string; hasta: string; filas: Fila[] }) {
  const opcion = (v: string, elegida: boolean) => `<option value="${v}" ${elegida ? 'selected="selected"' : ""}>${v}</option>`
  const tabla = consulta?.filas.length
    ? `<table class="table" id="documentos_emitidos"><thead><tr><th class="x">Patente</th><th>Fecha</th><th>Hora</th><th>Punto cobro</th><th>Categoría</th><th>Monto</th></tr></thead><tbody>
      ${consulta.filas.map(([p, f, h, q, m]) => `<tr> <td>${p}</td> <td>${f}</td> <td>${h}</td> <td>${q}</td> <td>CAMIONES &gt; 2 EJES</td> <td>${m}</td> </tr>`).join("")}</tbody></table>`
    : "<div>Sin resultados para los criterios de b&uacute;squeda.</div>"
  return `<select name="cambio_convenio">${Object.keys(CONVENIOS).map((c) => opcion(c, c === convenio)).join("")}</select>
    <form><input name="_token" type="hidden" value="tk">
    <input id="transito_desde" name="transito_desde" value="${consulta?.desde ?? "22-12-2022"}"><input id="transito_hasta" name="transito_hasta" value="${consulta?.hasta ?? "22-12-2026"}">
    <select name="patente_vehiculo"><option value="">Seleccione</option>${CONVENIOS[convenio]!.map((p) => opcion(p, p === consulta?.patente)).join("")}</select></form>${tabla}`
}

async function consultar(filas: Record<string, Fila[]>, responder?: (patente: string) => { estado?: number; patente?: string } | undefined) {
  let convenio = "11"
  const pedidos: Record<string, string>[] = []
  const resp = (html: string, estado = 200) => ({ ok: () => estado === 200, status: () => estado, text: async () => html })
  const request = {
    get: async () => resp(pagina(convenio)),
    post: async (url: string, { form }: { form: Record<string, string> }) => {
      if (url.endsWith("/cambio-de-convenio")) { convenio = form.cambio_convenio!; return resp(pagina(convenio)) }
      pedidos.push(form)
      const patente = form.patente_vehiculo!, cambio = responder?.(patente)
      return resp(pagina(convenio, { patente: cambio?.patente ?? patente, desde: form.transito_desde!, hasta: form.transito_hasta!, filas: filas[patente] ?? [] }), cambio?.estado)
    },
  }
  const avisos: string[] = [], fuentes: FuentePeaje[] = [], controles: ControlCobertura[] = []
  const ctx = {
    cuenta: { id: "c" }, browserContext: { request }, dirDescargas: dir, sesion: {}, log: () => {}, advertir: (m: string) => avisos.push(m),
    registrarFuente: (f: FuentePeaje) => fuentes.push(f), registrarControl: (c: ControlCobertura) => controles.push(c),
  } as unknown as ContextoScraping
  const adapter = portalDeCuenta("survias_chome")!.crear()
  return { transitos: await adapter.obtenerTransitos(ctx, "2026-11-01", "2026-11-30"), pedidos, avisos, fuentes, controles }
}

it("recorre todos los convenios y patentes con las fechas en el formato del portal", async () => {
  const r = await consultar({
    BBBB22: [["BBBB22", "30-11-2026", "18:22", "P116 Chill&aacute;n Sur", "$2.600"], ["BBBB22", "01-11-2026", "07:21", "Retiro SN", "$11.700"]],
    CCCC33: [["CCCC33", "15-11-2026", "10:00", "Rio Claro NS", "$800"]],
  })
  expect(r.pedidos.map((p) => [p.patente_vehiculo, p.transito_desde, p.transito_hasta, p.tipo_transito, p._token])).toEqual(
    ["AAAA11", "BBBB22", "CCCC33"].map((p) => [p, "01-11-2026", "30-11-2026", "TODOS", "tk"]))
  expect(r.transitos).toMatchObject([
    { patente: "BBBB22", fechaHora: "2026-11-30T18:22:00", puntoCobro: "P116 Chillán Sur", categoria: "CAMIONES > 2 EJES", monto: 2600, sentido: null },
    { patente: "BBBB22", fechaHora: "2026-11-01T07:21:00", monto: 11700, sentido: "SN" },
    { patente: "CCCC33", monto: 800, sentido: "NS" },
  ])
  expect(r.fuentes.map((f) => [f.filas, f.ceroExplicito])).toEqual([[0, true], [2, false], [1, false]])
  expect(r.controles).toEqual([{ unidad: "Convenios", esperados: 3, consultados: 3 }, { unidad: "Patentes por convenio", esperados: 3, consultados: 3 }])
  expect(r.avisos).toEqual([])
})

it("avisa si una patente falla o si el portal responde otra consulta, y no lo da por cero", async () => {
  const r = await consultar({}, (p) => (p === "AAAA11" ? { estado: 500 } : p === "BBBB22" ? { patente: "AAAA11" } : undefined))
  expect(r.avisos).toEqual(["No se pudieron consultar los tránsitos de AAAA11 (HTTP 500).", "El portal respondió otra consulta al pedir los tránsitos de BBBB22."])
  expect(r.fuentes).toHaveLength(1)
  expect(r.controles).toContainEqual({ unidad: "Patentes por convenio", esperados: 3, consultados: 1 })
})

it("cuenta las filas ilegibles y rechaza una página que cambió", () => {
  const consulta = { patente: "AAAA11", desde: "01-11-2026", hasta: "30-11-2026" }
  expect(parsearTransitosSurvias(pagina("11", { ...consulta, filas: [["AAAA11", "10-11-2026", "", "Retiro SN", "$800"]] }))).toMatchObject({ transitos: [], descartadas: 1, sinResultados: false })
  const valida = pagina("11", { ...consulta, filas: [["AAAA11", "10-11-2026", "10:00", "Retiro SN", "$800"]] })
  expect(() => parsearTransitosSurvias(valida.replace("<th>Hora</th>", "<th>Folio</th>"))).toThrow("cambió las columnas")
  expect(() => parsearTransitosSurvias("<p>Mantención</p>")).toThrow("no mostró la tabla")
})

it("no da por abierta la sesión si el portal muestra su página de mantención", async () => {
  vi.spyOn(AdapterLoginAsistido.prototype, "login").mockResolvedValue()
  const adapter = portalDeCuenta("survias_chome")!.crear()
  const ctx = (html: string) => ({ page: { content: async () => html } }) as unknown as ContextoScraping
  await expect(adapter.login(ctx("<p>Estamos trabajando para mejorar su experiencia</p>"), "u", "c")).rejects.toThrow("página de mantención")
  await expect(adapter.login(ctx(pagina("11")), "u", "c")).resolves.toBeUndefined()
})
