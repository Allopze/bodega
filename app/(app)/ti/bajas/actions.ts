"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { safeActionMessage } from "@/lib/action-error"
import { parseZ } from "@/lib/actions/parse-z"
import { logger } from "@/lib/logger"
import { retireAsset, reverseRetirement } from "@/lib/services/ti/retirements"
import { itStatusLabel } from "@/lib/services/ti/constants"
import { itRetirementSchema, itRetirementReverseSchema } from "@/lib/validation/ti"
import type { ActionState } from "@/lib/validation/masters"

export async function retireAssetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("ti:manage_assets") }
  catch { return { ok: false, message: "Sin permisos para dar de baja activos" } }

  const parsed = parseZ(itRetirementSchema, {
    assetId: formData.get("assetId"),
    date: formData.get("date"),
    reason: formData.get("reason"),
    responsibleUserId: formData.get("responsibleUserId"),
    authorizedByUserId: formData.get("authorizedByUserId"),
    destination: formData.get("destination"),
    observations: formData.get("observations"),
  }, "Revisa los datos de la baja")
  if (!parsed.ok) return parsed

  try {
    const id = await retireAsset(parsed.data, {
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
    }, serviceWorksiteScope(session))
    revalidatePath("/ti")
    revalidatePath("/ti/activos")
    revalidatePath("/ti/bajas")
    revalidatePath(`/ti/activos/${parsed.data.assetId}`)
    return { ok: true, message: "Baja registrada. El historial del activo se conserva.", data: { id } }
  } catch (error) {
    logger.error("[ti:retireAsset]", error)
    return { ok: false, message: safeActionMessage(error, "Error al dar de baja el activo") }
  }
}

export async function reverseRetirementAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("ti:reverse_retirement") }
  catch { return { ok: false, message: "Sin permisos para revertir bajas" } }

  const parsed = parseZ(itRetirementReverseSchema, {
    retirementId: formData.get("retirementId"),
    reason: formData.get("reason"),
  }, "Revisa el motivo de la reversión")
  if (!parsed.ok) return parsed

  try {
    const { assetId, restoredStatus } = await reverseRetirement(parsed.data.retirementId, parsed.data.reason, {
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
    }, serviceWorksiteScope(session))
    revalidatePath("/ti")
    revalidatePath("/ti/activos")
    revalidatePath("/ti/bajas")
    revalidatePath("/ti/asignaciones")
    revalidatePath("/ti/reportes")
    revalidatePath(`/ti/activos/${assetId}`)
    return { ok: true, message: `Baja revertida. El activo volvió a '${itStatusLabel(restoredStatus)}'.` }
  } catch (error) {
    logger.error("[ti:reverseRetirement]", error)
    return { ok: false, message: safeActionMessage(error, "Error al revertir la baja") }
  }
}
