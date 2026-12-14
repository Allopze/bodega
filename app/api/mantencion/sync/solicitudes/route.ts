export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { mechanicRequestSchema } from "@/lib/mantencion/contracts"
import { applyMechanicRequest } from "@/lib/services/mantencion/requests/apply"
import { authenticateSyncRequest, syncErrorResponse, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { issueResponse, jsonResponse, readJsonBody } from "@/lib/services/mantencion/sync-http"
import { logSyncRejection } from "@/lib/services/mantencion/sync-rejections"

/**
 * POST /api/mantencion/sync/solicitudes — un pedido del mecánico a su jefatura (hoy: «Avisar a mi jefatura», que pide una OT
 * «por asignar»). Idempotente por `id`: el mismo pedido enviado tres veces deja una fila y una OT. Autenticación: sólo
 * `Authorization: Bearer`; la OT exige `mant:ot:execute`.
 */
export async function POST(request: Request) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)

  const body = await readJsonBody(request)
  if (!body.ok) return logSyncRejection("request", auth.context, null, body.response)
  const parsed = mechanicRequestSchema.safeParse(body.body)
  if (!parsed.success) return logSyncRejection("request", auth.context, body.body, issueResponse(parsed.error))

  try {
    const outcome = await applyMechanicRequest(parsed.data, auth.context)
    return logSyncRejection("request", auth.context, parsed.data, jsonResponse(outcome.body, outcome.status))
  } catch (error) {
    return syncErrorResponse("solicitudes", error)
  }
}
