"use server"

import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { parseZ } from "@/lib/actions/parse-z"
import { guardAnyPermission, guardPermission } from "@/lib/auth/can"
import { isStatutoryKind } from "@/lib/hr/catalog"
import { hrFileProblem } from "@/lib/hr/document-file"
import { absencePeriod } from "@/lib/hr/format"
import {
  changeAbsenceDatesSchema,
  registerAbsenceSchema,
  type CancelAbsenceInput,
  type DecideAbsenceInput,
  type PreviewAbsenceDatesInput,
  type RegisterAbsenceInput,
} from "@/lib/hr/schemas"
import type { AbsencePreview, HrActor } from "@/lib/hr/types"
import { logger } from "@/lib/logger"
import { trustedAuditIp } from "@/lib/security/login-rate-limit-ip"
import {
  askForCertificate,
  cancelAbsence,
  changeAbsenceDates,
  decideAbsence,
  listAbsences,
  previewAbsenceDates,
  previewRegisteredAbsence,
  registerAbsence,
  searchAbsenceWorkers,
  type AbsenceWorkerOption,
} from "@/lib/services/hr/absences"
import { HrError, loadHrActor } from "@/lib/services/hr/actor"
import { attachAbsenceCertificate } from "@/lib/services/hr/documents"
import type { ActionState } from "@/lib/validation/masters"
import type { Permission } from "@/modules/permissions"

const BASE = "/rrhh/ausencias"
const MANAGE_OR_APPROVE: Permission[] = ["rrhh:absences:manage", "rrhh:absences:approve"]
const GENERIC = "No se pudo completar la acción. Inténtalo de nuevo."

/** Vacaciones aprobadas que chocan con una licencia o un permiso de ley: primero hay que acortarlas o anularlas. */
export type VacationConflict = { id: string; period: string }

function failure(error: unknown): ActionState & { ok: false } {
  if (error instanceof HrError) {
    if (error.code !== "conflict" && error.code !== "not_found") return { ok: false, message: error.message }
    // Otra persona la resolvió, la cambió o la anuló antes: la pantalla se pone al día junto con el aviso.
    refresh()
    return { ok: false, message: error.message, data: { refreshed: true } }
  }
  if (error instanceof Error && "issues" in error) return actionErrorResult(error, GENERIC)
  // Sólo el nombre del error: el mensaje de la base trae los parámetros, y ahí va de quién es y de qué.
  logger.error("[rrhh/ausencias]", error instanceof Error ? error.name : typeof error)
  return { ok: false, message: GENERIC }
}

function refresh() {
  revalidatePath(BASE)
  revalidatePath(`${BASE}/[id]`, "page")
}

export async function decideAbsenceAction(input: DecideAbsenceInput): Promise<ActionState> {
  const guard = await guardAnyPermission(MANAGE_OR_APPROVE)
  if (guard.error) return guard.error
  try {
    await decideAbsence(await loadHrActor(guard.session), input)
    refresh()
    return { ok: true, message: input.decision === "aprobar" ? "Ausencia aprobada." : "Solicitud rechazada." }
  } catch (error) {
    return failure(error)
  }
}

export async function cancelAbsenceAction(input: CancelAbsenceInput): Promise<ActionState> {
  const guard = await guardAnyPermission(MANAGE_OR_APPROVE)
  if (guard.error) return guard.error
  try {
    await cancelAbsence(await loadHrActor(guard.session), input)
    refresh()
    return { ok: true, message: "Ausencia anulada." }
  } catch (error) {
    return failure(error)
  }
}

export async function changeAbsenceDatesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardPermission("rrhh:absences:manage")
  if (guard.error) return guard.error
  const parsed = parseZ(changeAbsenceDatesSchema, Object.fromEntries(formData))
  if (!parsed.ok) return parsed
  try {
    const absence = await changeAbsenceDates(await loadHrActor(guard.session), parsed.data)
    refresh()
    return { ok: true, message: "Fechas cambiadas.", data: { id: absence.id } }
  } catch (error) {
    return failure(error)
  }
}

export async function previewAbsenceDatesAction(
  input: PreviewAbsenceDatesInput,
): Promise<{ ok: true; preview: AbsencePreview } | { ok: false; message?: string }> {
  const guard = await guardPermission("rrhh:absences:manage")
  if (guard.error) return { ok: false, message: guard.error.message }
  try {
    return { ok: true, preview: await previewAbsenceDates(await loadHrActor(guard.session), input) }
  } catch (error) {
    return failure(error)
  }
}

export async function askForCertificateAction(absenceId: string): Promise<ActionState> {
  const guard = await guardPermission("rrhh:absences:manage")
  if (guard.error) return guard.error
  try {
    await askForCertificate(await loadHrActor(guard.session), absenceId)
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

export async function attachCertificateAction(absenceId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardAnyPermission(MANAGE_OR_APPROVE)
  if (guard.error) return guard.error
  const file = formData.get("file")
  if (!(file instanceof File)) return { ok: false, message: "Elige el archivo del certificado." }
  const problem = hrFileProblem(file)
  if (problem) return { ok: false, message: problem }
  try {
    const requestHeaders = await headers()
    await attachAbsenceCertificate(
      await loadHrActor(guard.session),
      absenceId,
      { fileName: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) },
      { ip: trustedAuditIp(requestHeaders), userAgent: requestHeaders.get("user-agent") },
    )
    refresh()
    return { ok: true, message: "Certificado adjuntado." }
  } catch (error) {
    return failure(error)
  }
}

export async function searchAbsenceWorkersAction(q: string): Promise<{ ok: true; workers: AbsenceWorkerOption[] } | { ok: false; message?: string }> {
  const guard = await guardPermission("rrhh:absences:manage")
  if (guard.error) return { ok: false, message: guard.error.message }
  try {
    return { ok: true, workers: await searchAbsenceWorkers(await loadHrActor(guard.session), q.slice(0, 80)) }
  } catch (error) {
    return failure(error)
  }
}

async function vacationConflicts(actor: HrActor, input: RegisterAbsenceInput): Promise<VacationConflict[]> {
  if (input.type !== "licencia_medica" && input.type !== "licencia_maternal" && !isStatutoryKind(input.legalKind)) return []
  try {
    const { rows } = await listAbsences(actor, {
      view: "todas", workerId: input.workerId, type: "vacaciones", status: "aprobada",
      from: input.startsOn, to: input.endsOn, page: 1, pageSize: 5,
    })
    return rows.map((row) => ({ id: row.id, period: absencePeriod(row) }))
  } catch (error) {
    failure(error)
    return []
  }
}

export async function previewRegisteredAbsenceAction(
  input: RegisterAbsenceInput,
): Promise<{ ok: true; preview: AbsencePreview; conflicts: VacationConflict[] } | { ok: false; message?: string }> {
  const guard = await guardPermission("rrhh:absences:manage")
  if (guard.error) return { ok: false, message: guard.error.message }
  try {
    const actor = await loadHrActor(guard.session)
    const preview = await previewRegisteredAbsence(actor, input)
    return { ok: true, preview, conflicts: preview.errors.length > 0 ? await vacationConflicts(actor, input) : [] }
  } catch (error) {
    return failure(error)
  }
}

export async function registerAbsenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardPermission("rrhh:absences:manage")
  if (guard.error) return guard.error
  // Lo vacío no viaja, salvo las fechas: si faltaran, no se revisaría el resto y el motivo se pediría en un segundo intento.
  const filled = Object.fromEntries([...formData].filter(([, value]) => value !== ""))
  const input = { startsOn: "", endsOn: "", ...filled } as unknown as RegisterAbsenceInput
  const parsed = parseZ(registerAbsenceSchema, input)
  if (!parsed.ok) return parsed
  let actor: HrActor | undefined
  try {
    actor = await loadHrActor(guard.session)
    const absence = await registerAbsence(actor, parsed.data)
    refresh()
    return { ok: true, message: "Ausencia registrada.", data: { id: absence.id } }
  } catch (error) {
    const result = failure(error)
    const conflicts = actor && error instanceof HrError ? await vacationConflicts(actor, parsed.data) : []
    return conflicts.length > 0 ? { ...result, data: { conflicts } } : result
  }
}
