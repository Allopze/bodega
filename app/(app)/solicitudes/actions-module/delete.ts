"use server"

import { redirect } from "next/navigation"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { purchaseRequests } from "@/db/schema"
import { can, canAccessWorksite, requireAuth } from "@/lib/auth/can"
import { deleteRequest } from "@/lib/services/requests-delete"
import { isOwnerDeletable, isRequestDeletable } from "@/lib/services/requests-delete.constants"
import { type ActionState } from "@/lib/validation/operations"
import { logger } from "@/lib/logger"
import { safeActionMessage } from "@/lib/action-error"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"

const REVALIDATE = "/solicitudes"

export async function deleteRequestAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requireAuth() }
  catch { return { ok: false, message: "Sin permisos" } }
  if (!can(session, "requests:view_own") && !can(session, "requests:delete") && !can(session, "requests:view_all")) {
    return { ok: false, message: "Sin permisos para eliminar solicitudes" }
  }

  const requestId = formData.get("requestId") as string
  if (!requestId) return { ok: false, message: "ID requerido" }

  const request = await db.query.purchaseRequests.findFirst({
    where: eq(purchaseRequests.id, requestId),
  })
  if (!request) return { ok: false, message: "Solicitud no encontrada" }

  const isOwner = request.requesterId === session.user.id
  const canDeleteAny = can(session, "requests:delete")
  if (!isOwner && !canDeleteAny) {
    return { ok: false, message: "Solo puedes eliminar tus propias solicitudes" }
  }
  if (!isRequestDeletable(request.status)) {
    return { ok: false, message: "No se puede eliminar una solicitud rechazada, cancelada o cerrada" }
  }
  if (!canDeleteAny && !isOwnerDeletable(request.status)) {
    return { ok: false, message: "No puedes eliminar esta solicitud" }
  }
  if (!canAccessWorksite(session, request.worksiteId)) {
    return { ok: false, message: "No tienes acceso a la faena de esta solicitud" }
  }

  let deletedOrderCodes: string[]
  try {
    ({ deletedOrderCodes } = await deleteRequest(requestId, session.user.id, { userEmail: session.user.email ?? undefined }))
  } catch (e) {
    logger.error("[deleteRequestAction]", e)
    return { ok: false, message: safeActionMessage(e, "Error al eliminar la solicitud") }
  }

  revalidateOperationalViews([REVALIDATE, "/compras", "/aprobaciones"])
  // Desde la ficha: la revalidación re-renderiza al instante la ruta actual, que
  // ya no existe (404) antes de que el cliente alcance a navegar. Igual que
  // «Cancelar», se vuelve a la lista desde el servidor.
  if (formData.get("redirectTo") === REVALIDATE) redirect(REVALIDATE)
  return {
    ok: true,
    message: deletedOrderCodes.length > 0
      ? `Solicitud ${request.code} eliminada junto con ${deletedOrderCodes.join(", ")} (en borrador)`
      : `Solicitud ${request.code} eliminada`,
  }
}
