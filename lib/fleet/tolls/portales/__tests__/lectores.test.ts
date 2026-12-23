import { tmpdir } from "node:os"
import ExcelJS from "exceljs"
import { describe, expect, it } from "vitest"
import type { ContextoScraping, TransitoAdapter } from "../adapters/base"
import { AdapterPortalOv, parsearPdfPortalOvDetallado } from "../adapters/portal_ov"
import { FormatoNoSoportadoError, parsearArchivoPortal, parsearExcelPortal, parsearFilasTabulares, unirFuentes } from "../adapters/utilidades"
import { armarLote } from "../armar-lote"
import { parsearFechaHora, parsearMontoCLP } from "../dominio/formatos"

function transito(patente: string, fechaHora: string, puntoCobro: string, monto: number): TransitoAdapter {
  return { patente, fechaHora, puntoCobro, sentido: null, categoria: null, monto, documento: null, raw: {} }
}

describe("parsearMontoCLP: separador decimal", () => {
  it("no infla montos con punto decimal y respeta miles chilenos", () => {
    expect(parsearMontoCLP("13100.5")).toBe(13101)
    expect(parsearMontoCLP("13100.00")).toBe(13100)
    expect(parsearMontoCLP("1,250.50")).toBe(1251)
    expect(parsearMontoCLP("1.250,50")).toBe(1251)
    expect(parsearMontoCLP("15.700")).toBe(15700)
    expect(parsearMontoCLP("$ 1.250.000")).toBe(1250000)
    expect(parsearMontoCLP("13100,5")).toBe(13101)
    expect(parsearMontoCLP("-$ 2.300")).toBe(-2300)
    expect(parsearMontoCLP("(2.300)")).toBe(-2300)
    expect(parsearMontoCLP("N/A")).toBeNull()
  })
})

describe("parsearFechaHora: formatos adicionales y validación", () => {
  it("interpreta AM/PM, rechaza fechas imposibles y acepta AAAA/MM/DD", () => {
    expect(parsearFechaHora("01/10/2026 02:15:00 PM")).toBe("2026-10-01T14:15:00")
    expect(parsearFechaHora("01/10/2026 12:05:00 AM")).toBe("2026-10-01T00:05:00")
    expect(parsearFechaHora("01/10/2026 12:05:00 p.m.")).toBe("2026-10-01T12:05:00")
    expect(parsearFechaHora("31/02/2026")).toBeNull()
    expect(parsearFechaHora("2026/10/01 10:00")).toBe("2026-10-01T10:00:00")
    expect(parsearFechaHora("14/10/2026", "6:30 PM")).toBe("2026-10-14T18:30:00")
  })
})

describe("parsers de archivos de portal", () => {
  it("conserva montos numéricos decimales de celdas Excel (no los multiplica por 10)", async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet("Detalle")
    ws.addRow(["Patente", "Fecha", "Pórtico", "Monto"])
    ws.addRow(["JGZH29", "14/10/2026 10:00", "P1", 13100.5])
    const res = await parsearExcelPortal(Buffer.from(await wb.xlsx.writeBuffer()))
    expect(res.transitos[0]?.monto).toBe(13101)
  })

  it("lanza error claro para .xls antiguo, PDF y páginas HTML sin tabla", async () => {
    const biff = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(64)])
    await expect(parsearArchivoPortal(biff)).rejects.toBeInstanceOf(FormatoNoSoportadoError)
    await expect(parsearArchivoPortal(Buffer.from("%PDF-1.4\n..."))).rejects.toBeInstanceOf(FormatoNoSoportadoError)
    await expect(parsearArchivoPortal(Buffer.from("<!DOCTYPE html><html><body>Login</body></html>"))).rejects.toBeInstanceOf(
      FormatoNoSoportadoError,
    )
  })

  it("elige la columna por prioridad de alias (Total sobre Monto Neto) y reconoce encabezados parciales", async () => {
    const csv = Buffer.from("N° Patente;Fecha;Monto Neto;IVA;Total;Pórtico\nSZGB72;20-10-2026 10:00;3277;623;3900;P1\n")
    const res = await parsearArchivoPortal(csv)
    expect(res.transitos).toHaveLength(1)
    expect(res.transitos[0]).toMatchObject({ patente: "SZGB72", monto: 3900, puntoCobro: "P1" })
  })

  it("lee el detalle aunque esté en la segunda hoja e ignora la hoja de resumen", async () => {
    const wb = new ExcelJS.Workbook()
    const resumen = wb.addWorksheet("Resumen")
    resumen.addRow(["Patente", "Fecha", "Total"])
    resumen.addRow(["JGZH29", "31/10/2026", 6200])
    const detalle = wb.addWorksheet("Detalle")
    detalle.addRow(["Patente", "Fecha", "Hora", "Pórtico", "Monto"])
    detalle.addRow(["JGZH29", "14/10/2026", "09:00:00", "P1", 3100])
    detalle.addRow(["JGZH29", "15/10/2026", "10:00:00", "P2", 3100])
    const res = await parsearExcelPortal(Buffer.from(await wb.xlsx.writeBuffer()))
    expect(res.transitos).toHaveLength(2)
    expect(res.transitos.reduce((s, t) => s + t.monto, 0)).toBe(6200)
  })

  it("descarta tablas de resumen sin columna de pórtico cuando se exige detalle", () => {
    const filas = [
      ["Patente", "Fecha", "Total"],
      ["JGZH29", "31/10/2026", "$ 6.200"],
    ]
    expect(parsearFilasTabulares(filas, undefined, { requierePuntoCobro: true }).transitos).toHaveLength(0)
    expect(parsearFilasTabulares(filas).transitos).toHaveLength(1)
  })

  it("extrae los totales TOTAL PATENTE del anexo PDF para la cuadratura", () => {
    const stream = [
      "BT 36 806 Td (DETALLE DE TRANSACCI\\323N PATENTE: RBYD98)Tj ET",
      "BT 1 0 0 1 49.27 707.42 Tm (1)Tj ET",
      "BT 1 0 0 1 97.39 707.42 Tm (01/09/2026 11:39:46)Tj ET",
      "BT 1 0 0 1 235.19 707.42 Tm (Chivilingo)Tj ET",
      "BT 1 0 0 1 364.13 707.42 Tm (Norte)Tj ET",
      "BT 1 0 0 1 483.07 707.42 Tm ($ 15.700)Tj ET",
      "BT 1 0 0 1 196.52 607.42 Tm (TOTAL PATENTE : RBYD98)Tj ET",
      "BT 1 0 0 1 481.40 607.42 Tm ($ 28.800)Tj ET",
    ].join("\n")
    const pdf = Buffer.from(`%PDF-1.4\n5 0 obj\n<</Length ${stream.length}>>stream\n${stream}\nendstream\nendobj\n`, "latin1")
    const res = parsearPdfPortalOvDetallado(pdf)
    expect(res.transitos).toHaveLength(1)
    expect(res.totalesPorPatente.get("RBYD98")).toBe(28800)
  })

  it("acredita el cero cuando la cartola PDF encabeza el período y la patente sin filas", () => {
    const stream = [
      "BT 1 0 0 1 36 806 Tm (LISTADO TRANSITOS)Tj ET",
      "BT 1 0 0 1 36 786 Tm (Centro de Atencion al Cliente)Tj ET",
      "BT 1 0 0 1 36 766 Tm (Desde: 01/11/2026 Hasta: 30/11/2026)Tj ET",
      "BT 1 0 0 1 36 746 Tm (Lista de matriculas: TFJX48)Tj ET",
    ].join("\n")
    const pdf = Buffer.from(`%PDF-1.4\n5 0 obj\n<</Length ${stream.length}>>stream\n${stream}\nendstream\nendobj\n`, "latin1")
    const consulta = { patente: "TFJX48", desde: "2026-11-01", hasta: "2026-11-30" }
    expect(parsearPdfPortalOvDetallado(pdf, {}, consulta)).toMatchObject({ transitos: [], descartadas: 0, sinMovimientos: true })
    expect(parsearPdfPortalOvDetallado(pdf, {}, { ...consulta, patente: "OTRA11" }).sinMovimientos).toBe(false)
    expect(parsearPdfPortalOvDetallado(pdf, {}, { ...consulta, hasta: "2026-12-31" }).sinMovimientos).toBe(false)
  })
})

describe("tránsitos sin hora, clave por cuenta y unión de fuentes", () => {
  it("unirFuentes conserva pasadas repetidas dentro de una fuente y quita solapes entre fuentes", async () => {
    const a = transito("JGZH29", "2026-10-05T00:00:00", "P1", 3100)
    const b = transito("VPTR69", "2026-10-06T00:00:00", "P2", 2000)
    // Factura: JGZH29 pasó 2 veces el mismo día; "no facturados" repite una de esas pasadas + otra nueva
    const { unicos, duplicados } = unirFuentes([[a, { ...a }], [{ ...a }, b]])
    expect(unicos).toHaveLength(3)
    expect(duplicados).toBe(1)
  })

  it("numera las pasadas del mismo día cuando el portal no informa hora y cuenta una vez la repetida al segundo", () => {
    const sinHora = transito("JGZH29", "2026-10-05T00:00:00", "P1", 3100)
    const conHora = transito("VPTR69", "2026-10-06T08:00:00", "P2", 2000)
    const avisos: string[] = []
    const destino = { concesionaria: "ruta_sur", cuentaId: "ruta_sur_chome", desde: "2026-10-01", hasta: "2026-10-31" }
    const fuera = transito("VPTR69", "2026-11-01T08:00:00", "P2", 2000)
    const invalida = transito("VPTR69", "2026-10-07T08:00:00", "", 2000)
    const lote = armarLote([sinHora, { ...sinHora }, conHora, { ...conHora }, fuera, invalida], destino, (m) => avisos.push(m), () => {})
    expect(lote.map((t) => [t.patente, t.ocurrencia])).toEqual([["JGZH29", undefined], ["JGZH29", 2], ["VPTR69", undefined]])
    expect(avisos).toEqual([expect.stringContaining("1 fila(s) inválida(s)"), expect.stringContaining("1 tránsito(s) repetidos")])
  })
})

describe("AdapterPortalOv contra una API simulada", () => {
  const pdfCartola = (patente: string, fecha: string, monto: number) => {
    const celdas: [number, string][] = [
      [40, fecha], [110, patente], [170, "22180221636"], [240, "01"], [290, "Norte"], [350, "Camión +2E"], [430, String(monto)], [480, "No"], [530, ""],
    ]
    const stream = celdas.map(([x, t]) => `BT 1 0 0 1 ${x} 690 Tm (${t})Tj ET`).join("\n")
    return Buffer.from(`%PDF-1.4\n5 0 obj\n<</Length ${stream.length}>>stream\n${stream}\nendstream\nendobj\n`, "latin1")
  }
  const resp = (status: number, cuerpo: unknown) => ({
    ok: () => status >= 200 && status < 300,
    status: () => status,
    headers: () => ({}),
    json: async () => cuerpo,
    body: async () => (Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(JSON.stringify(cuerpo))),
  })

  async function ejecutar(opciones: { cartolaCaida?: boolean }) {
    const adapter = new AdapterPortalOv({ clave: "costa_arauco", nombre: "Costa Arauco", urlBase: "https://ov.test", plazasPorCodigo: { "01": "Chivilingo" } })
    const patentes = ["JGZH29", "VPTR69", "RBYD98", "TBZW37"]
    let tokenVigente = "t1"
    let cartolas = 0
    let logins = 0
    const request = {
      get: async (url: string, o: { headers: Record<string, string> }) => {
        if (o.headers.Authorization !== `Bearer ${tokenVigente}`) return resp(401, {})
        if (url.includes("rut-contracts-invoices/?from")) return resp(200, { contracts: [{ accountId: "A", invoices: [] }] })
        if (url.includes("rut-contracts-invoices/")) return resp(200, { contracts: [{ accountId: "A", invoices: [] }, { accountId: "B" }] })
        if (url.includes("/convenio")) return resp(200, [{ accountId: "A" }])
        if (url.includes("/plates/")) return resp(200, patentes)
        return resp(404, {})
      },
      post: async (url: string, o: { headers?: Record<string, string>; data: { licensePlate: string } }) => {
        if (url.includes("/api/auth/login/")) {
          logins++
          tokenVigente = "t2"
          return resp(200, { token: "t2" })
        }
        if (o.headers?.Authorization !== `Bearer ${tokenVigente}`) return resp(401, {})
        cartolas++
        if (cartolas === 2) tokenVigente = "expirado" // el token vence a mitad de la cartola
        if (opciones.cartolaCaida) return resp(503, {})
        const p = o.data.licensePlate
        return resp(200, p === "VPTR69" ? pdfCartola(p, "14/10/2026 10:00:00", 4100) : Buffer.alloc(0))
      },
    }
    const logs: string[] = []
    const avisos: string[] = []
    const ctx = {
      cuenta: { id: "c", concesionaria: "costa_arauco", nombre: "Prueba" },
      page: null, browserContext: { request }, dirDescargas: tmpdir(),
      sesion: { tokenOv: "t1", reloginOv: { rut: "780235306", clave: "x" } } as Record<string, unknown>,
      log: (m: string) => logs.push(m), advertir: (m: string) => avisos.push(m),
      guardarEvidencia: async () => null,
    } as unknown as ContextoScraping
    const res = await adapter.obtenerTransitos(ctx, "2026-10-01", "2026-10-31")
    return { res, logs, avisos, logins }
  }

  it("reintenta facturas sin filtro, renueva el token vencido y reporta avance de la cartola", async () => {
    const { res, logs, avisos, logins } = await ejecutar({})
    expect(logs.some((l) => l.includes("listado completo"))).toBe(true)
    expect(logins).toBe(1)
    expect(logs.some((l) => l.includes("Token de sesión") && l.includes("renovado"))).toBe(true)
    expect(logs.some((l) => l.startsWith("Cartola: 4/4 patentes"))).toBe(true)
    expect(res).toHaveLength(1)
    expect(res[0]).toMatchObject({ patente: "VPTR69", monto: 4100, puntoCobro: "Chivilingo" })
    expect(avisos).toHaveLength(3)
    expect(avisos.every(a => a.includes("sin detalle ni declaración de cero"))).toBe(true)
  }, 30_000)

  it("detiene la cartola con aviso cuando el endpoint deja de responder", async () => {
    const { res, avisos } = await ejecutar({ cartolaCaida: true })
    expect(res).toHaveLength(0)
    expect(avisos.some((a) => a.includes("Falló la cartola") || a.includes("dejó de responder"))).toBe(true)
  }, 60_000)

  it("lee facturas con detalle inline (Ruta Nahuelbuta) y no depende de contracts[]", async () => {
    const adapter = new AdapterPortalOv({ clave: "ruta_nahuelbuta", nombre: "Ruta Nahuelbuta", urlBase: "https://ov.test" })
    const request = {
      get: async (url: string) => {
        if (url.includes("rut-contracts-invoices/?from")) return resp(500, { statusCode: 500, message: "Internal server error" })
        if (url.includes("rut-contracts-invoices/")) {
          return resp(200, {
            invoices: [
              {
                invoiceId: "0000057783",
                invoiceDate: "20261108",
                amount: 13000,
                trafficList: {
                  Traffic: [
                    { Plate: "KLJZ68", DateTime: "20261001083952", Plaza: "Coihue", Direction: "Sur", Category: "Camiones más de dos ejes", Amount: "6500", InvoiceId: "0000057783" },
                    { Plate: "KLJZ68", DateTime: "20261031120000", Plaza: "Coihue", Direction: "Norte", Category: "Camiones más de dos ejes", Amount: "6500", InvoiceId: "0000057783" },
                  ],
                },
              },
            ],
          })
        }
        return resp(404, {})
      },
      post: async () => resp(404, {}),
    }
    const logs: string[] = []
    const avisos: string[] = []
    const ctx = {
      cuenta: { id: "c", concesionaria: "ruta_nahuelbuta", nombre: "Prueba" },
      page: null, browserContext: { request }, dirDescargas: tmpdir(),
      sesion: { tokenOv: "t1" } as Record<string, unknown>,
      log: (m: string) => logs.push(m), advertir: (m: string) => avisos.push(m),
      guardarEvidencia: async () => null,
    } as unknown as ContextoScraping

    const res = await adapter.obtenerTransitos(ctx, "2026-10-01", "2026-10-31")
    expect(res).toHaveLength(2)
    expect(res[0]).toMatchObject({ patente: "KLJZ68", fechaHora: "2026-10-01T08:39:52", monto: 6500, puntoCobro: "Coihue", sentido: "Sur" })
    expect(res[1]).toMatchObject({ fechaHora: "2026-10-31T12:00:00", sentido: "Norte" })
    expect(logs.some((l) => l.includes("detalle inline") && l.includes("2 tránsitos"))).toBe(true)
    expect(avisos).toEqual([expect.stringContaining("lista de contratos")])
  }, 30_000)
})
