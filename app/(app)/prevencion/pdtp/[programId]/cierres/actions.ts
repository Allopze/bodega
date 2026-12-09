"use server"

/**
 * Acciones del informe mensual de avance que no estaban en `actions/period-closures.ts`:
 *
 * - `getPdtpCloseBlockersAction`: lo que impide cerrar el mes elegido, para
 *   mostrarlo antes de pulsar «Cerrar mes» (PRG-13).
 * - `signPdtpPeriodClosureAsExpertAction`: «Firmar informe» del experto en
 *   prevención vigente (art. 52 N°15 DS 44). No pide el permiso de cerrar el
 *   mes: la firma es de la persona inscrita, y el servicio comprueba que sea
 *   ella.
 */

import { z } from "zod"
import { guardAuth, guardPermission, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { getPdtpPeriodCloseBlockers, signPdtpPeriodClosureAsExpert, type PdtpPeriodCloseBlocker } from "@/lib/services/pdtp/period-closures"
import type { ActionState } from "@/lib/validation/prevention"

const blockersInput = z.object({
  programId: z.string().min(1),
  worksiteId: z.string().min(1),
  year: z.coerce.number().int().min(2024).max(2100),
  month: z.coerce.number().int().min(1).max(12),
})

export async function getPdtpCloseBlockersAction(input: unknown): Promise<{ ok: true; blockers: PdtpPeriodCloseBlocker[] } | { ok: false; message: string }> {
  const guard = await guardPermission("prevention:pdtp:close_period")
  if (guard.error) return { ok: false, message: guard.error.message }
  const parsed = blockersInput.safeParse(input)
  if (!parsed.success) return { ok: false, message: "Revisa el mes y la faena." }
  const scope = resolveWorksiteScope(guard.session)
  if (scope.mode === "none" || (scope.mode === "some" && !scope.ids.includes(parsed.data.worksiteId))) {
    return { ok: false, message: "No tienes acceso a esa faena." }
  }
  try {
    return { ok: true, blockers: await getPdtpPeriodCloseBlockers(parsed.data) }
  } catch {
    return { ok: false, message: "No se pudo revisar qué impide el cierre. Intenta nuevamente." }
  }
}

export async function signPdtpPeriodClosureAsExpertAction(input: unknown): Promise<ActionState> {
  const guard = await guardAuth()
  if (guard.error) return guard.error
  if (!can(guard.session, "prevention:pdtp:view")) return { ok: false, message: "No tienes permisos para realizar esta acción" }
  const parsed = z.object({ closureId: z.string().min(1) }).safeParse(input)
  if (!parsed.success) return { ok: false, message: "Informe requerido." }
  const scope = resolveWorksiteScope(guard.session)
  try {
    await signPdtpPeriodClosureAsExpert(parsed.data, guard.session.user.id, scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : [])
    revalidateOperationalViews(["/prevencion/pdtp"])
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo firmar el informe. Intenta nuevamente.")
  }
}
