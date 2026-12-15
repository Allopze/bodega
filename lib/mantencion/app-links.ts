/** Enlaces a la app del mecánico (`/m/mantencion`). Un aviso para quien usa la app debe abrir ahí, no la página de PC. */
export const MANT_APP_PATH = "/m/mantencion"

/**
 * Forma de un id de OT: las OT nacen con `nanoid()` (21 caracteres `A-Za-z0-9_-`); también calza un UUID y los ids
 * de la siembra. Sólo caracteres seguros en una URL, así que nada más puede colarse por el `?ot=`.
 */
const WORK_ORDER_ID = /^[A-Za-z0-9_-]{1,64}$/

/** El `?ot=` sólo vale con la forma de un id de OT; cualquier otra cosa (basura, arreglos repetidos) se descarta. */
export function validOtParam(value: string | string[] | null | undefined): string | null {
  return typeof value === "string" && WORK_ORDER_ID.test(value) ? value : null
}

/** La app del mecánico abierta en esa OT; sin OT válida, la app a secas. */
export function mantAppOtHref(workOrderId: string | null | undefined, base: string = MANT_APP_PATH): string {
  const ot = validOtParam(workOrderId)
  return ot ? `${base}?ot=${ot}` : base
}

/** `?notas=1`: la app abierta en «Mis notas» (los avisos de estado de una nota de pedido). Sólo vale con ese valor. */
export const NOTES_PARAM = "notas"

/** `?notas=` sólo abre «Mis notas» con `1`; cualquier otra cosa (basura, arreglos repetidos) se descarta. */
export function validNotesParam(value: string | string[] | null | undefined): boolean {
  return value === "1"
}

/** La app del mecánico abierta en «Mis notas»: ahí está toda nota de pedido propia, con y sin OT, abierta o cerrada. */
export function mantAppNotesHref(base: string = MANT_APP_PATH): string {
  return `${base}?${NOTES_PARAM}=1`
}

/**
 * «Crear registro corregido»: la app del mecánico con el registro anulado que se corrige y, si lo tiene, la OT a la que daba el trabajo
 * (`?corregir=<registro>&ot=<OT>`). La app abre el registro nuevo precargado con los datos del anulado (`correctionSeeds` del catálogo,
 * MEC-COR-3) y, si el teléfono no los tiene, uno en blanco imputado a esa OT. Sin la OT, el borrador no ofrece «Disponibles para esta
 * OT» ni queda enlazado (UI-APP-11).
 */
export function mantAppCorrectionHref(recordId: string, workOrderId: string | null | undefined, base: string = MANT_APP_PATH): string {
  const params = new URLSearchParams({ corregir: recordId })
  const ot = validOtParam(workOrderId)
  if (ot) params.set("ot", ot)
  return `${base}?${params.toString()}`
}
