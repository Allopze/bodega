"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { recordAudit } from "@/lib/audit"
import { listFleetReportUsersByIds, sendFleetDailyReportPreview } from "@/lib/services/fleet-daily-report"
import {
  FLEET_REPORT_SECTION_SPECS,
  FLEET_REPORT_THRESHOLD_SPECS,
  FleetReportSettingsError,
  parseFleetReportThreshold,
  updateFleetReportSettings,
  type FleetReportSectionKey,
  type FleetReportThresholdKey,
} from "@/lib/settings/fleet-report"
import type { ActionState } from "@/lib/validation/masters"
import { REQUIRED_FIELD_MESSAGE } from "@/lib/validation/zod-locale"

const REVALIDATE = "/admin/parametros/flota"

function errorState(message: string, field?: string): ActionState {
  return { ok: false, message, ...(field ? { fieldErrors: { [field]: [message] } } : {}) }
}

/**
 * Guarda envío, destinatarios, secciones y umbrales en una transacción con una
 * sola fila de auditoría. Un valor fuera de rango vuelve junto a SU campo.
 */
export async function saveFleetReportSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return errorState("Sin permisos")
  }

  const recipientIds = formData.getAll("recipientIds").filter((value): value is string => typeof value === "string")
  // Un id que no existe sólo puede venir de un formulario alterado: no se guarda a ciegas.
  const known = await listFleetReportUsersByIds([...new Set(recipientIds)])
  if (known.length !== new Set(recipientIds).size) {
    return errorState("Uno de los destinatarios ya no existe. Recarga la página y vuelve a elegirlos.", "recipientIds")
  }

  const sections: Partial<Record<FleetReportSectionKey, boolean>> = {}
  for (const spec of FLEET_REPORT_SECTION_SPECS) sections[spec.key] = formData.get(`section_${spec.key}`) === "on"

  const thresholds: Partial<Record<FleetReportThresholdKey, string>> = {}
  for (const spec of FLEET_REPORT_THRESHOLD_SPECS) {
    const raw = formData.get(spec.key)
    if (typeof raw === "string") thresholds[spec.key] = raw
  }

  // Cada umbral mal llenado deja su error junto a su campo, y todos vuelven a la vez: la persona no
  // tiene que enviar el formulario una vez por cada campo que corregir.
  const thresholdErrors: Record<string, string[]> = {}
  for (const spec of FLEET_REPORT_THRESHOLD_SPECS) {
    const raw = thresholds[spec.key]
    if (raw === undefined || raw.trim() === "") {
      thresholdErrors[spec.key] = [REQUIRED_FIELD_MESSAGE]
      continue
    }
    try {
      parseFleetReportThreshold(spec.key, raw)
    } catch (err) {
      if (!(err instanceof FleetReportSettingsError)) throw err
      thresholdErrors[spec.key] = [err.message]
    }
  }
  if (Object.keys(thresholdErrors).length > 0) {
    return { ok: false, message: "Revisa los valores marcados", fieldErrors: thresholdErrors }
  }

  try {
    await updateFleetReportSettings(
      { enabled: formData.get("enabled") === "on", recipientIds, sections, thresholds },
      { userId: session.user.id, userEmail: session.user.email ?? undefined },
    )
  } catch (err) {
    if (err instanceof FleetReportSettingsError) return errorState(err.message, err.field)
    throw err
  }

  // La separación de episodios también la usan los Indicadores de flota.
  revalidatePath(REVALIDATE)
  revalidatePath("/flota/indicadores")
  return { ok: true, message: "Parámetros del informe guardados" }
}

/**
 * Manda el informe de ayer a UNA persona elegida (por defecto, quien lo pide),
 * con lo guardado. No marca el día como enviado: la corrida de las 07:00 sigue
 * igual. A otra persona sólo si está activa y no apagó los correos en su
 * perfil: una prueba no es motivo para saltarse esa preferencia.
 */
export async function sendFleetReportPreviewAction(input: { userId?: string } = {}): Promise<{ ok: boolean; message: string }> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return { ok: false, message: "Sin permisos" }
  }

  const targetId = input.userId?.trim() || session.user.id
  const isSelf = targetId === session.user.id
  const [target] = await listFleetReportUsersByIds([targetId])
  if (!target) return { ok: false, message: "Esa persona ya no existe. Recarga la página y vuelve a elegir." }
  if (!target.email) {
    return { ok: false, message: isSelf ? "Tu usuario no tiene correo registrado." : `${target.name} no tiene correo registrado.` }
  }
  if (!isSelf && !target.isActive) return { ok: false, message: `${target.name} está desactivado.` }
  if (!isSelf && !target.emailNotifications) {
    return { ok: false, message: `${target.name} tiene los correos apagados en su perfil.` }
  }

  const result = await sendFleetDailyReportPreview({ to: target.email })
  try {
    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "update",
      entityType: "fleet_report_preview",
      entityId: target.id,
      newState: {
        recipient: target.email,
        result: result.sent ? "sent" : "failed",
        ...(result.sent ? {} : { error: result.reason }),
      },
    })
  } catch {
    return {
      ok: false,
      message: result.sent
        ? "La prueba se envió, pero no se pudo registrar la auditoría."
        : "La prueba no se envió y tampoco se pudo registrar la auditoría.",
    }
  }
  if (!result.sent) return { ok: false, message: `No se pudo enviar la prueba: ${result.reason}` }
  return {
    ok: true,
    message: isSelf ? `Te enviamos el informe de prueba a ${target.email}` : `Enviamos el informe de prueba a ${target.name} (${target.email})`,
  }
}
