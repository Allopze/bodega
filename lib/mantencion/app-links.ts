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
