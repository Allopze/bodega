/**
 * Lo que la planilla consolidada dice que deben tener las 10 pautas de producción. PURO: no toca la base.
 *
 * Usa las mismas reglas de lectura que `specs.ts` (condición «Solo X», nivel → hitos, remolques batea/carro con sufijos b/c, grúa
 * pluma sin los puntos de camión que repiten, lubricación L2 → A y L3 → C), con dos diferencias que son la planilla misma:
 * - la condición de camión viene del texto de «Aplica» (E2): «Sí» no tiene condición, «Solo tracto» pide tracto y «Solo aljibe /
 *   recolector (…)» pide aljibe o recolector, con ese texto como detalle;
 * - no hay puntos 15.3 ni 15.6 de camión (Advertencias de la planilla), ni se leen sus notas de marca.
 * Lubricación L0 y L1 no se cargan (decisión N4): salen en `noCargadas`, con su fila, nunca en silencio.
 */
import { HOUR_INTERVALS, KM_INTERVALS, PAUTA_NAMES, type MatrixPautaFeature } from "./specs"
import { type ConsolidadaItem, type ConsolidadaSource, PUNTOS_QUITADOS_CAMIONES } from "./consolidada-source"
import {
  APPLIES, emparejarRemolques, itemDe, leerCamion, leerPunto, nivelDe, signature,
} from "./consolidada-lectura"

export type ExpectedNivel = "A" | "B" | "C" | "S"

export interface ExpectedItem {
  /** Clave de producción: cam-6.5, amp-1.1, rem-1.3b, grp-2.1, lub-1.2… (prefijo + N.º en matriz, como texto). */
  key: string
  /** Punto de control, tal como está en la planilla. */
  name: string
  detail: string | null
  requires: MatrixPautaFeature[]
  /** Un valor por hito de la pauta, en el orden de los intervalos. */
  applies: boolean[]
  nivel: ExpectedNivel
  /** Remolques (rem/rlub): no se compara la condición, que en producción mezcla batea y carro. */
  condicionLibre: boolean
  /** Dónde está en la planilla (para los mensajes): «Ampliroll», N.º 1.1, fila 84. */
  origen: string
}

export interface ExpectedMarca {
  itemKey: string
  /** Nombre en el catálogo `mant_brands`. */
  marca: string
  nota: string
}

export interface ExpectedPauta {
  nombre: string
  unidad: "h" | "km"
  intervalos: number[]
  items: Map<string, ExpectedItem>
  marcas: ExpectedMarca[]
}

export interface NoCargada {
  pauta: string
  tarea: string
  nivel: string
  n: string
  punto: string
  fila: number
}

export interface ExpectedBuild {
  /** Las 10 pautas de producción, por nombre. */
  pautas: Map<string, ExpectedPauta>
  noCargadas: NoCargada[]
  /** Filas que no se pudieron leer. Si hay alguna, la carga no sigue. */
  errores: string[]
}

/** Marca de la columna de la hoja de especificación → nombre en `mant_brands` (el mismo que usa `specs.ts`). */
export const MARCA_DE_COLUMNA: Record<string, string> = {
  FORD: "Ford Cargo", FREIGHTLINER: "Freightliner", "MERCEDES-BENZ": "Mercedes", VOLKSWAGEN: "Volkswagen",
  VOLVO: "Volvo", SCANIA: "Scania", MAN: "MAN", SINOTRUK: "Sinotruk",
}

/** Las 10 pautas de producción, con su unidad y sus hitos (fijos por diseño, no vienen de la planilla). */
const TARGETS: Array<{ nombre: string; unidad: "h" | "km"; intervalos: number[] }> = [
  { nombre: PAUTA_NAMES.camionesHoras, unidad: "h", intervalos: [...HOUR_INTERVALS] },
  { nombre: PAUTA_NAMES.camionesKm, unidad: "km", intervalos: [...KM_INTERVALS] },
  { nombre: PAUTA_NAMES.pluma, unidad: "h", intervalos: [...HOUR_INTERVALS] },
  { nombre: PAUTA_NAMES.cargador, unidad: "h", intervalos: [...HOUR_INTERVALS] },
  { nombre: PAUTA_NAMES.excavadora, unidad: "h", intervalos: [...HOUR_INTERVALS] },
  { nombre: PAUTA_NAMES.bulldozer, unidad: "h", intervalos: [...HOUR_INTERVALS] },
  { nombre: PAUTA_NAMES.retroexcavadora, unidad: "h", intervalos: [...HOUR_INTERVALS] },
  { nombre: PAUTA_NAMES.minicargador, unidad: "h", intervalos: [...HOUR_INTERVALS] },
  { nombre: PAUTA_NAMES.tractorAgricola, unidad: "h", intervalos: [...HOUR_INTERVALS] },
  { nombre: PAUTA_NAMES.gruaHorquilla, unidad: "h", intervalos: [...HOUR_INTERVALS] },
]

/** Nombres de las 10 pautas de producción que cubre la planilla. */
export const PAUTAS_OBJETIVO: readonly string[] = TARGETS.map((target) => target.nombre)

/** Pautas de maquinaria: la de la planilla («Pauta» de «Ítems de pauta») → su pauta de producción y su prefijo de clave. */
const MAQUINARIA: Record<string, { nombre: string; prefijo: string }> = {
  "Cargador frontal": { nombre: PAUTA_NAMES.cargador, prefijo: "crg" },
  Excavadora: { nombre: PAUTA_NAMES.excavadora, prefijo: "exc" },
  Bulldozer: { nombre: PAUTA_NAMES.bulldozer, prefijo: "bul" },
  Retroexcavadora: { nombre: PAUTA_NAMES.retroexcavadora, prefijo: "rtx" },
  Minicargador: { nombre: PAUTA_NAMES.minicargador, prefijo: "mic" },
  "Tractor agrícola": { nombre: PAUTA_NAMES.tractorAgricola, prefijo: "tra" },
}

const CAMION = "Camión / tracto"
const AMPLIROLL = "Ampliroll"
const BATEA = "Batea"
const CARRO = "Carro de arrastre"
const GRUA_PLUMA = "Grúa pluma"
const GRUA_HORQUILLA = "Grúa horquilla"

/** Pares: lo que la planilla llama cada tipo y lo que hace con sus filas. Pluma va combinada con camión (decisión N3). */
const PAUTAS_DE_CAMION = [PAUTA_NAMES.camionesHoras, PAUTA_NAMES.camionesKm]

/** Construye las 10 pautas esperadas desde las filas de la planilla. Acumula errores en vez de lanzar: la carga los reporta. */
export function buildExpected(source: ConsolidadaSource): ExpectedBuild {
  const errores: string[] = []
  const pautas = new Map<string, ExpectedPauta>(TARGETS.map((target) => [
    target.nombre, { ...target, items: new Map<string, ExpectedItem>(), marcas: [] as ExpectedMarca[] },
  ]))
  const noCargadas: NoCargada[] = []
  const add = (nombre: string, item: ExpectedItem) => {
    const pauta = pautas.get(nombre)!
    if (pauta.items.has(item.key)) errores.push(`«${nombre}»: la clave ${item.key} aparece dos veces (${item.origen}).`)
    else pauta.items.set(item.key, item)
  }

  // Filas cargables, agrupadas por familia. Las de lubricación L0 y L1 se listan aparte (N4).
  type Fila = { row: ConsolidadaItem; nivel: ExpectedNivel }
  const familias = new Map<string, Fila[]>()
  for (const row of source.items) {
    const nivel = nivelDe(row)
    if (nivel === "no-cargada") {
      noCargadas.push({ pauta: row.pauta, tarea: row.tarea, nivel: row.nivel, n: row.n, punto: row.punto, fila: row.fila })
      continue
    }
    if (nivel === null) {
      errores.push(`«Ítems de pauta», fila ${row.fila} («${row.pauta}», N.º ${row.n}): nivel «${row.nivel}» no válido para ${row.tarea.toLowerCase()}.`)
      continue
    }
    const lista = familias.get(row.pauta) ?? []
    lista.push({ row, nivel })
    familias.set(row.pauta, lista)
  }
  for (const pauta of familias.keys()) {
    if (![CAMION, AMPLIROLL, BATEA, CARRO, GRUA_PLUMA, GRUA_HORQUILLA, ...Object.keys(MAQUINARIA)].includes(pauta)) {
      errores.push(`«Ítems de pauta»: la pauta «${pauta}» no tiene destino en producción.`)
    }
  }
  const de = (nombre: string): Fila[] => familias.get(nombre) ?? []
  const lectura = (fila: Fila, leer: () => { requires: MatrixPautaFeature[]; detail: string | null }) => {
    try {
      return leer()
    } catch (error) {
      errores.push(`«${fila.row.pauta}», N.º ${fila.row.n}, fila ${fila.row.fila}: ${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }

  // 1. Camiones: los 81 puntos a camiones h y km; pluma recibe los que no repiten un punto de la grúa pluma (como la carga original).
  const gruaMantencion = de(GRUA_PLUMA).filter((fila) => fila.row.tarea === "Mantención")
  const firmasGrua = new Set(gruaMantencion.map((fila) => signature(fila.row.punto, APPLIES[fila.nivel])))
  for (const fila of de(CAMION)) {
    const leido = lectura(fila, () => leerCamion(fila.row, fila.nivel))
    if (!leido) continue
    const item = itemDe(`cam-${fila.row.n}`, fila.row, fila.nivel, leido, false)
    for (const nombre of PAUTAS_DE_CAMION) add(nombre, item)
    if (!firmasGrua.has(signature(fila.row.punto, APPLIES[fila.nivel]))) add(PAUTA_NAMES.pluma, item)
  }

  // 2. Ampliroll: puntos amp-N (mantención) y alub-N (lubricación L2/L3), en camiones h y km.
  for (const fila of de(AMPLIROLL)) {
    const prefijo = fila.row.tarea === "Mantención" ? "amp" : "alub"
    const leido = lectura(fila, () => leerPunto(fila.row, fila.nivel, ["ampliroll"]))
    if (!leido) continue
    const item = itemDe(`${prefijo}-${fila.row.n}`, fila.row, fila.nivel, leido, false)
    for (const nombre of PAUTAS_DE_CAMION) add(nombre, item)
  }

  // 3. Remolques: batea y carro, mantención (rem) y lubricación L2/L3 (rlub), emparejados por N.º.
  const remolques = [...de(BATEA), ...de(CARRO)]
  const mantencionRemolques = remolques.filter((fila) => fila.row.tarea === "Mantención")
  const lubRemolques = remolques.filter((fila) => fila.row.tarea === "Lubricación")
  for (const { item } of [...emparejarRemolques(mantencionRemolques, "rem", errores), ...emparejarRemolques(lubRemolques, "rlub", errores)]) {
    for (const nombre of PAUTAS_DE_CAMION) add(nombre, item)
  }

  // 4. Grúa pluma (grp-N) y grúa horquilla (grh-N), con su lubricación L2/L3 (lub-N) en su pauta.
  for (const fila of gruaMantencion) {
    const leido = lectura(fila, () => leerPunto(fila.row, fila.nivel, []))
    if (leido) add(PAUTA_NAMES.pluma, itemDe(`grp-${fila.row.n}`, fila.row, fila.nivel, leido, false))
  }
  for (const fila of de(GRUA_PLUMA).filter((f) => f.row.tarea === "Lubricación")) {
    const leido = lectura(fila, () => leerPunto(fila.row, fila.nivel, []))
    if (leido) add(PAUTA_NAMES.pluma, itemDe(`lub-${fila.row.n}`, fila.row, fila.nivel, leido, false))
  }
  for (const fila of de(GRUA_HORQUILLA)) {
    const prefijo = fila.row.tarea === "Mantención" ? "grh" : "lub"
    const leido = lectura(fila, () => leerPunto(fila.row, fila.nivel, []))
    if (leido) add(PAUTA_NAMES.gruaHorquilla, itemDe(`${prefijo}-${fila.row.n}`, fila.row, fila.nivel, leido, false))
  }

  // 5. Maquinaria: crg, exc, bul, rtx, mic, tra (mantención) y lub-N (lubricación L2/L3), cada una en su pauta.
  for (const [planilla, { nombre, prefijo }] of Object.entries(MAQUINARIA)) {
    for (const fila of de(planilla)) {
      const clave = `${fila.row.tarea === "Mantención" ? prefijo : "lub"}-${fila.row.n}`
      const leido = lectura(fila, () => leerPunto(fila.row, fila.nivel, []))
      if (leido) add(nombre, itemDe(clave, fila.row, fila.nivel, leido, false))
    }
  }

  // 6. Notas de marca de camión: la hoja de especificación, para camiones h y km; pluma sin los puntos que repiten la grúa.
  const camiones = new Set(de(CAMION).map((fila) => `cam-${fila.row.n}`))
  for (const nota of source.especificacion) {
    const marca = MARCA_DE_COLUMNA[nota.marca]
    if (!marca) {
      errores.push(`«Especificación camiones», fila ${nota.fila}: la marca «${nota.marca}» no tiene nombre en el catálogo.`)
      continue
    }
    if (PUNTOS_QUITADOS_CAMIONES.includes(nota.n)) continue
    const key = `cam-${nota.n}`
    if (!camiones.has(key)) {
      errores.push(`«Especificación camiones», fila ${nota.fila}: la nota del N.º ${nota.n} no corresponde a ningún punto de Camión / tracto.`)
      continue
    }
    for (const nombre of PAUTAS_DE_CAMION) pautas.get(nombre)!.marcas.push({ itemKey: key, marca, nota: nota.nota })
    const itemPluma = pautas.get(PAUTA_NAMES.pluma)!.items.get(key)
    if (itemPluma) pautas.get(PAUTA_NAMES.pluma)!.marcas.push({ itemKey: key, marca, nota: nota.nota })
  }

  return { pautas, noCargadas, errores }
}
