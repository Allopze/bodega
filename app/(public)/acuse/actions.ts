"use server"

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { resolveTrustedClientIp } from "@/lib/security/login-rate-limit-ip"
import { checkRateLimit, recordFailure, recordSuccessForTelemetry } from "@/lib/services/rate-limit"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { acknowledgePermitCrewByPublicToken } from "@/lib/services/prevention-permits"
import { safeActionMessage } from "@/lib/action-error"
import { logger } from "@/lib/logger"

export interface PublicAckState {
  ok: boolean
  message: string
  /** Sólo lo fija el cliente (`runFormAction`) cuando la petición ni siquiera llegó al servidor: la acción nunca lo devuelve. */
  offline?: boolean
}

/**
 * `CAP-002` / `PER-002` (auditoría 2026-09-14): la Server Action de la vía de
 * acuse sin cuenta. No hay `auth()` ni `requirePermission` porque justamente el
 * hallazgo era que exigir cuenta dejaba fuera a casi todo el personal de faena;
 * la credencial es el token del enlace y la valida el servicio, no esta capa.
 *
 * Lo que sí se conserva de la disciplina de las otras puertas públicas
 * (PPA/TAE): toggle de módulo, límite de tasa por IP y registro de IP y agente
 * de usuario como evidencia del acuse.
 */
export async function submitPublicAcknowledgement(
  _previous: PublicAckState,
  formData: FormData,
): Promise<PublicAckState> {
  const kind = String(formData.get("kind") ?? "")
  const targetId = String(formData.get("targetId") ?? "")
  const token = String(formData.get("token") ?? "")
  if (kind !== "permiso") {
    return { ok: false, message: "El enlace de acuse no es válido." }
  }
  // UIUX-253: una excepción que escape de la acción se vuelve a lanzar en el
  // render de `useActionState` y llega al límite de error más cercano, que
  // reemplaza la página entera. Todo lo que puede fallar (toggle, cabeceras,
  // limitador, servicio) queda dentro del mismo `try`.
  try {
    return await runAck({ kind, targetId, token })
  } catch (error) {
    return { ok: false, message: safeActionMessage(error, "No fue posible registrar el acuse. Revisa la señal y vuelve a intentarlo.") }
  }
}

async function runAck({ kind, targetId, token }: { kind: string; targetId: string; token: string }): Promise<PublicAckState> {
  const routeHref = "/prevencion/permisos"
  if (!await isRouteOperational(routeHref)) {
    return { ok: false, message: "El acuse está temporalmente inactivo." }
  }
  const requestHeaders = await headers()
  const ip = resolveTrustedClientIp(requestHeaders)
  const userAgent = requestHeaders.get("user-agent")
  const limitKey = `prevencion:acuse:${ip}`
  const rateLimit = await checkRateLimit(limitKey)
  if (!rateLimit.allowed) return { ok: false, message: "Demasiados intentos. Espera unos minutos." }
  try {
    await acknowledgePermitCrewByPublicToken({ crewId: targetId, token }, { ip, userAgent })
  } catch (error) {
    await recordFailure(limitKey, { maxAttempts: 20 })
    return { ok: false, message: safeActionMessage(error, "No fue posible registrar el acuse.") }
  }
  // Desde acá el acuse YA quedó guardado: nada de lo que sigue puede
  // convertirlo en error. Antes, si la telemetría del limitador lanzaba, el
  // `catch` de `submitPublicAcknowledgement` respondía «No fue posible
  // registrar el acuse» y la persona lo repetía sobre uno ya registrado. Se
  // registra en el log (y Sentry) y se responde el éxito.
  try {
    await recordSuccessForTelemetry(limitKey)
  } catch (error) {
    logger.error("[acuse] telemetría del limitador tras un acuse guardado", error)
  }
  try {
    revalidatePath(`/acuse/${kind}/${targetId}/${token}`)
  } catch (error) {
    logger.error("[acuse] revalidación tras un acuse guardado", error)
  }
  return { ok: true, message: "Acuse registrado. Gracias." }
}
