"use server"

import { actionErrorResult } from "@/lib/actions/action-error-result"

import { revalidatePath } from "next/cache"
import { ZodError } from "zod"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  activateProgram,
  addProgramActivity,
  cancelProgramActivity,
  closeProgram,
  completeProgramActivity,
  createProgram,
  linkActivityToMeeting,
} from "@/lib/services/prevention-cphs-program"
import {
  createCertificationDossier,
  recordAuditResult,
  recordManualEvaluation,
  reopenCertificationDossier,
  submitCertificationDossier,
  updateDossierAdministrativeData,
} from "@/lib/services/prevention-cphs-certification"
import {
  addCommitteeMember,
  addMeetingGuest,
  adoptOrientationSessionForMember,
  assignCommissionMember,
  cancelCommitteeMeeting,
  closeCommitteeMeeting,
  closeManagementReview,
  constituteCommittee,
  createCommission,
  createManagementReview,
  dismissMeetingSuggestion,
  dissolveCommittee,
  markAgendaSent,
  markMinutesSentToManagement,
  recordCommitteeDtRegistration,
  recordCommitteeElection,
  recordCommitteeParityNote,
  recordMemberOrientationCourse,
  recordHeldCommitteeMeeting,
  registerCommitteeDelivery,
  replaceCommitteeMember,
  resignCommitteeMember,
  scheduleCommitteeMeeting,
  type CphsAccess,
} from "@/lib/services/prevention-cphs"
import type { ActionState } from "@/lib/validation/prevention"

const BASE = "/prevencion/cphs"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): CphsAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

/**
 * #43: estas reglas las sostiene sólo un índice único parcial (ver
 * `db/schema/prevention/cphs.ts`). Cuando dos altas compiten, la segunda llega
 * al índice: sin este mapa el usuario veía un error genérico. Cada constraint
 * sólo puede saltar en su propio flujo, así que un mapa común basta.
 */
const CPHS_UNIQUE_MESSAGES: Record<string, string> = {
  prevention_committee_active_worksite_unique: "Esta faena ya tiene un comité paritario activo. Disuélvelo antes de constituir otro.",
  prevention_committee_member_unique: "Esa persona ya es integrante activo de este comité.",
  prevention_committee_commission_unique: "El comité ya tiene una comisión activa con ese nombre.",
  prevention_committee_commission_member_unique: "Ese integrante ya integra esta comisión.",
}

// La autorización se resuelve en cada acción, no dentro de este helper. `payload` deja pasar al cliente lo que el servicio devolvió
// y la pantalla necesita (PV-9b: a quién se avisó de la convocatoria), sin mezclar la fila entera en la respuesta.
async function run<T>(access: CphsAccess, operation: (access: CphsAccess) => Promise<T>, payload?: (result: T) => Record<string, unknown>): Promise<ActionState> {
  try {
    const result = await operation(access)
    revalidatePath(BASE)
    // Sin esto un integrante o una sesión recién guardada sigue mostrando el
    // valor anterior al volver al detalle, porque la ruta dinámica no la
    // cubre `BASE`.
    revalidatePath(`${BASE}/[committeeId]`, "page")
    revalidatePath(`${BASE}/[committeeId]/programa`, "page")
    revalidatePath(`${BASE}/[committeeId]/certificacion`, "page")
    return payload ? { ok: true, data: payload(result) } : { ok: true }
  } catch (error) {
    if (error instanceof ZodError) return actionErrorResult(error, "Revisa los campos marcados.")
    return actionErrorResult(error, "No se pudo completar la operación.", { unique: CPHS_UNIQUE_MESSAGES })
  }
}

export async function constituteCommitteeAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => constituteCommittee(input, access))
}

export async function addCommitteeMemberAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => addCommitteeMember(input, access))
}

export async function scheduleCommitteeMeetingAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => scheduleCommitteeMeeting(input, access), (meeting) => ({
    notified: meeting.notified,
    withoutAccount: meeting.withoutAccount,
    ...(meeting.noticeFailed ? { noticeFailed: true } : {}),
  }))
}

export async function closeCommitteeMeetingAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => closeCommitteeMeeting(input, access), (result) => ({ postAccident: result.postAccident }))
}

/** CPHS-5: convocar y cerrar el acta de una sesión que ya ocurrió, en un solo paso. No avisa a nadie: no se convoca a una sesión pasada. */
export async function recordHeldCommitteeMeetingAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordHeldCommitteeMeeting(input, access), (result) => ({
    meetingId: result.meeting.id,
    code: result.meeting.code,
    postAccident: result.postAccident,
  }))
}

export async function createManagementReviewAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:governance:review")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createManagementReview(input, access))
}

export async function closeManagementReviewAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:governance:review")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => closeManagementReview(input, access))
}

/* ── Ciclo de vida del comité ─────────────────────────────────────────────── */

export async function dissolveCommitteeAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => dissolveCommittee(input, access))
}

export async function resignCommitteeMemberAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => resignCommitteeMember(input, access))
}

export async function replaceCommitteeMemberAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => replaceCommitteeMember(input, access))
}

export async function cancelCommitteeMeetingAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => cancelCommitteeMeeting(input, access))
}

/* ── Programa de trabajo del comité ───────────────────────────────────────── */

export async function createProgramAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createProgram(input, access))
}

export async function activateProgramAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => activateProgram(input, access))
}

export async function closeProgramAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => closeProgram(input, access))
}

export async function addProgramActivityAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => addProgramActivity(input, access))
}

export async function completeProgramActivityAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => completeProgramActivity(input, access))
}

export async function cancelProgramActivityAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => cancelProgramActivity(input, access))
}

export async function linkActivityToMeetingAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => linkActivityToMeeting(input, access))
}

/* ── Certificación del comité ─────────────────────────────────────────────────── */

export async function createCertificationDossierAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:certify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createCertificationDossier(input, access))
}

export async function updateDossierAdministrativeDataAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:certify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => updateDossierAdministrativeData(input, access))
}

export async function recordManualEvaluationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:certify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordManualEvaluation(input, access))
}

export async function submitCertificationDossierAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:certify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => submitCertificationDossier(input, access))
}

export async function recordAuditResultAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:certify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordAuditResult(input, access))
}

export async function reopenCertificationDossierAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:certify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => reopenCertificationDossier(input, access))
}

export async function recordCommitteeParityNoteAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordCommitteeParityNote(input, access))
}

/* ── Prácticas de madurez (Plata y Oro) ───────────────────────────────────── */

export async function markAgendaSentAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => markAgendaSent(input, access))
}

export async function markMinutesSentToManagementAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => markMinutesSentToManagement(input, access))
}

export async function addMeetingGuestAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => addMeetingGuest(input, access))
}

export async function createCommissionAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createCommission(input, access))
}

export async function assignCommissionMemberAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => assignCommissionMember(input, access))
}

/* ── Elección, registro en la DT, orientación, sugerencias y entregas ─────── */

export async function recordCommitteeElectionAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordCommitteeElection(input, access))
}

export async function recordCommitteeDtRegistrationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordCommitteeDtRegistration(input, access))
}

export async function recordMemberOrientationCourseAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordMemberOrientationCourse(input, access))
}

export async function adoptOrientationSessionAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => adoptOrientationSessionForMember(input, access))
}

export async function dismissMeetingSuggestionAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => dismissMeetingSuggestion(input, access))
}

export async function registerCommitteeDeliveryAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:cphs:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => registerCommitteeDelivery(input, access))
}
