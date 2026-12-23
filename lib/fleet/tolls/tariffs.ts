/**
 * Lee los tarifarios que publica el MOP y los pasa al catálogo de peajes.
 *
 * Sólo los de precio fijo por categoría: son los que tienen puntos en uso. Los urbanos (Costanera Norte y las dos
 * Vespucio) cobran por horario, cambian de tabla cada año y ninguno de sus pórticos está habilitado para estimar.
 *
 * Nadie mira estos precios antes de que se usen, así que ante cualquier duda —una columna que falta, una fila que no
 * se reconoce, un salto de precio— se lanza `TariffError` y el catálogo queda como estaba.
 */
import { addDaysToPlainDate, formatCLP } from "@/lib/utils"
import { categories, type Catalog, type Gate } from "./catalog"
import mop from "./mop.json"

/** Un trozo de texto del PDF: centro horizontal, altura desde el borde inferior y contenido. */
export type TextItem = readonly [x: number, y: number, text: string]
/** Precios por columna del documento, en el orden de `LAYOUTS[cuenta].columns` y con el de `categories` adentro. */
export type Tariff = { year: number; columns: (number | null)[][] }

/** El documento no calza con lo esperado. El mensaje lo lee quien administra. */
export class TariffError extends Error {}

type Layout = {
  /** Nombre del archivo en la página del MOP; cambia un poco cada año. */
  file: RegExp
  title: RegExp
  payment: "TAG" | "Ambos"
  /** Columnas que se usan. Un punto toma la primera que lo contiene. */
  columns: { header: RegExp; holds: (point: Gate) => boolean }[]
}

const kinds = new Map(mop.map((row) => [row[0], row[6]]))
const kind = (point: Gate) => kinds.get(point.id)
const named = (header: RegExp, name = header) => ({ header, holds: (point: Gate) => name.test(plain(point.name)) })

export const LAYOUTS: Record<string, Layout> = {
  valles_biobio_chome: {
    file: /CONCE\w*-CABRERO/i,
    title: /CONCEPCION - CABRERO/,
    payment: "Ambos",
    columns: [named(/HUINANCO/), named(/PUENTES NEGROS/)],
  },
  ruta_nahuelbuta_chome: {
    file: /NAHUELBUTA/i,
    title: /RUTA NAHUELBUTA/,
    payment: "Ambos",
    columns: [named(/RENAICO/), named(/COIHUE/), named(/SANTA FE/)],
  },
  costa_arauco_chome: {
    file: /RUTA-160/i,
    title: /RUTA 160/,
    payment: "Ambos",
    columns: [named(/CHIVILINGO/), named(/CURANILAHUE/), named(/PILPILCO/)],
  },
  puente_industrial_chome: {
    file: /PUENTE-INDUSTRIAL/i,
    title: /PUENTE INDUSTRIAL/,
    payment: "TAG",
    columns: [named(/CON TAG/, /PUENTE INDUSTRIAL/)],
  },
  ruta_maipo_chome: {
    file: /(SANTIAGO|STGO)-TALCA/i,
    title: /SANTIAGO - TALCA/,
    payment: "Ambos",
    columns: [
      named(/RIO MAIPO/),
      named(/GABRIELA/),
      named(/TOCORNAL/),
      { header: /LATERAL RUTA 5/, holds: (point) => kind(point) === "Lateral" },
      { header: /TRONCAL RUTA 5/, holds: (point) => kinds.has(point.id) },
    ],
  },
  ruta_sur_chome: {
    file: /CHILLAN-COLLIPULLI/i,
    title: /CHILLAN - COLLIPULLI/,
    payment: "Ambos",
    columns: [
      { header: /TRONCAL/, holds: (point) => kind(point) === "Troncal" },
      { header: /LATERAL/, holds: (point) => kind(point) === "Lateral" },
    ],
  },
}

/** Mayúsculas, sin tildes y con espacios simples. */
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toUpperCase()
}

/** Los textos de la primera página: los tarifarios tienen una sola. Consume `data`. */
export async function pdfItems(data: Uint8Array): Promise<TextItem[]> {
  const { getDocumentProxy } = await import("unpdf")
  const page = await (await getDocumentProxy(data)).getPage(1)
  const { items } = await page.getTextContent()
  return items.flatMap((item) =>
    "str" in item && item.str.trim() ? [[item.transform[4] + item.width / 2, item.transform[5], item.str.trim()] as const] : [],
  )
}

const PRICE = /^\$ ?\d{1,3}(\.\d{3})*$/
const DASH = /^[-–—]+$/
const ROW_START = /^(MOTOS?|AUTOS?|BUS(ES)?|CAMION(ES)?|CAMIONETAS?)\b/
/** Las columnas de precios están a más de 80 puntos; dentro de una, el texto se mueve menos de 15. */
const COLUMN_GAP = 40
/** Una fila de la tabla mide al menos 36 puntos; sus precios y su primera línea de texto se desvían hasta 13. */
const ROW_SLACK = 16

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

/** Lee el tarifario de una concesionaria. Lanza `TariffError` si algo no se reconoce. */
export function readTariff(account: string, items: readonly TextItem[]): Tariff {
  const layout = LAYOUTS[account]!
  const all = plain(items.map(([, , text]) => text).join(" "))
  const year = Number(/TARIFAS (20\d\d)/.exec(all)?.[1])
  if (!year || !layout.title.test(all)) throw new TariffError("el documento no es el tarifario esperado")

  const prices: TextItem[][] = []
  for (const item of items.filter(([, , text]) => PRICE.test(text)).sort((a, b) => a[0] - b[0])) {
    const column = prices.at(-1)
    if (column && item[0] - column.at(-1)![0] < COLUMN_GAP) column.push(item)
    else prices.push([item])
  }
  if (!prices.length) throw new TariffError("el documento no trae precios legibles")
  const centers = prices.map((column) => mean(column.map(([x]) => x)))
  const top = Math.max(...prices.flat().map(([, y]) => y)) + ROW_SLACK
  const nearest = (x: number) => centers.findIndex((center) => Math.abs(center - x) < COLUMN_GAP)

  // Un guion es «no cobra» sólo dentro de la tabla; en el título separa las ciudades.
  for (const item of items) {
    const column = DASH.test(item[2]) && item[1] < top ? nearest(item[0]) : -1
    if (column >= 0) prices[column]!.push(item)
  }

  const labels = rowLabels(items.filter(([x, y, text]) => y < top && x < centers[0]! - COLUMN_GAP && !PRICE.test(text) && !DASH.test(text)))
  const rows = labels.map(categoriesOf)
  if (new Set(rows.flat()).size !== rows.flat().length) throw new TariffError("hay una categoría repetida")
  for (const column of prices) column.sort((a, b) => b[1] - a[1])
  for (const [i] of rows.entries()) {
    const heights = prices.flatMap((column) => (column[i] ? [column[i][1]] : []))
    if (Math.max(...heights) - Math.min(...heights) > ROW_SLACK) throw new TariffError("los precios no están alineados por fila")
  }
  if (prices.some((column) => column.length !== rows.length)) throw new TariffError("hay filas sin precio o precios sin fila")

  const headers = centers.map((_, i) =>
    plain(
      items
        .filter(([x, y, text]) => y >= top && nearest(x) === i && !/TARIFAS/i.test(text))
        .sort((a, b) => b[1] - a[1])
        .map(([, , text]) => text)
        .join(" "),
    ),
  )
  return {
    year,
    columns: layout.columns.map(({ header }) => {
      const found = headers.flatMap((text, i) => (header.test(text) ? [i] : []))
      if (found.length !== 1) throw new TariffError(`no se encontró la columna «${header.source}»`)
      const amounts: (number | null)[] = categories.map(() => null)
      for (const [i, row] of rows.entries()) {
        const text = prices[found[0]!]![i]![2]
        for (const category of row) amounts[category] = DASH.test(text) ? null : Number(text.replace(/\D/g, ""))
      }
      return amounts
    }),
  }
}

/** Une las líneas de cada fila: «Autos y camionetas» + «con remolque». */
function rowLabels(items: TextItem[]): string[] {
  const labels: string[] = []
  for (const [, , text] of [...items].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    const line = plain(text)
    const previous = labels.at(-1)
    // «Camiones de 2 Ejes,» sigue en «Camionetas doble rueda»: la coma manda sobre la palabra inicial.
    if (previous === undefined || (ROW_START.test(line) && !/(,| Y| DE)$/.test(previous))) labels.push(line)
    else labels[labels.length - 1] = `${previous} ${line}`
  }
  return labels
}

/** Categorías de la plataforma (posición en `categories`) que cubre una fila del documento. */
function categoriesOf(label: string): number[] {
  const more = /^\w+ (DE )?MAS (DE )?(2|DOS) EJES/.test(label)
  const two = /^\w+ (DE )?(2|DOS) EJES/.test(label)
  if (/^MOTO/.test(label)) return [0]
  if (/^AUTO/.test(label)) return /CON [YO] SIN REMOLQUE/.test(label) ? [1, 2] : /CON REMOLQUE/.test(label) ? [2] : [1]
  if (/^CAMIONETAS? DOBLE RUEDA/.test(label)) return [7]
  if (/^BUSES Y CAMIONES$/.test(label)) return [3, 4, 5, 6]
  if (/^BUS/.test(label) && (more || two)) return [more ? 5 : 3]
  if (/^CAMION(ES)? CON REMOLQUE$/.test(label)) return [9]
  if (/^CAMION(ES)?\b/.test(label) && more) return [6]
  if (/^CAMION(ES)?\b/.test(label) && two) return [4, ...(/DOBLE RUEDA/.test(label) ? [7] : []), ...(/MAQUINARIA/.test(label) ? [8] : [])]
  throw new TariffError(`no se reconoce la fila «${label.toLowerCase()}»`)
}

/** Los precios se redondean a $50 o $100, así que en los más bajos un reajuste normal ya pasa del 20 %. */
const jump = (before: number, after: number) => Math.abs(after - before) > Math.max(before * 0.2, 100)

function checkChange(point: Gate, before: Gate["rates"][number], after: (number | null)[]) {
  if (before.start !== 0 || before.end !== 1440 || before.direction !== "*" || new Set(before.days).size < 8)
    throw new TariffError(`${point.name} tiene una regla con horario o sentido que el documento no trae`)
  for (const [i, category] of categories.entries()) {
    const [a, b] = [before.amounts[i], after[i]]
    if (!a && !b) continue
    if (!a || !b || jump(a, b))
      throw new TariffError(`${point.name}, ${category.toLowerCase()}: pasaría de ${a ? formatCLP(a) : "no cobrar"} a ${b ? formatCLP(b) : "no cobrar"}`)
  }
}

/**
 * Agrega al catálogo las tarifas de un documento, sin tocar los intervalos anteriores.
 *
 * - Un año sin tarifas parte el 1 de enero, aunque el documento aparezca después.
 * - Si el año ya tiene tarifas, sólo se cambian con `replace` (el MOP reemplazó un documento que ya se había leído) y
 *   desde `today`: el documento no dice desde cuándo rige. Sin `replace`, lo que haya mandado una persona se respeta.
 */
export function applyTariff(
  catalog: Catalog,
  account: string,
  tariff: Tariff,
  { source, today, replace }: { source: string; today: string; replace: boolean },
): { catalog: Catalog; changed: boolean } {
  const { columns, payment } = LAYOUTS[account]!
  const [first, last] = [`${tariff.year}-01-01`, `${tariff.year}-12-31`]
  let changed = false
  const points = catalog.points.map((point) => {
    const column = point.account === account ? columns.findIndex(({ holds }) => holds(point)) : -1
    if (column < 0) return point
    const amounts = tariff.columns[column]!
    const previous = point.rates.filter((rate) => rate.from <= last).sort((a, b) => a.to.localeCompare(b.to)).at(-1)
    const loaded = previous !== undefined && previous.to >= first
    if (loaded && (!replace || String(previous.amounts) === String(amounts))) return point
    if (previous) checkChange(point, previous, amounts)
    const from = loaded && today > first ? today : first
    changed = true
    return {
      ...point,
      rates: [
        ...point.rates.flatMap((rate) =>
          rate.to < from || rate.from > last ? [rate] : rate.from < from ? [{ ...rate, to: addDaysToPlainDate(from, -1) }] : [],
        ),
        { from, to: last, payment, direction: "*" as const, days: [0, 1, 2, 3, 4, 5, 6, 7], start: 0, end: 1440, amounts, source, label: "Fija" },
      ],
    }
  })
  return { catalog: { ...catalog, points }, changed }
}
