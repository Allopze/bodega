import { REPORTE_EQUIPOS_FILAS } from "@/lib/sst/definitions/reporte-equipos-sections"
import type { PaperHeaderRead } from "./header-read"
import type { PaperDetailRead } from "./detail-read"

/**
 * Lo puro de la lectura del «Reporte de Equipos» en papel: los tipos, la
 * decisión por casilla y la puerta de propuesta. Sin `sharp`, OCR ni nada de
 * servidor, porque también lo importa la pantalla de revisión (un componente de
 * cliente): con la lectura completa en el árbol, el bundle del navegador
 * arrastraba `child_process` y Turbopack no compilaba la página.
 * La lectura de la imagen está en `read-reporte-equipos.ts`.
 */

/** Versión del lector. Viaja con la extracción para auditar con qué se leyó. */
export const READER_VERSION = "reporte-equipos/grilla-2026-12-09"

export type PaperMark = "normal" | "falla" | "blank" | "both"

export interface PaperCellRead {
  mark: PaperMark
  /** 1 = lectura limpia, 0,5 = la mayor manda con tinta tenue, 0 = indistinguible. Ver `decideCell`. */
  confidence: number
}

export interface PaperRowRead {
  /** 0..24, en el orden del papel (`REPORTE_EQUIPOS_FILAS`). */
  rowIndex: number
  /** Id del ítem del camión (`REPORTE_EQUIPOS_FILAS[rowIndex].id`); el del acoplado es `acoplado_<id>`. */
  itemId: string
  camion: PaperCellRead
  acoplado: PaperCellRead
}

/** Caja en fracciones [0,1] de la imagen de la página (no del formulario). */
export interface PaperBox { x0: number; y0: number; x1: number; y1: number }

export interface PaperInkPresence {
  observaciones: boolean
  solucionado: boolean
  controlMantencion: boolean
  horometroTermino: boolean
  firmas: { entrante: boolean; saliente: boolean; supervisor: boolean }
}

export interface PaperReadResult {
  readerVersion: string
  /** `false` = no se reconoció la tabla: nada se propone y se teclea todo. */
  tableFound: boolean
  /** 25 filas cuando `tableFound`; vacío si no. */
  rows: PaperRowRead[]
  /** `null` cuando no se ubicó la tabla (las zonas se ubican respecto de ella). */
  ink: PaperInkPresence | null
  /** N° impreso del talonario, sólo dígitos. `null` si el OCR no lo leyó con seguridad. */
  folio: string | null
  /** Zonas de la página para acercar la foto en la revisión. `null` si no se ubicó la tabla. */
  regions: {
    header: PaperBox
    table: PaperBox
    observaciones: PaperBox
    firmas: PaperBox
  } | null
  /** Aviso para la persona («No se reconoció la tabla; marca a mano»). */
  warning: string | null
  /**
   * Lo manuscrito del encabezado (fecha, equipo, turno, horómetros). Lo escribe
   * después la lectura en segundo plano (`paper-header-reads.ts`); falta en las
   * páginas que nadie ha leído todavía o subidas con el lector apagado.
   */
  header?: PaperHeaderRead | null
  /**
   * Lo manuscrito fuera del encabezado (operador, área, control de mantención,
   * observaciones y solucionado), leído en la misma corrida en segundo plano
   * (2026-12-16). Falta en las páginas leídas antes o con el lector apagado.
   */
  detail?: PaperDetailRead | null
  /**
   * Lo que decidió el registro automático de las páginas limpias
   * (`paper-intake-auto-register.ts`, 2026-12-16), una vez terminadas las dos
   * lecturas. Falta mientras no se evalúa; volver a leer la página lo borra.
   */
  autoRegister?: PaperAutoRegister | null
}

/**
 * El registro automático de una página:
 * - `registered`: se registró sola (sin fallas, sin dudas y con todo lo que la plantilla exige);
 * - `skipped`: queda para revisar, con los motivos para la persona;
 * - `failed`: estaba limpia pero el registro falló (el motivo dice por qué).
 */
export interface PaperAutoRegister {
  /** Versión de las reglas con que se decidió: con reglas nuevas se vuelve a evaluar. */
  version: string
  status: "registered" | "skipped" | "failed"
  /** Motivos legibles; vacío al registrarse. */
  reasons: string[]
  /** Instante ISO de la decisión. */
  at: string
}

export const EMPTY_READ: PaperReadResult = {
  readerVersion: READER_VERSION,
  tableFound: false,
  rows: [],
  ink: null,
  folio: null,
  regions: null,
  warning: "No se reconoció la tabla del reporte: marca cada fila mirando la foto.",
}

/**
 * Fracción de trazo de una casilla. Medido sobre 56 páginas reales transcritas
 * a mano (2026-12-09): una casilla vacía mide 0 salvo restos de línea impresa
 * o un garabato vecino, y una marca —guion, ticket, cruz— mide desde ~0,01
 * (un guion corto en lápiz) hasta 0,25. Entre los dos umbrales es «tenue»: no
 * se decide sola.
 */
const EMPTY_BELOW = 0.008
const MARKED_FROM = 0.015

type InkLevel = "empty" | "faint" | "marked"

function inkLevel(ink: number): InkLevel {
  if (ink >= MARKED_FROM) return "marked"
  return ink < EMPTY_BELOW ? "empty" : "faint"
}

/**
 * Decide un lado de una fila a partir de la tinta de sus dos casillas.
 * `confidence` 1 = lectura limpia (una casilla marcada y la otra vacía, o las
 * dos vacías, o las dos marcadas); 0,5 = la mayor manda pero hay tinta tenue;
 * 0 = no se distingue. Sólo la lectura limpia se propone como respuesta.
 */
export function decideCell(normal: number, falla: number): PaperCellRead {
  const n = inkLevel(normal), f = inkLevel(falla)
  if (n === "empty" && f === "empty") return { mark: "blank", confidence: 1 }
  if (n === "marked" && f === "marked") return { mark: "both", confidence: 1 }
  if (n === "marked" && f === "empty") return { mark: "normal", confidence: 1 }
  if (f === "marked" && n === "empty") return { mark: "falla", confidence: 1 }
  const mark = normal >= falla ? "normal" : "falla"
  const winner = mark === "normal" ? n : f
  const loser = mark === "normal" ? f : n
  if (winner === "marked" || (winner === "faint" && loser === "empty")) return { mark, confidence: 0.5 }
  return { mark, confidence: 0 }
}

/**
 * La respuesta que se propone para una celda leída, o `null` si no hay que
 * proponer nada (la persona decide mirando la foto). Es la única puerta entre
 * la lectura y el formulario: el umbral vive acá y lo fija la medición.
 */
export function proposedResult(cell: PaperCellRead | undefined): "conforming" | "non_conforming" | null {
  if (!cell || cell.confidence < 1) return null
  if (cell.mark === "normal") return "conforming"
  if (cell.mark === "falla") return "non_conforming"
  return null
}

/** Ids de las 25 filas en orden, para quien arme el formulario sin importar la definición. */
export const PAPER_ROW_ITEM_IDS: readonly string[] = REPORTE_EQUIPOS_FILAS.map((item) => item.id)
