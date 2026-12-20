"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import {
  CAPA_ESCALATION_DAYS_MAX,
  CAPA_ESCALATION_DAYS_MIN,
  CAPA_TARGET_DAYS_MAX,
  CAPA_TARGET_DAYS_MIN,
  CAPA_TARGET_FIELDS,
  updateCapaSettings,
  type CapaTargetField,
} from "@/lib/settings/prevention"
import type { ActionState } from "@/lib/validation/masters"
import { readNumberField, type FieldErrors } from "../number-field"

const REVALIDATE = "/admin/parametros/prevencion"

function errorState(message: string, fieldErrors?: FieldErrors): ActionState {
  return { ok: false, message, ...(fieldErrors ? { fieldErrors } : {}) }
}

/**
 * Guarda los plazos de la CAPA y el día de escalamiento en una sola escritura
 * auditada (`lib/settings/core.ts` firma el lote).
 *
 * Los cinco valores viajan juntos porque se leen juntos: un guardado parcial que
 * dejara dos plazos nuevos y dos viejos produciría CAPA con metas que nadie
 * configuró. Por eso un campo vacío no se «salta»: es un error en ese campo, y los
 * errores de los cinco vuelven a la vez. El rango y el default viven en
 * `lib/prevention/inspections.ts`, no acá: la misma regla la aplica el servicio y la prueba.
 */
export async function savePreventionCapaSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return errorState("Sin permisos")
  }

  const fieldErrors: FieldErrors = {}
  const targets: Partial<Record<CapaTargetField, number>> = {}
  for (const field of CAPA_TARGET_FIELDS) {
    const value = readNumberField(formData, field, { min: CAPA_TARGET_DAYS_MIN, max: CAPA_TARGET_DAYS_MAX }, fieldErrors, "días")
    if (value !== undefined) targets[field] = value
  }
  const escalationDays = readNumberField(
    formData,
    "escalationDays",
    { min: CAPA_ESCALATION_DAYS_MIN, max: CAPA_ESCALATION_DAYS_MAX },
    fieldErrors,
    "días",
  )
  if (Object.keys(fieldErrors).length > 0) return errorState("Revisa los valores marcados", fieldErrors)

  try {
    await updateCapaSettings({ targets, escalationDays }, {
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
    })

    // La bandeja y el detalle de una inspección leen los plazos al abrirse, así
    // que la próxima CAPA derivada ya sale con el valor nuevo sin reiniciar nada.
    revalidatePath(REVALIDATE)
    revalidatePath("/prevencion/inspecciones")
    revalidatePath("/prevencion/capa")
    return { ok: true, message: "Plazos de CAPA guardados" }
  } catch (err) {
    return errorState((err as Error).message)
  }
}
