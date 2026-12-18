"use server"

import { redirect } from "next/navigation"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { purchaseRequests } from "@/db/schema"
import { can, requireAuth } from "@/lib/auth/can"
import { type ActionState } from "@/lib/validation/operations"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { cancelRequest as cancelRequestTx } from "@/lib/requests/request-service-module/cancel-request"
import { decideRequestCancelAccess, partsNotesOfRequest } from "@/lib/requests/request-service-module/cancel-access"
import { canBuyPartsNoteLines } from "@/lib/requests/request-service-module/linked-parts-note"
import { notifyAfterCommit } from "@/lib/services/notification-create"
import { notifyPartsNoteRequestCancelled } from "@/lib/services/mantencion/parts-notes/notifications"
import { safeActionMessage } from "@/lib/action-error"
import { withHighlight } from "@/lib/navigation/highlight-param"

const REVALIDATE = "/solicitudes"

export async function cancelRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requireAuth() }
  catch { return { ok: false, message: "Sin permisos" } }
  // A7 (D34): además de quien la pidió o ve todas, la solicitud que nace de una nota de pedido la cancela quien resuelve,
  // compra o aprueba notas. Sin ninguno de los dos permisos no hace falta ni mirar la solicitud.
  if (!can(session, "requests:create") && !can(session, "requests:view_all") && !canBuyPartsNoteLines(session.user.permissions)) {
    return { ok: false, message: "Sin permisos para cancelar solicitudes" }
  }

  const requestId = formData.get("requestId") as string
  if (!requestId) return { ok: false, message: "ID requerido" }

  // Pre-check barato, fuera de la transacción: da un mensaje inmediato para
  // los casos obvios sin abrir una tx. La validación que importa —estado,
  // ítems ya en compra/recepción/entrega— ocurre dentro de `cancelRequestTx`
  // bajo lock, así que aunque este pre-check pase sobre datos que cambiaron
  // justo después, el servicio corta la carrera correctamente (DAT-2/DAT-6).
  const request = await db.query.purchaseRequests.findFirst({
    where: eq(purchaseRequests.id, requestId),
  })
  if (!request) return { ok: false, message: "Solicitud no encontrada" }
  // La vía de las notas sólo existe para la solicitud que compra líneas de una nota; una solicitud común no se cancela por ahí.
  const noteCodes = (await partsNotesOfRequest(requestId)).map((note) => note.code)
  const access = decideRequestCancelAccess(session, { requesterId: request.requesterId, worksiteId: request.worksiteId, noteCodes })
  if (!access.allowed) return { ok: false, message: access.message }

  const reason = (formData.get("reason") as string | null)?.trim() ?? ""

  try {
    await cancelRequestTx(requestId, session.user.id, reason, {
      userEmail: session.user.email ?? undefined,
    })
  } catch (e) {
    return { ok: false, message: safeActionMessage(e, "Error al cancelar la solicitud") }
  }

  // Los avisos salen con el COMMIT hecho. Quien cancela a nombre de otro (vía la nota)
  // deja a quien la pidió y al autor de la nota enterados, con el motivo; si además no
  // resuelve notas, jefatura se entera de que las líneas vuelven a pendiente.
  if (noteCodes.length > 0) {
    notifyAfterCommit(() => notifyPartsNoteRequestCancelled({
      requestId, actorUserId: session.user.id, reason,
      notifyManagers: !session.user.permissions.includes("mant:np:manage"),
    }))
  }

  revalidateOperationalViews([REVALIDATE, `${REVALIDATE}/${requestId}`, "/mantencion/notas-pedido"])
  // La lista llega con la solicitud cancelada resaltada (`?resaltar=`): «aquí quedó».
  redirect(withHighlight(REVALIDATE, requestId))
}
