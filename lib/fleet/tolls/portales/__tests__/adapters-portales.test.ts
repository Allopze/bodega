import ExcelJS from "exceljs"
import { describe, expect, it } from "vitest"
import { parsearPdfPortalOv } from "../adapters/portal_ov"
import { cuentaDe, PORTALES, portalDeCuenta } from "../adapters/registro"
import { parsearArchivoPortal } from "../adapters/utilidades"
import { extraerFacturasDesdeHtmlValles } from "../adapters/valles_biobio"
import { operators } from "../../options"

describe("AdapterPortalOv — parser PDF vectorial iTextSharp (ov.*)", () => {
  it("extrae tránsitos desde el anexo PDF de factura (_T.pdf) respetando patente y folio", () => {
    const stream = [
      "BT 36 806 Td 0 -70 Td (DETALLE DE TRANSACCI\\323N PATENTE: RBYD98)Tj ET",
      "BT 1 0 0 1 205.66 794 Tm (LISTADO DE TR\\301NSITOS DE LA FACTURA 34-0000348959)Tj ET",
      "BT 1 0 0 1 47.68 717.42 Tm (N\\272)Tj ET",
      "BT 1 0 0 1 116.24 717.42 Tm (Fecha)Tj ET",
      "BT 1 0 0 1 240.52 717.42 Tm (Plaza)Tj ET",
      "BT 1 0 0 1 360.47 717.42 Tm (Sentido)Tj ET",
      "BT 1 0 0 1 485.75 717.42 Tm (Monto)Tj ET",
      "BT 1 0 0 1 49.27 707.42 Tm (1)Tj ET",
      "BT 1 0 0 1 97.39 707.42 Tm (01/09/2026 11:39:46)Tj ET",
      "BT 1 0 0 1 235.19 707.42 Tm (Chivilingo)Tj ET",
      "BT 1 0 0 1 364.13 707.42 Tm (Norte)Tj ET",
      "BT 1 0 0 1 483.07 707.42 Tm ($ 15.700)Tj ET",
      "BT 1 0 0 1 49.27 697.42 Tm (2)Tj ET",
      "BT 1 0 0 1 97.39 697.42 Tm (30/09/2026 12:51:20)Tj ET",
      "BT 1 0 0 1 232.02 697.42 Tm (Curanilahue)Tj ET",
      "BT 1 0 0 1 366.80 697.42 Tm (Sur)Tj ET",
      "BT 1 0 0 1 483.07 697.42 Tm ($ 13.100)Tj ET",
      "BT 1 0 0 1 196.52 607.42 Tm (TOTAL PATENTE : RBYD98)Tj ET",
      "BT 1 0 0 1 481.40 607.42 Tm ($ 28.800)Tj ET",
    ].join("\n")

    const pdf = Buffer.from(`%PDF-1.4\n5 0 obj\n<</Length ${stream.length}>>stream\n${stream}\nendstream\nendobj\n`, "latin1")
    const res = parsearPdfPortalOv(pdf)

    expect(res).toHaveLength(2)
    expect(res[0]).toMatchObject({
      patente: "RBYD98",
      fechaHora: "2026-09-01T11:39:46",
      puntoCobro: "Chivilingo",
      sentido: "Norte",
      monto: 15700,
      documento: "0000348959",
    })
    expect(res[1]).toMatchObject({
      patente: "RBYD98",
      fechaHora: "2026-09-30T12:51:20",
      puntoCobro: "Curanilahue",
      sentido: "Sur",
      monto: 13100,
      documento: "0000348959",
    })
  })

  it("extrae tránsitos desde el PDF por patente traduciendo códigos de plaza", () => {
    const celdas = [
      [40, 700, "Fecha"],
      [110, 700, "Patente"],
      [170, 700, "Tag"],
      [240, 700, "Plaza"],
      [290, 700, "Sentido"],
      [350, 700, "Categoría"],
      [430, 700, "Monto"],
      [480, 700, "Facturado"],
      [530, 700, "Número folio"],
      [40, 690, "30/09/2026 14:59:25"],
      [110, 690, "RBYD98"],
      [170, 690, "22180221636"],
      [240, 690, "02"],
      [290, 690, "Norte"],
      [350, 690, "Camión +2E"],
      [430, 690, "13100"],
      [480, 690, "Sí"],
      [530, 690, "0000348959"],
    ] as const

    const stream = celdas.map(([x, y, t]) => `BT 1 0 0 1 ${x} ${y} Tm (${t})Tj ET`).join("\n")
    const pdf = Buffer.from(`%PDF-1.4\n5 0 obj\n<</Length ${stream.length}>>stream\n${stream}\nendstream\nendobj\n`, "latin1")
    const res = parsearPdfPortalOv(pdf, { "01": "Chivilingo", "02": "Curanilahue" })

    expect(res).toHaveLength(1)
    expect(res[0]).toMatchObject({
      patente: "RBYD98",
      fechaHora: "2026-09-30T14:59:25",
      puntoCobro: "Curanilahue",
      sentido: "Norte",
      categoria: "Camión +2E",
      monto: 13100,
      documento: "0000348959",
    })
  })
})

describe("AdapterVallesBiobio y parsearArchivoPortal multiformato", () => {
  it("extrae facturas y URLs relativas desde /Documento/Index de Valles del Biobío", () => {
    const html = `
      <table id="grid-data">
        <tbody>
          <tr>
            <td>01-09-2026 - 30-09-2026</td>
            <td>30-09-2026</td>
            <td>$ 4.012.450</td>
            <td>Pagada</td>
            <td>1332296</td>
            <td><a href="DownloadDetalleTransitoExcel?NroDocElectronico=1332296">Excel</a></td>
          </tr>
        </tbody>
      </table>
    `
    const facturas = extraerFacturasDesdeHtmlValles(html)
    expect(facturas).toEqual([
      {
        fechaEmision: "2026-09-30",
        periodoIni: "2026-09-01",
        periodoFin: "2026-09-30",
        periodoTexto: "01-09-2026 - 30-09-2026",
        montoTexto: "$ 4.012.450",
        nroDocumento: "1332296",
        excelUrl: "https://oficinavirtual.vallesdelbiobio.cl/Documento/DownloadDetalleTransitoExcel?NroDocElectronico=1332296",
      },
    ])
  })

  it("preserva fechas de madrugada en ExcelJS sin desfase horario y soporta HTML-xls y CSV", async () => {
    // 1. ExcelJS con Date UTC a las 01:15 del 1 de octubre (no debe retroceder al 30 de septiembre)
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet("Tránsitos")
    ws.addRow(["Patente", "Fecha Tránsito", "Plaza", "Sentido", "Importe"])
    ws.addRow(["PFVP52", new Date(Date.UTC(2026, 9, 1, 1, 15, 30)), "PLAZA DE PEAJE HUINANCO", "PONIENTE", 19400])
    const bufXlsx = Buffer.from(await wb.xlsx.writeBuffer())
    const rXlsx = await parsearArchivoPortal(bufXlsx)
    expect(rXlsx.transitos[0]?.fechaHora).toBe("2026-10-01T01:15:30")

    // 2. Tabla HTML exportada con extensión .xls (clásico convenios.dll)
    const htmlXls = Buffer.from(
      `<table><tr><th>PPU</th><th>Fecha Circulación</th><th>Pórtico</th><th>Tarifa</th></tr>` +
        `<tr><td>KLJZ-68</td><td>12/10/2026 08:30:00</td><td>P14 Vivaceta</td><td>$ 2.450</td></tr></table>`,
      "latin1",
    )
    const rHtml = await parsearArchivoPortal(htmlXls)
    expect(rHtml.transitos).toHaveLength(1)
    expect(rHtml.transitos[0]?.patente).toBe("KLJZ68")
    expect(rHtml.transitos[0]?.monto).toBe(2450)

    // 3. CSV separado por punto y coma
    const csv = Buffer.from(
      "Patente;Fecha;Hora;Estación;Valor\nSZGB72;20-10-2026;16:40:00;Troncal Sur;3900\n",
      "utf8",
    )
    const rCsv = await parsearArchivoPortal(csv)
    expect(rCsv.transitos).toHaveLength(1)
    expect(rCsv.transitos[0]?.fechaHora).toBe("2026-10-20T16:40:00")
  })
})

describe("portales de Chome", () => {
  it("hay un lector por cada concesionaria de la plataforma, con el RUT de sus facturas", () => {
    expect(PORTALES.map(cuentaDe).sort()).toEqual(Object.keys(operators).sort())
    for (const portal of PORTALES) {
      expect(portal.crear().clave).toBe(portal.clave)
      expect(portalDeCuenta(cuentaDe(portal))).toBe(portal)
      expect(portal.ruts.length).toBeGreaterThan(0)
      expect(portal.ruts.every((rut) => /^\d{8}-[\dK]$/.test(rut))).toBe(true)
    }
    expect(portalDeCuenta("otra_chome")).toBeUndefined()
  })
})
