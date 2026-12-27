"use server"

import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { ZodError } from "zod"
import { guardPermission } from "@/lib/auth/can"
import { hrFileProblem } from "@/lib/hr/document-file"
import { requestAbsenceSchema, type CancelAbsenceInput, type DecideAbsenceInput, type RequestAbsenceInput } from "@/lib/hr/schemas"
import type { AbsencePreview, HrActor } from "@/lib/hr/types"
import { logger } from "@/lib/logger"
import { trustedAuditIp } from "@/lib/security/login-rate-limit-ip"
import { cancelAbsence, decideAbsence, previewAbsence, requestAbsence } from "@/lib/services/hr/absences"
import { HrError, loadHrActor } from "@/lib/services/hr/actor"
import { attachAbsenceCertificate } from "@/lib/services/hr/documents"
import { updateMyContact } from "@/lib/services/hr/people"
import type { ActionState } from "@/lib/validation/masters"

type Failure = { ok: false; message: string; fieldErrors?: Record<string, string[]>; data?: { refreshed: true } }
type Done<T> = { ok: true; value: T } | Failure

/** Permiso, actor y errores en palabras. Del error desconocido se registra sólo su clase: puede traer datos de la persona. */
async function asMe<T>(operation: string, run: (actor: HrActor) => Promise<T>): Promise<Done<T>> {
  const { session, error } = await guardPermission("rrhh:self:use")
  if (error) return error
  try {
    return { ok: true, value: await run(await loadHrActor(session)) }
  } catch (caught) {
    if (caught instanceof HrError) {
      if (caught.code !== "conflict" && caught.code !== "not_found") return { ok: false, message: caught.message }
      // Otra persona la resolvió, la cambió o la anuló antes: la pantalla se pone al día junto con el aviso.
      refresh()
      return { ok: false, message: caught.message, data: { refreshed: true } }
    }
    if (caught instanceof ZodError) {
      const fieldErrors: Record<string, string[]> = {}
      for (const issue of caught.issues) (fieldErrors[String(issue.path[0] ?? "")] ??= []).push(issue.message)
      return { ok: false, message: caught.issues[0]?.message ?? "Revisa lo que escribiste.", fieldErrors }
    }
    const code = (caught as { code?: unknown; cause?: { code?: unknown } } | null)
    logger.error(`[mi] ${operation}`, caught instanceof Error ? caught.name : typeof caught, code?.code ?? code?.cause?.code ?? "")
    return { ok: false, message: "No se pudo completar. Inténtalo de nuevo." }
  }
}

function refresh() {
  revalidatePath("/mi", "layout")
}

export async function previewAbsenceAction(input: RequestAbsenceInput): Promise<{ ok: true; preview: AbsencePreview } | Failure> {
  const done = await asMe("calcular", (actor) => previewAbsence(actor, input))
  return done.ok ? { ok: true, preview: done.value } : done
}

export async function requestAbsenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const done = await asMe("pedir", (actor) =>
    requestAbsence(actor, requestAbsenceSchema.parse(JSON.parse(String(formData.get("payload") ?? "null")))))
  if (!done.ok) return done
  refresh()
  redirect(`/mi/solicitudes/${done.value.id}`)
}

export async function cancelMyAbsenceAction(input: CancelAbsenceInput) {
  const done = await asMe("retirar", (actor) => cancelAbsence(actor, input))
  if (!done.ok) return done
  refresh()
  return { ok: true, message: "Retiraste la solicitud." }
}

const reasonForm = (formData: FormData) => ({
  absenceId: String(formData.get("absenceId") ?? ""),
  expectedVersion: String(formData.get("expectedVersion") ?? ""),
  reason: String(formData.get("reason") ?? "").trim(),
})

/** Marca el campo: lo que responde el servicio saldría en un aviso que se va solo. */
const withoutReason = (message: string): Failure => ({ ok: false, message, fieldErrors: { reason: [message] } })

/** La jefatura anula lo aprobado de alguien de su equipo. */
export async function cancelTeamAbsenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const input = reasonForm(formData)
  if (input.reason.length < 3) return withoutReason("Escribe el motivo.")
  const done = await asMe("anular", (actor) => cancelAbsence(actor, input))
  if (!done.ok) return done
  refresh()
  return { ok: true, message: "Quedó anulada. Le avisamos." }
}

async function decide(input: DecideAbsenceInput): Promise<ActionState> {
  const done = await asMe("resolver", (actor) => decideAbsence(actor, input))
  if (!done.ok) return done
  refresh()
  return { ok: true, message: done.value.status === "aprobada" ? "Aprobada. Le avisamos." : "Rechazada. Le avisamos." }
}

export async function approveAbsenceAction(input: { absenceId: string; expectedVersion: number }) {
  return decide({ ...input, decision: "aprobar" })
}

export async function rejectAbsenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const input = reasonForm(formData)
  if (input.reason.length < 3) return withoutReason("Escribe por qué se rechaza.")
  return decide({ ...input, decision: "rechazar" })
}

export async function attachCertificateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const file = formData.get("file")
  if (!(file instanceof File)) return { ok: false, message: "Elige el archivo." }
  const problem = hrFileProblem(file)
  if (problem) return { ok: false, message: problem }
  const requestHeaders = await headers()
  const done = await asMe("certificado", async (actor) => attachAbsenceCertificate(
    actor,
    String(formData.get("absenceId") ?? ""),
    { fileName: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) },
    { ip: trustedAuditIp(requestHeaders), userAgent: requestHeaders.get("user-agent") },
  ))
  if (!done.ok) return done
  refresh()
  return { ok: true, message: "Certificado enviado." }
}

export async function updateMyContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const text = (name: string) => String(formData.get(name) ?? "")
  const done = await asMe("mis datos", (actor) => updateMyContact(actor, {
    mobile: text("mobile"), phone: text("phone"), address: text("address"), commune: text("commune"),
    expectedVersion: text("expectedVersion"),
  }))
  if (!done.ok) return done
  refresh()
  return { ok: true, data: { version: done.value } }
}
