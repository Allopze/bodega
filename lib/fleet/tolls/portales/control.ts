import type { IntentoCuenta } from "./dominio/cobertura"
import { rangoDeMes, sumarDias } from "./dominio/formatos"
import { folioComparable, type Dte } from "./dte"

type Extraido = Pick<IntentoCuenta, "transitos" | "fuentes" | "cobrosRepetidos">

export type EstadoFactura = "cuadra" | "diferencia" | "sin_detalle" | "cruza_meses"
export type EstadoControl = "cuadra" | "diferencia" | "sin_extraer" | "sin_facturas" | "sin_movimientos"

export interface FacturaControlada extends Dte {
  /** El mes se dedujo de la fecha de emisión porque el DTE no informa período. */
  mesEstimado: boolean
  estado: EstadoFactura
  /** Pasadas del mes extraídas con este folio. */
  extraido: number
  /** Pasadas del mismo folio que pertenecen a otros meses, según el detalle leído. */
  otrosMeses: number
  /** Pasadas del mes que esta factura cobra de más. */
  repetido: number
}

export interface ControlConcesionaria {
  estado: EstadoControl
  /** Peajes facturados, sin intereses ni arriendos. */
  facturado: number
  extraido: number
  otrosMeses: number
  /** Pasadas extraídas cuya factura no está en el facturador (aún sin facturar, por ejemplo). */
  sinFactura: number
  /** Cobros repetidos por reclamar. Explican parte de lo facturado, así que no son diferencia. */
  repetido: number
  diferencia: number
  facturas: FacturaControlada[]
  /** Folios recibidos de la concesionaria en la ventana revisada, también los que no cobran pasadas del mes. */
  recibidos: string[]
  /** Folios recibidos que solo cobran intereses, cobranza o arriendo. */
  sinPeajes: string[]
}

/**
 * Mes al que corresponde una factura. Sin período declarado se usa la fecha de emisión:
 * hasta el día 15 se factura el mes anterior; después, el mismo mes.
 */
function periodoDe(dte: Dte): { desde: string; hasta: string; estimado: boolean } {
  if (dte.desde && dte.hasta) return { desde: dte.desde, hasta: dte.hasta, estimado: false }
  const mes = Number(dte.emision.slice(8)) > 15 ? dte.emision : sumarDias(`${dte.emision.slice(0, 7)}-01`, -1)
  return { ...rangoDeMes(mes.slice(0, 7)), estimado: true }
}

/** Compara lo extraído en el mes con las facturas de una concesionaria, folio por folio. */
export function compararConcesionaria(periodo: string, dtes: Dte[], intento: Extraido): ControlConcesionaria {
  const mes = rangoDeMes(periodo)
  const { transitos } = intento
  const porFolio = new Map<string, number>()
  for (const t of transitos) {
    const folio = t.documento ? folioComparable(t.documento) : ""
    porFolio.set(folio, (porFolio.get(folio) ?? 0) + t.monto)
  }
  const detalleOtrosMeses = new Map<string, number>()
  const fuentes = new Map(intento.fuentes.map((f) => [f.respaldo, f]))
  for (const f of fuentes.values()) {
    const raw = /^(?:Factura|Anexo)\D*(\d+)/.exec(f.nombre)?.[1]
    if (!raw || f.montoComparado === undefined) continue
    const folio = folioComparable(raw)
    detalleOtrosMeses.set(folio, (detalleOtrosMeses.get(folio) ?? 0) + f.montoComparado - f.monto)
  }

  const repetidos = new Map<string, number>()
  for (const r of intento.cobrosRepetidos) {
    const folio = folioComparable(r.documento)
    repetidos.set(folio, (repetidos.get(folio) ?? 0) + r.monto)
  }

  const facturas: FacturaControlada[] = []
  for (const dte of dtes) {
    const p = periodoDe(dte)
    // Una factura puede traer pasadas del mes aunque declare otro período.
    if (!porFolio.has(dte.folio) && (p.hasta < mes.desde || p.desde > mes.hasta)) continue
    const extraido = porFolio.get(dte.folio) ?? 0
    const otrosMeses = detalleOtrosMeses.get(dte.folio) ?? 0
    const repetido = repetidos.get(dte.folio) ?? 0
    const cruza = p.desde < mes.desde || p.hasta > mes.hasta
    const estado: EstadoFactura = extraido + otrosMeses + repetido === dte.peajes ? "cuadra"
      : cruza ? "cruza_meses" : porFolio.has(dte.folio) || detalleOtrosMeses.has(dte.folio) ? "diferencia" : "sin_detalle"
    facturas.push({ ...dte, desde: p.desde, hasta: p.hasta, mesEstimado: p.estimado, estado, extraido, otrosMeses, repetido })
  }

  const suma = (valor: (f: FacturaControlada) => number) => facturas.reduce((s, f) => s + valor(f), 0)
  const facturado = suma((f) => f.peajes), otrosMeses = suma((f) => f.otrosMeses), repetido = suma((f) => f.repetido)
  const extraido = transitos.reduce((s, t) => s + t.monto, 0)
  const folios = new Set(facturas.map((f) => f.folio))
  const sinFactura = [...porFolio].filter(([folio]) => !folios.has(folio)).reduce((s, [, monto]) => s + monto, 0)
  const diferencia = facturado - otrosMeses - extraido - repetido
  // Una pasada aún sin facturar no es un faltante. Sin folios en el detalle solo se comparan los totales.
  const cuadra = facturas.every((f) => f.estado === "cuadra") || (transitos.every((t) => !t.documento) && diferencia === 0)
  const estado: EstadoControl = !facturado && !extraido ? "sin_movimientos"
    : !extraido && !otrosMeses ? "sin_extraer" : !facturas.length ? "sin_facturas" : cuadra ? "cuadra" : "diferencia"
  return { estado, facturado, extraido, otrosMeses, sinFactura, repetido, diferencia, facturas, recibidos: dtes.map((d) => d.folio), sinPeajes: dtes.filter((d) => d.peajes === 0).map((d) => d.folio) }
}

/** Ventana de emisión de las facturas que pueden cobrar pasadas del mes: hasta unos 45 días después. */
export function ventanaDeFacturas(periodo: string): { desde: string; hasta: string } {
  const { desde, hasta } = rangoDeMes(periodo)
  return { desde, hasta: sumarDias(hasta, 45) }
}

const clp = (n: number) => `$${n.toLocaleString("es-CL")}`

/** Motivo por el que las facturas recibidas no respaldan la consulta, o null si cuadra. */
export function motivoSinRespaldo(periodo: string, dtes: Dte[], intento: Extraido, ceroEnPortal: boolean): string | null {
  const c = compararConcesionaria(periodo, dtes, intento)
  const recibidos = new Set(c.recibidos)
  const faltan = [...new Set(intento.fuentes.flatMap((f) => f.documentosPortal ?? []))].filter(
    (folio) => !recibidos.has(folioComparable(folio)),
  )
  if (faltan.length) return `no se han recibido facturas que el portal muestra: ${faltan.join(", ")}.`
  if (c.estado === "cuadra") return null
  if (c.estado === "sin_movimientos") return ceroEnPortal ? null : "el portal no confirmó que el mes está en cero."
  return `lo extraído no cuadra con las facturas de compra: facturado ${clp(c.facturado)}, extraído ${clp(c.extraido)}.`
}
