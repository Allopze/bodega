export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { BUILD_ID } from "@/lib/build-info"
import { authenticateSyncRequest, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { jsonResponse } from "@/lib/services/mantencion/sync-http"

/**
 * GET /api/mantencion/sync/version — qué versión de la app tiene publicada el servidor.
 *
 * La app del mecánico la consulta con la credencial de su dispositivo para saber si el teléfono quedó atrás tras un
 * deploy y aplicar la actualización sola (`lib/mantencion/client/app-update.ts`). Autenticación: SÓLO
 * `Authorization: Bearer` (ruta pública para el proxy, ver `lib/security/public-paths.ts`), con el mismo control de
 * usuario activo, permiso `mant:app:use`, interruptor del módulo y límite de tasa que el resto de `/sync`.
 *
 * `version` ES `BUILD_ID.slice(0, 40)`, el mismo valor que `page.tsx` entrega a la app como `appVersion`: el cliente
 * compara ambos y el service worker busca esta cadena en el HTML antes de guardarlo como «la app». Si uno de los dos
 * cambia de forma, la actualización deja de aplicarse (ver `route.test.ts` y `page.test.tsx`).
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const auth = await authenticateSyncRequest(request, { pathname: url.pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)
  return jsonResponse({ version: BUILD_ID.slice(0, 40) })
}
