import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ContextoScraping, TransitoAdapter } from "../adapters/base"
import { ErrorEgresoBloqueado } from "../adapters/errores"
import { registrarCeroPorConfirmar, registrarDetalle } from "../adapters/evidencia"
import type { Portal } from "../adapters/registro"
import type { Dte } from "../dte"

const cerrar = vi.fn(async () => {})
const escuchas = new Map<string, (evento: unknown) => void>()
const pagina = { isClosed: () => true, mainFrame: () => pagina, on: (evento: string, fn: (e: unknown) => void) => escuchas.set(evento, fn) }
const dir = mkdtempSync(join(tmpdir(), "consultar-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
vi.mock("../navegador/lanzador", () => ({
  prepararPerfil: vi.fn(),
  guardarStorageState: vi.fn(async () => {}),
  abrirContextoCuenta: vi.fn(async () => ({ motor: "patchright", context: { pages: () => [pagina], close: cerrar } })),
}))
vi.mock("../config", () => ({ DIR_CAPTCHA: "", DIR_DATA: dir }))

const { consultarCuenta } = await import("../consultar")

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-05T15:00:00Z"), toFake: ["Date"] })
  cerrar.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
})

const pasada = (documento = "500", monto = 1000): TransitoAdapter =>
  ({ patente: "AAAA11", fechaHora: "2026-10-10T08:00:00", horaInformada: true, puntoCobro: "Plaza", monto, documento, raw: {} })
const factura = (peajes: number, folio = "500"): Dte =>
  ({ rut: "76000001-K", tipo: "34", folio, emision: "2026-11-05", desde: null, hasta: null, total: peajes, peajes, otros: 0 })

function consultar(op: {
  facturas?: { filas: TransitoAdapter[]; montoPortal?: number }[]
  dtes?: Dte[] | Error
  login?: () => Promise<void>
  leer?: (ctx: ContextoScraping, desde: string, hasta: string) => void
}) {
  const portal: Portal = {
    clave: "prueba",
    nombre: "Prueba",
    ruts: ["76000001-K"],
    crear: () => ({
      clave: "prueba",
      nombre: "Prueba",
      urlLogin: "https://portal.test",
      login: op.login ?? (async () => {}),
      obtenerTransitos: async (ctx, desde, hasta) => {
        op.facturas?.forEach(({ filas, montoPortal }, i) =>
          registrarDetalle(ctx, `Factura ${filas[0]!.documento}`, desde, hasta, filas, `detalle ${i}`, {
            montoPortal,
            montoComparado: filas.reduce((s, t) => s + t.monto, 0),
          }),
        )
        op.leer?.(ctx, desde, hasta)
        return op.facturas?.flatMap((f) => f.filas) ?? []
      },
    }),
  }
  return consultarCuenta({
    portal,
    periodo: "2026-10",
    credenciales: { usuario: "11111111-1", clave: "x" },
    buzon: null,
    leerFacturas: async () => {
      if (op.dtes instanceof Error) throw op.dtes
      return op.dtes ?? []
    },
    id: "prueba",
    log: () => {},
  })
}

describe("consulta de una cuenta", () => {
  it("deja completa la que entrega detalle para todo el mes y siempre cierra el navegador", async () => {
    const r = await consultar({ facturas: [{ filas: [pasada()] }] })
    expect(r).toMatchObject({ error: null, sinIngreso: false })
    expect(r.intento).toMatchObject({ cuentaId: "prueba_chome", consultadaEl: "2026-11-05", cobertura: "completa", avisos: [] })
    expect(cerrar).toHaveBeenCalledTimes(1)
  })

  it("distingue no poder ingresar de fallar después de ingresar", async () => {
    const clave = await consultar({ login: async () => { throw new Error("Verifica el RUT y la clave.") } })
    expect(clave).toMatchObject({ error: "Verifica el RUT y la clave.", sinIngreso: true, intento: { cobertura: "fallida" } })
    const lectura = await consultar({ facturas: [{ filas: [pasada()] }], leer: () => { throw new Error("Cambió la tabla.") } })
    expect(lectura).toMatchObject({ error: "Cambió la tabla.", sinIngreso: false, intento: { cobertura: "fallida", transitos: [{ monto: 1000 }] } })
    const bloqueo = await consultar({ leer: () => { throw new ErrorEgresoBloqueado("Google bloqueó.") } })
    expect(bloqueo).toMatchObject({ sinIngreso: true, bloqueado: true })
    expect([clave.bloqueado, lectura.bloqueado]).toEqual([false, false])
    expect(cerrar).toHaveBeenCalledTimes(3)
  })

  it("sabe si el portal no le abrió a esta conexión, pero sólo antes de ingresar", async () => {
    const sinRespuesta = () => escuchas.get("request")!({ isNavigationRequest: () => true, frame: () => pagina, method: () => "GET" })
    const falla = () => {
      sinRespuesta()
      throw new Error("page.goto: Timeout 20000ms exceeded.")
    }
    expect(await consultar({ login: async () => falla() })).toMatchObject({ bloqueado: true, sinIngreso: true })
    expect(await consultar({ leer: falla })).toMatchObject({ bloqueado: false, sinIngreso: false })
  })
})

describe("motivo de una falla", () => {
  it.each([
    ["page.goto: net::ERR_CONNECTION_REFUSED at https://portal.test/", /No se pudo abrir la página del portal/],
    ["locator.click: Timeout 10000ms exceeded.\nCall log:\n  - cookie: secreta", /no respondió a tiempo/],
    ["page.evaluate: Target page, context or browser has been closed", /no reconoce/],
    ["El portal rechazó el RUT: revisa la clave.", /^El portal rechazó el RUT: revisa la clave\.$/],
  ])("explica «%s» a quien mira la pantalla", async (mensaje, esperado) => {
    expect((await consultar({ login: async () => { throw new Error(mensaje) } })).error).toMatch(esperado)
  })
})

describe("cobros repetidos", () => {
  it("informa por reclamar la pasada que una factura cuadrada cobra dos veces, sin bloquear el mes", async () => {
    const { intento } = await consultar({ facturas: [{ filas: [pasada(), pasada()], montoPortal: 2000 }] })
    expect(intento).toMatchObject({ cobertura: "completa", avisos: [], cobrosRepetidos: [{ patente: "AAAA11", monto: 1000, documento: "500" }] })
    expect(intento.transitos).toHaveLength(1)
  })

  it("trata como conflicto la misma pasada en dos facturas distintas", async () => {
    const { intento } = await consultar({ facturas: [{ filas: [pasada("500")], montoPortal: 1000 }, { filas: [pasada("501")], montoPortal: 1000 }] })
    expect(intento).toMatchObject({ cobertura: "incompleta", avisos: [expect.stringContaining("Conflicto de cobros")] })
  })

  it.each<[string, { filas: TransitoAdapter[]; montoPortal?: number }[]]>([
    ["la factura no tiene total oficial", [{ filas: [pasada(), pasada()] }]],
    ["la misma factura se leyó dos veces", [{ filas: [pasada()], montoPortal: 1000 }, { filas: [pasada()], montoPortal: 1000 }]],
  ])("queda parcial si %s", async (_, facturas) => {
    const { intento } = await consultar({ facturas })
    expect(intento.cobertura).toBe("incompleta")
    expect(intento.avisos.join()).toContain("1 tránsito(s) repetidos")
    expect(intento.cobrosRepetidos).toEqual([])
    expect(intento.transitos).toHaveLength(1)
  })
})

describe("lo que el portal no dice se contrasta con las facturas de compra", () => {
  const sinDetalle = (folio: string, dtes: Dte[] | Error) =>
    consultar({
      facturas: [{ filas: [pasada()] }],
      dtes,
      leer: (ctx, desde, hasta) =>
        registrarDetalle(ctx, `Factura ${folio} sin detalle`, desde, hasta, [], "{}", { acreditaPeriodo: false, facturaSinDetalle: folio }),
    })

  it("una factura sin detalle no falta si su XML no cobra peajes", async () => {
    expect((await sinDetalle("0000501", [factura(1000), factura(0, "501")])).intento).toMatchObject({ cobertura: "completa", avisos: [] })
  })

  it.each<[string, Dte[] | Error]>([
    ["cobra peajes", [factura(800, "501")]],
    ["no fue recibida", []],
    ["no se pudieron leer las facturas", new Error("sin conexión")],
  ])("una factura sin detalle deja el mes parcial si %s", async (_, dtes) => {
    expect((await sinDetalle("501", dtes)).intento).toMatchObject({ cobertura: "incompleta", avisos: ["Factura 501 sin detalle de tránsitos."] })
  })

  const enCero = (dtes: Dte[] | Error, folios?: string[]) =>
    consultar({ dtes, leer: (ctx, desde, hasta) => registrarCeroPorConfirmar(ctx, "Facturados", desde, hasta, "No hay tránsitos", folios) })

  it("acepta el mes en cero si tampoco hay facturas con peajes", async () => {
    expect((await enCero([])).intento).toMatchObject({ cobertura: "sin_movimientos_confirmado", avisos: [] })
    expect((await enCero([factura(0)], ["0500"])).intento.cobertura).toBe("sin_movimientos_confirmado")
  })

  it.each<[string, Dte[] | Error, string[] | undefined, RegExp]>([
    ["las facturas cobran peajes", [factura(1500)], undefined, /facturado \$1\.500, extraído \$0/],
    ["falta una factura que el portal muestra", [factura(0)], ["500", "501"], /no se han recibido facturas que el portal muestra: 501/],
    ["no se pudieron leer las facturas", new Error("sin conexión"), undefined, /no se pudieron leer sus facturas de compra: sin conexión/],
  ])("no acepta el mes en cero si %s", async (_, dtes, folios, motivo) => {
    const { intento } = await enCero(dtes, folios)
    expect(intento.cobertura).toBe("incompleta")
    expect(intento.avisos.join(" ")).toMatch(motivo)
  })
})
