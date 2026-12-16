"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { listFleetReportUsersByIds, sendFleetDailyReportPreview } from "@/lib/services/fleet-daily-report"
import {
  FLEET_REPORT_SECTION_SPECS,
  FLEET_REPORT_THRESHOLD_SPECS,
  FleetReportSettingsError,
  updateFleetReportSettings,
  type FleetReportSectionKey,
  type FleetReportThresholdKey,
} from "@/lib/settings/fleet-report"
import type { ActionState } from "@/lib/validation/masters"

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
 * Manda el informe de ayer sólo a quien lo pide, con lo guardado. No marca el
 * día como enviado: la corrida de las 07:00 sigue igual.
 */
export async function sendFleetReportPreviewAction(): Promise<{ ok: boolean; message: string }> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return { ok: false, message: "Sin permisos" }
  }
  const to = session.user.email
  if (!to) return { ok: false, message: "Tu usuario no tiene correo registrado." }

  const result = await sendFleetDailyReportPreview({ to })
  return result.sent
    ? { ok: true, message: `Te enviamos el informe de prueba a ${to}` }
    : { ok: false, message: `No se pudo enviar la prueba: ${result.reason}` }
}
