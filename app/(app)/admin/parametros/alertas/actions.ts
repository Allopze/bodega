"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { ALERTS_SETTINGS_SPECS, getAlertsSettings, updateAlertsSettings, type AlertsSettingKey } from "@/lib/settings/alerts"
import type { ActionState } from "@/lib/validation/masters"

const REVALIDATE = "/admin/parametros/alertas"

function errorState(message: string, fieldErrors?: Record<string, string[]>): ActionState {
  return { ok: false, message, ...(fieldErrors ? { fieldErrors } : {}) }
}

/**
 * Guarda los tres días de aviso en una sola transacción. Los campos vacíos no se
 * tocan; un valor fuera de rango devuelve el error junto a SU campo, no un aviso
 * genérico, para que la persona sepa cuál de los tres números corregir.
 */
export async function saveAlertsSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return errorState("Sin permisos")
  }

  const input: Partial<Record<AlertsSettingKey, string>> = {}
  for (const spec of ALERTS_SETTINGS_SPECS) {
    const raw = formData.get(spec.key)
    if (typeof raw === "string") input[spec.key] = raw
  }

  try {
    await updateAlertsSettings(input, { userId: session.user.id, userEmail: session.user.email ?? undefined })
  } catch (err) {
    const message = (err as Error).message
    // «Falta «Seguro de equipos»» no dice qué campo: se busca el rótulo dentro del mensaje
    // para marcar el input correcto; si el error es del lote, se queda como mensaje general.
    const fieldKey = ALERTS_SETTINGS_SPECS.find((spec) => message.includes(`«${spec.label}»`))?.key
    return errorState(message, fieldKey ? { [fieldKey]: [message] } : undefined)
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
