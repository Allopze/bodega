"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import type { ActionState } from "@/lib/validation/masters"
import {
  ANALYTICS_SETTING_SPECS,
  updateAnalyticsSettings,
  type AnalyticsSettings,
} from "@/lib/settings/analytics"
import { readNumberField, type FieldErrors } from "../number-field"

const REVALIDATE = "/admin/parametros/analitica"
const ANALYTICS_PAGE = "/analitica"

export async function saveAnalyticsSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return { ok: false, message: "Sin permisos para editar los parámetros de Analítica" }
  }

  // Los rangos viven en `lib/settings/analytics.ts` (0–100 para el porcentaje, 1–100 para la
  // recurrencia, ≥ 0 para el monto): acá no se repite ninguno. Cada campo vacío o fuera de rango
  // deja su error y todos se devuelven juntos.
  const fieldErrors: FieldErrors = {}
  const input: Partial<AnalyticsSettings> = {
    vehicleMonthlyAnomalyAmount: readNumberField(formData, "vehicleMonthlyAnomalyAmount", ANALYTICS_SETTING_SPECS.vehicleMonthlyAnomalyAmount, fieldErrors),
    supplierConcentrationPct: readNumberField(formData, "supplierConcentrationPct", ANALYTICS_SETTING_SPECS.supplierConcentrationPct, fieldErrors, "%"),
    eppRecurringDeliveryCount: readNumberField(formData, "eppRecurringDeliveryCount", ANALYTICS_SETTING_SPECS.eppRecurringDeliveryCount, fieldErrors),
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
