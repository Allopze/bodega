export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { observationReplySchema } from "@/lib/mantencion/contracts"
import { replyObservation } from "@/lib/services/mantencion/record-lifecycle"
import { authenticateSyncRequest, syncErrorResponse, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { issueResponse, jsonResponse, readJsonBody } from "@/lib/services/mantencion/sync-http"
import { logSyncRejection } from "@/lib/services/mantencion/sync-rejections"

/**
 * POST /api/mantencion/sync/observaciones — el mecánico responde una observación
 * de su registro (regla 14). Sólo quien registró o ejecutó el trabajo, y una
 * vez; repetir la misma respuesta es idempotente. Autenticación: sólo Bearer.
 */
export async function POST(request: Request) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)

  const body = await readJsonBody(request)
  if (!body.ok) return logSyncRejection("observation", auth.context, null, body.response)
  const parsed = observationReplySchema.safeParse(body.body)
  if (!parsed.success) return logSyncRejection("observation", auth.context, body.body, issueResponse(parsed.error))

  try {
    const result = await replyObservation({
      observationId: parsed.data.observationId,
      response: parsed.data.response,
      userId: auth.context.viewer.userId,
    })
    if (result.ok) return jsonResponse({ ok: true, message: result.message ?? "Respuesta enviada." })
    return logSyncRejection("observation", auth.context, parsed.data, jsonResponse({ ok: false, code: "rejected", message: result.message, ...(result.field ? { field: result.field } : {}) }, 422))
  } catch (error) {
    return syncErrorResponse("observaciones", error)
  }
}
