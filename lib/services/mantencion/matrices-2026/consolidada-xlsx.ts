/**
 * Lector del libro `.xlsx` de la planilla consolidada (exceljs) y su SHA-256. SÓLO lo importa el script cuando se le pasa
 * `--source <xlsx>`, con `await import()`: la imagen de producción (`seed-mantencion`) no trae exceljs y el bundle lo deja externo.
 *
 * Lee por posición: los encabezados los compara después `validateConsolidada`, que es quien decide. Dos casos de Excel que no se
 * leen en silencio: un N.º en matriz guardado como número (1.10 pasaría a 1.1) queda en `lectura` como error; y una fórmula
 * COUNTIF/COUNTIFS sin valor en caché cuenta cero (la planilla no guarda el cero), que la validación contrasta con las filas.
 * La fila de flota no sale del lector con códigos ni patentes: sólo cuenta equipos por pauta y unidad.
 */
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import ExcelJS from "exceljs"
import {
  CONSOLIDADA_ENCABEZADOS, CONSOLIDADA_HOJAS, CONSOLIDADA_NIVELES, type ConsolidadaCuentas, type ConsolidadaFlotaGrupo, type ConsolidadaHoja,
  type ConsolidadaItem, type ConsolidadaNivel, type ConsolidadaNota, type ConsolidadaResumenFila, type ConsolidadaSource,
} from "./consolidada-source"

type Hoja = ExcelJS.Worksheet

/** Texto de una celda (fórmulas: su resultado en caché). Vacío si no hay nada. */
function textOf(cell: ExcelJS.Cell): string {
  const value = cell.value as unknown
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return value.trim()
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (value instanceof Date) return value.toISOString()
  if (typeof value === "object") {
    const record = value as Record<string, unknown>
    if (Array.isArray(record.richText)) return (record.richText as Array<{ text: string }>).map((part) => part.text).join("").trim()
    if ("result" in record && record.result !== undefined && record.result !== null) return String(record.result).trim()
    if (typeof record.text === "string") return record.text.trim()
  }
  return ""
}

/** Cifra de una celda. Una fórmula COUNTIF/COUNTIFS sin caché es cero; cualquier otra cosa que no sea número se registra. */
function numberOf(cell: ExcelJS.Cell, lugar: string, lectura: string[]): number {
  const value = cell.value as unknown
  if (typeof value === "number") return value
  if (value === null || value === undefined) {
    lectura.push(`${lugar}: celda vacía; se esperaba una cifra.`)
    return 0
  }
  if (typeof value === "object" && "formula" in (value as object)) {
    const { formula, result } = value as { formula: string; result?: unknown }
    if (typeof result === "number") return result
    if (result === undefined && /^COUNTIFS?\(/.test(formula)) return 0
  }
  lectura.push(`${lugar}: se esperaba una cifra y hay «${textOf(cell) || "vacío"}».`)
  return 0
}

function hojaDe(libro: ExcelJS.Workbook, hoja: ConsolidadaHoja): Hoja {
  const nombre = CONSOLIDADA_HOJAS[hoja]
  const ws = libro.getWorksheet(nombre)
  if (!ws) throw new Error(`Falta la hoja «${nombre}» en el libro.`)
  return ws
}

function encabezadosDe(ws: Hoja, fila: number, desde: number, cuantas: number): string[] {
  const row = ws.getRow(fila)
  return Array.from({ length: cuantas }, (_, index) => textOf(row.getCell(desde + index)))
}

/** Columnas de «Resumen» (fila 13 = encabezado; B = pauta, en el orden de `CONSOLIDADA_ENCABEZADOS.resumen`). */
const COL_RESUMEN = { pauta: 2, frecuencia: 3, equipos: 4, mantencion: 5, lubricacion: 6, total: 7, matriz: 16 } as const
const COL_NIVEL_RESUMEN: Record<ConsolidadaNivel, number> = { A: 8, B: 9, C: 10, S: 11, L0: 12, L1: 13, L2: 14, L3: 15 }

/** Resumen: encabezado en la fila 13 (B a P), filas 14 a 25 por pauta, fila 26 Total, y la cabecera en B5 a B10. */
function leerResumen(ws: Hoja, lectura: string[]): {
  encabezados: string[]
  resumen: ConsolidadaResumenFila[]
  totalResumen: ConsolidadaCuentas
  cabecera: { pautas: number; items: number; equiposAsignados: number }
} {
  const encabezados = encabezadosDe(ws, 13, 2, CONSOLIDADA_ENCABEZADOS.resumen.length)
  const cuentasDe = (fila: number): ConsolidadaCuentas => {
    const row = ws.getRow(fila)
    const lugar = (campo: string) => `«Resumen», fila ${fila} («${textOf(row.getCell(COL_RESUMEN.pauta))}»), ${campo}`
    const niveles = {} as Record<ConsolidadaNivel, number>
    for (const nivel of CONSOLIDADA_NIVELES) niveles[nivel] = numberOf(row.getCell(COL_NIVEL_RESUMEN[nivel]), lugar(`Nivel ${nivel}`), lectura)
    return {
      equipos: numberOf(row.getCell(COL_RESUMEN.equipos), lugar("Equipos"), lectura),
      mantencion: numberOf(row.getCell(COL_RESUMEN.mantencion), lugar("Ítems mantención"), lectura),
      lubricacion: numberOf(row.getCell(COL_RESUMEN.lubricacion), lugar("Ítems lubricación"), lectura),
      total: numberOf(row.getCell(COL_RESUMEN.total), lugar("Total ítems"), lectura),
      niveles,
    }
  }
  const resumen: ConsolidadaResumenFila[] = []
  let totalResumen: ConsolidadaCuentas | null = null
  for (let fila = 14; fila <= 26; fila++) {
    const row = ws.getRow(fila)
    const pauta = textOf(row.getCell(COL_RESUMEN.pauta))
    if (!pauta) continue
    if (pauta === "Total") {
      totalResumen = cuentasDe(fila)
      continue
    }
    resumen.push({
      pauta,
      frecuencia: textOf(row.getCell(COL_RESUMEN.frecuencia)),
      matriz: textOf(row.getCell(COL_RESUMEN.matriz)),
      ...cuentasDe(fila),
    })
  }
  const cabeceraDe = (etiqueta: string): number => {
    for (let fila = 1; fila <= 12; fila++) {
      if (textOf(ws.getRow(fila).getCell(2)) === etiqueta) return numberOf(ws.getRow(fila).getCell(3), `«Resumen», «${etiqueta}»`, lectura)
    }
    lectura.push(`«Resumen»: falta la cifra «${etiqueta}».`)
    return -1
  }
  return {
    encabezados,
    resumen,
    totalResumen: totalResumen ?? { equipos: 0, mantencion: 0, lubricacion: 0, total: 0, niveles: { A: 0, B: 0, C: 0, S: 0, L0: 0, L1: 0, L2: 0, L3: 0 } },
    cabecera: {
      pautas: cabeceraDe("Pautas (una por tipo de equipo)"),
      items: cabeceraDe("Ítems de pauta (total)"),
      equiposAsignados: cabeceraDe("Equipos asignados a una pauta"),
    },
  }
}

/** «Ítems de pauta»: una fila por punto, columnas en el orden de `CONSOLIDADA_ENCABEZADOS.items`. */
function leerItems(ws: Hoja, lectura: string[]): { encabezados: string[]; items: ConsolidadaItem[] } {
  const encabezados = encabezadosDe(ws, 1, 1, CONSOLIDADA_ENCABEZADOS.items.length)
  const items: ConsolidadaItem[] = []
  ws.eachRow({ includeEmpty: false }, (row, fila) => {
    if (fila === 1) return
    const celda = (index: number) => row.getCell(index + 1)
    const pauta = textOf(celda(0))
    if (!pauta) return
    const nCell = celda(11)
    if (typeof nCell.value === "number") {
      lectura.push(`«Ítems de pauta», fila ${fila} («${pauta}»): el N.º en matriz está guardado como número; debe ser texto (1.10 no es 1.1).`)
    }
    items.push({
      fila,
      pauta,
      tarea: textOf(celda(1)),
      nivel: textOf(celda(2)),
      sistema: textOf(celda(3)),
      punto: textOf(celda(4)),
      accion: textOf(celda(5)),
      aplica: textOf(celda(6)),
      frecH: textOf(celda(7)),
      frecKm: textOf(celda(8)),
      lubricante: textOf(celda(9)),
      metodo: textOf(celda(10)),
      n: textOf(nCell),
      matriz: textOf(celda(12)),
    })
  })
  return { encabezados, items }
}

/** «Flota»: sólo cuenta equipos por pauta y unidad. Códigos, patentes y demás datos de equipo no salen de aquí. */
function leerFlota(ws: Hoja): { encabezados: string[]; flota: ConsolidadaFlotaGrupo[] } {
  const encabezados = encabezadosDe(ws, 1, 1, CONSOLIDADA_ENCABEZADOS.flota.length)
  const conteo = new Map<string, ConsolidadaFlotaGrupo>()
  ws.eachRow({ includeEmpty: false }, (row, fila) => {
    if (fila === 1) return
    const pauta = textOf(row.getCell(2))
    const codigo = textOf(row.getCell(1))
    if (!pauta && !codigo) return
    const unidad = textOf(row.getCell(12))
    const clave = `${pauta}\u0000${unidad}`
    const actual = conteo.get(clave)
    if (actual) actual.equipos += 1
    else conteo.set(clave, { pauta, unidad, equipos: 1 })
  })
  return { encabezados, flota: [...conteo.values()].sort((a, b) => `${a.pauta}${a.unidad}`.localeCompare(`${b.pauta}${b.unidad}`, "es")) }
}

/** «Especificación camiones»: sólo las celdas con nota (las que dicen «Estándar» no se guardan). */
function leerEspecificacion(ws: Hoja): { encabezados: string[]; especificacion: ConsolidadaNota[]; filas: number } {
  const encabezados = encabezadosDe(ws, 1, 1, CONSOLIDADA_ENCABEZADOS.especificacion.length)
  const marcas = encabezados.slice(3)
  const especificacion: ConsolidadaNota[] = []
  let filas = 0
  ws.eachRow({ includeEmpty: false }, (row, fila) => {
    if (fila === 1) return
    const n = textOf(row.getCell(1))
    if (!n) return
    filas += 1
    marcas.forEach((marca, index) => {
      const nota = textOf(row.getCell(index + 4))
      if (nota && nota !== "Estándar") especificacion.push({ fila, n, marca, nota })
    })
  })
  return { encabezados, especificacion, filas }
}

/** Lee el libro entero y devuelve la fuente. No valida: eso lo hace `validateConsolidada` antes de cualquier comparación. */
export async function readConsolidadaXlsx(path: string): Promise<ConsolidadaSource> {
  const buffer = await readFile(path)
  const sha256 = createHash("sha256").update(buffer).digest("hex")
  const libro = new ExcelJS.Workbook()
  await libro.xlsx.load(Buffer.from(buffer) as never)
  const lectura: string[] = []
  const resumen = leerResumen(hojaDe(libro, "resumen"), lectura)
  const items = leerItems(hojaDe(libro, "items"), lectura)
  const flota = leerFlota(hojaDe(libro, "flota"))
  const especificacion = leerEspecificacion(hojaDe(libro, "especificacion"))
  const advertencias = encabezadosDe(hojaDe(libro, "advertencias"), 1, 1, CONSOLIDADA_ENCABEZADOS.advertencias.length)
  return {
    sha256,
    encabezados: {
      resumen: resumen.encabezados,
      advertencias,
      items: items.encabezados,
      flota: flota.encabezados,
      especificacion: especificacion.encabezados,
    },
    lectura,
    resumen: resumen.resumen,
    totalResumen: resumen.totalResumen,
    cabecera: resumen.cabecera,
    items: items.items,
    flota: flota.flota,
    especificacion: especificacion.especificacion,
    especificacionFilas: especificacion.filas,
  }
}
