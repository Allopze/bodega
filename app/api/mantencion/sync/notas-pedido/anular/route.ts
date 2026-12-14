export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { voidOwnNoteSchema, type SyncVoidOwnNoteResponse } from "@/lib/mantencion/contracts"
import { voidOwnPartsNote } from "@/lib/services/mantencion/parts-notes/void-own"
import { authenticateSyncRequest, syncErrorResponse, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { issueResponse, jsonResponse, readJsonBody } from "@/lib/services/mantencion/sync-http"

/**
 * POST /api/mantencion/sync/notas-pedido/anular — el mecánico anula SU pedido de repuestos mientras siga «Enviada» (MEC-COR-4).
 * Acción inmediata, no una operación de la cola: necesita señal y se contesta al instante, con el estado real de la nota. Idempotente:
 * repetirla con la nota ya anulada contesta 200 sin escribir nada. Autenticación: sólo `Authorization: Bearer`; exige `mant:np:create`,
 * ser quien pidió la nota y que siga «Enviada» (la guarda es del servicio: este endpoint no le da al mecánico ningún permiso de jefatura).
 */
export async function POST(request: Request) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)

  const body = await readJsonBody(request)
  if (!body.ok) return body.response
  const parsed = voidOwnNoteSchema.safeParse(body.body)
  if (!parsed.success) return issueResponse(parsed.error)

  try {
    const result = await voidOwnPartsNote(auth.context.viewer, parsed.data)
    if (result.ok) {
      const accepted: SyncVoidOwnNoteResponse = { ok: true, message: result.message ?? "Pedido anulado.", receivedAt: new Date().toISOString() }
      return jsonResponse(accepted, 200)
    }
    // El motivo mal escrito es un 422 (se corrige y se reintenta); lo demás —la nota ya no está «Enviada», no es suya— es un 409.
    const invalid = result.field !== undefined
    const rejected: SyncVoidOwnNoteResponse = { ok: false, code: invalid ? "invalid" : "rejected", message: result.message, ...(result.field ? { field: result.field } : {}) }
    return jsonResponse(rejected, invalid ? 422 : 409)
  } catch (error) {
    return syncErrorResponse("notas-pedido/anular", error)
  }
}
