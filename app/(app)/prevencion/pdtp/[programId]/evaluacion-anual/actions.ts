"use server"

/**
 * Acciones de la evaluación anual del programa (PRG-05, art. 14 DS 44).
 *
 * Guardar y firmar piden `prevention:pdtp:lifecycle:manage`: el permiso que
 * gobierna `closePdtpProgramYear` (reabrir, archivar y cerrar el año). Firmar la
 * evaluación es parte del mismo acto, así que no hay un permiso nuevo.
 */

import { revalidatePath } from "next/cache"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import {
  PDTP_EVALUATION_SIGN_PERMISSION,
  pdtpAnnualEvaluationInputSchema,
  savePdtpAnnualEvaluation,
  signPdtpAnnualEvaluation,
} from "@/lib/services/pdtp/annual-evaluation"
import type { ActionState } from "@/lib/validation/prevention"

function scopeOf(session: Parameters<typeof resolveWorksiteScope>[0]) {
  const scope = resolveWorksiteScope(session)
  return scope.mode === "all" ? "all" as const : scope.mode === "some" ? scope.ids : []
}

export async function savePdtpAnnualEvaluationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission(PDTP_EVALUATION_SIGN_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = pdtpAnnualEvaluationInputSchema.parse(input)
    await savePdtpAnnualEvaluation(parsed, guard.session.user.id, scopeOf(guard.session))
    revalidatePath(`/prevencion/pdtp/${parsed.programId}`)
    revalidatePath(`/prevencion/pdtp/${parsed.programId}/evaluacion-anual`)
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo guardar la evaluación. Intenta nuevamente.")
  }
}

/** Guarda lo que hay en pantalla y la firma en un solo paso: la firma congela lo que se ve. */
export async function signPdtpAnnualEvaluationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission(PDTP_EVALUATION_SIGN_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = pdtpAnnualEvaluationInputSchema.parse(input)
    const scope = scopeOf(guard.session)
    await savePdtpAnnualEvaluation(parsed, guard.session.user.id, scope)
    await signPdtpAnnualEvaluation({ programId: parsed.programId }, guard.session.user.id, scope)
    revalidatePath(`/prevencion/pdtp/${parsed.programId}`)
    revalidatePath(`/prevencion/pdtp/${parsed.programId}/evaluacion-anual`)
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo firmar la evaluación. Intenta nuevamente.")
  }
}
