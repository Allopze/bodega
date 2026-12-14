export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { workshopUpdateSchema } from "@/lib/mantencion/contracts"
import { authenticateSyncRequest, syncErrorResponse, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { issueResponse, jsonResponse, readJsonBody } from "@/lib/services/mantencion/sync-http"
import { logSyncRejection } from "@/lib/services/mantencion/sync-rejections"
import { applyWorkshopUpdate } from "@/lib/services/mantencion/workshop-updates"

/**
 * POST /api/mantencion/sync/taller — «Sigue en taller» o «Ya salió», idempotente
 * por `id`. Autenticación: sólo `Authorization: Bearer`.
 */
export async function POST(request: Request) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)

  const body = await readJsonBody(request)
  if (!body.ok) return logSyncRejection("workshop", auth.context, null, body.response)
  const parsed = workshopUpdateSchema.safeParse(body.body)
  if (!parsed.success) return logSyncRejection("workshop", auth.context, body.body, issueResponse(parsed.error))

  try {
    const outcome = await applyWorkshopUpdate(parsed.data, auth.context)
    return logSyncRejection("workshop", auth.context, parsed.data, jsonResponse(outcome.body, outcome.status))
  } catch (error) {
    return syncErrorResponse("taller", error)
  }
}
