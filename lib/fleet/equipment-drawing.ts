import { MANT_EQUIPMENT_FEATURE_LABELS } from "@/lib/mantencion/features"
import type { EquipmentSystem } from "@/lib/mantencion/equipment-systems"

/**
 * El dibujo de un equipo en su ficha: una imagen del camión o la máquina y, por cada parte (`EQUIPMENT_SYSTEMS`), la pieza sola en rojo, en ámbar y
 * con sus materiales, más la «ventana» por donde se ve a través de la carrocería. Las imágenes viven en `public/equipos/<key>/`; lo que
 * sigue es lo que hace falta para colocarlas, y viaja del servidor al navegador sólo para el equipo que se está mirando.
 *
 * Todas las medidas van en % del dibujo, para que sirvan a cualquier ancho.
 */
export interface EquipmentDrawing {
  /** Carpeta en `public/equipos/`. */
  key: string
  /** Qué parte hay en cada punto, en filas comprimidas («<parte><repeticiones>.»): lo lee el puntero. */
  zones: { width: number; height: number; order: readonly EquipmentSystem[]; rle: string }
  /** Dónde toca la guía de cada rótulo, y si el rótulo va arriba o abajo del equipo. */
  anchors: Record<EquipmentSystem, { x: number; y: number; side: "top" | "bottom" }>
  /** La rueda que pasa por delante del motor (la delantera de un camión, la trasera de un cargador): ahí no se abre su ventana. */
  frontWheel: { x: number; y: number; rx: number; ry: number } | null
  /** Dónde va pintado el código del equipo (la puerta de un camión, el letrero de una máquina): el centro del texto y su tamaño (en % del ancho). */
  code: { x: number; y: number; size: number } | null
  /**
   * Cuánto color conserva la pintura cuando hay una falla marcada; sin él, todo. Las máquinas son del amarillo con que se marca «puede
   * seguir trabajando», y algún tractor, del rojo de «detenido»: si la pintura no se apaga un poco, la pieza con falla se pierde.
   */
  paint?: number
  /** Autoría del modelo 3D de la cabina, si es de un tercero: su licencia (CC BY 4.0) exige nombrarla donde se ve. */
  credit: { title: string; author: string; url: string } | null
}

/** `width / height` de todos los dibujos. */
export const DRAWING_ASPECT = "21 / 9"

export type DrawingLayer = "window" | "stopped" | "working" | "plain"

export function drawingImage(key: string, system?: EquipmentSystem, layer: DrawingLayer = "plain"): string {
  if (!system) return `/equipos/${key}/base.webp`
  return `/equipos/${key}/${system}${layer === "plain" ? "" : `-${layer}`}.webp`
}

/** Ancho y alto con que se muestra la miniatura; el archivo mide algo más del doble (176 × 76). */
export const THUMBNAIL_SIZE = { width: 80, height: 35 } as const

/** El equipo recortado a su silueta, para las listas. */
export function drawingThumbnail(key: string): string {
  return `/equipos/${key}/mini.webp`
}

/** Rótulo de lo que lleva montado; el chasis solo, y la máquina con su balde, no tienen. */
const BODY_LABELS: Record<string, string | null> = {
  ampliroll: MANT_EQUIPMENT_FEATURE_LABELS.ampliroll,
  pluma: MANT_EQUIPMENT_FEATURE_LABELS.pluma,
  aljibe: MANT_EQUIPMENT_FEATURE_LABELS.aljibe,
  recolector: MANT_EQUIPMENT_FEATURE_LABELS.recolector,
  tracto: "Tractocamión",
  garra: "Garra forestal",
  ripper: "Ripper",
  chasis: null,
}

/** Lo que lleva montado el dibujo («Ampliroll»), o `null` si se ve el chasis solo. */
export function drawingBody(key: string): string | null {
  return BODY_LABELS[key.slice(key.lastIndexOf("-") + 1)] ?? null
}

/** Expande las filas comprimidas: 0 = nada, n = `order[n - 1]`. */
export function expandZones(zones: EquipmentDrawing["zones"]): Uint8Array {
  const cells = new Uint8Array(zones.width * zones.height)
  let index = 0
  for (const run of zones.rle.split(".")) {
    if (!run) continue
    const length = parseInt(run.slice(1), 36)
    cells.fill(parseInt(run.charAt(0), 36), index, index + length)
    index += length
  }
  return cells
}

/** La parte que hay en un punto del dibujo (`u` y `v` van de 0 a 1), o `null`. */
export function systemAt(zones: EquipmentDrawing["zones"], cells: Uint8Array, u: number, v: number): EquipmentSystem | null {
  const x = Math.floor(u * zones.width)
  const y = Math.floor(v * zones.height)
  if (x < 0 || y < 0 || x >= zones.width || y >= zones.height) return null
  const cell = cells[y * zones.width + x] ?? 0
  return cell > 0 ? zones.order[cell - 1] ?? null : null
}
