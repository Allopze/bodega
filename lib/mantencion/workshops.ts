import type { OtWorkshopKind } from "./work-order-states"

/**
 * Talleres de la mantención (2026-12-17): los propios de Chome (`interno`, con su faena o sueltos) y los externos.
 * Módulo puro (sin BD ni Node): lo usan el servidor, el PC y la app del mecánico con las mismas reglas.
 *
 * En la base el tipo sigue siendo `interno` / `externo` (`mant_workshops.kind`, `mant_work_orders.workshop_kind`); en
 * pantalla se dice «Propio» / «Externo» (decisión del usuario, 2026-12-17).
 */

export const WORKSHOP_KIND_LABELS: Record<OtWorkshopKind, string> = { interno: "Propio", externo: "Externo" }

/** Opción del ingreso propio sin taller del catálogo: en las faenas sin taller el equipo se atiende donde está. */
export const NO_OWN_WORKSHOP_LABEL = "Sin taller (en la faena)"

/**
 * Lo que guarda `mant_work_orders.workshop_name` en un ingreso propio sin taller del catálogo: el texto de siempre, igual en
 * las OT anteriores a los talleres propios y en las nuevas «Sin taller». No se muestra: lo reemplaza «sin taller asignado».
 */
export const UNASSIGNED_OWN_WORKSHOP_NAME = "Taller interno"

/** Cómo se muestra un ingreso propio sin taller del catálogo (ficha, impresión y Excel de OT). */
export const UNASSIGNED_OWN_WORKSHOP_LABEL = "Sin taller asignado"

/** Un taller propio tal como lo ofrecen los formularios. */
export interface OwnWorkshopOption {
  id: string
  name: string
  /** Faena donde está; null = taller suelto. */
  worksiteId: string | null
  worksiteName?: string | null
}

/** El taller de un ingreso, como lo guardan la OT y su detalle. */
export interface WorkshopEntryLike {
  workshopKind: OtWorkshopKind
  /**
   * Id del taller del catálogo. `null` = sin taller (en un ingreso propio, «sin taller asignado»). `undefined` = quien llama
   * no lo conoce (la app recibe sólo el nombre, ya resuelto por el servidor con `workshopDisplayName`).
   */
  workshopId?: string | null
  workshopName: string | null
}

/**
 * El nombre del taller para mostrar, o `null` si no hay taller que nombrar: un ingreso propio sin taller del catálogo (su
 * `workshop_name` es el texto de relleno `UNASSIGNED_OWN_WORKSHOP_NAME`, que no se muestra).
 */
export function workshopDisplayName(entry: WorkshopEntryLike): string | null {
  const name = entry.workshopName?.trim() || null
  if (entry.workshopKind !== "interno") return name
  if (entry.workshopId === null) return null
  if (entry.workshopId === undefined && name === UNASSIGNED_OWN_WORKSHOP_NAME) return null
  return name
}

/** «Propio · Taller Cholguán», «Propio · sin taller asignado», «Externo · Salfa» o «Externo». */
export function workshopSummary(entry: WorkshopEntryLike): string {
  const label = WORKSHOP_KIND_LABELS[entry.workshopKind]
  const name = workshopDisplayName(entry)
  if (name) return `${label} · ${name}`
  return entry.workshopKind === "interno" ? `${label} · ${UNASSIGNED_OWN_WORKSHOP_LABEL.toLowerCase()}` : label
}

/**
 * El taller propio que el formulario de ingreso deja elegido de partida: el de la faena donde se ejecuta la OT, sólo si esa
 * faena tiene exactamente uno entre las opciones (que son las activas). Si no hay o hay varios, nada: no se adivina.
 */
export function defaultOwnWorkshopId(options: readonly OwnWorkshopOption[], worksiteId: string | null | undefined): string | null {
  if (!worksiteId) return null
  const here = options.filter((option) => option.worksiteId === worksiteId)
  return here.length === 1 ? here[0]!.id : null
}

/**
 * Aviso cuando el taller propio elegido es de otra faena que la de ejecución de la OT. Sólo avisa (decisión del usuario,
 * 2026-12-17): la faena de ejecución decide dónde se reciben los repuestos y cambiarla es de la jefatura, con motivo.
 * Un taller suelto (sin faena) o de la misma faena no avisa nada.
 */
export function ownWorkshopNotice(
  option: OwnWorkshopOption | null | undefined,
  execution: { id: string; name: string } | null | undefined,
): string | null {
  if (!option?.worksiteId || !execution || option.worksiteId === execution.id) return null
  const site = option.worksiteName?.trim() || "otra faena"
  return `${option.name} es de ${site} y esta orden se ejecuta en ${execution.name}. Los repuestos se siguen recibiendo en ${execution.name}; si la faena de ejecución cambia, la corrige la jefatura en la orden.`
}
