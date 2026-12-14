/** Enlaces a la app del mecánico (`/m/mantencion`). Un aviso para quien usa la app debe abrir ahí, no la página de PC. */
export const MANT_APP_PATH = "/m/mantencion"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** El `?ot=` sólo vale si es un UUID; cualquier otra cosa (basura, arreglos repetidos) se descarta. */
export function validOtParam(value: string | string[] | null | undefined): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null
}

/** La app del mecánico abierta en esa OT; sin OT válida, la app a secas. */
export function mantAppOtHref(workOrderId: string | null | undefined, base: string = MANT_APP_PATH): string {
  const ot = validOtParam(workOrderId)
  return ot ? `${base}?ot=${ot}` : base
}
