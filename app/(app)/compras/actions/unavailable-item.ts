"use server"

import { requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { logger } from "@/lib/logger"
import { markItemUnavailable } from "@/lib/services/purchasing-module/unavailable-items"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import type { ActionState } from "@/lib/validation/operations"
import { dbErrMsg } from "./helpers"
import { REVALIDATE } from "./revalidate"

/**
 * «No se consigue» desde la cola de Compras (A7, D35): rechaza el ítem con el motivo y, si venía de una nota de pedido, rechaza también
 * su línea (jefatura puede reabrirla). Quien arma las OC (`purchasing:create_order`) lo hace donde ya está parado: no necesita un rol
 * ajeno para anular la solicitud. El alcance de faena lo aplica el servicio, bajo bloqueo.
 */
export async function markItemUnavailableAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("purchasing:create_order")
  } catch {
    return { ok: false, message: "Sin permisos para marcar un ítem como «No se consigue»" }
  }

  const itemId = (formData.get("itemId") as string | null)?.trim()
  if (!itemId) return { ok: false, message: "Ítem no especificado" }
  const reason = (formData.get("reason") as string | null) ?? ""

  try {
    const result = await markItemUnavailable({
      itemId,
      reason,
      actor: { userId: session.user.id, email: session.user.email },
      scope: serviceWorksiteScope(session),
      actorResolvesNotes: session.user.permissions.includes("mant:np:manage"),
    })
    revalidateOperationalViews([REVALIDATE, "/solicitudes", `/solicitudes/${result.requestId}`, "/mantencion/notas-pedido"])
    const notes = result.rejectedNoteLines > 0
      ? ` La línea de la nota de pedido quedó rechazada con el motivo; jefatura puede reabrirla.`
      : ""
    return { ok: true, message: `«${result.itemName}» de ${result.requestCode} quedó como «No se consigue».${notes}` }
  } catch (error) {
    logger.error("[markItemUnavailableAction]", error)
    return { ok: false, message: dbErrMsg(error, "No se pudo marcar el ítem como «No se consigue»") }
  }
}
