"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import {
  updateWarehouseBackdatingDays,
  WAREHOUSE_BACKDATING_DAYS_MAX,
  WAREHOUSE_BACKDATING_DAYS_MIN,
} from "@/lib/settings/warehouse"
import type { ActionState } from "@/lib/validation/masters"

const PATH = "/admin/parametros/bodega"

function failed(message: string, fieldErrors?: Record<string, string[]>): ActionState {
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

  const raw = formData.get("deliveryBackdatingDays")
  if (typeof raw !== "string" || raw.trim() === "") {
    return failed("Falta el plazo de retroactividad", {
      deliveryBackdatingDays: ["Indica cuántos días de retroactividad se admiten (0 a 365)"],
    })
  }
  const days = Number(raw.trim())
  if (!Number.isFinite(days) || !Number.isInteger(days)) {
    return failed("El plazo debe ser un número entero de días", {
      deliveryBackdatingDays: ["Escribe un número entero de días"],
    })
  }
  if (days < WAREHOUSE_BACKDATING_DAYS_MIN || days > WAREHOUSE_BACKDATING_DAYS_MAX) {
    const message = `El plazo debe estar entre ${WAREHOUSE_BACKDATING_DAYS_MIN} y ${WAREHOUSE_BACKDATING_DAYS_MAX} días`
    return failed(message, { deliveryBackdatingDays: [message] })
  }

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
