import { isNetworkError } from "@/lib/network-error"
import { safeActionMessage } from "@/lib/action-error"
import { USE_TRANSFER_MESSAGE, isFleetStayInvariantError } from "@/lib/services/fleet-transfers"

/**
 * Helpers puros de las acciones de Combustible.
 *
 * Viven fuera de los archivos `"use server"` a propósito (UIUX-143): cualquier
 * `export` de esos módulos queda registrado como Server Action con un id
 * invocable, y estos helpers no tienen nada que autorizar. Exportarlos de
 * `loads.ts`/`export.ts` los publicaba como acciones sin comprobación; aquí
 * sólo los importa el servidor.
 */

const CONN_MSG = "Sin conexión al servidor. Verifica tu conexión a internet e inténtalo nuevamente."

/** Número opcional de un `FormData`: vacío o no numérico → `null`. */
export function optionalNumber(value: FormDataEntryValue | null): number | null {
  if (value === null || value === "") return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Mensaje de error de una acción de carga.
 *
 * Devuelve `cause.message` no: una violación de FK publicaba el nombre de la
 * constraint en el toast. `safeActionMessage` conserva los errores de negocio y
 * esconde los del driver; la red y el invariante de faena tienen su propio texto.
 */
export function dbErrMsg(e: unknown, fallback: string): string {
  if (!(e instanceof Error)) return fallback
  if (isNetworkError(e)) return CONN_MSG
  // Un camino que cambió la faena sin pasar por el traslado: el trigger lo frena al confirmar.
  if (isFleetStayInvariantError(e)) return USE_TRANSFER_MESSAGE
  return safeActionMessage(e, fallback)
}
