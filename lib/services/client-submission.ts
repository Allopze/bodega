/**
 * Idempotencia de los formularios que mueven stock (Recepción y Entrega,
 * 2026-12-08).
 *
 * El navegador genera un id al montar el formulario y lo manda en cada envío;
 * un reintento del MISMO formulario repite el id. El servidor lo guarda en la
 * fila creada (`receipts.client_submission_id`, `deliveries.client_submission_id`,
 * con índice único) y, si vuelve a llegar, devuelve lo ya registrado en vez de
 * ingresar o descontar el stock otra vez. Es el caso de la señal que se cae
 * después del COMMIT: la persona no vio la confirmación y aprieta de nuevo.
 *
 * El id no es una credencial: sólo deduplica. Por eso el servidor compara quién
 * lo usó y sobre qué; si no coincide, rechaza en vez de mostrar el registro de
 * otra persona.
 */

/** Lo que acepta el servidor: el `nanoid` (21) o un UUID, sin espacios ni símbolos raros. */
const CLIENT_SUBMISSION_ID = /^[A-Za-z0-9_-]{16,64}$/

/** El id del formulario, o `null` si no vino o no tiene la forma esperada (se registra sin deduplicar). */
export function readClientSubmissionId(value: FormDataEntryValue | null | undefined): string | null {
  return typeof value === "string" && CLIENT_SUBMISSION_ID.test(value) ? value : null
}

/** El reintento llegó con un id que ya usó otra persona u otro documento. */
export const CLIENT_SUBMISSION_MISMATCH_MESSAGE =
  "Este envío ya se usó para otro registro. Recarga la página y vuelve a registrarlo."
