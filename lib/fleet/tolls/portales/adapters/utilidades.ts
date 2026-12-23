import { readFileSync } from "node:fs"
import ExcelJS from "exceljs"
import type { Page } from "patchright"
import { sinHora } from "../dominio/modelos"
import { fechaUtcIso, parsearFechaHora, parsearMontoCLP } from "../dominio/formatos"
import { normalizarPatente } from "../dominio/patentes"
import type { TransitoAdapter } from "./base"

/**
 * Nombres posibles de cada columna en los archivos Excel, CSV o tablas HTML que
 * exportan las oficinas virtuales de las concesionarias chilenas.
 *
 * El orden de cada lista es su PRIORIDAD: si una planilla trae varias columnas que
 * coinciden (ej. "Monto Neto" y "Total"), gana el alias que aparece primero en la lista,
 * sin importar el orden de las columnas en la planilla.
 */
export interface MapeoColumnasPortal {
  patente: string[]
  fecha: string[]
  /** Si el portal separa fecha y hora en dos columnas. */
  hora?: string[]
  puntoCobro: string[]
  monto: string[]
  sentido?: string[]
  categoria?: string[]
  documento?: string[]
}

export const COLUMNAS_COMUNES: MapeoColumnasPortal = {
  patente: ["PATENTE", "PPU", "PLACAPATENTE", "PLACA", "MATRICULA", "PATENTEVEHICULO", "VEHICULO"],
  fecha: [
    "FECHATRANSITO",
    "FECHAHORATRANSITO",
    "FECHAHORA",
    "FECHAYHORA",
    "FECHACIRCULACION",
    "FECHAPASADA",
    "FECHA",
    "FECHADECOBRO",
    "DIA",
  ],
  hora: ["HORA", "HORATRANSITO", "HORAPASADA", "HORACIRCULACION"],
  puntoCobro: [
    "PORTICO",
    "NOMBREPORTICO",
    "PORTICOPLAZA",
    "PLAZA",
    "PLAZADEPEAJE",
    "PUNTOCOBRO",
    "PUNTODECOBRO",
    "PEAJE",
    "TAGPORTICO",
    "ESTACION",
    "TRAMO",
  ],
  // Prioridad: monto del tránsito > monto con IVA/total > neto
  monto: [
    "MONTOTRANSITO",
    "VALORTRANSITO",
    "MONTO",
    "TARIFA",
    "IMPORTE",
    "VALOR",
    "COBRO",
    "MONTOBRUTO",
    "MONTOTOTAL",
    "TOTAL",
    "MONTONETO",
  ],
  sentido: ["SENTIDO", "DIRECCION", "ORIENTACION", "VIA", "EJE"],
  categoria: ["CATEGORIA", "CAT", "TIPOVEHICULO", "CLASE", "CLASETARIFA"],
  documento: ["DOCUMENTO", "FACTURA", "BOLETA", "NRODOCUMENTO", "NUMERODOCUMENTO", "FOLIO", "NRODOC"],
}

/**
 * Coincidencias parciales usadas solo si ningún alias exacto coincide
 * (ej. "N° Patente", "Fecha de Tránsito (dd/mm)", "Monto $ c/IVA").
 */
const PATRONES_PARCIALES: Partial<Record<keyof MapeoColumnasPortal, { incluye: RegExp; excluye?: RegExp }>> = {
  patente: { incluye: /PATENTE|PPU|PLACA/ },
  fecha: { incluye: /^FECHA/, excluye: /EMISION|VENC|FACTURA|PAGO|DOCUMENTO|BOLETA|CORTE|ACTIVACION/ },
  puntoCobro: { incluye: /PORTICO|PLAZA|PEAJE/ },
  monto: { incluye: /^(MONTO|VALOR|TARIFA|IMPORTE)/, excluye: /NETO|IVA|EXENTO/ },
}

export interface ResultadoParseoPortal {
  transitos: TransitoAdapter[]
  filasIgnoradas: number
  erroresFila?: string[]
  advertencias: string[]
  /** Si el encabezado incluye una columna de pórtico/plaza (indica detalle de tránsitos). */
  tienePuntoCobro?: boolean
}

export interface OpcionesParseoTabular {
  /** Descarta la tabla si no tiene columna de pórtico/plaza (evita confundir resúmenes con detalle). */
  requierePuntoCobro?: boolean
}

/** Firma OLE2/CFB de los `.xls` binarios (BIFF8) de Excel 97-2003. */
const FIRMA_OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

export class FormatoNoSoportadoError extends Error {}

/**
 * Parsea un archivo descargado desde un portal de concesionaria detectando automáticamente
 * su formato real:
 *   - `.xlsx` (OOXML zip `PK\x03\x04`)
 *   - Tabla HTML guardada con extensión `.xls` (`<table ...>`)
 *   - Texto delimitado `.csv` / `.tsv` (`;`, `,` o `\t`)
 *
 * Lanza `FormatoNoSoportadoError` para PDF, `.xls` binarios (97-2003) y páginas HTML sin tabla.
 */
export async function parsearArchivoPortal(
  origen: string | Buffer | ArrayBuffer,
  mapeo: MapeoColumnasPortal = COLUMNAS_COMUNES,
): Promise<ResultadoParseoPortal> {
  const buf =
    typeof origen === "string"
      ? readFileSync(origen)
      : Buffer.isBuffer(origen)
        ? origen
        : Buffer.from(origen)

  if (buf.length === 0) {
    return { transitos: [], filasIgnoradas: 0, advertencias: ["Archivo vacío (0 bytes)."] }
  }
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b) {
    return parsearExcelPortal(buf, mapeo)
  }
  if (buf.length >= 8 && FIRMA_OLE.every((b, i) => buf[i] === b)) {
    throw new FormatoNoSoportadoError("El archivo es un Excel antiguo (97-2003) y ningún portal entregaba ese formato.")
  }
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") {
    throw new FormatoNoSoportadoError("El archivo es un PDF; se requiere el detalle en Excel/CSV.")
  }

  const textoArchivo = decodificarTextoChileno(buf)
  if (/<table[\s>]|<tr[\s>]/i.test(textoArchivo)) {
    return parsearTablaHtmlString(textoArchivo, mapeo)
  }
  if (/^\s*<(!doctype\s+html|html)/i.test(textoArchivo)) {
    throw new FormatoNoSoportadoError(
      "El portal devolvió una página HTML sin tabla en lugar del archivo (¿sesión expirada o error del portal?).",
    )
  }

  return parsearCsvTexto(textoArchivo, mapeo)
}

/**
 * Parsea un archivo `.xlsx` descargado desde el portal de una concesionaria.
 * Revisa TODAS las hojas: si alguna tiene columna de pórtico/plaza, solo se usan esas
 * (las hojas de resumen se descartan para no duplicar montos).
 */
export async function parsearExcelPortal(
  origen: string | Buffer | ArrayBuffer,
  mapeo: MapeoColumnasPortal = COLUMNAS_COMUNES,
): Promise<ResultadoParseoPortal> {
  const libro = new ExcelJS.Workbook()
  if (typeof origen === "string") {
    await libro.xlsx.readFile(origen)
  } else {
    const buf = Buffer.isBuffer(origen) ? origen : Buffer.from(origen)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await libro.xlsx.load(buf as any)
  }

  if (libro.worksheets.length === 0) {
    return { transitos: [], filasIgnoradas: 0, advertencias: ["El Excel descargado no contiene hojas."] }
  }

  const resultados: ResultadoHoja[] = []
  for (const hoja of libro.worksheets) {
    const filas: unknown[][] = []
    for (let r = 1; r <= hoja.rowCount; r++) {
      const row = hoja.getRow(r)
      const valores: unknown[] = []
      for (let c = 1; c <= Math.min(row.cellCount, 60); c++) {
        const cell = row.getCell(c)
        const valor = valorCeldaExcel(cell.value)
        valores.push(cell.value instanceof Date && String(valor).endsWith("T00:00:00") && !/[hs]/i.test(cell.numFmt) ? String(valor).slice(0,10) : valor)
      }
      filas.push(valores)
    }
    const res = parsearFilasTabulares(filas, mapeo)
    resultados.push({ ...res, hoja: hoja.name, conEncabezado: res.tienePuntoCobro !== undefined })
  }

  return elegirHojasDetalle(resultados)
}

type ResultadoHoja = ResultadoParseoPortal & { hoja: string; conEncabezado: boolean }

/**
 * Combina las hojas de un libro: si alguna tiene columna de pórtico/plaza, solo se usan esas
 * (las hojas de resumen se descartan para no duplicar montos).
 */
function elegirHojasDetalle(resultados: ResultadoHoja[]): ResultadoParseoPortal {
  const conEncabezado = resultados.filter((r) => r.conEncabezado)
  if (conEncabezado.length === 0) {
    return {
      transitos: [],
      filasIgnoradas: resultados.reduce((s, r) => s + r.filasIgnoradas, 0),
      advertencias: [
        `Ninguna hoja (${resultados.map((r) => `"${r.hoja}"`).join(", ")}) tiene encabezado con columnas Patente, Fecha y Monto.`,
      ],
    }
  }
  const detalle = conEncabezado.some((r) => r.tienePuntoCobro)
    ? conEncabezado.filter((r) => r.tienePuntoCobro)
    : conEncabezado

  const advertencias: string[] = []
  const descartadas = conEncabezado.filter((r) => !detalle.includes(r))
  if (descartadas.length > 0) {
    advertencias.push(`Hojas de resumen ignoradas (sin columna de pórtico): ${descartadas.map((r) => `"${r.hoja}"`).join(", ")}.`)
  }
  return {
    transitos: detalle.flatMap((r) => r.transitos),
    filasIgnoradas: detalle.reduce((s, r) => s + r.filasIgnoradas, 0),
    advertencias: [...advertencias, ...detalle.flatMap((r) => r.advertencias)],
    erroresFila: detalle.flatMap(r => r.erroresFila ?? []),
    tienePuntoCobro: detalle.some((r) => r.tienePuntoCobro),
  }
}

/** Valor de celda ExcelJS conservando números como `number` (no como texto). */
function valorCeldaExcel(valor: ExcelJS.CellValue): unknown {
  if (valor === null || valor === undefined) return null
  if (valor instanceof Date) return fechaUtcIso(valor)
  if (typeof valor === "number" || typeof valor === "boolean") return valor
  if (typeof valor === "object") {
    if ("richText" in valor) return valorCeldaExcel(valor.richText.map((t) => t.text).join(""))
    if ("result" in valor) return valorCeldaExcel(valor.result as ExcelJS.CellValue)
    if ("text" in valor) return valorCeldaExcel(valor.text as ExcelJS.CellValue)
    if ("error" in valor) return null
  }
  const s = String(valor).trim()
  return s === "" ? null : s
}

export function parsearTablaHtmlString(
  html: string,
  mapeo: MapeoColumnasPortal = COLUMNAS_COMUNES,
): ResultadoParseoPortal {
  const filas: string[][] = []
  for (const mTr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const celdas: string[] = []
    for (const mTd of mTr[1]!.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)) {
      celdas.push(decodificarEntidadesHtml(mTd[1]!.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim())
    }
    if (celdas.length > 0) filas.push(celdas)
  }
  return parsearFilasTabulares(filas, mapeo)
}

export function decodificarEntidadesHtml(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, nombre: string) => ENTIDADES_HTML[nombre.toLowerCase()] ?? m)
}

const ENTIDADES_HTML: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  ntilde: "ñ",
  uuml: "ü",
  deg: "°",
  ordm: "º",
}

export function parsearCsvTexto(
  contenido: string,
  mapeo: MapeoColumnasPortal = COLUMNAS_COMUNES,
): ResultadoParseoPortal {
  const lineas = contenido.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lineas.length === 0) return { transitos: [], filasIgnoradas: 0, advertencias: ["Archivo vacío."] }

  const muestra = lineas.slice(0, 10).join("\n")
  const conteo = (re: RegExp) => muestra.match(re)?.length ?? 0
  const candidatos: [string, number][] = [
    ["\t", conteo(/\t/g)],
    [";", conteo(/;/g)],
    [",", conteo(/,/g)],
  ]
  const sep = candidatos.sort((a, b) => b[1] - a[1])[0]![0]

  const filas = lineas.map((linea) => partirLineaCsv(linea, sep))
  return parsearFilasTabulares(filas, mapeo)
}

/**
 * Extrae todas las filas de una tabla HTML en Playwright (`selectorTabla`, ej. `"table.transitos"`)
 * y las convierte en `TransitoAdapter[]`.
 */
export async function extraerTablaHtml(
  page: Page,
  selectorTabla: string,
  mapeo: MapeoColumnasPortal = COLUMNAS_COMUNES,
): Promise<ResultadoParseoPortal> {
  const filas = await page.$$eval(`${selectorTabla} tr`, (trs) =>
    trs.map((tr) => Array.from(tr.querySelectorAll("th, td"), (celda) => (celda.textContent ?? "").trim())),
  )
  return parsearFilasTabulares(filas, mapeo)
}

type IndicesColumnas = Partial<Record<keyof MapeoColumnasPortal, number>>

/**
 * Detecta las columnas de una fila de encabezado candidata respetando la prioridad
 * de alias y sin asignar una misma columna a dos campos.
 */
function detectarColumnas(candidata: unknown[], mapeo: MapeoColumnasPortal): IndicesColumnas {
  const claves = candidata.map(normalizarClaveColumna)
  const usadas = new Set<number>()
  const encontrados: IndicesColumnas = {}
  const campos = Object.keys(mapeo) as (keyof MapeoColumnasPortal)[]

  // 1. Coincidencia exacta, por prioridad de alias
  for (const campo of campos) {
    const alias = (mapeo[campo] ?? []).map(normalizarClaveColumna)
    for (const a of alias) {
      const idx = claves.findIndex((k, i) => k === a && !usadas.has(i))
      if (idx !== -1) {
        encontrados[campo] = idx
        usadas.add(idx)
        break
      }
    }
  }

  // 2. Coincidencia parcial para los campos esenciales que siguen sin columna
  for (const [campo, patron] of Object.entries(PATRONES_PARCIALES) as [keyof MapeoColumnasPortal, { incluye: RegExp; excluye?: RegExp }][]) {
    if (encontrados[campo] !== undefined || !mapeo[campo]) continue
    const idx = claves.findIndex((k, i) => !usadas.has(i) && k !== "" && patron.incluye.test(k) && !patron.excluye?.test(k))
    if (idx !== -1) {
      encontrados[campo] = idx
      usadas.add(idx)
    }
  }
  return encontrados
}

/**
 * Convierte una matriz de celdas (de Excel, CSV o HTML) en `TransitoAdapter[]`.
 * Ignora filas de totales, subtítulos o encabezados repetidos.
 */
export function parsearFilasTabulares(
  filas: unknown[][],
  mapeo: MapeoColumnasPortal = COLUMNAS_COMUNES,
  opciones: OpcionesParseoTabular = {},
): ResultadoParseoPortal {
  const advertencias: string[] = []
  let filaEnc = -1
  let indices: IndicesColumnas = {}
  let encabezadosRaw: string[] = []

  for (let r = 0; r < Math.min(filas.length, 30); r++) {
    const candidata = filas[r] ?? []
    const encontrados = detectarColumnas(candidata, mapeo)
    if (encontrados.patente !== undefined && encontrados.monto !== undefined && encontrados.fecha !== undefined) {
      filaEnc = r
      indices = encontrados
      encabezadosRaw = candidata.map((c, i) => (c !== null && c !== undefined && String(c).trim() ? String(c).trim() : `col_${i + 1}`))
      break
    }
  }

  if (filaEnc === -1) {
    return {
      transitos: [],
      filasIgnoradas: filas.length,
      advertencias: ["No se encontró fila de encabezado con columnas Patente, Fecha y Monto."],
    }
  }

  const tienePuntoCobro = indices.puntoCobro !== undefined
  if (opciones.requierePuntoCobro && !tienePuntoCobro) {
    return {
      transitos: [],
      filasIgnoradas: filas.length,
      advertencias: ["Tabla descartada: no tiene columna de pórtico/plaza (parece un resumen, no el detalle de tránsitos)."],
      tienePuntoCobro,
    }
  }

  const transitos: TransitoAdapter[] = []
  const erroresFila: string[] = []
  let filasIgnoradas = 0
  const celdaTexto = (v: unknown): string | null => {
    if (v === null || v === undefined) return null
    const s = String(v).trim()
    return s === "" ? null : s
  }

  for (let r = filaEnc + 1; r < filas.length; r++) {
    const fila = filas[r] ?? []
    if (fila.every((v) => v === null || v === undefined || String(v).trim() === "")) continue

    const rawPatente = fila[indices.patente!]
    const patente = normalizarPatente(rawPatente)
    if (!patente) {
      if (fila[indices.fecha!] && !/^\s*(?:sub)?total/i.test(String(rawPatente ?? ""))) {
        erroresFila.push(`Fila ${r + 1}: patente inválida.`)
      }
      filasIgnoradas++
      continue
    }

    const rawFecha = fila[indices.fecha!]
    const rawHora = indices.hora !== undefined ? fila[indices.hora] : undefined
    const fechaHora = parsearFechaHora(rawFecha, rawHora)
    const monto = parsearMontoCLP(fila[indices.monto!])

    if (!fechaHora || monto === null) {
      filasIgnoradas++
      erroresFila.push(
        `Fila ${r + 1}: fecha ("${String(rawFecha)}") o monto ("${String(fila[indices.monto!])}") inválido para patente ${patente}.`,
      )
      continue
    }

    const raw: Record<string, unknown> = {}
    encabezadosRaw.forEach((nombre, i) => {
      if (fila[i] !== undefined && fila[i] !== null && fila[i] !== "") {
        raw[nombre] = fila[i] instanceof Date ? (fila[i] as Date).toISOString() : fila[i]
      }
    })

    transitos.push({
      patente,
      patentePortal: String(rawPatente),
      fechaHora,
      horaInformada: celdaTexto(rawHora) !== null || /[T ]\d{1,2}:/.test(String(rawFecha)) ||
        (typeof rawFecha === "number" && rawFecha % 1 !== 0),
      puntoCobro: (indices.puntoCobro !== undefined ? celdaTexto(fila[indices.puntoCobro]) : null) ?? "Pórtico s/i",
      sentido: indices.sentido !== undefined ? celdaTexto(fila[indices.sentido]) : null,
      categoria: indices.categoria !== undefined ? celdaTexto(fila[indices.categoria]) : null,
      monto,
      documento: indices.documento !== undefined ? celdaTexto(fila[indices.documento]) : null,
      raw,
    })
  }

  if (transitos.length > 0 && transitos.every((t) => sinHora(t.fechaHora, t.horaInformada))) {
    advertencias.push(
      "El archivo no informa la hora de los tránsitos (solo fecha): las pasadas repetidas de una patente por el mismo pórtico el mismo día se conservan numeradas.",
    )
  }

  return { transitos, filasIgnoradas, erroresFila, advertencias: [...advertencias, ...erroresFila], tienePuntoCobro }
}

export function filtrarPorRangoFechas(
  transitos: TransitoAdapter[],
  desde: string,
  hasta: string,
): TransitoAdapter[] {
  return transitos.filter((t) => {
    const f = t.fechaHora.slice(0, 10)
    return f >= desde && f <= hasta
  })
}

/**
 * Une tránsitos de varias FUENTES que pueden solaparse (dos archivos, dos tablas, factura +
 * no facturados) sin perder pasadas legítimas: si un mismo tránsito (patente, fecha-hora,
 * pórtico y monto) aparece N veces en una sola fuente se conservan N (ej. dos pasadas el mismo
 * día en un portal que no informa hora), pero si aparece en varias fuentes se cuenta la
 * cantidad máxima vista en una sola de ellas.
 */
export function unirFuentes(fuentes: TransitoAdapter[][]): { unicos: TransitoAdapter[]; duplicados: number } {
  // Comparar todas las versiones antes de preferir una factura. Si hay varias
  // incompatibles se conservan sus filas para que armarLote bloquee el cierre.
  const grupos = new Map<string, Map<string, {fila: TransitoAdapter, cantidad: number}>>()
  let total = 0
  for (const fuente of fuentes) {
    const veces = new Map<string, number>()
    for (const t of fuente) {
      total++
      const sinTiempo = sinHora(t.fechaHora, t.horaInformada)
      const discriminador = sinTiempo ? "día:" + t.monto : Math.sign(t.monto)
      const clave = JSON.stringify([t.patente, t.fechaHora, t.puntoCobro.trim().toUpperCase(), discriminador])
      const variante = JSON.stringify([t.documento ?? "", t.sentido?.trim().toUpperCase() ?? "", t.monto])
      const k = clave + variante
      const n = (veces.get(k) ?? 0) + 1
      veces.set(k, n)
      const grupo = grupos.get(clave) ?? new Map<string, {fila: TransitoAdapter, cantidad: number}>()
      grupos.set(clave, grupo)
      const version = grupo.get(variante)
      if (!version) grupo.set(variante, {fila:t, cantidad:n})
      else version.cantidad = Math.max(version.cantidad, n)
    }
  }
  const unicos: TransitoAdapter[] = []
  for (const grupo of grupos.values()) {
    const versiones = [...grupo.values()]
    const facturadas = versiones.filter(v => v.fila.documento)
    for (const v of versiones) {
      const t = v.fila
      // Una factura puede modificar la tarifa de un pendiente con identidad inequívoca.
      const factura = facturadas[0]
      const solapadas = !t.documento && factura && facturadas.length === 1 && versiones.length === 2 &&
        !contradictorios(t, factura.fila) ? factura.cantidad : 0
      for (let i = solapadas; i < v.cantidad; i++) unicos.push(t)
    }
  }
  return { unicos, duplicados: total - unicos.length }
}

export function contradictorios(a: TransitoAdapter, b: TransitoAdapter): boolean {
  if (a.sentido && b.sentido && a.sentido.trim().toUpperCase() !== b.sentido.trim().toUpperCase()) return true
  if (a.documento && b.documento && a.documento !== b.documento) return true
  return Boolean(a.documento) === Boolean(b.documento) && a.monto !== b.monto
}

function normalizarClaveColumna(valor: unknown): string {
  if (valor === null || valor === undefined) return ""
  return String(valor)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
}

function decodificarTextoChileno(buf: Buffer): string {
  const utf8 = buf.toString("utf8")
  // Si contiene caracteres de reemplazo UTF-8 inválidos, decodificar como Latin-1 / Windows-1252
  return utf8.includes("�") ? buf.toString("latin1") : utf8
}

function partirLineaCsv(linea: string, sep: string): string[] {
  const res: string[] = []
  let actual = ""
  let enComillas = false
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i]!
    if (ch === '"') {
      if (enComillas && linea[i + 1] === '"') {
        actual += '"'
        i++
      } else {
        enComillas = !enComillas
      }
    } else if (ch === sep && !enComillas) {
      res.push(actual.trim())
      actual = ""
    } else {
      actual += ch
    }
  }
  res.push(actual.trim())
  return res
}

/** Pausa breve aleatoria para no saturar los portales de las concesionarias. */
export async function pausaHumana(minMs = 600, maxMs = 1400): Promise<void> {
  // PEAJES_RITMO alarga (2) o acorta (0,5) todas las pausas entre consultas a los portales.
  const ritmo = Number(process.env.PEAJES_RITMO || 1)
  const ms = Math.floor((minMs + Math.random() * (maxMs - minMs)) * (ritmo >= 0 ? ritmo : 1))
  await new Promise((r) => setTimeout(r, ms))
}
