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
import type { NumberSettingSpec } from "@/lib/settings/core"
import type { TiTicketPriority } from "@/lib/services/ti/ticket-sla"

const REVALIDATE = "/admin/parametros/ti"

/** Campo del formulario → prioridad. El nombre viaja en el `name=` del input. */
const SLA_FIELDS: Record<string, TiTicketPriority> = {
  slaCritica: "critica",
  slaAlta: "alta",
  slaNormal: "normal",
  slaBaja: "baja",
}

/**
 * Lee un entero del formulario validándolo contra el rango del ajuste.
 *
 * Los rangos NO se repiten acá: salen de `lib/settings/ti.ts`, que es la misma
 * fuente que usa la lectura y la escritura. Si el `max` del contrato cambia, el
 * mensaje de error cambia con él.
 */
function readInteger(
  form: FormData,
  field: string,
  spec: NumberSettingSpec,
  label: string,
  unit: string,
  fieldErrors: Record<string, string[]>,
): number | undefined {
  const raw = form.get(field)
  const value = typeof raw === "string" ? raw.trim() : ""
  if (!value) {
    fieldErrors[field] = ["Ingresa un valor"]
    return undefined
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    fieldErrors[field] = ["Debe ser un número entero"]
    return undefined
  }
  const min = spec.min ?? Number.NEGATIVE_INFINITY
  const max = spec.max ?? Number.POSITIVE_INFINITY
  if (parsed < min || parsed > max) {
    fieldErrors[field] = [Number.isFinite(max)
      ? `${label}: debe estar entre ${min} y ${max} ${unit}`
      : `${label}: debe ser mayor o igual a ${min} ${unit}`]
    return undefined
  }
  return parsed
}

export async function saveTiSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return { ok: false, message: "Sin permisos para editar los parámetros de TI" }
  }

  const fieldErrors: Record<string, string[]> = {}

  const hours: Partial<Record<TiTicketPriority, number>> = {}
  for (const [field, priority] of Object.entries(SLA_FIELDS)) {
    const value = readInteger(formData, field, TI_SLA_HOURS_SPECS[priority], `SLA de prioridad ${priority}`, "horas", fieldErrors)
    if (value !== undefined) hours[priority] = value
  }
  const warningHours = readInteger(formData, "slaWarning", TI_SLA_WARNING_HOURS_SPEC, "Aviso previo", "horas", fieldErrors)

  const alertFields: Array<{ field: string; key: keyof TiAlertInput; label: string; unit: string }> = [
    { field: "warrantyDays", key: "warrantyDays", label: "Aviso de garantía", unit: "días" },
    { field: "licenseDays", key: "licenseDays", label: "Aviso de licencia", unit: "días" },
    { field: "repairDays", key: "repairDays", label: "Reparación demorada", unit: "días" },
    { field: "staleTicketDays", key: "staleTicketDays", label: "Ticket estancado", unit: "días" },
  ]
  const alerts: TiAlertInput = {}
  for (const { field, key, label, unit } of alertFields) {
    const value = readInteger(formData, field, TI_ALERT_DAY_SPECS[key as keyof typeof TI_ALERT_DAY_SPECS], label, unit, fieldErrors)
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
