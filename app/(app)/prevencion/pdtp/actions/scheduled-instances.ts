"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { ZodError } from "zod"
import { guardAnyPermission, guardAuth, guardPermission } from "@/lib/auth/can"
import type { Permission } from "@/modules/permissions"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { pdtpRegistrationActorFromSession } from "@/lib/auth/pdtp-registration"
import { assertWorksiteAccess } from "@/lib/services/pdtp/helpers"
import type { ActionState } from "@/lib/validation/prevention"
import {
  pdtpScheduledInstanceOutcomeReviewSchema,
  pdtpScheduledInstanceOutcomeSchema,
  pdtpScheduledInstanceOutcomeWithdrawSchema,
  pdtpScheduledInstanceStartSchema,
} from "@/lib/validation/prevention"
import {
  getPdtpScheduledInstanceStartContext,
  recordPdtpScheduledInstanceOutcome,
  startPdtpScheduledInstance,
} from "@/lib/services/pdtp/scheduled-execution"
import {
  reviewPdtpScheduledInstanceOutcome,
  withdrawPdtpScheduledInstanceOutcomeRequest,
} from "@/lib/services/pdtp/scheduled-outcome-review"
import {
  getPdtpScheduledInstanceWorksiteId,
  listPdtpScheduledOutcomeDates,
  type PdtpOutcomeDate,
} from "@/lib/services/pdtp/scheduled-outcome-options"
import type { WorksiteScope } from "@/lib/services/pdtp/helpers"

function fail(error: unknown): ActionState {
  if (error instanceof ZodError) {
    return {
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: error.flatten().fieldErrors as Record<string, string[]>,
    }
  }
  return actionErrorResult(error, "No se pudo abrir la actividad programada.")
}

/** Reserva una instancia y entrega el enlace al formulario nativo del conector. */
export async function startPdtpScheduledInstanceAction(input: unknown): Promise<ActionState> {
  const guard = await guardAuth()
  if (guard.error) return guard.error
  try {
    const parsed = pdtpScheduledInstanceStartSchema.parse(input)
    const context = await getPdtpScheduledInstanceStartContext(parsed.instanceId)
    if (!context) throw new Error("Instancia programada no encontrada.")
    const scope = resolveWorksiteScope(guard.session)
    assertWorksiteAccess(context.instance.worksiteId, scope.mode === "all" ? "all" : scope.mode === "none" ? [] : scope.ids)
    if (!guard.session.user.permissions.includes(context.connector.executePermission)) {
      return { ok: false, message: "No tienes permiso para ejecutar esta actividad en el submódulo seleccionado." }
    }
    const started = await startPdtpScheduledInstance({
      instanceId: parsed.instanceId,
      userId: guard.session.user.id,
      connectorKey: context.connector.key,
      instrumentId: parsed.instrumentId,
    })
    revalidatePath("/pendientes")
    revalidatePath(`/prevencion/pdtp/${started.instance.programId}`)
    return {
      ok: true,
      data: {
        href: started.startHref,
        instanceId: started.instance.id,
        connectorKey: started.connector.key,
        startIdempotencyKey: started.startIdempotencyKey,
      },
    }
  } catch (error) {
    return fail(error)
  }
}

function scopeOf(session: Parameters<typeof resolveWorksiteScope>[0]): WorksiteScope {
  const resolved = resolveWorksiteScope(session)
  return resolved.mode === "all" ? "all" : resolved.mode === "none" ? [] : resolved.ids
}

/**
 * Las fechas de una actividad sobre las que se puede pedir «No aplica» o la
 * cancelación. Se piden al abrir el formulario, no al pintar la planilla: una
 * actividad semanal son 52 fechas y casi nadie abre el diálogo.
 */
export async function listPdtpScheduledOutcomeDatesAction(
  activityId: string,
  worksiteId: string,
): Promise<{ ok: true; dates: PdtpOutcomeDate[] } | { ok: false; message: string }> {
  const guard = await guardAnyPermission(["prevention:pdtp:override:manage", "prevention:pdtp:obligation:cancel"])
  if (guard.error) return { ok: false, message: guard.error.message }
  try {
    return { ok: true, dates: await listPdtpScheduledOutcomeDates({ activityId, worksiteId }, scopeOf(guard.session)) }
  } catch (error) {
    return actionErrorResult(error, "No se pudieron cargar las fechas.")
  }
}

/**
 * Registra envío, "no aplica" o cancelación de una ocurrencia (PREV-I08-c).
 * Completar no se ofrece: la ocurrencia se cumple al aprobar su ejecución en
 * el PDTP (D19). Se autentica antes de validar, como la acción de inicio.
 *
 * PREV-C07 (0334): "no aplica" y cancelar quedan en revisión; la respuesta lo
 * dice (`pendingReview`) para que la pantalla no anuncie un cambio que todavía
 * no ocurrió.
 */
export async function recordPdtpScheduledInstanceOutcomeAction(input: unknown): Promise<ActionState> {
  const guard = await guardAuth()
  if (guard.error) return guard.error
  try {
    const parsed = pdtpScheduledInstanceOutcomeSchema.parse(input)
    // Sólo enviar depende del formulario de destino. «No aplica» y cancelar se
    // piden también sobre una actividad sin conector (la que se cumple con una
    // constancia), que antes respondía «Instancia programada no encontrada».
    const submitContext = parsed.action === "submit" ? await getPdtpScheduledInstanceStartContext(parsed.instanceId) : null
    const worksiteId = parsed.action === "submit"
      ? submitContext?.instance.worksiteId
      : await getPdtpScheduledInstanceWorksiteId(parsed.instanceId)
    if (!worksiteId) throw new Error("Instancia programada no encontrada.")
    const permission = parsed.action === "not_applicable"
      ? "prevention:pdtp:override:manage"
      : parsed.action === "cancel"
        ? "prevention:pdtp:obligation:cancel"
        : submitContext?.connector.executePermission
    if (!guard.session.user.permissions.includes(permission as Permission)) {
      return { ok: false, message: "No tienes permiso para registrar este resultado." }
    }
    const scope = scopeOf(guard.session)
    assertWorksiteAccess(worksiteId, scope)
    const updated = await recordPdtpScheduledInstanceOutcome({
      instanceId: parsed.instanceId,
      action: parsed.action,
      userId: guard.session.user.id,
      evidenceRef: parsed.evidenceRef,
      reason: parsed.reason,
      scope,
      actor: pdtpRegistrationActorFromSession(guard.session),
    })
    revalidatePath("/pendientes")
    // Toda la sección: se pide desde la ficha y desde Actividades, y aparece en Aprobaciones.
    revalidatePath("/prevencion/pdtp", "layout")
    if (updated.outcomeRequestId) {
      return {
        ok: true,
        message: "Quedó en revisión: el cumplimiento no cambia hasta que otra persona con permiso de aprobación lo apruebe.",
        data: { instanceId: updated.id, status: updated.status, outcomeRequestId: updated.outcomeRequestId, pendingReview: true },
      }
    }
    return { ok: true, data: { instanceId: updated.id, status: updated.status } }
  } catch (error) {
    return fail(error)
  }
}

/**
 * PREV-C07 (0334): aprueba o rechaza el "no aplica" o la cancelación de una
 * ocurrencia. Mismo permiso que revisar el N/A de una celda
 * (`prevention:pdtp:approve`); la segregación la impone el servicio.
 */
export async function reviewPdtpScheduledInstanceOutcomeAction(formData: FormData): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:approve")
  if (guard.error) return guard.error
  const parsed = pdtpScheduledInstanceOutcomeReviewSchema.safeParse({
    requestId: formData.get("requestId") ?? "",
    decision: formData.get("decision") ?? "",
    reason: formData.get("reason") ?? "",
  })
  if (!parsed.success) return fail(parsed.error)
  try {
    await reviewPdtpScheduledInstanceOutcome(parsed.data, guard.session.user.id, scopeOf(guard.session))
    revalidatePath("/pendientes")
    revalidatePath("/prevencion/pdtp", "layout")
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo revisar la solicitud. Intenta nuevamente.")
  }
}

/** Quien pidió el "no aplica" o la cancelación la retira mientras sigue en revisión. */
export async function withdrawPdtpScheduledInstanceOutcomeAction(formData: FormData): Promise<ActionState> {
  const guard = await guardAuth()
  if (guard.error) return guard.error
  const parsed = pdtpScheduledInstanceOutcomeWithdrawSchema.safeParse({
    requestId: formData.get("requestId") ?? "",
    reason: formData.get("reason") ?? "",
  })
  if (!parsed.success) return fail(parsed.error)
  try {
    await withdrawPdtpScheduledInstanceOutcomeRequest(parsed.data, guard.session.user.id, scopeOf(guard.session))
    revalidatePath("/pendientes")
    revalidatePath("/prevencion/pdtp", "layout")
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo retirar la solicitud. Intenta nuevamente.")
  }
}
