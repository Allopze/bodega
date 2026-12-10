"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import {
  updateBillingMatchSettings,
  BILLING_MATCH_AMOUNT_MAX,
  BILLING_MATCH_AMOUNT_MIN,
  BILLING_MATCH_WINDOW_MAX,
  BILLING_MATCH_WINDOW_MIN,
} from "@/lib/settings/billing"
import type { ActionState } from "@/lib/validation/masters"

const PATH = "/facturacion/sincronizacion"

function failed(message: string, fieldErrors?: Record<string, string[]>): ActionState {
  return { ok: false, message, fieldErrors }
}

function readInteger(
  raw: FormDataEntryValue | null,
  label: string,
  min: number,
  max: number,
  field: string,
): { value: number } | { error: ActionState } {
  if (typeof raw !== "string" || raw.trim() === "") {
    const message = `Falta ${label}`
    return { error: failed(message, { [field]: [message] }) }
  }
  const value = Number(raw.trim())
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    const message = `${label} debe ser un número entero`
    return { error: failed(message, { [field]: [message] }) }
  }
  if (value < min || value > max) {
    const message = `${label} debe estar entre ${min.toLocaleString("es-CL")} y ${max.toLocaleString("es-CL")}`
    return { error: failed(message, { [field]: [message] }) }
  }
  return { value }
}

/**
 * Tolerancia de monto y ventana de fechas de la conciliación de pagos
 * (`billing.match.*`). Gobierno: `billing:manage_sync`, el mismo permiso que la
 * pantalla de sincronización que las edita.
 */
export async function saveReconciliationSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("billing:manage_sync", PATH)
  } catch {
    return failed("Sin permisos para cambiar la conciliación de pagos")
  }

  const amount = readInteger(
    formData.get("amountToleranceClp"),
    "La tolerancia de monto",
    BILLING_MATCH_AMOUNT_MIN,
    BILLING_MATCH_AMOUNT_MAX,
    "amountToleranceClp",
  )
  if ("error" in amount) return amount.error
  const window = readInteger(
    formData.get("dateWindowDays"),
    "La ventana de fechas en días",
    BILLING_MATCH_WINDOW_MIN,
    BILLING_MATCH_WINDOW_MAX,
    "dateWindowDays",
  )
  if ("error" in window) return window.error

  try {
    await updateBillingMatchSettings(
      { amountToleranceClp: amount.value, dateWindowDays: window.value },
      { userId: session.user.id, userEmail: session.user.email ?? undefined },
    )
    revalidatePath(PATH)
    return { ok: true, message: "Parámetros de conciliación guardados" }
  } catch (err) {
    return failed((err as Error).message)
  }
}
