/**
 * Fuente de la planilla «Pautas de mantención consolidadas» (2026-12): tipos y validación PURA. No lee archivos (eso es
 * `consolidada-xlsx.ts`, que sólo se importa cuando se pasa `--source <xlsx>`) ni toca la base.
 *
 * La fuente que consume la carga es un JSON sin patentes: encabezados, filas de «Ítems de pauta», filas de «Resumen» con sus
 * totales declarados y la flota contada por pauta y unidad. `validateConsolidada` decide si la planilla es coherente consigo misma
 * (totales contra filas contadas, niveles, unidades) antes de comparar con producción. Una validación con errores detiene la carga.
 */

/** Hojas de la planilla, con su nombre en el libro. */
export const CONSOLIDADA_HOJAS = {
  resumen: "Resumen",
  advertencias: "Advertencias",
  items: "Ítems de pauta",
  flota: "Flota",
  especificacion: "Especificación camiones",
} as const

export type ConsolidadaHoja = keyof typeof CONSOLIDADA_HOJAS

/** Encabezados esperados. «Resumen» los tiene en la fila 13 (columnas B a P); el resto, en la fila 1. */
export const CONSOLIDADA_ENCABEZADOS: Record<ConsolidadaHoja, readonly string[]> = {
  resumen: [
    "Pauta", "Frecuencia", "Equipos", "Ítems mantención", "Ítems lubricación", "Total ítems",
    "Nivel A", "Nivel B", "Nivel C", "Nivel S", "L0", "L1", "L2", "L3", "Matriz origen",
  ],
  advertencias: ["Origen", "Advertencia"],
  items: [
    "Pauta", "Tarea", "Nivel", "Sistema / grupo", "Punto de control", "Acción", "Aplica", "Frecuencia (h)", "Frecuencia (km)",
    "Lubricante", "Método / cantidad", "N° en matriz", "Matriz origen",
  ],
  flota: [
    "Código", "Pauta", "Frecuencia", "Por confirmar", "Faena", "Tipo", "Descripción / equipamiento", "Marca", "Modelo", "Patente",
    "Año", "Unidad", "Camión asociado", "Observación", "Matriz origen",
  ],
  especificacion: [
    "N° en matriz", "Sistema", "Punto de control", "FORD", "FREIGHTLINER", "MERCEDES-BENZ", "VOLKSWAGEN", "VOLVO", "SCANIA", "MAN", "SINOTRUK",
  ],
}

export const CONSOLIDADA_TAREAS = ["Mantención", "Lubricación"] as const
export const CONSOLIDADA_UNIDADES = ["HORAS", "KM"] as const
export const CONSOLIDADA_NIVELES = ["A", "B", "C", "S", "L0", "L1", "L2", "L3"] as const
export type ConsolidadaNivel = (typeof CONSOLIDADA_NIVELES)[number]

/**
 * Puntos de camión que la planilla quitó (Advertencias: 15.3 y 15.6). Siguen en la hoja de especificación por marca, pero no son
 * puntos de la pauta: ninguna nota de marca de ellos se compara ni se carga.
 */
export const PUNTOS_QUITADOS_CAMIONES: readonly string[] = ["15.3", "15.6"]

/** Cuentas de una pauta (o del total): equipos, ítems por tarea y por nivel. */
export interface ConsolidadaCuentas {
  equipos: number
  mantencion: number
  lubricacion: number
  total: number
  niveles: Record<ConsolidadaNivel, number>
}

export interface ConsolidadaResumenFila extends ConsolidadaCuentas {
  pauta: string
  frecuencia: string
  matriz: string
}

export interface ConsolidadaItem {
  /** Número de fila en «Ítems de pauta» (para los mensajes de error). */
  fila: number
  pauta: string
  tarea: string
  nivel: string
  sistema: string
  punto: string
  accion: string
  aplica: string
  frecH: string
  frecKm: string
  lubricante: string
  metodo: string
  /** N.º en la matriz, como TEXTO («1.10» no es «1.1»). */
  n: string
  matriz: string
}

export interface ConsolidadaFlotaGrupo {
  pauta: string
  unidad: string
  /** Equipos de la pauta con esa unidad (la hoja Flota, contada: sin códigos ni patentes). */
  equipos: number
}

/** Celda con nota de marca de la hoja «Especificación camiones» (sólo las que no dicen «Estándar»). */
export interface ConsolidadaNota {
  fila: number
  n: string
  marca: string
  nota: string
}

export interface ConsolidadaSource {
  /** SHA-256 del archivo .xlsx de origen. */
  sha256: string
  encabezados: Record<ConsolidadaHoja, string[]>
  /** Problemas que el lector encontró al leer el libro (p. ej. un N.º guardado como número). Se reportan como errores. */
  lectura: string[]
  /** Filas 14 a 25 de «Resumen»: una por pauta, con sus cifras declaradas. */
  resumen: ConsolidadaResumenFila[]
  /** Fila «Total» de «Resumen» (fila 26). */
  totalResumen: ConsolidadaCuentas
  /** Cifras de cabecera de «Resumen» (B5 a B10) que la validación puede comprobar. */
  cabecera: { pautas: number; items: number; equiposAsignados: number }
  items: ConsolidadaItem[]
  flota: ConsolidadaFlotaGrupo[]
  especificacion: ConsolidadaNota[]
  /** Filas con N.º en la hoja de especificación (incluye las que sólo dicen «Estándar»). */
  especificacionFilas: number
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index])

const nivelesDeTarea = (tarea: string): readonly string[] => (tarea === "Lubricación" ? ["L0", "L1", "L2", "L3"] : ["A", "B", "C", "S"])

function sumOf(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0)
}

function emptyCuentas(): ConsolidadaCuentas {
  return { equipos: 0, mantencion: 0, lubricacion: 0, total: 0, niveles: { A: 0, B: 0, C: 0, S: 0, L0: 0, L1: 0, L2: 0, L3: 0 } }
}

/** Cuentas contadas desde las filas de «Ítems de pauta» (sin equipos: esos vienen de la flota). Sin `pauta`, cuenta todas las filas. */
function countItems(items: readonly ConsolidadaItem[], pauta?: string): Omit<ConsolidadaCuentas, "equipos"> {
  const out = { mantencion: 0, lubricacion: 0, total: 0, niveles: emptyCuentas().niveles }
  for (const item of items) {
    if (pauta !== undefined && item.pauta !== pauta) continue
    if (item.tarea === "Mantención") out.mantencion += 1
    if (item.tarea === "Lubricación") out.lubricacion += 1
    if (item.nivel in out.niveles) out.niveles[item.nivel as ConsolidadaNivel] += 1
  }
  out.total = out.mantencion + out.lubricacion
  return out
}

/** Compara cada cifra declarada con la contada y deja un error por cada una que no calza. */
function compararCuentas(errores: string[], lugar: string, declarado: ConsolidadaCuentas, contado: ConsolidadaCuentas, equipos: boolean) {
  const campos: Array<[string, number, number]> = [
    ...(equipos ? [["Equipos", declarado.equipos, contado.equipos] as [string, number, number]] : []),
    ["Ítems mantención", declarado.mantencion, contado.mantencion],
    ["Ítems lubricación", declarado.lubricacion, contado.lubricacion],
    ["Total ítems", declarado.total, contado.total],
    ...CONSOLIDADA_NIVELES.map((nivel) => [`Nivel ${nivel}`, declarado.niveles[nivel], contado.niveles[nivel]] as [string, number, number]),
  ]
  for (const [campo, dicho, cuenta] of campos) {
    if (dicho !== cuenta) errores.push(`${lugar}: «${campo}» dice ${dicho} y las filas suman ${cuenta}.`)
  }
}

/**
 * Validación de la planilla (pura). Devuelve la lista de errores en español; vacía = coherente. Revisa: encabezados de las cinco
 * hojas, totales de «Resumen» contra las filas contadas (por pauta, por nivel y la fila Total), niveles válidos por tarea, N.º
 * en matriz como texto, unidades HORAS o KM en la flota, equipos por pauta contra la flota y las notas de marca.
 */
export function validateConsolidada(source: ConsolidadaSource): string[] {
  const errores: string[] = [...source.lectura]
  if (!/^[0-9a-f]{64}$/.test(source.sha256)) errores.push("El SHA-256 de la fuente falta o está mal formado.")
  for (const hoja of Object.keys(CONSOLIDADA_HOJAS) as ConsolidadaHoja[]) {
    const reales = source.encabezados[hoja] ?? []
    if (!sameList(reales, CONSOLIDADA_ENCABEZADOS[hoja])) {
      errores.push(`Hoja «${CONSOLIDADA_HOJAS[hoja]}»: los encabezados no son los esperados (leídos: ${reales.join(" | ") || "ninguno"}).`)
    }
  }

  const pautas = source.resumen.map((fila) => fila.pauta)
  const pautaSet = new Set(pautas)
  if (pautaSet.size !== pautas.length) errores.push("«Resumen»: hay pautas repetidas.")
  if (source.cabecera.pautas !== source.resumen.length) {
    errores.push(`«Resumen»: «Pautas» dice ${source.cabecera.pautas} y hay ${source.resumen.length} filas.`)
  }
  if (source.cabecera.items !== source.items.length) {
    errores.push(`«Resumen»: «Ítems de pauta (total)» dice ${source.cabecera.items} y hay ${source.items.length} filas.`)
  }

  const claves = new Set<string>()
  const matrizDe = new Map(source.resumen.map((fila) => [fila.pauta, fila.matriz]))
  for (const item of source.items) {
    const lugar = `«Ítems de pauta», fila ${item.fila} («${item.pauta}», N.º ${item.n || "vacío"})`
    if (!pautaSet.has(item.pauta)) errores.push(`${lugar}: la pauta no aparece en «Resumen».`)
    if (!(CONSOLIDADA_TAREAS as readonly string[]).includes(item.tarea)) errores.push(`${lugar}: tarea «${item.tarea}» desconocida.`)
    else if (!nivelesDeTarea(item.tarea).includes(item.nivel)) {
      errores.push(`${lugar}: nivel «${item.nivel}» no válido para ${item.tarea.toLowerCase()} (se esperaba ${nivelesDeTarea(item.tarea).join(", ")}).`)
    }
    if (!/^\d+(\.\d+)*$/.test(item.n)) errores.push(`${lugar}: el N.º en matriz no es un texto numérico válido.`)
    if (!item.punto.trim()) errores.push(`${lugar}: el punto de control está vacío.`)
    const clave = `${item.pauta}|${item.tarea}|${item.n}`
    if (claves.has(clave)) errores.push(`${lugar}: el N.º ${item.n} se repite en la misma pauta y tarea.`)
    claves.add(clave)
    if (matrizDe.has(item.pauta) && matrizDe.get(item.pauta) !== item.matriz) {
      errores.push(`${lugar}: matriz de origen «${item.matriz}», distinta de la de «Resumen» («${matrizDe.get(item.pauta)}»).`)
    }
  }

  for (const flota of source.flota) {
    if (!pautaSet.has(flota.pauta)) errores.push(`«Flota»: una pauta («${flota.pauta}») no aparece en «Resumen».`)
    if (!(CONSOLIDADA_UNIDADES as readonly string[]).includes(flota.unidad)) {
      errores.push(`«Flota»: la unidad «${flota.unidad}» de «${flota.pauta}» no es HORAS ni KM.`)
    }
    if (!Number.isInteger(flota.equipos) || flota.equipos <= 0) errores.push(`«Flota»: el conteo de «${flota.pauta}» (${flota.unidad}) no es válido.`)
  }

  for (const fila of source.resumen) {
    const lugar = `«Resumen», pauta «${fila.pauta}»`
    const equipos = sumOf(source.flota.filter((grupo) => grupo.pauta === fila.pauta).map((grupo) => grupo.equipos))
    compararCuentas(errores, lugar, fila, { ...countItems(source.items, fila.pauta), equipos }, true)
    if (!fila.matriz.trim()) errores.push(`${lugar}: falta la matriz de origen.`)
  }

  const suma = (campo: (fila: ConsolidadaResumenFila | ConsolidadaCuentas) => number) => sumOf(source.resumen.map(campo))
  const total = source.totalResumen
  const sumaCuentas = {
    equipos: suma((fila) => fila.equipos), mantencion: suma((fila) => fila.mantencion), lubricacion: suma((fila) => fila.lubricacion),
    total: suma((fila) => fila.total),
    niveles: Object.fromEntries(CONSOLIDADA_NIVELES.map((nivel) => [nivel, suma((fila) => fila.niveles[nivel])])) as Record<ConsolidadaNivel, number>,
  }
  compararCuentas(errores, "«Resumen», fila Total (suma de las pautas)", total, sumaCuentas, true)
  compararCuentas(errores, "«Resumen», fila Total (filas contadas)", total, {
    ...countItems(source.items), equipos: sumOf(source.flota.map((grupo) => grupo.equipos)),
  }, true)
  if (source.cabecera.equiposAsignados !== total.equipos) {
    errores.push(`«Resumen»: «Equipos asignados a una pauta» dice ${source.cabecera.equiposAsignados} y la fila Total suma ${total.equipos}.`)
  }

  if (source.especificacionFilas <= 0) errores.push("«Especificación camiones»: no tiene filas con N.º en matriz.")
  for (const nota of source.especificacion) {
    const lugar = `«Especificación camiones», fila ${nota.fila} (N.º ${nota.n}, ${nota.marca})`
    if (!nota.nota.trim() || nota.nota === "Estándar") errores.push(`${lugar}: la nota está vacía o dice «Estándar» (no debía guardarse).`)
    if (!nota.marca.trim()) errores.push(`${lugar}: falta el nombre de la marca.`)
  }
  return errores
}
