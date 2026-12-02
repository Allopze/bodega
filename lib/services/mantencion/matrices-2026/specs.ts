/**
 * Las 10 pautas preventivas de las matrices aprobadas el 2026-12-02, como especificaciones puras.
 *
 * Se construyen desde `data.generated.ts` (texto de las planillas, sin interpretar). No toca la base
 * de datos: la carga en prod es otro paquete (`apply.ts`) y consume estas especificaciones.
 *
 * Reglas de lectura (plan `docs/mantencion/matrices-2026-12/PLAN.md`, §1 y §3):
 *
 * - Intervalos: horas [300, 600, 900, 1200]; km [40.000, 80.000, 120.000, 160.000].
 * - Nivel A → aplica en los 4 hitos; B → 2.º y 4.º; C → solo 4.º; S → los 4, con el detalle
 *   «Revisar nivel; cambiar según seguimiento, manual o análisis de aceite».
 * - Lubricación: L2 → A, L3 → C. L0 y L1 no se cargan (siguen en la hoja impresa).
 * - Columna del tipo: «No aplica» = el punto no va en esa pauta; «Sí» = sin detalle; «Solo X» =
 *   requiere la característica X; cualquier otro texto = detalle del punto.
 * - «Si equipa» y «Si tiene cabina» no son condiciones: quedan como detalle.
 * - Remolques (BATEA / CARRO): si ambas columnas dicen lo mismo, un solo punto que requiere
 *   `[remolque_batea, remolque_carro]` (o la condición «Solo X»); si dicen distinto, dos puntos, cada uno
 *   con su detalle y su característica.
 * - Camiones: «Aplica a» da la condición (Todos / Equipo montado / Pluma / Tracto). Las 8 columnas de
 *   marca: «Estándar» no genera nada; cualquier otro texto es una nota para esa marca.
 *
 * Claves de ítem (únicas dentro de cada pauta), prefijo + N.º de la planilla:
 *   cam-N     camiones y tractos (matriz de camiones)
 *   amp-N     equipo ampliroll (columna AMPLIROLL de la matriz de remolques)
 *   rem-N     remolque arrastrado (BATEA/CARRO de la matriz de remolques); sufijo b/c si la fila se
 *             separa en dos puntos con textos distintos
 *   alub-N    lubricación del equipo ampliroll (AMPLIROLL de la hoja de lubricación de remolques)
 *   rlub-N    lubricación del remolque (BATEA/CARRO de la hoja de lubricación de remolques), con b/c
 *   grp-N     grúa pluma (columna GRÚA PLUMA de la matriz de grúas)
 *   grh-N     grúa horquilla (columna GRÚA HORQUILLA de la matriz de grúas)
 *   crg-N, exc-N, bul-N, rtx-N, mic-N, tra-N   maquinaria por tipo (cargador, excavadora, bulldozer,
 *             retroexcavadora, minicargador, tractor agrícola)
 *   lub-N     lubricación de maquinaria, grúa horquilla o grúa pluma (N.º de la hoja de lubricación)
 */
import * as G from "./data.generated"

// TODO P1: reemplazar por MantEquipmentFeature de lib/mantencion/features.ts
export type MatrixPautaFeature =
  | "ampliroll"
  | "pluma"
  | "aljibe"
  | "recolector"
  | "tracto"
  | "gas"
  | "diesel"
  | "orugas"
  | "ruedas"
  | "remolque_batea"
  | "remolque_carro"
  | "semirremolque"
  | "acoplado"
  | "volteo"
  | "contenedor"
  | "forestal"

/** Catálogo de características del plan (mismo orden). Las pruebas fijan que sea completo. */
export const MATRIX_PAUTA_FEATURES: readonly MatrixPautaFeature[] = [
  "ampliroll", "pluma", "aljibe", "recolector", "tracto", "gas", "diesel", "orugas", "ruedas",
  "remolque_batea", "remolque_carro", "semirremolque", "acoplado", "volteo", "contenedor", "forestal",
]

export type MatrixLevel = "A" | "B" | "C" | "S"

export interface MatrixPautaItemSpec {
  key: string
  name: string
  detail: string | null
  /** Vacío = aplica siempre; con valores = aplica si el equipo tiene **alguna** de ellas. */
  requires: MatrixPautaFeature[]
  /** Uno por intervalo de la pauta, en el mismo orden que `intervals`. */
  applies: boolean[]
}

export interface MatrixPautaGroupSpec {
  name: string
  items: MatrixPautaItemSpec[]
}

export interface MatrixBrandNoteSpec {
  itemKey: string
  /** Nombre en el catálogo `mant_brands`. */
  brand: string
  note: string
}

export interface MatrixPautaSpec {
  name: string
  unit: "km" | "h"
  intervals: number[]
  cyclic: true
  groups: MatrixPautaGroupSpec[]
  brandNotes: MatrixBrandNoteSpec[]
}

export const HOUR_INTERVALS: readonly number[] = [300, 600, 900, 1200]
export const KM_INTERVALS: readonly number[] = [40000, 80000, 120000, 160000]

/** Detalle de los puntos de nivel S (cambio según seguimiento, manual o análisis de aceite). */
export const S_LEVEL_DETAIL = "Revisar nivel; cambiar según seguimiento, manual o análisis de aceite"

const T = true
const F = false
const APPLIES_BY_LEVEL: Record<MatrixLevel, readonly boolean[]> = {
  A: [T, T, T, T],
  B: [F, T, F, T],
  C: [F, F, F, T],
  S: [T, T, T, T],
}

/** Lubricación: L2 se hace en cada servicio (= A) y L3 cada 4 servicios (= C). */
const LUBRICATION_TO_LEVEL: Record<string, MatrixLevel> = { L2: "A", L3: "C" }

const SOLO_FEATURE: Record<string, MatrixPautaFeature> = {
  RUEDAS: "ruedas",
  ORUGAS: "orugas",
  GAS: "gas",
  DIESEL: "diesel",
  VOLTEO: "volteo",
  SEMIRREMOLQUE: "semirremolque",
  ACOPLADO: "acoplado",
  CONTENEDOR: "contenedor",
  FORESTAL: "forestal",
}

const SOLO = /^Solo ([A-ZÁÉÍÓÚÑ]+)(?: · (.+))?$/

/** Marcas de la matriz de camiones → nombre en `mant_brands`. */
const BRANDS: ReadonlyArray<{ column: string; brand: string }> = [
  { column: "FORD", brand: "Ford Cargo" },
  { column: "FREIGHTLINER", brand: "Freightliner" },
  { column: "MERCEDES-BENZ", brand: "Mercedes" },
  { column: "VOLKSWAGEN", brand: "Volkswagen" },
  { column: "VOLVO", brand: "Volvo" },
  { column: "SCANIA", brand: "Scania" },
  { column: "MAN", brand: "MAN" },
  { column: "SINOTRUK", brand: "Sinotruk" },
]

/** Siglas que se quedan en mayúsculas al pasar un sistema a formato oración. */
const ACRONYMS = new Set(["SCR", "EGR", "DPF", "GLP", "ABS", "TDF", "ROPS", "FOPS"])

/** «POSTRATAMIENTO (SCR / EGR / DPF)» → «Postratamiento (SCR / EGR / DPF)». */
export function sentenceCase(text: string): string {
  const lower = text.toLowerCase().replace(/[a-záéíóúñ]+/g, (word) => (ACRONYMS.has(word.toUpperCase()) ? word.toUpperCase() : word))
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

/** Lectura de la columna «Aplica a» de la matriz de camiones. */
export function applicability(text: string): MatrixPautaFeature[] {
  switch (text) {
    case "Todos":
      return []
    case "Equipo montado":
      return ["ampliroll", "pluma", "aljibe", "recolector"]
    case "Pluma":
      return ["pluma"]
    case "Tracto":
      return ["tracto"]
    default:
      throw new Error(`«Aplica a» desconocido: «${text}»`)
  }
}

interface CellReading {
  requires: MatrixPautaFeature[]
  detail: string | null
}

/**
 * Lee una celda de una columna de tipo o de remolque. `null` = «No aplica» (el punto no va en esa
 * columna). `defaults` son las características de la columna cuando la celda no tiene condición.
 */
export function readCell(raw: string, defaults: readonly MatrixPautaFeature[]): CellReading | null {
  if (raw === "") throw new Error("Celda vacía en una columna de tipo")
  if (raw === "No aplica") return null
  if (raw === "Sí") return { requires: [...defaults], detail: null }
  const solo = SOLO.exec(raw)
  if (solo) {
    const keyword = solo[1] ?? ""
    const feature = SOLO_FEATURE[keyword]
    if (!feature) throw new Error(`Condición «Solo ${keyword}» sin característica en el catálogo`)
    return { requires: [feature], detail: solo[2] ?? null }
  }
  return { requires: [...defaults], detail: raw }
}

/** Nivel de una fila de matriz → aplica en cada hito; la lubricación L2/L3 se traduce antes. */
function levelApplies(level: MatrixLevel): boolean[] {
  return [...APPLIES_BY_LEVEL[level]]
}

function isMatrixLevel(level: string): level is MatrixLevel {
  return level === "A" || level === "B" || level === "C" || level === "S"
}

/** Detalle final: el de la celda y, si el punto es S, la instrucción de cambio. */
function combineDetail(parts: Array<string | null | undefined>): string | null {
  const present = parts.filter((part): part is string => typeof part === "string" && part !== "")
  return present.length > 0 ? present.join(" · ") : null
}

function union(...lists: MatrixPautaFeature[][]): MatrixPautaFeature[] {
  const out: MatrixPautaFeature[] = []
  for (const list of lists) for (const feature of list) if (!out.includes(feature)) out.push(feature)
  return out
}

function columnIndex(sheet: { columns: readonly string[] }, name: string): number {
  const index = sheet.columns.indexOf(name)
  if (index < 0) throw new Error(`Falta la columna «${name}» en la planilla`)
  return index
}

function valueAt(values: readonly string[], index: number): string {
  const value = values[index]
  if (value === undefined) throw new Error(`Fila sin valor en la columna ${index}`)
  return value
}

interface Draft {
  group: string
  item: MatrixPautaItemSpec
  brandNotes: MatrixBrandNoteSpec[]
}

function draftFromCell(group: string, key: string, name: string, cell: CellReading, level: MatrixLevel, extraDetail?: string): Draft {
  return {
    group,
    item: {
      key,
      name,
      detail: combineDetail([cell.detail, extraDetail, level === "S" ? S_LEVEL_DETAIL : null]),
      requires: cell.requires,
      applies: levelApplies(level),
    },
    brandNotes: [],
  }
}

/** Matriz de camiones: 83 puntos; «Aplica a» da la condición; las marcas, las notas. */
function camionesDrafts(): Draft[] {
  const sheet = G.CAMIONES
  const applicabilityIndex = columnIndex(sheet, "Aplica a")
  const brandIndexes = BRANDS.map(({ column, brand }) => ({ index: columnIndex(sheet, column), brand }))
  return sheet.rows.map((row) => {
    if (!isMatrixLevel(row.level)) throw new Error(`Nivel desconocido en camiones: ${row.level}`)
    const key = `cam-${row.n}`
    const brandNotes: MatrixBrandNoteSpec[] = []
    for (const { index, brand } of brandIndexes) {
      const note = valueAt(row.values, index)
      if (note !== "Estándar") brandNotes.push({ itemKey: key, brand, note })
    }
    return {
      group: sentenceCase(row.system),
      item: {
        key,
        name: row.point,
        detail: row.level === "S" ? S_LEVEL_DETAIL : null,
        requires: applicability(valueAt(row.values, applicabilityIndex)),
        applies: levelApplies(row.level),
      },
      brandNotes,
    }
  })
}

/** Matriz de remolques, columna AMPLIROLL: puntos del equipo ampliroll, condición [ampliroll]. */
function amplirollDrafts(): Draft[] {
  const sheet = G.REMOLQUES
  const index = columnIndex(sheet, "AMPLIROLL")
  return sheet.rows.flatMap((row) => {
    if (!isMatrixLevel(row.level)) throw new Error(`Nivel desconocido en remolques: ${row.level}`)
    const cell = readCell(valueAt(row.values, index), ["ampliroll"])
    return cell ? [draftFromCell("Equipo ampliroll", `amp-${row.n}`, row.point, cell, row.level)] : []
  })
}

/**
 * Columnas BATEA y CARRO, o sus equivalentes de la hoja de lubricación. Mismo texto en ambas = un punto;
 * textos distintos = dos puntos (sufijos b y c), cada uno con su detalle y característica.
 */
interface TrailerRowLike {
  n: string
  point: string
  level: string
  values: readonly string[]
}

function trailerDrafts<R extends TrailerRowLike>(
  sheet: { columns: readonly string[]; rows: readonly R[] },
  group: string,
  prefix: string,
  levelOf: (level: string) => MatrixLevel | null,
  extraDetailOf: (row: R) => string | undefined,
): Draft[] {
  const bateaIndex = columnIndex(sheet, "BATEA")
  const carroIndex = columnIndex(sheet, "CARRO")
  return sheet.rows.flatMap((row) => {
    const level = levelOf(row.level)
    if (!level) return []
    const bateaText = valueAt(row.values, bateaIndex)
    const carroText = valueAt(row.values, carroIndex)
    const batea = readCell(bateaText, ["remolque_batea"])
    const carro = readCell(carroText, ["remolque_carro"])
    const extra = extraDetailOf(row)
    if (!batea && !carro) return []
    if (batea && carro && bateaText !== carroText) {
      return [
        draftFromCell(group, `${prefix}-${row.n}b`, row.point, batea, level, extra),
        draftFromCell(group, `${prefix}-${row.n}c`, row.point, carro, level, extra),
      ]
    }
    if (batea && carro) {
      const merged: CellReading = { requires: union(batea.requires, carro.requires), detail: batea.detail }
      return [draftFromCell(group, `${prefix}-${row.n}`, row.point, merged, level, extra)]
    }
    const only = batea ?? carro
    return only ? [draftFromCell(group, `${prefix}-${row.n}`, row.point, only, level, extra)] : []
  })
}

/** Matriz de remolques, columnas BATEA y CARRO: el remolque arrastrado por el tracto o camión. */
function remolqueDrafts(): Draft[] {
  return trailerDrafts<G.GeneratedMatrixRow>(
    G.REMOLQUES,
    "Remolque arrastrado",
    "rem",
    (level) => (isMatrixLevel(level) ? level : null),
    () => undefined,
  )
}

/** Lubricación de remolques (L2/L3): equipo ampliroll y remolque, con la misma lógica de columnas. */
function remolqueLubricationDrafts(): Draft[] {
  const sheet = G.LUBRICACION_REMOLQUES
  const index = columnIndex(sheet, "AMPLIROLL")
  const ampliroll = sheet.rows.flatMap((row) => {
    const level = LUBRICATION_TO_LEVEL[row.level]
    if (!level) return []
    const cell = readCell(valueAt(row.values, index), ["ampliroll"])
    return cell ? [draftFromCell("Lubricación de remolques", `alub-${row.n}`, row.point, cell, level, row.method)] : []
  })
  const trailers = trailerDrafts<G.GeneratedLubricationRow>(
    sheet,
    "Lubricación de remolques",
    "rlub",
    (level) => LUBRICATION_TO_LEVEL[level] ?? null,
    (row) => row.method,
  )
  return [...ampliroll, ...trailers]
}

/** Maquinaria por tipo: los puntos de la columna del tipo, agrupados por sistema. */
function maquinariaDrafts(column: string, prefix: string): Draft[] {
  const sheet = G.MAQUINARIA
  const index = columnIndex(sheet, column)
  return sheet.rows.flatMap((row) => {
    if (!isMatrixLevel(row.level)) throw new Error(`Nivel desconocido en maquinaria: ${row.level}`)
    const cell = readCell(valueAt(row.values, index), [])
    return cell ? [draftFromCell(sentenceCase(row.system), `${prefix}-${row.n}`, row.point, cell, row.level)] : []
  })
}

/** Lubricación de un tipo de maquinaria, grúa horquilla o grúa pluma: solo L2 y L3, grupo «Lubricación». */
function lubricationDrafts(sheet: G.GeneratedLubricationSheet, column: string, group: string): Draft[] {
  const index = columnIndex(sheet, column)
  return sheet.rows.flatMap((row) => {
    const level = LUBRICATION_TO_LEVEL[row.level]
    if (!level) return []
    const cell = readCell(valueAt(row.values, index), [])
    return cell ? [draftFromCell(group, `lub-${row.n}`, row.point, cell, level, row.method)] : []
  })
}

/** Grúa horquilla (columna GRÚA HORQUILLA): combustible GAS/DIESEL como condición. */
function gruaHorquillaDrafts(): Draft[] {
  const sheet = G.GRUAS
  const index = columnIndex(sheet, "GRÚA HORQUILLA")
  return sheet.rows.flatMap((row) => {
    if (!isMatrixLevel(row.level)) throw new Error(`Nivel desconocido en grúas: ${row.level}`)
    const cell = readCell(valueAt(row.values, index), [])
    return cell ? [draftFromCell(sentenceCase(row.system), `grh-${row.n}`, row.point, cell, row.level)] : []
  })
}

/** Grúa pluma (columna GRÚA PLUMA), sin condición: la pauta ya es del camión pluma. */
function gruaPlumaDrafts(): Draft[] {
  const sheet = G.GRUAS
  const index = columnIndex(sheet, "GRÚA PLUMA")
  return sheet.rows.flatMap((row) => {
    if (!isMatrixLevel(row.level)) throw new Error(`Nivel desconocido en grúas: ${row.level}`)
    const cell = readCell(valueAt(row.values, index), [])
    return cell ? [draftFromCell(`Grúa pluma — ${sentenceCase(row.system)}`, `grp-${row.n}`, row.point, cell, row.level)] : []
  })
}

/**
 * Camión pluma: un punto de la matriz de camiones que tiene el mismo texto y el mismo nivel que un punto
 * de la grúa pluma es el mismo control sobre el mismo equipo (p. ej. «Revisar nivel de aceite hidráulico
 * y fugas», nivel A). Se conserva el de la grúa, que no tiene condición. Los que tienen texto igual pero
 * nivel distinto (p. ej. «Cambiar aceite hidráulico»: C en el camión, S en la grúa) NO se fusionan: son
 * obligaciones distintas de la planilla y quedan para jefatura.
 */
function withoutPlumaDuplicates(camiones: readonly Draft[], grua: readonly Draft[]): Draft[] {
  const gruaSignatures = new Set(grua.map((draft) => signature(draft)))
  return camiones.filter((draft) => !gruaSignatures.has(signature(draft)))
}

function signature(draft: Draft): string {
  return JSON.stringify([draft.item.name, draft.item.applies])
}

function buildGroups(drafts: readonly Draft[]): MatrixPautaGroupSpec[] {
  const order: string[] = []
  const byName = new Map<string, MatrixPautaItemSpec[]>()
  for (const draft of drafts) {
    const items = byName.get(draft.group)
    if (items) {
      items.push(draft.item)
    } else {
      order.push(draft.group)
      byName.set(draft.group, [draft.item])
    }
  }
  return order.map((name) => ({ name, items: byName.get(name) ?? [] }))
}

function compose(name: string, unit: "km" | "h", intervals: readonly number[], drafts: readonly Draft[]): MatrixPautaSpec {
  return {
    name,
    unit,
    intervals: [...intervals],
    cyclic: true,
    groups: buildGroups(drafts),
    brandNotes: drafts.flatMap((draft) => draft.brandNotes),
  }
}

export const PAUTA_NAMES = {
  camionesHoras: "Pauta preventiva — camiones y tractos (horas)",
  camionesKm: "Pauta preventiva — camiones y tractos (km)",
  pluma: "Pauta preventiva — camión pluma (horas)",
  cargador: "Pauta preventiva — cargador (horas)",
  excavadora: "Pauta preventiva — excavadora (horas)",
  bulldozer: "Pauta preventiva — bulldozer (horas)",
  retroexcavadora: "Pauta preventiva — retroexcavadora (horas)",
  minicargador: "Pauta preventiva — minicargador (horas)",
  tractorAgricola: "Pauta preventiva — tractor agrícola (horas)",
  gruaHorquilla: "Pauta preventiva — grúa horquilla (horas)",
} as const

/**
 * Las 10 pautas, en el orden del plan. Camiones y tractos por horas y por km comparten los mismos puntos
 * (el camión se controla por una u otra unidad); el camión pluma lleva los puntos del camión más la grúa
 * pluma, sin los grupos de ampliroll ni de remolque (decisión del plan: pauta = tipo de equipo).
 */
export function buildMatrixPautas(): MatrixPautaSpec[] {
  const camiones = camionesDrafts()
  const camionesConRemolques = [...camiones, ...amplirollDrafts(), ...remolqueDrafts(), ...remolqueLubricationDrafts()]
  // Columna de la matriz y de la hoja de lubricación tienen el mismo nombre en cada tipo.
  const maquinariaTipos: Array<{ name: string; column: string; prefix: string }> = [
    { name: PAUTA_NAMES.cargador, column: "CARGADOR", prefix: "crg" },
    { name: PAUTA_NAMES.excavadora, column: "EXCAVADORA", prefix: "exc" },
    { name: PAUTA_NAMES.bulldozer, column: "BULLDOZER", prefix: "bul" },
    { name: PAUTA_NAMES.retroexcavadora, column: "RETROEXCAVADORA", prefix: "rtx" },
    { name: PAUTA_NAMES.minicargador, column: "MINICARGADOR", prefix: "mic" },
    { name: PAUTA_NAMES.tractorAgricola, column: "TRACTOR", prefix: "tra" },
  ]
  const grua = gruaPlumaDrafts()
  const maquinaria = maquinariaTipos.map((tipo) =>
    compose(tipo.name, "h", HOUR_INTERVALS, [
      ...maquinariaDrafts(tipo.column, tipo.prefix),
      ...lubricationDrafts(G.LUBRICACION_MAQUINARIA, tipo.column, "Lubricación"),
    ]),
  )
  return [
    compose(PAUTA_NAMES.camionesHoras, "h", HOUR_INTERVALS, camionesConRemolques),
    compose(PAUTA_NAMES.camionesKm, "km", KM_INTERVALS, camionesConRemolques),
    compose(PAUTA_NAMES.pluma, "h", HOUR_INTERVALS, [
      ...withoutPlumaDuplicates(camiones, grua),
      ...grua,
      ...lubricationDrafts(G.LUBRICACION_GRUAS, "GRÚA PLUMA", "Lubricación de grúa pluma"),
    ]),
    ...maquinaria,
    compose(PAUTA_NAMES.gruaHorquilla, "h", HOUR_INTERVALS, [
      ...gruaHorquillaDrafts(),
      ...lubricationDrafts(G.LUBRICACION_GRUAS, "GRÚA HORQUILLA", "Lubricación"),
    ]),
  ]
}

/** Las 10 pautas del plan, construidas una vez desde los datos generados. */
export const MATRIX_PAUTAS: readonly MatrixPautaSpec[] = buildMatrixPautas()
