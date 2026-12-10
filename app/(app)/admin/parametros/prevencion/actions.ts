"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { updateCapaSettings } from "@/lib/settings/prevention"
import type { ActionState } from "@/lib/validation/masters"

const REVALIDATE = "/admin/parametros/prevencion"

function errorState(message: string): ActionState {
  return { ok: false, message }
}

/** Cadena vacía = campo no enviado (`undefined`), que conserva el valor guardado. */
function readNumber(formData: FormData, key: string): string | undefined {
  const raw = formData.get(key)
  if (typeof raw !== "string") return undefined
  const trimmed = raw.trim()
  return trimmed.length ? trimmed : undefined
}

/**
 * Guarda los plazos de la CAPA y el día de escalamiento en una sola escritura
 * auditada (`lib/settings/core.ts` firma el lote).
 *
 * Los cinco valores viajan juntos porque se leen juntos: un guardado parcial que
 * dejara dos plazos nuevos y dos viejos produciría CAPA con metas que nadie
 * configuró. El rango y el default viven en `lib/settings/prevention.ts`, no acá:
 * la misma regla la aplica el servicio y la prueba.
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

  try {
    await updateCapaSettings({
      targets: {
        critical: readNumber(formData, "targetDaysCritical"),
        high: readNumber(formData, "targetDaysHigh"),
        medium: readNumber(formData, "targetDaysMedium"),
        low: readNumber(formData, "targetDaysLow"),
      },
      escalationDays: readNumber(formData, "escalationDays"),
    }, {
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
    return { ok: false, message: (err as Error).message }
  }
}
