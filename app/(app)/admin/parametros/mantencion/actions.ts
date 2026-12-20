"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import {
  MANT_NEXT_THRESHOLD_MAX_PCT,
  MANT_NEXT_THRESHOLD_MIN_PCT,
  updateMantSettings,
} from "@/lib/settings/maintenance"
import type { ActionState } from "@/lib/validation/masters"
import { readNumberField, type FieldErrors } from "../number-field"

const REVALIDATE = "/admin/parametros/mantencion"

function errorState(message: string, fieldErrors?: FieldErrors): ActionState {
  return { ok: false, message, ...(fieldErrors ? { fieldErrors } : {}) }
}

/**
 * Guarda el umbral de «Próxima». El rango se valida aquí para dejar el error junto al campo; la
 * validación definitiva y la auditoría viven en `lib/settings/maintenance.ts` (`updateMantSettings`).
 */
export async function saveMantSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return errorState("Sin permisos")
  }

  const fieldErrors: FieldErrors = {}
  const pct = readNumberField(
    formData,
    "nextThresholdPct",
    { min: MANT_NEXT_THRESHOLD_MIN_PCT, max: MANT_NEXT_THRESHOLD_MAX_PCT },
    fieldErrors,
    "%",
  )
  if (pct === undefined) return errorState("Revisa el valor marcado", fieldErrors)

  try {
    await updateMantSettings(
      { nextThresholdPct: String(pct) },
      { userId: session.user.id, userEmail: session.user.email ?? undefined },
    )
  } catch (err) {
    const message = (err as Error).message
    return errorState(message, { nextThresholdPct: [message] })
  }

  // El umbral lo leen el Panel, la lista y la ficha de equipos: se revalida la ruta que
  // guarda y la que muestra el resultado, para no volver a un Panel con el número viejo.
  revalidatePath(REVALIDATE)
  revalidatePath("/mantencion")
  revalidatePath("/mantencion/panel")
  return { ok: true, message: "Umbral de «Próxima» guardado" }
}
