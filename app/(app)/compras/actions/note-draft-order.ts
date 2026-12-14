"use server"

import { redirect, unstable_rethrow } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { logger } from "@/lib/logger"
import { createNoteDraftOrder, NoteDraftOrderRefusal } from "@/lib/services/purchasing-module/note-draft-order"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import type { ActionState } from "@/lib/validation/operations"
import { dbErrMsg } from "./helpers"
import { REVALIDATE } from "./revalidate"

/**
 * «Crear OC en borrador» desde la cola de Compras, para la solicitud que compra líneas de una nota de pedido aprobada (NP-7, F17,
 * D32): salta SÓLO el formulario. La OC queda en borrador, donde se revisa y se emite como siempre; esta acción no emite.
 *
 * Mismo permiso que armar la OC a mano (`purchasing:create_order`). Que el atajo proceda lo decide el servicio con el alcance de faena
 * de quien llama, no la lista que se pintó: si algo cambió o falta, devuelve el motivo y la persona sigue por el formulario.
 */
export async function createNoteDraftOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("purchasing:create_order")
  } catch {
    return { ok: false, message: "Sin permisos para crear órdenes de compra" }
  }

  const requestId = (formData.get("requestId") as string | null)?.trim()
  if (!requestId) return { ok: false, message: "Solicitud no especificada" }

  try {
    const result = await createNoteDraftOrder({
      requestId,
      actor: { userId: session.user.id, email: session.user.email },
      scope: serviceWorksiteScope(session),
    })
    revalidateOperationalViews([REVALIDATE, "/compras/nueva", "/solicitudes", `/solicitudes/${requestId}`])
    redirect(`/compras/${result.orderId}?actualizada=creada`)
  } catch (error) {
    // `redirect` rechaza con su error de control: se relanza para que Next navegue, y no se confunde con un fallo.
    unstable_rethrow(error)
    if (error instanceof NoteDraftOrderRefusal) return { ok: false, message: error.message }
    logger.error("[createNoteDraftOrderAction]", error)
    return { ok: false, message: dbErrMsg(error, "No se pudo crear la orden de compra") }
  }
}
