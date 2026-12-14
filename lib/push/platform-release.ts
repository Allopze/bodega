import { bestEffort, browserSupportsPush, PLATFORM_PUSH_SW_SCOPE, unsubscribeBrowser } from "@/lib/push/client"

/** Cuánto se espera, como mucho, antes de seguir con el cierre de sesión: el aviso de baja nunca lo retrasa más. */
export const RELEASE_PUSH_TIMEOUT_MS = 2_500

/**
 * Al CERRAR SESIÓN en la plataforma, este navegador deja de recibir los avisos de quien se va. Sin esto, en un equipo
 * compartido los avisos de A seguirían sonando cuando entra B: la suscripción es del navegador, no de la sesión.
 *
 * Primero se quita la suscripción del navegador (local, sin red: es la garantía; el servicio de push contesta 404/410 al
 * siguiente envío y el servidor borra la fila) y luego se avisa al servidor, que todavía tiene la sesión. Mejor esfuerzo,
 * con tope de tiempo: no lanza ni bloquea la salida.
 */
export async function releasePlatformPush(timeoutMs = RELEASE_PUSH_TIMEOUT_MS): Promise<void> {
  await bestEffort(async () => {
    if (!browserSupportsPush()) return
    const registration = await navigator.serviceWorker.getRegistration(PLATFORM_PUSH_SW_SCOPE)
    const endpoint = await unsubscribeBrowser(registration)
    if (!endpoint) return
    const { unsubscribePushAction } = await import("@/app/(app)/notificaciones/actions")
    await unsubscribePushAction(endpoint)
  }, timeoutMs)
}
