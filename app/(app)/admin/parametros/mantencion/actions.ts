"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { updateMantSettings } from "@/lib/settings/maintenance"
import type { ActionState } from "@/lib/validation/masters"

const REVALIDATE = "/admin/parametros/mantencion"

function errorState(message: string, fieldErrors?: Record<string, string[]>): ActionState {
  return { ok: false, message, ...(fieldErrors ? { fieldErrors } : {}) }
}

/**
 * Guarda el umbral de «Próxima». La validación y la auditoría viven en
 * `lib/settings/maintenance.ts` (`updateMantSettings`): la acción sólo traduce
 * el error a algo que la persona pueda leer junto al campo.
 */
export async function saveMantSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return errorState("Sin permisos")
  }

  const raw = formData.get("nextThresholdPct")
  try {
    await updateMantSettings(
      { nextThresholdPct: typeof raw === "string" ? raw : "" },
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
