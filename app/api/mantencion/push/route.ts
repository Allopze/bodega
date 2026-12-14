export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getVapidPublicKey, isPushConfigured } from "@/lib/push/webpush"
import { authenticateSyncRequest, syncErrorResponse, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { invalidResponse, issueResponse, jsonResponse, readJsonBody } from "@/lib/services/mantencion/sync-http"
import { pushSubscriptionInputSchema, pushUnsubscribeInputSchema, removePushSubscription, upsertPushSubscription } from "@/lib/services/push-subscriptions"
import { consumeFixedWindowLimit } from "@/lib/services/rate-limit"

/**
 * /api/mantencion/push — avisos al teléfono (web push) de la app del mecánico.
 *
 *  - GET: `{ enabled, publicKey }`. Con el servidor sin claves VAPID, `enabled: false` y la app no ofrece nada.
 *  - POST: alta de la suscripción de ESTE teléfono (`PushSubscription.toJSON()`). El teléfono que la acredita es el de
 *    la credencial, no el que diga el cuerpo. Un endpoint ya registrado pasa a quien llama (teléfono compartido).
 *  - DELETE: `{ endpoint }`, baja de la suscripción de quien llama.
 *
 * Autenticación: SÓLO `Authorization: Bearer <credencial de dispositivo>` (ruta pública para el proxy, ver
 * `lib/security/public-paths.ts`), con el mismo control de usuario activo, permiso `mant:app:use`, interruptor del
 * módulo y límite de tasa que el resto de `/sync`. Revocar la credencial borra la suscripción
 * (`revokeDeviceCredential`).
 */

/** Dar de alta o de baja avisos no es algo que un teléfono haga seguido: 20 por hora y cuenta sobran. */
const PUSH_CHANGE_LIMIT = { maxAttempts: 20, lockMs: 60 * 60_000 } as const

export async function GET(request: Request) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)
  return jsonResponse({ enabled: isPushConfigured(), publicKey: getVapidPublicKey() })
}

export async function POST(request: Request) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)
  if (!isPushConfigured()) {
    return jsonResponse({ ok: false, code: "error", message: "Los avisos al teléfono todavía no están habilitados en la plataforma." }, 503)
  }
  const limit = await consumeFixedWindowLimit(`mant-push:${auth.context.viewer.userId}`, PUSH_CHANGE_LIMIT)
  if (!limit.allowed) {
    return jsonResponse({ ok: false, code: "rate_limited", message: "Cambiaste los avisos demasiadas veces seguidas. Espera un rato y vuelve a intentarlo." }, 429)
  }

  const body = await readJsonBody(request, { maxBytes: 8 * 1024 })
  if (!body.ok) return body.response
  const parsed = pushSubscriptionInputSchema.safeParse(body.body)
  if (!parsed.success) return issueResponse(parsed.error)

  try {
    await upsertPushSubscription({
      userId: auth.context.viewer.userId,
      subscription: parsed.data,
      channel: "mant_app",
      deviceId: auth.context.deviceId,
    })
    return jsonResponse({ ok: true })
  } catch (error) {
    return syncErrorResponse("push", error)
  }
}

export async function DELETE(request: Request) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)

  const body = await readJsonBody(request, { maxBytes: 4 * 1024 })
  if (!body.ok) return body.response
  const parsed = pushUnsubscribeInputSchema.safeParse(body.body)
  if (!parsed.success) return invalidResponse("Falta el teléfono que se quiere dar de baja.", "endpoint")

  try {
    await removePushSubscription(auth.context.viewer.userId, parsed.data.endpoint)
    return jsonResponse({ ok: true })
  } catch (error) {
    return syncErrorResponse("push", error)
  }
}
