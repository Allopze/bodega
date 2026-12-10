"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import type { ActionState } from "@/lib/validation/masters"
import {
  ANALYTICS_SETTING_SPECS,
  updateAnalyticsSettings,
  type AnalyticsSettings,
} from "@/lib/settings/analytics"
import type { NumberSettingSpec } from "@/lib/settings/core"

const REVALIDATE = "/admin/parametros/analitica"
const ANALYTICS_PAGE = "/analitica"

/**
 * Valida un campo contra el rango del ajuste. Los rangos viven en
 * `lib/settings/analytics.ts` (0–100 para el porcentaje, 1–100 para la
 * recurrencia, ≥ 0 para el monto): acá no se repite ninguno.
 */
function readNumber(
  form: FormData,
  field: keyof AnalyticsSettings,
  label: string,
  spec: NumberSettingSpec,
  fieldErrors: Record<string, string[]>,
): number | undefined {
  const raw = form.get(field)
  const value = typeof raw === "string" ? raw.trim() : ""
  if (!value) {
    fieldErrors[field] = ["Ingresa un valor"]
    return undefined
  }
  // `<input type="number">` envía el número con punto decimal: no se reemplaza
  // nada ni se adivina el separador de miles del usuario.
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) {
    fieldErrors[field] = [`${label}: debe ser un número`]
    return undefined
  }
  const min = spec.min ?? Number.NEGATIVE_INFINITY
  const max = spec.max ?? Number.POSITIVE_INFINITY
  if (parsed < min || parsed > max) {
    fieldErrors[field] = [Number.isFinite(max)
      ? `${label}: debe estar entre ${min} y ${max}`
      : `${label}: debe ser mayor o igual a ${min}`]
    return undefined
  }
  return parsed
}

export async function saveAnalyticsSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return { ok: false, message: "Sin permisos para editar los parámetros de Analítica" }
  }

  const fieldErrors: Record<string, string[]> = {}
  const input: Partial<AnalyticsSettings> = {
    vehicleMonthlyAnomalyAmount: readNumber(formData, "vehicleMonthlyAnomalyAmount", "Monto de anomalía", ANALYTICS_SETTING_SPECS.vehicleMonthlyAnomalyAmount, fieldErrors),
    supplierConcentrationPct: readNumber(formData, "supplierConcentrationPct", "Concentración de proveedor", ANALYTICS_SETTING_SPECS.supplierConcentrationPct, fieldErrors),
    eppRecurringDeliveryCount: readNumber(formData, "eppRecurringDeliveryCount", "Recurrencia de EPP", ANALYTICS_SETTING_SPECS.eppRecurringDeliveryCount, fieldErrors),
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Revisa los valores marcados", fieldErrors }
  }

  try {
    await updateAnalyticsSettings(input, {
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
    })
    revalidatePath(REVALIDATE)
    // El tablero lee los umbrales en cada carga; se revalida para que la
    // próxima visita no muestre las alertas del valor anterior.
    revalidatePath(ANALYTICS_PAGE)
    return { ok: true, message: "Parámetros de Analítica guardados" }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}
