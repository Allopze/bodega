"use server"

import { revalidatePath } from "next/cache"
import { ZodError } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { unexpectedActionError } from "@/lib/actions/safe-server-action"
import { guardAnyPermission, guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  declareImminentRisk,
  ImminentRiskDomainError,
  IMMINENT_RISK_RESUME_PERMISSIONS,
  recordImminentRiskNotice,
  resumeImminentRisk,
  type ImminentRiskAccess,
} from "@/lib/services/prevention-imminent-risk"
import type { ActionState } from "@/lib/validation/prevention"

const BASE = "/prevencion/riesgo-inminente"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): ImminentRiskAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return {
    userId: session.user.id,
    userName: session.user.name ?? "Sin nombre",
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
}

function failure(error: unknown, action: string): ActionState {
  if (error instanceof ZodError) return actionErrorResult(error, "Revisa los campos marcados.")
  if (error instanceof ImminentRiskDomainError) return { ok: false, message: error.message }
  return unexpectedActionError(error, `prevencion/riesgo-inminente/${action}`)
}

/** Declara el riesgo grave e inminente: lo puede hacer quien está en terreno (`prevention:imminent_risk:declare`). */
export async function declareImminentRiskAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:imminent_risk:declare")
  if (guard.error) return guard.error
  try {
    const result = await declareImminentRisk(input, accessFromSession(guard.session))
    revalidatePath(BASE)
    revalidatePath("/prevencion")
    return { ok: true, data: { eventId: result.event.id, created: result.created } }
  } catch (error) {
    return failure(error, "declare")
  }
}

export async function recordImminentRiskNoticeAction(input: unknown): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:emergency:manage", "prevention:imminent_risk:declare"])
  if (guard.error) return guard.error
  try {
    await recordImminentRiskNotice(input, accessFromSession(guard.session))
    revalidatePath(BASE)
    return { ok: true }
  } catch (error) {
    return failure(error, "notice")
  }
}

export async function resumeImminentRiskAction(input: unknown): Promise<ActionState> {
  const guard = await guardAnyPermission([...IMMINENT_RISK_RESUME_PERMISSIONS])
  if (guard.error) return guard.error
  try {
    await resumeImminentRisk(input, accessFromSession(guard.session))
    revalidatePath(BASE)
    revalidatePath("/prevencion")
    return { ok: true }
  } catch (error) {
    return failure(error, "resume")
  }
}
