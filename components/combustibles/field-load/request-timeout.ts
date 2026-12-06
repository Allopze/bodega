/**
 * Tiempo máximo de una llamada de red desde terreno (auditoría UI/UX 2026-12-03,
 * UIUX-10). Con la señal «colgada» —hay barras pero no pasa tráfico— un `fetch`
 * puede quedarse minutos sin responder y el formulario queda bloqueado sin
 * salida: pasado este plazo se trata como error de red y la carga se encola.
 */
export const FIELD_REQUEST_TIMEOUT_MS = 20_000

/** Alias de TAE: el mismo plazo, con el nombre que usan los formularios públicos. */
export const TAE_REQUEST_TIMEOUT_MS = FIELD_REQUEST_TIMEOUT_MS
