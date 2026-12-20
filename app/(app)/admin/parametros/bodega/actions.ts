"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import {
  updateWarehouseBackdatingDays,
  WAREHOUSE_BACKDATING_DAYS_MAX,
  WAREHOUSE_BACKDATING_DAYS_MIN,
} from "@/lib/settings/warehouse"
import type { ActionState } from "@/lib/validation/masters"
import { readNumberField, type FieldErrors } from "../number-field"

const PATH = "/admin/parametros/bodega"

function failed(message: string, fieldErrors?: FieldErrors): ActionState {
  return { ok: false, message, fieldErrors }
}

/**
 * Plazo de retroactividad de las entregas a trabajadores
 * (`warehouse.delivery_backdating_days`). Gobierno: `admin:ops_settings`, el
 * mismo permiso que el resto de los parámetros de negocio.
 */
export async function saveWarehouseSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings", PATH)
  } catch {
    return failed("Sin permisos para cambiar los parámetros de Bodega")
  }

  // Un solo mensaje por campo, el del campo: la pantalla no repite el error arriba ni en un aviso.
  const fieldErrors: FieldErrors = {}
  const days = readNumberField(
    formData,
    "deliveryBackdatingDays",
    { min: WAREHOUSE_BACKDATING_DAYS_MIN, max: WAREHOUSE_BACKDATING_DAYS_MAX },
    fieldErrors,
    "días",
  )
  if (days === undefined) return failed("Revisa el valor marcado", fieldErrors)

  try {
    await updateWarehouseBackdatingDays(days, {
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
    })
    revalidatePath(PATH)
    // El formulario y el servicio de Entregas leen el plazo en cada petición.
    revalidatePath("/entregas")
    return { ok: true, message: "Plazo de retroactividad guardado" }
  } catch (err) {
    return failed((err as Error).message)
  }
}
