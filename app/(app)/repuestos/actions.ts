"use server"

import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { purchaseRequestItems, purchaseRequests, repuestoQuotations } from "@/db/schema"
import { requirePermission } from "@/lib/auth/can"
import {
  addQuotation,
  approveRepuestoWithoutQuotation,
  deleteQuotation,
  selectRepuestoQuotation,
} from "@/lib/services/repuestos"
import {
  approveWithoutQuotationSchema,
  quotationUploadSchema,
  selectQuotationSchema,
} from "@/lib/validation/repuestos"
import { createRequestActions } from "@/lib/requests/request-actions"
import {
  estimatedRequestTotal,
} from "@/lib/requests/quotation-requirement"
import {
  assertApprovalAllowed,
  recordApprovalTierAudit,
  type ApprovalDecision,
} from "@/lib/settings/approvals"
import type { ActionState } from "@/lib/validation/operations"

const actions = createRequestActions({
  permissions: {
    submit:  "repuestos:submit",
    approve: "repuestos:approve",
  },
  routePrefix: "/solicitudes",
  schemas: {
    quotationUpload:  quotationUploadSchema,
    selectQuotation:  selectQuotationSchema,
    approveWithoutQuotation: approveWithoutQuotationSchema,
  },
  services: {
    addQuotation:     addQuotation,
    deleteQuotation:  deleteQuotation,
    selectQuotation:  selectRepuestoQuotation,
    approveWithoutQuotation: approveRepuestoWithoutQuotation,
  },
  logPrefix: "repuestos",
})

export const uploadQuotationAction   = actions.uploadQuotationAction
export const deleteQuotationAction   = actions.deleteQuotationAction

/*
 * Matriz de aprobación por monto (`/admin/parametros/compras`).
 *
 * Estas dos son las acciones con las que se aprueba plata en repuestos:
 * adjudicar una cotización y aprobar una solicitud que se envió sin ninguna
 * (bajo el umbral o por la vía rápida). El factory de `lib/requests` no conoce
 * la matriz —es compartido con servicios, y su verificación de permiso es sólo
 * la del flujo—, así que la compuerta se aplica aquí, antes de delegar.
 *
 * Si el monto no se puede determinar (la cotización no existe, o algún ítem no
 * tiene precio), la acción NO rechaza: delega y la conducta es la de siempre. La
 * bitácora deja `approvalTier: "unknown"` cuando hay matriz configurada, para
 * que se vea que esa aprobación no pasó por el control por monto.
 */

/** ¿Se puede resolver el monto? Sólo entonces la matriz opina. */
async function gate(
  requestType: string,
  amountClp: number | null,
  context: { requestId: string; worksiteId: string; entityId: string; entityCode?: string | null },
  session: Awaited<ReturnType<typeof requirePermission>>,
): Promise<ActionState | null> {
  const decision: ApprovalDecision = await assertApprovalAllowed(session, requestType, amountClp)
  const auditContext = {
    entityId: context.entityId,
    entityCode: context.entityCode ?? null,
    requestId: context.requestId,
    worksiteId: context.worksiteId,
    requestType,
    amountClp,
    blocked: !decision.allowed,
  }
  await recordApprovalTierAudit(
    { userId: session.user.id, userEmail: session.user.email ?? undefined },
    auditContext,
    decision,
  )
  return decision.allowed ? null : { ok: false, message: decision.message ?? "Este monto exige un permiso de aprobación adicional" }
}

export async function selectQuotationAction(prev: ActionState, formData: FormData): Promise<ActionState> {
  const requestId = formData.get("requestId")
  const quotationId = formData.get("quotationId")
  if (typeof requestId !== "string" || typeof quotationId !== "string" || !requestId || !quotationId) {
    // Datos incompletos: que conteste la acción compartida, que ya sabe qué hacer.
    return actions.selectQuotationAction(prev, formData)
  }

  let session: Awaited<ReturnType<typeof requirePermission>>
  try { session = await requirePermission("repuestos:approve") }
  catch { return actions.selectQuotationAction(prev, formData) }

  const [quotation] = await db
    .select({
      totalAmount: repuestoQuotations.totalAmount,
      requestType: purchaseRequests.requestType,
      worksiteId: purchaseRequests.worksiteId,
      code: purchaseRequests.code,
    })
    .from(repuestoQuotations)
    .innerJoin(purchaseRequests, eq(purchaseRequests.id, repuestoQuotations.requestId))
    .where(and(eq(repuestoQuotations.id, quotationId), eq(repuestoQuotations.requestId, requestId)))
    .limit(1)
  if (!quotation) return actions.selectQuotationAction(prev, formData)

  const amount = Number(quotation.totalAmount)
  const blocked = await gate(
    quotation.requestType,
    Number.isFinite(amount) ? amount : null,
    { requestId, worksiteId: quotation.worksiteId, entityId: quotationId, entityCode: quotation.code },
    session,
  )
  return blocked ?? actions.selectQuotationAction(prev, formData)
}

export async function approveWithoutQuotationAction(prev: ActionState, formData: FormData): Promise<ActionState> {
  const requestId = formData.get("requestId")
  if (typeof requestId !== "string" || !requestId) return actions.approveWithoutQuotationAction(prev, formData)

  let session: Awaited<ReturnType<typeof requirePermission>>
  try { session = await requirePermission("repuestos:approve") }
  catch { return actions.approveWithoutQuotationAction(prev, formData) }

  const [request] = await db
    .select({ requestType: purchaseRequests.requestType, worksiteId: purchaseRequests.worksiteId, code: purchaseRequests.code })
    .from(purchaseRequests)
    .where(eq(purchaseRequests.id, requestId))
    .limit(1)
  if (!request) return actions.approveWithoutQuotationAction(prev, formData)

  // El monto de una solicitud sin cotización es el estimado de sus ítems: es
  // exactamente lo que se está aprobando. Si a alguno le falta el precio, no hay
  // monto y la matriz no opina (se conserva el permiso del flujo).
  const items = await db
    .select({ quantity: purchaseRequestItems.quantity, estimatedUnitPrice: purchaseRequestItems.estimatedUnitPrice })
    .from(purchaseRequestItems)
    .where(and(eq(purchaseRequestItems.requestId, requestId), eq(purchaseRequestItems.status, "draft")))
  const amount = estimatedRequestTotal(items)

  const blocked = await gate(
    request.requestType,
    amount,
    { requestId, worksiteId: request.worksiteId, entityId: requestId, entityCode: request.code },
    session,
  )
  return blocked ?? actions.approveWithoutQuotationAction(prev, formData)
}
