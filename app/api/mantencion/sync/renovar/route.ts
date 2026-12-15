export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { authenticateSyncRequest, syncErrorResponse, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { renewDeviceCredential } from "@/lib/services/mantencion/device-credentials"
import { jsonResponse } from "@/lib/services/mantencion/sync-http"

/**
 * POST /api/mantencion/sync/renovar — renovación deslizante de la credencial del dispositivo (M11).
 *
 * El teléfono la llama con señal cuando a su credencial le quedan pocos días (`lib/mantencion/client/credential-renewal.ts`); si
 * sigue viva, el servidor le suma la vigencia completa y devuelve la fecha nueva, con el MISMO token. Autenticación: SÓLO
 * `Authorization: Bearer` (ruta pública para el proxy, ver `lib/security/public-paths.ts`), con el mismo control de usuario activo,
 * permiso `mant:app:use`, interruptor del módulo y límite de tasa que el resto de `/sync`: una cuenta desactivada, sin permiso o
 * con la contraseña restablecida no renueva. Una credencial revocada o vencida ya no pasa la autenticación, y si se revoca entre
 * ésa y la renovación, `renewDeviceCredential` tampoco la renueva (401 `session_expired`: entrar de nuevo). Sin cuerpo.
 */
export async function POST(request: Request) {
  const url = new URL(request.url)
  const auth = await authenticateSyncRequest(request, { pathname: url.pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)
  try {
    const renewed = await renewDeviceCredential(auth.context.credentialId, { actorEmail: auth.context.viewer.email })
    if (!renewed) {
      return syncFailureResponse({ status: 401, code: "session_expired", message: "La sesión venció. Entra de nuevo con señal." })
    }
    return jsonResponse({ ok: true, expiresAt: renewed.expiresAt, renewed: renewed.renewed })
  } catch (error) {
    return syncErrorResponse("renovar", error)
  }
}
