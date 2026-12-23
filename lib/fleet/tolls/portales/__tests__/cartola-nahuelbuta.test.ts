import { tmpdir } from "node:os"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { ContextoScraping } from "../adapters/base"
import { AdapterPortalOv } from "../adapters/portal_ov"
import type { FuentePeaje } from "../dominio/cobertura"

/** Portal ficticio: la cartola vacía no declara nada, "Mis tránsitos" sí. */
const FILA = { Plate: "AAAA11", DateTime: "20261020100000", Plaza: "Coihue", Direction: "Sur", Amount: "1300" }
const PLACAS: Record<string, string[]> = { "1.1": ["AAAA11", "BBBB22"], "2.2": ["BBBB22"] }

beforeEach(() => { vi.stubEnv("PEAJES_RITMO", "0.001") })
afterEach(() => { vi.unstubAllEnvs() })

const resp = (status: number, cuerpo: unknown) => ({
  ok: () => status < 400, status: () => status, headers: () => ({}), json: async () => cuerpo, body: async () => Buffer.from(JSON.stringify(cuerpo)),
})

async function consultar(misTransitos: (convenio: string) => ReturnType<typeof resp>) {
  const avisos: string[] = [], fuentes: FuentePeaje[] = [], consultas: string[] = []
  const request = {
    get: async (url: string) => {
      const ruta = decodeURIComponent(url.replace("https://ov.test", ""))
      if (ruta.includes("rut-contracts-invoices")) return resp(200, { invoices: [{ invoiceId: "0000501", invoiceDate: "20261108", amount: 900, trafficList: {} }] })
      if (ruta.endsWith("/contract/convenio")) return resp(200, Object.keys(PLACAS).map((accountId) => ({ accountId })))
      const placas = /\/plates\/(.+)$/.exec(ruta)
      if (placas) return resp(200, PLACAS[placas[1]!]!.map((Plate) => ({ Plate })))
      const convenio = /\/account\/transit\/([^?]+)\?/.exec(ruta)
      if (convenio) { consultas.push(ruta); return misTransitos(convenio[1]!) }
      return resp(404, {})
    },
    post: async (_: string, o: { data: { licensePlate: string } }) =>
      resp(200, { trafficList: o.data.licensePlate === "AAAA11" ? [FILA] : [], trafficFile: "TRAFFIC_RPT-1" }),
  }
  const ctx = {
    cuenta: { id: "c" }, page: null, browserContext: { request }, dirDescargas: tmpdir(), sesion: { tokenOv: "t" },
    log: () => {}, advertir: (m: string) => avisos.push(m), registrarFuente: (f: FuentePeaje) => fuentes.push(f),
  } as unknown as ContextoScraping
  const pasadas = await new AdapterPortalOv({ clave: "ruta_nahuelbuta", nombre: "Ruta Nahuelbuta", urlBase: "https://ov.test" }).obtenerTransitos(ctx, "2026-10-01", "2026-10-31")
  return { pasadas, avisos, consultas, cartola: (p: string) => fuentes.find((f) => f.nombre === `Cartola ${p}`), fuentes }
}

it("confirma una cartola vacía si cada convenio de la patente responde sin tránsitos", async () => {
  const r = await consultar(() => resp(200, { trafficList: [], trafficFile: "TRAFFIC_RPT-2" }))
  expect(r.pasadas).toHaveLength(1)
  expect(r.avisos).toEqual([])
  expect(r.cartola("BBBB22")).toMatchObject({ ceroExplicito: true, filas: 0 })
  expect(r.cartola("AAAA11")).toMatchObject({ ceroExplicito: false, filas: 1 })
  expect(r.consultas).toEqual(["1.1", "2.2"].map((c) => `/api/account/transit/${c}?licensePlate=BBBB22&dateStart=2026-10-01&dateEnd=2026-10-31`))
  // La factura sin detalle queda para que el runner la contraste con el facturador.
  expect(r.fuentes.find((f) => f.facturaSinDetalle)).toMatchObject({ facturaSinDetalle: "0000501", acreditaPeriodo: false })
}, 20_000)

it.each([
  ["un convenio muestra pasadas", (c: string) => resp(200, { trafficList: c === "2.2" ? [FILA] : [] })],
  ["la respuesta no trae el listado", () => resp(200, {})],
  ["la consulta falla", () => resp(404, {})],
])("deja el aviso si %s", async (_, misTransitos) => {
  const r = await consultar(misTransitos)
  expect(r.avisos).toEqual(["Cartola BBBB22 sin detalle ni declaración de cero movimientos."])
  expect(r.cartola("BBBB22")).toMatchObject({ ceroExplicito: false })
}, 20_000)
