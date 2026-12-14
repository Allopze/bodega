export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { workOrderOpRequestSchema } from "@/lib/mantencion/contracts"
import { authenticateSyncRequest, syncErrorResponse, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { issueResponse, jsonResponse, readJsonBody, SYNC_OT_JSON_MAX_BYTES } from "@/lib/services/mantencion/sync-http"
import { logSyncRejection } from "@/lib/services/mantencion/sync-rejections"
import { applyWorkOrderOp } from "@/lib/services/mantencion/work-orders/sync-ops"

/**
 * POST /api/mantencion/sync/ot — operación del mecánico sobre una orden de
 * trabajo (ingreso, fecha estimada, ítems SÍ/NO, terminar; un «tomar» antiguo se rechaza), idempotente
 * por `id`. Autenticación: sólo `Authorization: Bearer`; exige `mant:ot:execute`.
 */
export async function POST(request: Request) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)

  const body = await readJsonBody(request, { maxBytes: SYNC_OT_JSON_MAX_BYTES })
  if (!body.ok) return logSyncRejection("work_order", auth.context, null, body.response)
  const parsed = workOrderOpRequestSchema.safeParse(body.body)
  if (!parsed.success) return logSyncRejection("work_order", auth.context, body.body, issueResponse(parsed.error))

  try {
    const outcome = await applyWorkOrderOp(parsed.data, auth.context)
    return logSyncRejection("work_order", auth.context, parsed.data, jsonResponse(outcome.body, outcome.status))
  } catch (error) {
    return syncErrorResponse("ot", error)
  }
}
