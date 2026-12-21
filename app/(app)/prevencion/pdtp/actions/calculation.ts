"use server"

import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { explainPdtpActivityCalculation } from "@/lib/services/pdtp/calculation"
import type { PdtpActivityCalculation } from "@/lib/services/pdtp/instrument-links-contract"

/**
 * «Ver cálculo» de una actividad: de dónde sale el número, qué registros
 * cuentan y cuáles no, y quiénes faltan. Sólo lee. Lo que se ve depende del
 * alcance de faenas de quien consulta y, para los nombres de las personas y los
 * enlaces a los registros de origen, de sus permisos; sin ellos va el conteo.
 */
export async function explainPdtpActivityCalculationAction(input: {
  activityId: string
  worksiteId?: string | null
  year?: number
  month?: number
}): Promise<{ ok: true; data: PdtpActivityCalculation } | { ok: false; message: string }> {
  const guard = await guardPermission("prevention:pdtp:view")
  if (guard.error) return { ok: false, message: guard.error.message }
  try {
    const data = await explainPdtpActivityCalculation(
      {
        activityId: String(input?.activityId ?? ""),
        worksiteId: input?.worksiteId ?? null,
        year: input?.year,
        month: input?.month,
      },
      {
        userId: guard.session.user.id,
        permissions: guard.session.user.permissions,
        scope: resolveWorksiteScope(guard.session),
      },
    )
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: actionErrorResult(error, "No se pudo explicar el cálculo de la actividad.").message ?? "No se pudo explicar el cálculo de la actividad." }
  }
}
