"use server"

import { eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { purchaseRequestItems, purchaseRequests } from "@/db/schema"
import { recordAudit, recordStatusChange } from "@/lib/audit"
import { canAccessWorksite, requirePermission } from "@/lib/auth/can"
import { approveItem, bulkApproveItems, rejectItem } from "@/lib/services/item-state"
import { logger } from "@/lib/logger"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import {
  approvalTierDeniedMessage,
  approvalTierRangeLabel,
  assertApprovalAllowed,
  itemAmountClp,
  listApprovalTiers,
  recordApprovalTierAudit,
  tierForAmount,
  type ApprovalDecision,
  type ApprovalTier,
} from "@/lib/settings/approvals"
import type { ActionState } from "@/lib/validation/operations"
import { canApproveEpp, DISPATCH_DECIDER_ROLES } from "./roles"
import { safeActionMessage } from "@/lib/action-error"
import { pluralize } from "@/lib/utils"

const REVALIDATE = "/aprobaciones"

// ── Helpers ───────────────────────────────────────────────────────────────────
// Los conjuntos de roles (EPP / despacho) viven en ./roles para ser compartidos
// con page.tsx y evitar divergencias UI↔backend (ver H-1).

function getRoleContext(roles: string[]): string {
  return roles[0] ?? "unknown"
}

/**
 * Deja constancia en la bitácora de qué tramo de la matriz gobernó —o no pudo
 * gobernar— la aprobación. Vive en `lib/settings/approvals.ts` para que la
 * aprobación individual, la masiva y la adjudicación de cotización digan lo
 * mismo en la traza.
 */
function auditApprovalTier(
  session: { user: { id: string; email?: string | null } },
  input: {
    entityId: string
    entityCode?: string | null
    requestId: string
    worksiteId: string
    requestType: string
    amountClp: number | null
    blocked?: boolean
  },
  decision: ApprovalDecision,
): Promise<void> {
  return recordApprovalTierAudit(
    { userId: session.user.id, userEmail: session.user.email ?? undefined },
    input,
    decision,
  )
}

/** Mensaje del rechazo, con el rango del tramo para que se entienda por qué. */
function tierBlockedMessage(decision: ApprovalDecision): string {
  const range = decision.tier ? ` (${approvalTierRangeLabel(decision.tier)})` : ""
  return `${decision.message ?? "Este monto exige un permiso de aprobación adicional."}${range}`
}

// ── Approve item ──────────────────────────────────────────────────────────────

export async function approveItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("approvals:approve") }
  catch { return { ok: false, message: "Sin permisos para aprobar ítems" } }

  const itemId = formData.get("itemId") as string | null
  if (!itemId) return { ok: false, message: "Ítem no especificado" }

  const modifiedQtyRaw = formData.get("modifiedQty") as string | null
  const modifiedQty    = modifiedQtyRaw ? parseFloat(modifiedQtyRaw) : undefined
  const reason         = (formData.get("reason") as string | null)?.trim() || undefined

  if (modifiedQty !== undefined && (isNaN(modifiedQty) || modifiedQty <= 0)) {
    return { ok: false, message: "Cantidad modificada debe ser un número positivo" }
  }
  if (modifiedQty !== undefined && !reason) {
    return { ok: false, message: "Se requiere un motivo al modificar la cantidad aprobada" }
  }

  try {
    // Load item before service call to get requester info for notification
    const itemBefore = await db.query.purchaseRequestItems.findFirst({
      where: eq(purchaseRequestItems.id, itemId),
      with: { request: { columns: { id: true, code: true, requesterId: true, worksiteId: true, requestType: true } } },
    })
    if (!itemBefore) return { ok: false, message: "Ítem no encontrado" }
    if (!canAccessWorksite(session, itemBefore.request.worksiteId)) {
      return { ok: false, message: "No tienes acceso a la faena de este ítem" }
    }
    if (itemBefore.request.requestType === "epp" && !canApproveEpp(session.user.roles)) {
      return { ok: false, message: "Las solicitudes de EPP solo pueden ser aprobadas por Jefatura, Secretaría o Prevención" }
    }
    if (["repuestos", "servicios"].includes(itemBefore.request.requestType)) {
      return { ok: false, message: "Los ítems de repuestos y servicios se aprueban seleccionando la cotización ganadora, no ítem a ítem" }
    }
    if (modifiedQty !== undefined && modifiedQty > itemBefore.quantity) {
      return { ok: false, message: `La cantidad modificada no puede superar la cantidad solicitada (${itemBefore.quantity})` }
    }

    /*
     * Matriz de aprobación por monto (`/admin/parametros/compras`). El permiso
     * del flujo ya se exigió arriba; esto suma el del tramo vigente. Sin tramos
     * configurados no cambia nada, y si el ítem no tiene precio estimado no se
     * inventa un rechazo: se conserva el permiso actual y la bitácora deja
     * `approvalTier: "unknown"`.
     */
    const amountClp = itemAmountClp(itemBefore, modifiedQty)
    const decision = await assertApprovalAllowed(session, itemBefore.request.requestType, amountClp)
    if (!decision.allowed) {
      await auditApprovalTier(session, {
        entityId: itemBefore.id,
        entityCode: itemBefore.request.code ?? null,
        requestId: itemBefore.request.id,
        worksiteId: itemBefore.request.worksiteId,
        requestType: itemBefore.request.requestType,
        amountClp,
        blocked: true,
      }, decision)
      return { ok: false, message: tierBlockedMessage(decision) }
    }

    // El aviso al solicitante sale del servicio, uno por solicitud y sólo
    // cuando ya no le quedan ítems por revisar (requester-approval-notify.ts).
    await approveItem(itemId, session.user.id, {
      modifiedQty,
      reason,
      userEmail:    session.user.email ?? undefined,
      roleContext:  getRoleContext(session.user.roles),
      approverName: session.user.name ?? session.user.email ?? undefined,
    })
    await auditApprovalTier(session, {
      entityId: itemBefore.id,
      entityCode: itemBefore.request.code ?? null,
      requestId: itemBefore.request.id,
      worksiteId: itemBefore.request.worksiteId,
      requestType: itemBefore.request.requestType,
      amountClp,
    }, decision)
    revalidateOperationalViews([REVALIDATE, `/solicitudes/${itemBefore.request.id}`])

    // NP-11 (F72): el aviso dice de qué solicitud, porque el ítem sale de la lista al revalidar y no queda nada más que confirme.
    return { ok: true, message: `Ítem aprobado en ${itemBefore.request.code}` }
  } catch (e) {
    logger.error("[approveItemAction]", e)
    return { ok: false, message: safeActionMessage(e, "Error al aprobar ítem") }
  }
}

// ── Reject item ───────────────────────────────────────────────────────────────

export async function rejectItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("approvals:approve") }
  catch { return { ok: false, message: "Sin permisos para rechazar ítems" } }

  const itemId = formData.get("itemId") as string | null
  const reason = (formData.get("reason") as string | null)?.trim()

  if (!itemId) return { ok: false, message: "Ítem no especificado" }
  if (!reason) return { ok: false, message: "El motivo de rechazo es obligatorio" }

  try {
    const itemBefore = await db.query.purchaseRequestItems.findFirst({
      where: eq(purchaseRequestItems.id, itemId),
      with: { request: { columns: { id: true, code: true, requesterId: true, worksiteId: true, requestType: true } } },
    })
    if (!itemBefore) return { ok: false, message: "Ítem no encontrado" }
    if (!canAccessWorksite(session, itemBefore.request.worksiteId)) {
      return { ok: false, message: "No tienes acceso a la faena de este ítem" }
    }
    if (itemBefore.request.requestType === "epp" && !canApproveEpp(session.user.roles)) {
      return { ok: false, message: "Las solicitudes de EPP solo pueden ser gestionadas por Jefatura, Secretaría o Prevención" }
    }
    if (["repuestos", "servicios"].includes(itemBefore.request.requestType)) {
      return { ok: false, message: "Los ítems de repuestos y servicios se gestionan seleccionando la cotización ganadora, no ítem a ítem" }
    }

    // El rechazo y su motivo van en el aviso de revisión de la solicitud.
    await rejectItem(itemId, session.user.id, reason, {
      userEmail:    session.user.email ?? undefined,
      roleContext:  getRoleContext(session.user.roles),
      approverName: session.user.name ?? session.user.email ?? undefined,
    })
    revalidateOperationalViews([REVALIDATE, `/solicitudes/${itemBefore.request.id}`])

    return { ok: true, message: `Ítem rechazado en ${itemBefore.request.code}` }
  } catch (e) {
    logger.error("[rejectItemAction]", e)
    return { ok: false, message: safeActionMessage(e, "Error al rechazar ítem") }
  }
}

// ── Bulk approve all pending items in a request ───────────────────────────────

export async function bulkApproveRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("approvals:approve") }
  catch { return { ok: false, message: "Sin permisos para aprobar ítems" } }

  const itemIds = (formData.get("itemIds") as string | null)?.split(",").filter(Boolean)
  if (!itemIds?.length) return { ok: false, message: "No hay ítems para aprobar" }
  // Cota antes de cualquier consulta: sin ella, un POST con decenas de miles de
  // ids armaba un `inArray` gigante antes de validar nada. Una tanda real de
  // aprobación no pasa de unas pocas decenas.
  if (itemIds.length > 200) {
    return { ok: false, message: "Demasiados ítems en una sola tanda (máximo 200)" }
  }
  const uniqueItemIds = [...new Set(itemIds)]
  if (uniqueItemIds.length !== itemIds.length) {
    return { ok: false, message: "La selección contiene ítems duplicados" }
  }

  const roleContext = getRoleContext(session.user.roles)
  const userCanApproveEpp = canApproveEpp(session.user.roles)

  const scopedItems = await db.query.purchaseRequestItems.findMany({
    where: inArray(purchaseRequestItems.id, uniqueItemIds),
    // `id` y `code` los necesita la auditoría del tramo; sin ellos la bitácora
    // de un rechazo no decía a qué solicitud pertenecía el ítem.
    with: { request: { columns: { id: true, code: true, worksiteId: true, requestType: true } } },
  })
  if (scopedItems.length !== uniqueItemIds.length) {
    return { ok: false, message: "Uno o más ítems ya no están disponibles para aprobar" }
  }
  if (scopedItems.some((item) =>
    !canAccessWorksite(session, item.request.worksiteId)
    || (item.request.requestType === "epp" && !userCanApproveEpp)
    || ["repuestos", "servicios"].includes(item.request.requestType),
  )) {
    return { ok: false, message: "No tienes permiso para aprobar todos los ítems seleccionados" }
  }

  /*
   * Matriz de aprobación por monto. Los tramos se leen una vez para toda la
   * tanda (hasta 200 ítems): resolverla ítem por ítem serían 200 consultas a la
   * misma tabla. Un ítem cuyo precio no se conoce no bloquea la tanda —se
   * conserva el permiso actual— pero deja una fila de auditoría `tier: "unknown"`
   * si hay matriz configurada para su tipo.
   */
  const activeTiers = (await listApprovalTiers()).filter((tier) => tier.active)
  const blocked: { item: (typeof scopedItems)[number]; amountClp: number; tier: ApprovalTier; message: string }[] = []
  const unknownAmountItems: (typeof scopedItems)[number][] = []
  if (activeTiers.length > 0) {
    const permissions = new Set(session.user.permissions)
    for (const item of scopedItems) {
      const requestType = item.request.requestType
      const amountClp = itemAmountClp(item)
      if (amountClp === null) {
        if (activeTiers.some((tier) => tier.requestType === requestType || tier.requestType === "*")) unknownAmountItems.push(item)
        continue
      }
      const tier = tierForAmount(activeTiers, requestType, amountClp)
      if (tier && !permissions.has(tier.requiredPermission as (typeof session.user.permissions)[number])) {
        blocked.push({ item, amountClp, tier, message: approvalTierDeniedMessage(requestType, amountClp, tier) })
      }
    }
  }
  if (blocked.length > 0) {
    for (const entry of blocked) {
      await auditApprovalTier(session, {
        entityId: entry.item.id,
        entityCode: entry.item.request.code ?? null,
        requestId: entry.item.request.id,
        worksiteId: entry.item.request.worksiteId,
        requestType: entry.item.request.requestType,
        amountClp: entry.amountClp,
        blocked: true,
      }, { allowed: false, tier: entry.tier, auditTier: entry.tier.id, message: entry.message })
    }
    return {
      ok: false,
      message: blocked.length === 1
        ? blocked[0]!.message
        : `${blocked.length} ítems de la selección superan tu tramo de aprobación. ${blocked[0]!.message}`,
    }
  }
  if (unknownAmountItems.length > 0) {
    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "update",
      entityType: "purchase_request_item",
      entityId: "batch",
      // `unknown`: hay matriz para el tipo, pero el precio del ítem no permite
      // resolver el tramo. La aprobación siguió con el permiso de siempre.
      newState: {
        approvalTier: "unknown",
        itemCount: unknownAmountItems.length,
        requestIds: [...new Set(unknownAmountItems.map((item) => item.request.id))],
      },
    })
  }

  let approved: number
  try {
    ({ approved } = await bulkApproveItems(uniqueItemIds, session.user.id, {
      userEmail: session.user.email ?? undefined,
      roleContext,
      // APR-002: el nombre del aprobador viaja al servicio porque el aviso al
      // solicitante ahora se arma allí dentro de la transacción, igual que en
      // la aprobación individual.
      approverName: session.user.name ?? session.user.email ?? undefined,
    }))
  } catch (error) {
    logger.error("[bulkApproveRequestAction]", error)
    return { ok: false, message: safeActionMessage(error, "No se pudieron aprobar los ítems") }
  }

  revalidateOperationalViews([REVALIDATE])
  // NP-11 (F72): con una sola solicitud se nombra su código; con varias, cuántas fueron.
  const requestCodes = [...new Set(scopedItems.flatMap((item) => (item.request.code ? [item.request.code] : [])))]
  const where = requestCodes.length === 0 ? "" : requestCodes.length === 1 ? ` en ${requestCodes[0]}` : ` en ${requestCodes.length} solicitudes`
  return { ok: true, message: `${approved} ${pluralize(approved, "ítem aprobado", "ítems aprobados")}${where}` }
}

// ── Set delivery mode (dispatch route) on a request ───────────────────────────

export async function updateDeliveryModeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("approvals:approve") }
  catch { return { ok: false, message: "Sin permisos" } }

  if (!session.user.roles.some((r) => DISPATCH_DECIDER_ROLES.has(r))) {
    return { ok: false, message: "Solo Secretaría o Jefatura pueden definir el modo de despacho" }
  }

  const requestId = formData.get("requestId") as string | null
  const mode      = formData.get("mode") as string | null
  // APR-001: el motivo se acepta pero no se exige. Que cambiar el destino
  // logístico requiera justificación escrita es una política comercial que la
  // plataforma no declara en ninguna parte, así que no la inventamos aquí.
  const reason    = (formData.get("reason") as string | null)?.trim() || undefined
  if (!requestId) return { ok: false, message: "Solicitud no especificada" }
  if (mode !== "via_oficina" && mode !== "directo_faena") {
    return { ok: false, message: "Modo de despacho inválido" }
  }

  try {
    await db.transaction(async (tx) => {
      const [request] = await tx
        .select({
          id:           purchaseRequests.id,
          code:         purchaseRequests.code,
          worksiteId:   purchaseRequests.worksiteId,
          // APR-001: el valor anterior se lee bajo el mismo lock que la
          // escritura; leerlo fuera dejaría abierta la carrera que haría
          // mentir a la traza.
          deliveryMode: purchaseRequests.deliveryMode,
        })
        .from(purchaseRequests)
        .where(eq(purchaseRequests.id, requestId))
        .for("update")

      if (!request) throw new Error("Solicitud no encontrada")
      if (!canAccessWorksite(session, request.worksiteId)) {
        throw new Error("No tienes acceso a la faena de esta solicitud")
      }

      const items = await tx
        .select({ status: purchaseRequestItems.status })
        .from(purchaseRequestItems)
        .where(eq(purchaseRequestItems.requestId, requestId))

      const hasPurchasedItems = items.some((i) =>
        ["in_purchase_order", "purchased", "partially_received", "received", "partially_delivered", "delivered"].includes(i.status),
      )
      if (hasPurchasedItems) {
        throw new Error("No se puede cambiar el modo de despacho porque esta solicitud ya posee ítems en orden de compra")
      }

      /*
       * APR-001 (auditoría 2026-09-14): el cambio de modo de despacho sólo
       * hacía `set({ deliveryMode })`. No dejaba fila en `status_history`, ni
       * en `audit_log`, ni movía `updatedAt`: ante una discrepancia de
       * recepción o una OC dirigida al flujo equivocado no había forma de
       * decir quién cambió el destino, cuándo ni desde qué modo. Y el modo se
       * propaga: Compras lo copia a la OC al crearla.
       *
       * Un cambio que no cambia nada no se audita: registrar un evento por
       * cada re-selección del mismo valor sólo ensucia el historial.
       */
      const previousMode = request.deliveryMode
      if (previousMode === mode) return

      const now = new Date().toISOString()
      await tx
        .update(purchaseRequests)
        .set({ deliveryMode: mode, updatedAt: now })
        .where(eq(purchaseRequests.id, requestId))

      // Se escribe como `purchase_request` porque es el único `entityType` que
      // la ficha de la solicitud consulta; los valores from/to son los modos,
      // que la línea de tiempo rotula aparte de los estados de la solicitud.
      await recordStatusChange({
        entityType: "purchase_request",
        entityId:   requestId,
        fromStatus: previousMode,
        toStatus:   mode,
        changedBy:  session.user.id,
        reason,
      }, tx)

      await recordAudit({
        userId:     session.user.id,
        userEmail:  session.user.email ?? undefined,
        action:     "update",
        entityType: "purchase_request",
        entityId:   requestId,
        entityCode: request.code ?? undefined,
        oldState:   { deliveryMode: previousMode },
        newState:   { deliveryMode: mode },
        reason,
      }, tx)
    })
  } catch (e) {
    return { ok: false, message: safeActionMessage(e, "Error al cambiar el modo de despacho") }
  }

  revalidateOperationalViews([REVALIDATE, `/solicitudes/${requestId}`])
  return {
    ok: true,
    message: mode === "directo_faena" ? "Despacho directo a faena" : "Despacho vía oficina",
  }
}
