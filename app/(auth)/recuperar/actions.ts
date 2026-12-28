"use server"

import { validRecoveryOrigin } from "@/lib/auth/recovery-origin"
import { requestPasswordReset } from "@/lib/services/password-reset"
import { resolveTrustedClientIp } from "@/lib/security/login-rate-limit-ip"
import type { ActionState } from "@/lib/validation/masters"
import { checkRateLimit, CONNECTION_LIMIT, recordFailure } from "@/lib/services/rate-limit"
import { countOf } from "@/lib/utils"
import { headers } from "next/headers"

/** Largo máximo de un correo (RFC 5321): acota también la clave con que se cuentan sus solicitudes. */
const MAX_EMAIL_LENGTH = 254

export async function forgotPasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase()
  if (!email || !email.includes("@") || email.length > MAX_EMAIL_LENGTH) {
    return { ok: false, fieldErrors: { email: ["Ingresa un correo válido"] } }
  }

  let clientIp = "unresolved"
  try {
    const h = await headers()
    clientIp = resolveTrustedClientIp(h)
  } catch { /* headers unavailable in test */ }

  const connectionKey = `recuperar:ip:${clientIp}`
  // Cada solicitud manda un correo: este tope evita que desde una conexión se llene el buzón de alguien.
  const emailKey = `recuperar:email:${email}`
  for (const key of [connectionKey, emailKey]) {
    const limit = await checkRateLimit(key)
    if (!limit.allowed) {
      return {
        ok: false,
        message: `Demasiados intentos. Espera ${countOf(Math.ceil(limit.waitTimeRemainingMs / 60000), "minuto")}.`,
      }
    }
  }

  // Always succeeds to prevent user enumeration
  // M11: el origen (lista blanca) viaja en el enlace del correo para que la recuperación no saque a quien viene de la app.
  await requestPasswordReset(email, { origin: validRecoveryOrigin(formData.get("origen")) })
  // Cuenta cada solicitud, exista o no la cuenta: no es un fallo, es el ritmo.
  await recordFailure(connectionKey, CONNECTION_LIMIT)
  await recordFailure(emailKey)

  return {
    ok: true,
    message: "Si el correo existe en el sistema, recibirás las instrucciones en los próximos minutos.",
  }
}
