"use server"

import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { issueAndSendOrder } from "@/lib/services/purchasing"
import { notifyAfterCommit } from "@/lib/services/notifications"
import { notifyOrderIssued } from "@/lib/services/purchasing-module/order-notifications"
import { logger } from "@/lib/logger"
import type { ActionState } from "@/lib/validation/operations"
import { assertOrderAccess } from "../actions.helpers"
import { dbErrMsg } from "./helpers"
import { REVALIDATE } from "./revalidate"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"

// ── Emitir OC (draft → sent) ────────────────────────────────────────────
// Fusión 2026-08-07: antes eran `issueOrderAction` (draft → issued) y
// `sendOrderAction` (issued → sent). El compromiso con el proveedor es lo que
// exige `purchasing:send_order`, así que ese es el permiso de la acción fusionada.

export async function issueAndSendOrderAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("purchasing:send_order")
  } catch {
    return { ok: false, message: "Sin permisos para emitir órdenes de compra" }
  }

  const orderId = formData.get("orderId") as string | null
  if (!orderId) return { ok: false, message: "Orden no especificada" }
  const accessError = await assertOrderAccess(session, orderId)
  if (accessError) return accessError

  // OC-002: constancia declarada por quien emite (nº de correo, acuse, entrega
  // en mano). Opcional a propósito: hacerla obligatoria es política de compras.
  const dispatchEvidence = (formData.get("constanciaEnvio") as string | null)?.trim() || undefined

  let dispatch
  try {
    dispatch = await issueAndSendOrder(orderId, session.user.id, serviceWorksiteScope(session), {
      userEmail: session.user.email ?? undefined,
      dispatchEvidence,
    })
  } catch (e) {
    logger.error("[issueAndSendOrderAction]", e)
    return { ok: false, message: dbErrMsg(e, "Error al emitir la orden de compra") }
  }

  // S-05: notify only after the status change has committed.
  notifyAfterCommit(() => notifyOrderIssued({ orderId, actorUserId: session.user.id, dispatch }))

  revalidateOperationalViews([REVALIDATE, `/compras/${orderId}`, "/recepcion"])
  redirect(`/compras/${orderId}?actualizada=enviada`)
}
