import { sendNotification, setVapidDetails, WebPushError } from "web-push"
import { logger } from "@/lib/logger"
import { deletePushSubscriptionById, type PushTarget } from "@/lib/services/push-subscriptions"
import { isAllowedPushEndpoint, pushEndpointHost } from "@/lib/push/endpoint"
import { PUSH_TTL_SECONDS, type PushMessage } from "@/lib/push/urgent"

/**
 * Envoltorio del paquete `web-push` (4.x, ESM). Todo lo que la plataforma sabe del protocolo (VAPID, cifrado del
 * mensaje, cabeceras `TTL` y `Urgency`) lo resuelve el paquete; aquí quedan las decisiones propias:
 *
 *  - Sin `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` o `VAPID_SUBJECT` no se envía nada y se avisa UNA vez en el log:
 *    una instalación sin claves (dev, un ambiente nuevo) sigue andando con campana y correo.
 *  - Sólo se le habla a los servicios de push de los navegadores (`endpoint.ts`): el endpoint lo escribe el cliente.
 *  - Un 404 o 410 del servicio de push dice que la suscripción murió (el usuario la quitó o desinstaló la app): se borra.
 *  - Un tope de tiempo duro: un servicio de push colgado no puede retener el envío del resto.
 *  - Nunca lanza: el que llama (el aviso ya confirmado) no se entera de un fallo salvo por el resultado.
 *
 * Claves nuevas: `npx web-push generate-vapid-keys`. Cambiar la clave pública invalida las suscripciones ya hechas
 * (el servicio de push contesta 403 hasta que cada teléfono vuelva a activar los avisos).
 */

export type PushSendOutcome = "sent" | "gone" | "rejected" | "failed" | "blocked" | "disabled"

/** Tope total de un envío; el paquete además corta el socket inactivo a los 8 s. */
export const PUSH_SEND_TIMEOUT_MS = 10_000
const PUSH_SOCKET_TIMEOUT_MS = 8_000

interface VapidConfig { subject: string; publicKey: string; privateKey: string }

type PushState =
  | { status: "unset" }
  | { status: "disabled" }
  | { status: "ready"; config: VapidConfig }

let state: PushState = { status: "unset" }

function readConfig(env: NodeJS.ProcessEnv): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim()
  const privateKey = env.VAPID_PRIVATE_KEY?.trim()
  const subject = env.VAPID_SUBJECT?.trim()
  if (!publicKey || !privateKey || !subject) return null
  return { subject, publicKey, privateKey }
}

function resolveState(): PushState {
  if (state.status !== "unset") return state
  const config = readConfig(process.env)
  if (!config) {
    logger.warn("[push] Los avisos al teléfono están apagados: faltan VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY o VAPID_SUBJECT.")
    state = { status: "disabled" }
    return state
  }
  try {
    // Valida el sujeto (`mailto:` o `https:`) y las dos llaves; lanza si alguna no sirve.
    setVapidDetails(config.subject, config.publicKey, config.privateKey)
    state = { status: "ready", config }
  } catch (error) {
    logger.error("[push] Las claves VAPID configuradas no son válidas: los avisos al teléfono quedan apagados.", error)
    state = { status: "disabled" }
  }
  return state
}

/** ¿El servidor puede enviar avisos al teléfono? Sin claves válidas, no. */
export function isPushConfigured(): boolean {
  return resolveState().status === "ready"
}

/** La clave pública que el navegador necesita para suscribirse (`applicationServerKey`); `null` con el envío apagado. */
export function getVapidPublicKey(): string | null {
  const current = resolveState()
  return current.status === "ready" ? current.config.publicKey : null
}

/** Sólo para pruebas: vuelve a leer el entorno y a avisar de nuevo si faltan claves. */
export function resetPushStateForTests(): void {
  state = { status: "unset" }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Tiempo de espera agotado")), ms)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

export async function sendPush(target: PushTarget, message: PushMessage): Promise<PushSendOutcome> {
  if (!isPushConfigured()) return "disabled"
  // Defensa en profundidad: el alta ya validó el endpoint, pero lo que hay en la tabla no se da por bueno.
  if (!isAllowedPushEndpoint(target.endpoint)) {
    logger.warn(`[push] Endpoint fuera de la lista de servicios admitidos (${pushEndpointHost(target.endpoint)}): no se envía.`)
    return "blocked"
  }
  try {
    await withTimeout(
      sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify({ v: 1, ...message }),
        { TTL: PUSH_TTL_SECONDS, urgency: "high", timeout: PUSH_SOCKET_TIMEOUT_MS },
      ),
      PUSH_SEND_TIMEOUT_MS,
    )
    return "sent"
  } catch (error) {
    if (error instanceof WebPushError) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        try {
          await deletePushSubscriptionById(target.id)
        } catch (deleteError) {
          logger.error("[push] No se pudo borrar una suscripción vencida.", deleteError)
        }
        return "gone"
      }
      logger.warn(`[push] ${pushEndpointHost(target.endpoint)} rechazó el aviso (HTTP ${error.statusCode}).`)
      return "rejected"
    }
    logger.warn(`[push] No se pudo enviar el aviso a ${pushEndpointHost(target.endpoint)}.`, error)
    return "failed"
  }
}
