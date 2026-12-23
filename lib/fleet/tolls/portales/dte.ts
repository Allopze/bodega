/** Factura de compra de una concesionaria, leída del XML que recibe el facturador. */
export interface Dte {
  rut: string
  tipo: string
  folio: string
  emision: string
  /** Período de facturación declarado. Varias concesionarias no lo informan. */
  desde: string | null
  hasta: string | null
  total: number
  /** Cargos por pasadas, con IVA si la factura es afecta. Negativo en notas de crédito. */
  peajes: number
  /** Intereses, cobranza, arriendo de TAG y otros cargos que no son pasadas. */
  otros: number
}

const NO_ES_PEAJE = /INTER[EÉ]S|MORA|COBRANZA|ARRIENDO|TELEV[IÍ]A|HABILITACI[OÓ]N|REPOSICI[OÓ]N|GASTO/i

const valor = (xml: string, etiqueta: string) => new RegExp(`<${etiqueta}>([^<]*)</${etiqueta}>`).exec(xml)?.[1]?.trim() ?? null

/** Folio comparable: algunas concesionarias lo rellenan con ceros en su portal. */
export const folioComparable = (folio: string) => folio.trim().replace(/^0+(?=\d)/, "")

export function leerDte(xml: string): Dte {
  const encabezado = /<Encabezado>[\s\S]*?<\/Encabezado>/.exec(xml)?.[0] ?? ""
  const rut = valor(encabezado, "RUTEmisor"), tipo = valor(encabezado, "TipoDTE"), folio = valor(encabezado, "Folio")
  const emision = valor(encabezado, "FchEmis"), total = Number(valor(encabezado, "MntTotal") ?? NaN)
  if (!rut || !tipo || !folio || !emision || !Number.isFinite(total)) throw new Error("El XML no es un DTE legible.")

  const signo = tipo === "61" ? -1 : 1
  // Los montos de línea vienen netos en facturas afectas, salvo que el emisor los declare brutos.
  const conIva = tipo === "33" && valor(encabezado, "MntBruto") !== "1" ? 1 + Number(valor(encabezado, "TasaIVA") ?? 19) / 100 : 1
  let peajes = 0
  for (const [detalle] of xml.matchAll(/<Detalle>[\s\S]*?<\/Detalle>/g)) {
    if (NO_ES_PEAJE.test(valor(detalle, "NmbItem") ?? "")) continue
    peajes += Number(valor(detalle, "MontoItem") ?? 0) * (valor(detalle, "IndExe") ? 1 : conIva)
  }
  peajes = tipo === "61" ? 0 - Math.round(peajes) : Math.round(peajes)
  return {
    rut, tipo, folio: folioComparable(folio), emision,
    desde: valor(encabezado, "PeriodoDesde"), hasta: valor(encabezado, "PeriodoHasta"),
    total: total * signo, peajes, otros: total * signo - peajes,
  }
}
