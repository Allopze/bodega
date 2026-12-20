"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/db"
import { requirePermission } from "@/lib/auth/can"
import type { ActionState } from "@/lib/validation/masters"
import {
  TI_ALERT_DAY_SPECS,
  TI_SLA_HOURS_SPECS,
  TI_SLA_WARNING_HOURS_SPEC,
  updateTiAlertSettings,
  updateTiSlaSettings,
  type TiAlertInput,
  type TiSlaInput,
} from "@/lib/settings/ti"
import type { TiTicketPriority } from "@/lib/services/ti/ticket-sla"
import { readNumberField, type FieldErrors } from "../number-field"

const REVALIDATE = "/admin/parametros/ti"

/** Campo del formulario → prioridad. El nombre viaja en el `name=` del input. */
const SLA_FIELDS: Record<string, TiTicketPriority> = {
  slaCritica: "critica",
  slaAlta: "alta",
  slaNormal: "normal",
  slaBaja: "baja",
}

export async function saveTiSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return { ok: false, message: "Sin permisos para editar los parámetros de TI" }
  }

  // Los rangos salen de `lib/settings/ti.ts` (la misma fuente de la lectura y la escritura): si el
  // `max` del contrato cambia, el mensaje cambia con él. Los errores de todos los campos vuelven juntos.
  const fieldErrors: FieldErrors = {}

  const hours: Partial<Record<TiTicketPriority, number>> = {}
  for (const [field, priority] of Object.entries(SLA_FIELDS)) {
    const value = readNumberField(formData, field, TI_SLA_HOURS_SPECS[priority], fieldErrors, "horas")
    if (value !== undefined) hours[priority] = value
  }
  const warningHours = readNumberField(formData, "slaWarning", TI_SLA_WARNING_HOURS_SPEC, fieldErrors, "horas")

  const alertFields: Array<keyof TiAlertInput> = ["warrantyDays", "licenseDays", "repairDays", "staleTicketDays"]
  const alerts: TiAlertInput = {}
  for (const key of alertFields) {
    const value = readNumberField(formData, key, TI_ALERT_DAY_SPECS[key], fieldErrors, "días")
    if (value !== undefined) alerts[key] = value
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Revisa los valores marcados", fieldErrors }
  }

  const actor = { userId: session.user.id, userEmail: session.user.email ?? undefined }
  const slaInput: TiSlaInput = { hours, warningHours }

  try {
    // Una sola transacción para los dos grupos: un valor fuera de rango deja
    // intactos los anteriores y no produce una auditoría a medias.
    await db.transaction(async (tx) => {
      await updateTiSlaSettings(slaInput, actor, tx)
      await updateTiAlertSettings(alerts, actor, tx)
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: "Parámetros de TI guardados" }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}
