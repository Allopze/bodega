"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { z, ZodError } from "zod"
import { guardAuth, guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope, serviceWorksiteScope } from "@/lib/auth/scope"
import {
  submitPdtpProgramForReview,
  approvePdtpProgramJdpr,
  signPdtpProgramLegal,
  activatePdtpProgram,
  rejectPdtpApprovalStep,
  reopenRejectedPdtpProgram,
  archivePdtpProgram,
  decidePdtpApprovalStep,
  getPdtpApprovalStep,
  getPdtpProgram,
  assertAllRequiredPdtpApprovalStepsApproved,
  closePdtpProgramYear,
} from "@/lib/services/prevention-pdtp"
import { drainPdtpFulfillmentEvents } from "@/lib/services/pdtp/fulfillment"
import { withCronLock } from "@/lib/services/cron-lock"
import { logger } from "@/lib/logger"
import type { ActionState } from "@/lib/validation/prevention"
import {
  pdtpApprovalDecisionSchema,
  pdtpProgramLifecycleReasonSchema,
} from "@/lib/validation/prevention"
import { scheduleGeneratedDocumentDrain } from "@/lib/services/generated-documents/schedule"

const REVALIDATE = "/prevencion/pdtp"

/** PRG-02: declaración del representante legal que acompaña la firma del paso legal. */
const legalDeclarationSchema = z.object({
  actingAs: z.string().max(60).nullish(),
  actingAsStatement: z.string().max(500).nullish(),
})

function fail(error: unknown): ActionState {
  if (error instanceof ZodError) {
    return {
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: error.flatten().fieldErrors as Record<string, string[]>,
    }
  }
  // Las reglas de ciclo de vida se lanzan como `new Error("texto para el
  // operador")` y son la única pista de por qué no se puede avanzar (p. ej.
  // actividades sin clasificar antes de enviar a revisión). `safeActionMessage`
  // las deja pasar y sigue ocultando los errores de driver y de esquema.
  return actionErrorResult(error, "No se pudo completar la acción. Intenta nuevamente.")
}

async function activatePdtpIfAllStepsApproved(
  programId: string,
  userId: string,
  visibleWorksiteIds: "all" | readonly string[],
): Promise<void> {
  const program = await getPdtpProgram(programId)
  if (!program || program.status !== "in_review" || !program.contentDigest) return
  try {
    await assertAllRequiredPdtpApprovalStepsApproved(programId, program.contentVersion, program.contentDigest)
  } catch {
    return
  }
  await activatePdtpProgram(programId, userId, { visibleWorksiteIds })
  // Las planillas RE-36 del programa vigente se arman y suben después de responder.
  await scheduleGeneratedDocumentDrain(userId)
  // Al activar hay que retomar lo que quedó en el libro mientras el programa
  // estaba en borrador — la N°1 entre otros: se acredita al firmar el paso
  // legal, con el programa todavía en revisión, así que su evento queda en
  // `error`. Se espera el resultado (nunca `void`: el contenedor puede
  // congelarse tras la respuesta) y va bajo candado propio, porque el cron
  // semanal recorre las mismas filas y las dos escrituras colisionarían contra
  // el índice único de ejecuciones. El programa ya quedó `active`, así que un
  // fallo aquí no debe reportarse como fallo de activación: se registra y se
  // deja para que el cron semanal lo retome. PREV-C03.5: se vacía el libro
  // completo por lotes (con cursor), no sólo los 50 más antiguos: tras activar
  // el programa del año nuevo esperan todos los hechos de enero.
  try {
    await withCronLock("pdtp-fulfillment-reconcile", () => drainPdtpFulfillmentEvents({ batchSize: 50 }))
  } catch (err) {
    logger.error({ err, programId }, "[pdtp-lifecycle] No se pudo reconciliar el libro de cumplimiento tras activar.")
  }
}

/**
 * `minimumContentReasons`: PRG-03, motivo de «No aplica» por elemento del
 * contenido mínimo que falta (advertencia, no bloquea). Se guarda en el control
 * de cambios del programa. `minimumContentCoverage`: F126, la actividad del
 * programa que cubre cada elemento, según lo declara quien envía.
 */
export async function submitPdtpProgramForReviewAction(
  programId: string,
  minimumContentReasons?: Record<string, string>,
  minimumContentCoverage?: Record<string, string>,
): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:submit_review")
  if (guard.error) return guard.error
  try {
    await submitPdtpProgramForReview(programId, guard.session.user.id, {
      minimumContentReasons,
      minimumContentCoverage,
      visibleWorksiteIds: serviceWorksiteScope(guard.session),
    })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${programId}`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function decidePdtpApprovalStepAction(input: unknown): Promise<ActionState> {
  const authGuard = await guardAuth()
  if (authGuard.error) return authGuard.error
  try {
    const parsed = pdtpApprovalDecisionSchema.parse(input)
    const step = await getPdtpApprovalStep(parsed.stepId)
    if (!step || step.programId !== parsed.programId) throw new Error("Paso de aprobación no encontrado.")
    if (!authGuard.session.user.permissions.includes(step.requiredPermission)) {
      return { ok: false, message: "No tienes permisos para realizar esta acción" }
    }
    await decidePdtpApprovalStep({
      programId: parsed.programId,
      stepId: parsed.stepId,
      actorUserId: authGuard.session.user.id,
      decision: parsed.decision,
      reason: parsed.reason,
      ...legalDeclarationSchema.parse(input),
    })
    if (parsed.decision === "approved") {
      await activatePdtpIfAllStepsApproved(parsed.programId, authGuard.session.user.id, serviceWorksiteScope(authGuard.session))
    }
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${parsed.programId}`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function approvePdtpProgramJdprAction(programId: string): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:approve")
  if (guard.error) return guard.error
  const session = guard.session
  try {
    await approvePdtpProgramJdpr(programId, session.user.id)
    revalidatePath(REVALIDATE)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function signPdtpProgramLegalAction(
  programId: string,
  declaration?: { actingAs?: string | null; actingAsStatement?: string | null },
): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:sign_legal")
  if (guard.error) return guard.error
  const session = guard.session
  try {
    await signPdtpProgramLegal(programId, session.user.id, legalDeclarationSchema.parse(declaration ?? {}))
    await activatePdtpIfAllStepsApproved(programId, session.user.id, serviceWorksiteScope(session))
    revalidatePath(REVALIDATE)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function activatePdtpProgramAction(programId: string): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:activate")
  if (guard.error) return guard.error
  const session = guard.session
  try {
    const activated = await activatePdtpProgram(programId, session.user.id, { visibleWorksiteIds: serviceWorksiteScope(session) })
    await scheduleGeneratedDocumentDrain(session.user.id)
    // Ver el comentario en `activatePdtpIfAllStepsApproved`: mismo motivo,
    // mismo candado propio. El programa ya quedó `active`, así que un fallo
    // de reconciliación no debe reportarse como fallo de activación.
    try {
      await withCronLock("pdtp-fulfillment-reconcile", () => drainPdtpFulfillmentEvents({ batchSize: 50 }))
    } catch (err) {
      logger.error({ err, programId }, "[pdtp-lifecycle] No se pudo reconciliar el libro de cumplimiento tras activar.")
    }
    revalidatePath(REVALIDATE)
    // T6: la activación vale aunque falle un paso posterior; se dice cuál.
    const warnings = activated?.postActivationWarnings ?? []
    // PRG-04: activar sin difusión registrada se permite, pero se avisa.
    const withoutDiffusion = activated?.diffusionGaps?.activatedWithout
      ? " Activado sin difusión registrada: registra la difusión a la dotación y la remisión al comité en la ficha del programa."
      : ""
    return warnings.length > 0
      ? { ok: true, message: `${postActivationMessage(warnings)}${withoutDiffusion}` }
      : withoutDiffusion ? { ok: true, message: `Programa activado.${withoutDiffusion}` } : { ok: true }
  } catch (e) {
    return fail(e)
  }
}

function postActivationMessage(steps: string[]): string {
  return `Programa activado. Aviso: no se pudo ${steps.join("; ")}. Quedó registrado en el control de cambios y se reintentará.`
}

async function rejectPdtpProgramWithPermission(
  programId: string,
  stepCode: "jdpr" | "legal",
  reason: string,
  permission: "prevention:pdtp:approve" | "prevention:pdtp:sign_legal",
): Promise<ActionState> {
  const guard = await guardPermission(permission)
  if (guard.error) return guard.error
  try {
    const parsed = pdtpProgramLifecycleReasonSchema.parse({ programId, reason })
    await rejectPdtpApprovalStep(parsed.programId, stepCode, guard.session.user.id, parsed.reason)
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${programId}`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function rejectPdtpProgramAsJdprAction(programId: string, reason: string): Promise<ActionState> {
  return rejectPdtpProgramWithPermission(programId, "jdpr", reason, "prevention:pdtp:approve")
}

export async function rejectPdtpProgramAsLegalAction(programId: string, reason: string): Promise<ActionState> {
  return rejectPdtpProgramWithPermission(programId, "legal", reason, "prevention:pdtp:sign_legal")
}

export async function reopenRejectedPdtpProgramAction(programId: string, reason: string): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:lifecycle:manage")
  if (guard.error) return guard.error
  try {
    const parsed = pdtpProgramLifecycleReasonSchema.parse({ programId, reason })
    await reopenRejectedPdtpProgram(parsed.programId, guard.session.user.id, parsed.reason)
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${programId}`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function archivePdtpProgramAction(programId: string, reason: string): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:lifecycle:manage")
  if (guard.error) return guard.error
  try {
    const parsed = pdtpProgramLifecycleReasonSchema.parse({ programId, reason })
    await archivePdtpProgram(parsed.programId, guard.session.user.id, parsed.reason)
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${programId}`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

/**
 * PREV-C03.6: cierre formal del año. Reutiliza el permiso de ciclo de vida
 * (`prevention:pdtp:lifecycle:manage`, el mismo que reabre y archiva): cerrar el
 * año es la misma clase de decisión sobre el expediente, con motivo auditable.
 * No hace falta un permiso nuevo ni cambios de RBAC.
 */
export async function closePdtpProgramYearAction(programId: string, reason: string): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:lifecycle:manage")
  if (guard.error) return guard.error
  try {
    const parsed = pdtpProgramLifecycleReasonSchema.parse({ programId, reason })
    const worksiteScope = resolveWorksiteScope(guard.session)
    await closePdtpProgramYear(parsed.programId, guard.session.user.id, parsed.reason, worksiteScope.mode === "all" ? "all" : worksiteScope.ids)
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${programId}`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}
