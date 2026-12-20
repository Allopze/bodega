"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { ALERTS_SETTINGS_SPECS, getAlertsSettings, updateAlertsSettings, type AlertsSettingKey } from "@/lib/settings/alerts"
import type { ActionState } from "@/lib/validation/masters"
import { readNumberField, type FieldErrors } from "../number-field"

const REVALIDATE = "/admin/parametros/alertas"

function errorState(message: string, fieldErrors?: FieldErrors): ActionState {
  return { ok: false, message, ...(fieldErrors ? { fieldErrors } : {}) }
}

/**
 * Guarda los tres días de aviso en una sola transacción. Un campo vacío o fuera de rango deja su
 * error junto a SU campo, y los de los tres campos vuelven a la vez: la persona sabe cuál de los
 * números corregir sin enviar tres veces.
 */
export async function saveAlertsSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return errorState("Sin permisos")
  }

  const fieldErrors: FieldErrors = {}
  const input: Partial<Record<AlertsSettingKey, number>> = {}
  for (const spec of ALERTS_SETTINGS_SPECS) {
    const value = readNumberField(formData, spec.key, spec, fieldErrors, "días")
    if (value !== undefined) input[spec.key] = value
  }
  if (Object.keys(fieldErrors).length > 0) return errorState("Revisa los valores marcados", fieldErrors)

  try {
    await updateAlertsSettings(input, { userId: session.user.id, userEmail: session.user.email ?? undefined })
  } catch (err) {
    return errorState((err as Error).message)
  }

  // Los días los leen la ficha del equipo (seguro), el cron de vencimientos y la bandeja de
  // Prevención: se revalida la pantalla que guarda y las dos que muestran el resultado.
  revalidatePath(REVALIDATE)
  revalidatePath("/prevencion/miper")
  revalidatePath("/prevencion/privacidad")
  const saved = await getAlertsSettings()
  return {
    ok: true,
    message: `Días de aviso guardados: seguro ${saved.maintenanceDocumentWarningDays}, riesgos ${saved.riskReviewWarningDays}, privacidad ${saved.privacyRequestWarningDays}`,
  }
}
