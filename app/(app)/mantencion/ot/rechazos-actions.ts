"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { parseZ } from "@/lib/actions/parse-z"
import { guardAnyPermission } from "@/lib/auth/can"
import { viewerFromSession } from "@/lib/services/mantencion/access"
import { reviewSyncRejection } from "@/lib/services/mantencion/sync-rejections"
import type { ActionState } from "@/lib/validation/masters"

/**
 * Marcar «Revisado» un envío del teléfono que la plataforma no aceptó (MEC-REJ-1). Sólo con `mant:ot:manage`: el permiso grueso
 * se pide aquí y el servicio vuelve a pedirlo y a acotar la fila a las faenas de quien la revisa.
 */

const reviewSchema = z.object({ id: z.string().min(1).max(64) })

export async function reviewSyncRejectionAction(input: unknown): Promise<ActionState> {
  const guard = await guardAnyPermission(["mant:ot:manage"], "/mantencion/ot")
  if (guard.error) return guard.error
  const parsed = parseZ(reviewSchema, input)
  if (!parsed.ok) return parsed
  try {
    const result = await reviewSyncRejection(viewerFromSession(guard.session), parsed.data.id)
    if (!result.ok) return { ok: false, message: result.message }
    // La lista de órdenes y la ficha de la OT muestran los pendientes.
    revalidatePath("/mantencion/ot")
    revalidatePath("/mantencion/ot/[id]", "page")
    return { ok: true, message: result.message }
  } catch (error) {
    return actionErrorResult(error, "No se pudo marcar como revisado.")
  }
}
