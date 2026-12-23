import { describe, expect, it } from "vitest"
import { compararConcesionaria, motivoSinRespaldo } from "../control"
import type { FuentePeaje, IntentoCuenta } from "../dominio/cobertura"
import { leerDte } from "../dte"

const RUT = "76000001-K"

interface DatosDte { folio?: string; tipo?: string; emision?: string; periodo?: [string, string]; lineas: [string, number, "exenta"?][]; total?: number }

function xmlDte({ folio = "500", tipo = "34", emision = "2026-12-04", periodo, lineas, total }: DatosDte): string {
  return `<?xml version="1.0" encoding="ISO-8859-1"?><EnvioDTE><DTE><Documento><Encabezado><IdDoc><TipoDTE>${tipo}</TipoDTE><Folio>${folio}</Folio>
    <FchEmis>${emision}</FchEmis>${periodo ? `<PeriodoDesde>${periodo[0]}</PeriodoDesde><PeriodoHasta>${periodo[1]}</PeriodoHasta>` : ""}</IdDoc>
    <Emisor><RUTEmisor>${RUT}</RUTEmisor></Emisor><Totales><TasaIVA>19</TasaIVA><MntTotal>${total ?? lineas.reduce((s, l) => s + l[1], 0)}</MntTotal></Totales></Encabezado>
    ${lineas.map(([n, m, e]) => `<Detalle>${e ? "<IndExe>1</IndExe>" : ""}<NmbItem>${n}</NmbItem><MontoItem>${m}</MontoItem></Detalle>`).join("\n")}
    </Documento></DTE></EnvioDTE>`
}

const pasada = (monto: number, documento: string | null, fecha = "2026-11-10") => ({
  concesionaria: "prueba", cuentaId: "prueba_chome", patente: "AAAA11", fechaHora: `${fecha}T10:00:00`, puntoCobro: "Plaza", monto, documento, raw: {},
})

const intento = (transitos: IntentoCuenta["transitos"], fuentes: Partial<FuentePeaje>[] = []): IntentoCuenta => ({
  cuentaId: "prueba_chome", consultadaEl: "2026-12-05", cobertura: "completa", avisos: [], cobrosRepetidos: [], transitos,
  fuentes: fuentes.map((f, i) => ({ nombre: "", desde: "", hasta: "", filas: 0, descartadas: 0, monto: 0, respaldo: String(i), ...f })),
})

const comparar = (dtes: DatosDte[], i: IntentoCuenta = intento([])) =>
  compararConcesionaria("2026-11", dtes.map((d) => leerDte(xmlDte(d))), i)

describe("lectura de facturas de compra", () => {
  it("separa peajes de intereses, cobranza y arriendo de TAG", () => {
    expect(leerDte(xmlDte({ folio: "0000500", lineas: [["TRANSITO", 1000], ["INTERESES_POR_MORA", 50], ["Interés exento", 5], ["Gastos de Cobranzas", 7]] })))
      .toMatchObject({ folio: "500", peajes: 1000, otros: 62, total: 1062 })
  })
  it("suma el IVA de los peajes afectos y resta las notas de crédito", () => {
    expect(leerDte(xmlDte({ tipo: "33", lineas: [["Peaje", 1000], ["Peaje", 100, "exenta"], ["Arriendo de Televía", 200]], total: 1528 })))
      .toMatchObject({ peajes: 1290, otros: 238 })
    expect(leerDte(xmlDte({ tipo: "61", lineas: [["Anulación de pasadas", 300]] }))).toMatchObject({ peajes: -300, total: -300 })
    expect(leerDte(xmlDte({ tipo: "61", lineas: [["Correccion intereses 202610", 300]] }))).toMatchObject({ peajes: 0, otros: -300 })
  })
  it("rechaza un XML que no es un DTE", () => {
    expect(() => leerDte("<html>Sesión expirada</html>")).toThrow("DTE")
  })
})

describe("comparación por folio", () => {
  it("cuadra aunque el folio venga con ceros y haya una pasada sin facturar", () => {
    const r = comparar([{ lineas: [["Peajes", 1000], ["Interés", 9]] }], intento([pasada(1000, "0000500"), pasada(130, null)]))
    expect(r).toMatchObject({ estado: "cuadra", facturado: 1000, extraido: 1130, sinFactura: 130 })
  })
  it("descuenta las pasadas de otros meses que trae la misma factura", () => {
    const r = comparar([{ lineas: [["TRANSITO", 1500]] }], intento([pasada(1000, "500")], [{ nombre: "Factura 500", monto: 1000, montoComparado: 1500 }]))
    expect(r).toMatchObject({ estado: "cuadra", otrosMeses: 500, diferencia: 0 })
  })
  it("señala montos distintos y facturas sin detalle", () => {
    const r = comparar([{ lineas: [["Peajes", 1000]] }, { folio: "501", lineas: [["Peajes", 70]] }], intento([pasada(900, "500")]))
    expect(r).toMatchObject({ estado: "diferencia", diferencia: 170 })
    expect(r.facturas.map((f) => f.estado)).toEqual(["diferencia", "sin_detalle"])
  })
  it("distingue cuentas sin extraer, sin cobros y facturas que cruzan meses", () => {
    expect(comparar([{ lineas: [["Peajes", 1000]] }]).estado).toBe("sin_extraer")
    expect(comparar([{ lineas: [["Arriendo TAG", 1000]] }]).estado).toBe("sin_movimientos")
    expect(comparar([], intento([pasada(10, null)])).estado).toBe("sin_facturas")
    const r = comparar([{ periodo: ["2026-10-16", "2026-11-15"], lineas: [["Viajes", 1000]] }], intento([pasada(400, "500")]))
    expect(r).toMatchObject({ estado: "diferencia", facturas: [{ estado: "cruza_meses", mesEstimado: false }] })
  })
  it("asigna el mes por la emisión solo cuando la factura no declara período", () => {
    expect(comparar([{ emision: "2026-12-04", lineas: [["Peajes", 1]] }]).facturas).toMatchObject([{ desde: "2026-11-01", mesEstimado: true }])
    expect(comparar([{ emision: "2026-11-30", lineas: [["Peajes", 1]] }]).facturas).toHaveLength(1)
    expect(comparar([{ emision: "2026-11-05", lineas: [["Peajes", 1]] }]).facturas).toHaveLength(0)
  })
  it("compara totales cuando el portal no informa folios", () => {
    expect(comparar([{ lineas: [["Peajes", 1000]] }], intento([pasada(1000, null)])).estado).toBe("cuadra")
    expect(comparar([{ lineas: [["Peajes", 1000]] }], intento([pasada(900, null)])).estado).toBe("diferencia")
  })
})

describe("respaldo del mes en las facturas recibidas", () => {
  const motivo = (dtes: DatosDte[], i: IntentoCuenta, cero = false) => motivoSinRespaldo("2026-11", dtes.map((d) => leerDte(xmlDte(d))), i, cero)

  it("respalda lo extraído si cuadra y dice por qué no si difiere", () => {
    expect(motivo([{ lineas: [["Peajes", 1000]] }], intento([pasada(1000, "500")]))).toBeNull()
    expect(motivo([{ lineas: [["Peajes", 1500]] }], intento([pasada(1000, "500")]))).toContain("facturado $1.500, extraído $1.000")
    expect(motivo([], intento([pasada(1000, "500")]))).toContain("facturado $0")
  })
  it("acepta el cero sólo si el portal lo dijo y están todas las facturas que muestra", () => {
    const arriendo: DatosDte = { lineas: [["Arriendo Televia", 1000]] }
    expect(motivo([], intento([]), true)).toBeNull()
    expect(motivo([arriendo], intento([], [{ documentosPortal: ["0500"] }]), true)).toBeNull()
    expect(motivo([arriendo], intento([], [{ documentosPortal: ["500", "501"] }]), true)).toContain("no se han recibido facturas que el portal muestra: 501")
    expect(motivo([], intento([]))).toContain("no confirmó que el mes está en cero")
  })
})
