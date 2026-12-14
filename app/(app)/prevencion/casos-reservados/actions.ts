"use server"

import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardAnyPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { trustedAuditIp } from "@/lib/security/login-rate-limit-ip"
import {
  assumeReservedCase,
  getPreventionReservedCase,
  recordKarinChannelNotice,
  recordReservedCaseStep,
  type ReservedCaseStepNote,
  registerReceivedReservedCase,
  removeReservedCaseMember,
  reportReservedCase,
} from "@/lib/services/prevention-reserved-cases"
import type { ActionState } from "@/lib/validation/masters"

const LIST_PATH = "/prevencion/casos-reservados"

function text(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === "string" ? value : ""
}

function optionalText(formData: FormData, key: string): string | undefined {
  return text(formData, key).trim() || undefined
}

async function requestContext(session: { user: { id: string; email?: string | null } }) {
  const requestHeaders = await headers()
  return {
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    ip: trustedAuditIp(requestHeaders),
    userAgent: requestHeaders.get("user-agent") ?? undefined,
  }
}

function contentFields(formData: FormData) {
  return {
    worksiteId: text(formData, "worksiteId"),
    kind: text(formData, "kind"),
    narrative: text(formData, "narrative"),
    reportedPerson: optionalText(formData, "reportedPerson"),
    witnesses: optionalText(formData, "witnesses"),
  }
}

/** Denunciar por el formulario. Cualquier persona con `report` (o `investigate`), en cualquier faena activa. */
export async function reportReservedCaseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:reserved_case:report", "prevention:reserved_case:investigate"])
  if (guard.error) return guard.error
  try {
    const created = await reportReservedCase({
      input: contentFields(formData),
      ctx: await requestContext(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(LIST_PATH)
    return {
      ok: true,
      message: "Tu denuncia quedó registrada.",
      data: { code: created.code, noRecipients: created.noRecipients },
    }
  } catch (error) {
    return actionErrorResult(error, "No se pudo registrar la denuncia. Inténtalo de nuevo.")
  }
}

/** «Registrar denuncia recibida» por otro canal: sólo quien investiga. */
export async function registerReceivedReservedCaseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:reserved_case:investigate"])
  if (guard.error) return guard.error
  try {
    const created = await registerReceivedReservedCase({
      input: { ...contentFields(formData), channel: text(formData, "channel"), receivedOn: text(formData, "receivedOn") },
      ctx: await requestContext(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(LIST_PATH)
    return { ok: true, message: `Denuncia registrada con el N° ${created.code}.`, data: { code: created.code } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo registrar la denuncia. Inténtalo de nuevo.")
  }
}

/** Una etapa del caso: derivación a la IT, inicio de la investigación, medidas, informe a la DT o cierre. */
export async function recordReservedCaseStepAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:reserved_case:investigate"])
  if (guard.error) return guard.error
  const caseId = text(formData, "caseId")
  try {
    await recordReservedCaseStep({
      input: {
        caseId,
        step: text(formData, "step"),
        date: text(formData, "date"),
        note: optionalText(formData, "note"),
        dtIntakeNumber: optionalText(formData, "dtIntakeNumber"),
      },
      ctx: await requestContext(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(LIST_PATH)
    revalidatePath(`${LIST_PATH}/${caseId}`)
    return { ok: true, message: "Etapa registrada." }
  } catch (error) {
    return actionErrorResult(error, "No se pudo registrar la etapa. Inténtalo de nuevo.")
  }
}

/**
 * Abre el contenido cifrado de un caso. Exige propósito, miembro del caso y
 * permiso; cada intento (concedido o denegado) queda en la auditoría. El
 * contenido vuelve sólo a quien lo pidió y no se guarda en ningún caché.
 */
export async function readReservedCaseAction(input: { caseId: string; purpose: string }): Promise<{
  ok: boolean
  message?: string
  payload?: Record<string, unknown>
  stepNotes?: ReservedCaseStepNote[]
}> {
  const guard = await guardAnyPermission(["prevention:reserved_case:view", "prevention:reserved_case:investigate"])
  if (guard.error) return { ok: false, message: guard.error.message }
  try {
    const opened = await getPreventionReservedCase({
      caseId: input.caseId,
      ctx: await requestContext(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
      purpose: input.purpose,
      includeStepNotes: true,
    })
    return { ok: true, payload: opened.payload, stepNotes: opened.stepNotes }
  } catch {
    // Misma respuesta para inexistencia, faena ajena, falta de permiso o de
    // membresía: no permite inferir que el expediente existe.
    return { ok: false, message: "Caso no encontrado o fuera de alcance." }
  }
}

/** Difusión semestral de los canales de denuncia (art. 211-A CT). */
export async function recordKarinNoticeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:reserved_case:investigate", "prevention:privacy:manage_requests"])
  if (guard.error) return guard.error
  try {
    const created = await recordKarinChannelNotice({
      input: {
        noticedOn: text(formData, "noticedOn"),
        medium: text(formData, "medium"),
        evidencePath: text(formData, "evidencePath"),
        notes: optionalText(formData, "notes"),
      },
      userId: guard.session.user.id,
      permissions: guard.session.user.permissions,
    })
    revalidatePath(LIST_PATH)
    return { ok: true, message: `Difusión del semestre ${created.period} registrada.` }
  } catch (error) {
    return actionErrorResult(error, "No se pudo registrar la difusión. Inténtalo de nuevo.", {
      unique: { "*": "Esa difusión ya está registrada para el semestre." },
    })
  }
}

/** «Asumir caso»: un caso sin investigadores queda a cargo de quien lo asume. */
export async function assumeReservedCaseAction(caseId: string): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:reserved_case:investigate"])
  if (guard.error) return guard.error
  try {
    await assumeReservedCase({
      caseId,
      ctx: await requestContext(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(LIST_PATH)
    return { ok: true, message: "Quedaste a cargo del caso." }
  } catch (error) {
    return actionErrorResult(error, "No se pudo asumir el caso. Inténtalo de nuevo.")
  }
}

/** «Retirar del caso»: quien gestiona privacidad excluye a una persona con conflicto de interés. */
export async function removeReservedCaseMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:privacy:manage_requests"])
  if (guard.error) return guard.error
  try {
    await removeReservedCaseMember({
      input: { caseId: text(formData, "caseId"), userId: text(formData, "userId"), reason: text(formData, "reason") },
      ctx: await requestContext(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(LIST_PATH)
    return { ok: true, message: "Persona retirada del caso." }
  } catch (error) {
    return actionErrorResult(error, "No se pudo retirar a la persona. Inténtalo de nuevo.")
  }
}
