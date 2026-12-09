"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  deliverDocumentToCommittee,
  getDocumentCommitteeDeliveries,
  type DocumentCommitteeDeliveryView,
} from "@/lib/services/prevention-documents/committee-delivery"
import type { ActionState } from "@/lib/validation/masters"
import { clientCtx, fail, REVALIDATE } from "../../actions/shared"

const deliverySchema = z.object({
  documentId: z.string().trim().min(1),
  deliveredOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Indica la fecha de entrega."),
  receivedByName: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
})

/** Lo que el comité ya recibió de este documento, para la pestaña Distribución. */
export async function getDocumentCommitteeDeliveriesAction(
  documentId: string,
): Promise<{ ok: true; view: DocumentCommitteeDeliveryView } | { ok: false; message: string }> {
  const guard = await guardPermission("prevention:docs:view")
  if (guard.error) return { ok: false, message: guard.error.message ?? "Sin acceso." }
  try {
    const view = await getDocumentCommitteeDeliveries({
      documentId,
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    return { ok: true, view }
  } catch (e) {
    const failed = fail(e)
    return { ok: false, message: failed.message ?? "No se pudo cargar." }
  }
}

/** «Entregar al CPHS»: se gobierna con el permiso de distribuir documentos. */
export async function deliverDocumentToCommitteeAction(input: {
  documentId: string
  deliveredOn: string
  receivedByName?: string
  notes?: string
}): Promise<ActionState> {
  const guard = await guardPermission("prevention:docs:distribute")
  if (guard.error) return guard.error
  const parsed = deliverySchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa los datos." }
  try {
    const result = await deliverDocumentToCommittee({
      ...parsed.data,
      ctx: await clientCtx(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(`${REVALIDATE}/${parsed.data.documentId}`)
    if (result.inserted === 0) return { ok: true, message: "Esta versión ya estaba registrada como entregada al comité." }
    return { ok: true, message: result.committees === 1 ? "Entrega al comité registrada." : `Entrega registrada en ${result.committees} comités.` }
  } catch (e) {
    return fail(e)
  }
}
