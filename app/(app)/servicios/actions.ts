"use server"

import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { purchaseRequests, serviceQuotations } from "@/db/schema"
import { requirePermission } from "@/lib/auth/can"
import {
  addServiceQuotation,
  deleteServiceQuotation,
  selectServiceQuotation,
} from "@/lib/services/servicios"
import {
  serviceQuotationUploadSchema,
  selectServiceQuotationSchema,
} from "@/lib/validation/servicios"
import { createRequestActions } from "@/lib/requests/request-actions"
import { assertApprovalAllowed, recordApprovalTierAudit } from "@/lib/settings/approvals"
import type { ActionState } from "@/lib/validation/operations"

const actions = createRequestActions({
  permissions: {
    submit:  "servicios:submit",
    approve: "servicios:approve",
  },
  routePrefix: "/solicitudes",
  schemas: {
    quotationUpload:  serviceQuotationUploadSchema,
    selectQuotation:  selectServiceQuotationSchema,
  },
  services: {
    addQuotation:     addServiceQuotation,
    deleteQuotation:  deleteServiceQuotation,
    selectQuotation:  selectServiceQuotation,
  },
  logPrefix: "servicios",
})

export const uploadQuotationAction   = actions.uploadQuotationAction
export const deleteQuotationAction   = actions.deleteQuotationAction

/**
 * La selección de la cotización es el punto donde se aprueba plata en
 * Servicios. La matriz por monto se aplica acá, antes de delegar, igual que en
 * Repuestos: el factory compartido sólo conoce el permiso del flujo. Si el
 * monto no se puede determinar, no se inventa un rechazo; la acción compartida
 * conserva la conducta de siempre.
 */
export async function selectQuotationAction(prev: ActionState, formData: FormData): Promise<ActionState> {
  const requestId = formData.get("requestId")
  const quotationId = formData.get("quotationId")
  if (typeof requestId !== "string" || typeof quotationId !== "string" || !requestId || !quotationId) {
    return actions.selectQuotationAction(prev, formData)
  }

  let session: Awaited<ReturnType<typeof requirePermission>>
  try { session = await requirePermission("servicios:approve") }
  catch { return actions.selectQuotationAction(prev, formData) }

  const [quotation] = await db
    .select({
      totalAmount: serviceQuotations.totalAmount,
      requestType: purchaseRequests.requestType,
      worksiteId:  purchaseRequests.worksiteId,
      code:        purchaseRequests.code,
    })
    .from(serviceQuotations)
    .innerJoin(purchaseRequests, eq(purchaseRequests.id, serviceQuotations.requestId))
    .where(and(eq(serviceQuotations.id, quotationId), eq(serviceQuotations.requestId, requestId)))
    .limit(1)
  if (!quotation) return actions.selectQuotationAction(prev, formData)

  const amount = Number(quotation.totalAmount)
  const amountClp = Number.isFinite(amount) ? amount : null
  const decision = await assertApprovalAllowed(session, quotation.requestType, amountClp)
  await recordApprovalTierAudit(
    { userId: session.user.id, userEmail: session.user.email ?? undefined },
    {
      entityId: quotationId,
      entityCode: quotation.code,
      requestId,
      worksiteId: quotation.worksiteId,
      requestType: quotation.requestType,
      amountClp,
      blocked: !decision.allowed,
    },
    decision,
  )
  if (!decision.allowed) {
    return { ok: false, message: decision.message ?? "Este monto exige un permiso de aprobación adicional" }
  }
  return actions.selectQuotationAction(prev, formData)
}
