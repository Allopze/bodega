"use server"

/**
 * Acciones de la reconciliación de un vínculo con los hechos anteriores a su
 * creación (ver `lib/services/pdtp/link-reconciliation.ts`).
 *
 * Consultar la vista previa exige `prevention:pdtp:view` y sólo muestra lo que
 * el alcance de quien mira permite. Aplicar exige `prevention:pdtp:program:manage`
 * y, además, el permiso de configuración del destino de la actividad y el alcance
 * de faena del vínculo: lo verifica el servicio, no la interfaz.
 */

import { eq } from "drizzle-orm"
// Registra el proveedor de hechos nativos de Capacitación (sesiones y
// asistencias de un curso). Sin este import de efecto, la vista previa de un
// curso devolvería `native.available = false` en producción.
import "@/lib/services/pdtp-adapters/training-native-fact-registration"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { db } from "@/db"
import { pdtpActivityInstrumentLinks } from "@/db/schema"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { PdtpLinkConflictError, PdtpLinkForbiddenError, PdtpLinkValidationError } from "@/lib/services/pdtp/instrument-links-contract"
import { pdtpLinkActorFromSession } from "@/lib/services/pdtp/instrument-links"
import {
  applyPdtpLinkReconciliation,
  previewPdtpLinkReconciliation,
  type PdtpLinkReconciliationPreview,
  type PdtpLinkReconciliationResult,
} from "@/lib/services/pdtp/link-reconciliation"

type ReconciliationActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string }

const PDTP_ROOT = "/prevencion/pdtp"
const VIEW_PERMISSION = "prevention:pdtp:view"
const MANAGE_PERMISSION = "prevention:pdtp:program:manage"

const idText = z.string().trim().min(1).max(200)
const applySchema = z.object({
  linkId: idText,
  eventIds: z.array(idText).max(500, "Se pueden reconciliar hasta 500 registros por vez.").default([]),
  nativeFactKeys: z.array(idText).max(500, "Se pueden reconciliar hasta 500 registros por vez.").default([]),
  reason: z.string().max(1000),
})

function fail(error: unknown): { ok: false; message: string } {
  if (error instanceof PdtpLinkConflictError || error instanceof PdtpLinkForbiddenError || error instanceof PdtpLinkValidationError) {
    return { ok: false, message: error.message }
  }
  return actionErrorResult(error, "No se pudo completar la reconciliación. Intenta nuevamente.")
}

/** Qué hechos anteriores al vínculo se pueden contar, sin escribir nada. */
export async function previewPdtpLinkReconciliationAction(linkId: string): Promise<ReconciliationActionResult<PdtpLinkReconciliationPreview>> {
  const guard = await guardPermission(VIEW_PERMISSION)
  if (guard.error) return guard.error
  try {
    const data = await previewPdtpLinkReconciliation({ linkId: idText.parse(linkId) }, pdtpLinkActorFromSession(guard.session))
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}

/** Cuenta en la actividad los hechos elegidos, con motivo, y deja auditoría. Repetir no duplica. */
export async function applyPdtpLinkReconciliationAction(input: {
  linkId: string
  eventIds?: string[]
  nativeFactKeys?: string[]
  reason: string
}): Promise<ReconciliationActionResult<PdtpLinkReconciliationResult>> {
  const guard = await guardPermission(MANAGE_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = applySchema.parse(input)
    const [link] = await db.select({ programId: pdtpActivityInstrumentLinks.programId }).from(pdtpActivityInstrumentLinks)
      .where(eq(pdtpActivityInstrumentLinks.id, parsed.linkId)).limit(1)
    const data = await applyPdtpLinkReconciliation(parsed, pdtpLinkActorFromSession(guard.session))
    if (link) {
      revalidatePath(`${PDTP_ROOT}/${link.programId}`, "layout")
      revalidatePath(`${PDTP_ROOT}/${link.programId}/habilitacion`)
    }
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}
