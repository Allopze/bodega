/**
 * Enlaces a la app del mecánico (`/m/mantencion`). Un aviso para quien usa la app
 * debe abrir ahí, no la página de PC (otro login, otra pantalla).
 */

/** La OT dentro de la app. La app lee `?ot=` (AV-2 f–g); sin soporte, igual abre la app. */
export function mantAppOtHref(workOrderId: string): string {
  return `/m/mantencion?ot=${encodeURIComponent(workOrderId)}`
}
