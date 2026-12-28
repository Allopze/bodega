"use server"

import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { unstable_rethrow } from "next/navigation"
import { z } from "zod"
import { requirePermission } from "@/lib/auth/can"
import { hrFileProblem } from "@/lib/hr/document-file"
import { adjustVacationSchema, updateHrPersonSchema, uploadHrDocumentSchema } from "@/lib/hr/schemas"
import type { HrActor } from "@/lib/hr/types"
import { logger } from "@/lib/logger"
import { trustedAuditIp } from "@/lib/security/login-rate-limit-ip"
import { HrError, loadHrActor } from "@/lib/services/hr/actor"
import { adjustVacationBalance } from "@/lib/services/hr/balances"
import { uploadHrDocument, voidHrDocument } from "@/lib/services/hr/documents"
import { updatePerson } from "@/lib/services/hr/people"
import { inviteWorkers, listInvitableWorkers } from "@/lib/services/user-invitations"
import type { ActionState } from "@/lib/validation/masters"

async function actor(): Promise<HrActor> {
  return loadHrActor(await requirePermission("rrhh:people:manage"))
}

/** El mensaje para la persona sale del servicio; de lo demás no se registra el texto, que puede traer datos. */
function failure(error: unknown): ActionState {
  unstable_rethrow(error)
  if (error instanceof HrError) {
    // Otra persona la cambió antes: sin leerla de nuevo, volver a abrir el formulario chocaría otra vez.
    if (error.code === "conflict" || error.code === "not_found") {
      revalidatePath("/rrhh")
      revalidatePath("/rrhh/personas/[id]", "page")
    }
    return { ok: false, message: error.message }
  }
  if (error instanceof z.ZodError) {
    return { ok: false, message: "Revisa los campos marcados.", fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[]> }
  }
  if (error instanceof Error && /^(Unauthorized|Forbidden)/.test(error.message)) return { ok: false, message: "No tienes permiso para hacer esto." }
  logger.error("[rrhh:personas]", { name: (error as Error)?.name, code: (error as { code?: string })?.code ?? null })
  return { ok: false, message: "No se pudo completar la acción. Inténtalo de nuevo." }
}

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim()
const orNull = (formData: FormData, name: string) => text(formData, name) || null

function refresh(workerId: string) {
  revalidatePath("/rrhh")
  revalidatePath(`/rrhh/personas/${workerId}`)
}

export async function updatePersonAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const who = await actor()
    const input = updateHrPersonSchema.parse({
      workerId: text(formData, "workerId"),
      expectedVersion: text(formData, "expectedVersion"),
      personalEmail: orNull(formData, "personalEmail"),
      mobile: orNull(formData, "mobile"),
      phone: orNull(formData, "phone"),
      address: orNull(formData, "address"),
      commune: orNull(formData, "commune"),
      birthDate: orNull(formData, "birthDate"),
      nationality: orNull(formData, "nationality"),
      seniorityOn: orNull(formData, "seniorityOn"),
      priorYears: orNull(formData, "priorYears"),
      manager: orNull(formData, "manager"),
    })
    const login = await updatePerson(who, input)
    refresh(input.workerId)
    if (!login) return { ok: true, message: "Ficha guardada." }
    return { ok: true, message: `Ficha guardada. Avísale que vuelva a entrar con ${login} y su misma contraseña.`, data: { login } }
  } catch (error) {
    return failure(error)
  }
}

export async function adjustBalanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const who = await actor()
    const input = adjustVacationSchema.parse({
      entryId: text(formData, "entryId"),
      workerId: text(formData, "workerId"),
      bucket: text(formData, "bucket"),
      days: text(formData, "days").replace(",", "."),
      effectiveOn: text(formData, "effectiveOn"),
      reason: text(formData, "reason"),
    })
    await adjustVacationBalance(who, input)
    refresh(input.workerId)
    return { ok: true, message: "Saldo ajustado." }
  } catch (error) {
    return failure(error)
  }
}

export async function uploadDocumentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const who = await actor()
    const file = formData.get("file")
    if (!(file instanceof File)) return { ok: false, fieldErrors: { file: ["Elige el archivo"] } }
    const problem = hrFileProblem(file)
    if (problem) return { ok: false, fieldErrors: { file: [problem] } }
    const input = uploadHrDocumentSchema.parse({
      workerId: text(formData, "workerId"),
      kind: text(formData, "kind"),
      title: text(formData, "title"),
      period: text(formData, "period") || undefined,
      absenceId: text(formData, "absenceId") || undefined,
      // Una casilla sin marcar no viaja: se resuelve aquí, porque el esquema toma lo ausente como visible.
      visibleToWorker: formData.get("visibleToWorker") === "on",
    })
    const requestHeaders = await headers()
    await uploadHrDocument(
      who, input,
      { fileName: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) },
      { ip: trustedAuditIp(requestHeaders) ?? null, userAgent: requestHeaders.get("user-agent") },
    )
    refresh(input.workerId)
    return { ok: true, message: "Documento guardado." }
  } catch (error) {
    return failure(error)
  }
}

export async function voidDocumentAction(input: { workerId: string; documentId: string; reason: string }): Promise<ActionState> {
  try {
    await voidHrDocument(await actor(), { documentId: input.documentId, reason: input.reason })
    refresh(input.workerId)
    return { ok: true, message: "Documento anulado." }
  } catch (error) {
    return failure(error)
  }
}

export async function loadInvitableAction(worksiteId: string): Promise<ActionState> {
  try {
    return { ok: true, data: { people: await listInvitableWorkers(await actor(), String(worksiteId)) } }
  } catch (error) {
    return failure(error)
  }
}

const inviteSchema = z.object({
  worksiteId: z.string().min(1),
  workerIds: z.array(z.string().min(1)).min(1).max(500),
  confirmedIds: z.array(z.string().min(1)).max(500).default([]),
})

export async function inviteWorkersAction(input: { worksiteId: string; workerIds: string[]; confirmedIds: string[] }): Promise<ActionState> {
  try {
    const who = await actor()
    const data = inviteSchema.safeParse(input)
    if (!data.success) return { ok: false, message: "Marca al menos una persona para invitar." }
    const result = await inviteWorkers(who, data.data)
    revalidatePath("/rrhh")
    return { ok: true, data: { ...result } }
  } catch (error) {
    return failure(error)
  }
}
