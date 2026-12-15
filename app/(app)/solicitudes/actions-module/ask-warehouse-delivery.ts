"use server"

import { eq } from "drizzle-orm"
import { db } from "@/db"
import { purchaseRequests } from "@/db/schema"
import { canAccessWorksite, canAny, requireAuth } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import { listStockCoverableRequestItems } from "@/lib/services/stock-cover-candidates"
import { notifyWarehouseDeliveryRequest } from "@/lib/services/stock-delivery-request-notify"
import type { ActionState } from "@/lib/validation/operations"

/**
 * «Pedir entrega a bodega» desde Aprobaciones y Compras (M23, SRE-4 reutilizado).
 *
 * Quien aprueba o quien compra ve «Hay N unidades en la bodega…» pero no tenía cómo pedir que las entreguen: terminaba comprando lo
 * que ya había. Aquí reutiliza el aviso que ya existe cuando quien pide EPP lo elige en el formulario (`notifyWarehouseDeliveryRequest`):
 * llega a quienes entregan en la faena (`deliveries_create`) con el enlace a Entregas ya apuntando a la solicitud, y queda en su historial.
 *
 * Es un aviso, no un freno (D38): ni aprobar ni comprar dependen de él. Lo pide quien aprueba (`approvals:approve`) o quien arma OC
 * (`purchasing:create_order`) y sólo de una solicitud de una faena a la que tiene acceso: el id llega del cliente.
 */
export async function askWarehouseDeliveryAction(input: { requestId: string }): Promise<ActionState> {
  let session
  try { session = await requireAuth() }
  catch { return { ok: false, message: "Debes iniciar sesión para pedir la entrega" } }
  if (!canAny(session, "approvals:approve", "purchasing:create_order")) {
    return { ok: false, message: "Sin permisos para pedir la entrega a bodega" }
  }

  const requestId = typeof input?.requestId === "string" ? input.requestId.trim() : ""
  if (!requestId) return { ok: false, message: "Solicitud no especificada" }

  try {
    const [request] = await db
      .select({ id: purchaseRequests.id, code: purchaseRequests.code, worksiteId: purchaseRequests.worksiteId })
      .from(purchaseRequests)
      .where(eq(purchaseRequests.id, requestId))
      .limit(1)
    if (!request) return { ok: false, message: "Solicitud no encontrada" }
    if (!canAccessWorksite(session, request.worksiteId)) return { ok: false, message: "No tienes acceso a la faena de esta solicitud" }

    // Sólo lo que la bodega puede entregar entero ahora (la misma regla que ofrece Entregas). Se mira antes de avisar para no dejar
    // un «ya se pidió» en el historial por un pedido que no tenía nada que entregar.
    const coverable = await listStockCoverableRequestItems({ worksiteIds: [request.worksiteId] }, { requestId: request.id })
    if (coverable.length === 0) {
      return { ok: false, message: `La bodega ya no tiene lo suficiente para entregar completa ninguna línea de ${request.code}. Puedes seguir con la compra.` }
    }

    const outcome = await notifyWarehouseDeliveryRequest({
      requestId: request.id,
      requestCode: request.code,
      worksiteId: request.worksiteId,
      actorUserId: session.user.id,
      actorName: session.user.name ?? session.user.email ?? "Un usuario",
    })
    switch (outcome.kind) {
      case "notified":
        return {
          ok: true,
          message: outcome.recipients === 1
            ? `Se avisó a quien entrega en la bodega: entregará lo que ya hay para ${request.code}.`
            : `Se avisó a ${outcome.recipients} personas que entregan en la bodega: entregarán lo que ya hay para ${request.code}.`,
        }
      case "already_asked":
        return { ok: true, message: `Ya se pidió la entrega a bodega para ${request.code}.` }
      case "nothing_to_deliver":
        return { ok: false, message: `La bodega ya no tiene lo suficiente para entregar completa ninguna línea de ${request.code}. Puedes seguir con la compra.` }
      case "no_recipients":
        return { ok: false, message: `No hay a quién avisar: nadie más con permiso para entregar en la bodega de esta faena. Avísale por fuera a quien entrega; la compra no se detiene.` }
      case "failed":
        return { ok: false, message: "No se pudo avisar a bodega. Inténtalo de nuevo o avísale por fuera a quien entrega." }
    }
  } catch (error) {
    logger.error("[askWarehouseDeliveryAction]", error)
    return { ok: false, message: "No se pudo pedir la entrega a bodega. Inténtalo de nuevo." }
  }
}
