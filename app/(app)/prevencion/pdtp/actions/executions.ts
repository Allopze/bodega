"use server"

import { ZodError } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { can, guardAnyPermission, guardPermission } from "@/lib/auth/can"
import {
  approvePdtpExecution,
  approvePdtpExecutions,
  assertPdtpActivityMechanism,
  rejectPdtpExecution,
  markPdtpExecution,
  markPdtpActivityDeclarative,
} from "@/lib/services/prevention-pdtp"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { pdtpRegistrationActorFromSession } from "@/lib/auth/pdtp-registration"
import { parseZ } from "@/lib/actions/parse-z"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import type { ActionState } from "@/lib/validation/prevention"
import {
  pdtpExecutionSchema,
  pdtpExecutionApprovalSchema,
  pdtpExecutionBatchApprovalSchema,
  pdtpExecutionRejectionSchema,
} from "@/lib/validation/prevention"

const REVALIDATE = "/prevencion/pdtp"

type PdtpBatchApprovalState = {
  ok: boolean
  message?: string
  approvedIds: string[]
  failures: Array<{ executionId: string; message: string }>
}

function scopeToIds(scope: ReturnType<typeof resolveWorksiteScope>): string[] | "all" {
  if (scope.mode === "all") return "all"
  if (scope.mode === "none") return []
  return scope.ids
}

function fail(error: unknown): ActionState {
  if (error instanceof ZodError) {
    return {
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: error.flatten().fieldErrors as Record<string, string[]>,
    }
  }
  // Los servicios PDTP lanzan sus reglas de negocio como `new Error("texto
  // para el operador")` y son la única pista de por qué la operación no
  // avanza. `safeActionMessage` las deja pasar y sigue ocultando los errores
  // de driver y de esquema.
  return actionErrorResult(error, "No se pudo completar la acción. Intenta nuevamente.")
}

export async function markPdtpExecutionAction(formData: FormData): Promise<ActionState> {
  // `PdtpExecutionForm` es la misma pieza en la planilla y en Constancias
  // (G17): un permiso no debe ser prerrequisito del otro, así que se acepta
  // cualquiera de los dos y se acota el alcance por mecanismo más abajo.
  const guard = await guardAnyPermission(["prevention:pdtp:execute", "prevention:constancias:execute"])
  if (guard.error) return guard.error
  const session = guard.session

  const evidenceUrl = formData.get("evidenceUrl")
  const parsed = parseZ(pdtpExecutionSchema, {
    activityId: formData.get("activityId"),
    worksiteId: formData.get("worksiteId"),
    year: formData.get("year"),
    month: formData.get("month"),
    week: formData.get("week"),
    executedQuantity: formData.get("executedQuantity"),
    evidenceText: formData.get("evidenceText") ?? "",
    evidenceUrl: evidenceUrl ?? "",
    evidencePhotos: [],
  })
  if (!parsed.ok) return parsed

  try {
    // Sin `prevention:pdtp:execute`, sólo puede haber entrado por Constancias:
    // el server action no confía en que la UI ya filtró la actividad.
    if (!can(session, "prevention:pdtp:execute")) {
      await assertPdtpActivityMechanism(parsed.data.activityId, "constancia")
    }
    // Sólo quien administra el programa corrige el envío pendiente de otra
    // persona (PREV-B03). Qué actividades puede registrar —las de su cargo, las
    // que tiene asignadas o todas si es Prevención— lo decide el servicio con
    // el actor de la sesión (PREV-I03).
    await markPdtpExecution(parsed.data, session.user.id, scopeToIds(resolveWorksiteScope(session)), {
      canActForOthers: can(session, "prevention:pdtp:override:manage"),
      actor: pdtpRegistrationActorFromSession(session),
    })
    revalidateOperationalViews([REVALIDATE, "/prevencion/constancias"])
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function markPdtpExecutionFormAction(formData: FormData): Promise<ActionState> {
  return markPdtpExecutionAction(formData)
}

/**
 * FR-06: «Marcar como declarativa». Cambia la política de evidencia de la
 * actividad, que es parte del compromiso firmado del programa; por eso exige
 * el permiso de gestionar el programa y, en un programa activo, el servicio lo
 * escribe en la revisión en borrador.
 */
export async function markPdtpActivityDeclarativeAction(activityId: string, reason: string): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  try {
    const result = await markPdtpActivityDeclarative({ activityId, reason, userId: guard.session.user.id })
    revalidateOperationalViews([REVALIDATE, "/prevencion/constancias"])
    if (!result.changed) return { ok: true, message: "La actividad ya era declarativa." }
    return {
      ok: true,
      message: result.revisionVersion
        ? `Marcada en la revisión v${result.revisionVersion} (borrador): rige cuando se apruebe y se active. El programa vigente no cambia.`
        : "Actividad marcada como declarativa.",
    }
  } catch (e) {
    return fail(e)
  }
}

export async function approvePdtpExecutionAction(executionId: string, reason?: string): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:approve")
  if (guard.error) return guard.error
  const session = guard.session
  try {
    const parsed = pdtpExecutionApprovalSchema.parse({ executionId, reason })
    await approvePdtpExecution(parsed.executionId, session.user.id, scopeToIds(resolveWorksiteScope(session)), { reason: parsed.reason })
    revalidateOperationalViews([REVALIDATE, "/prevencion/pdtp/aprobaciones"])
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

/**
 * Aprueba varias semanas de una misma faena. Cada una se decide por separado:
 * `failures` trae las que no se pudieron, con el motivo de cada una.
 */
export async function approvePdtpExecutionsAction(executionIds: string[]): Promise<PdtpBatchApprovalState> {
  const guard = await guardPermission("prevention:pdtp:approve")
  if (guard.error) return { ok: false, message: guard.error.message, approvedIds: [], failures: [] }
  const session = guard.session
  try {
    const parsed = pdtpExecutionBatchApprovalSchema.parse({ executionIds })
    const result = await approvePdtpExecutions(parsed.executionIds, session.user.id, scopeToIds(resolveWorksiteScope(session)))
    // También si ninguna se aprobó: la causa habitual es que la lista ya estaba vieja.
    revalidateOperationalViews([REVALIDATE, "/prevencion/pdtp/aprobaciones"])
    const failures = result.failures.map(({ executionId, error }) => ({ executionId, message: fail(error).message ?? "No se pudo aprobar." }))
    const approved = result.approvedIds.length
    const summary = approved === 0
      ? "No se aprobó ninguna semana."
      : approved === 1 ? "Se aprobó 1 semana." : `Se aprobaron ${approved} semanas.`
    const missing = approved === 0
      ? " Revisa el motivo en la lista."
      : ` ${failures.length === 1 ? "1 no se pudo aprobar" : `${failures.length} no se pudieron aprobar`}: revisa el motivo en la lista.`
    return {
      // Un lote a medias no se anuncia como éxito: lo que faltó pasaría inadvertido.
      ok: failures.length === 0,
      message: failures.length === 0 ? summary : summary + missing,
      approvedIds: result.approvedIds,
      failures,
    }
  } catch (e) {
    return { ok: false, message: fail(e).message, approvedIds: [], failures: [] }
  }
}

export async function rejectPdtpExecutionAction(
  executionId: string,
  reason: string,
): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:approve")
  if (guard.error) return guard.error
  const session = guard.session
  try {
    const parsed = pdtpExecutionRejectionSchema.parse({ executionId, reason })
    await rejectPdtpExecution(parsed.executionId, session.user.id, parsed.reason, scopeToIds(resolveWorksiteScope(session)))
    revalidateOperationalViews([REVALIDATE, "/prevencion/pdtp/aprobaciones"])
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}
