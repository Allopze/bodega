"use server"

import { revalidatePath } from "next/cache"
import type { Session } from "next-auth"
import { safeActionMessage } from "@/lib/action-error"
import { guardPermission } from "@/lib/auth/can"
import {
  invitePortalPerson, resendPortalInvitation, restorePortalAccess, revokePortalAccess, type InvitationOutcome,
} from "@/lib/services/client-portal/access"
import { ClientPortalError, mandantesActor, type MandantesActor } from "@/lib/services/client-portal/actor"
import { publishClientReport, withdrawClientReport } from "@/lib/services/client-portal/reports"
import type { ActionState } from "@/lib/validation/masters"
import type { Permission } from "@/modules/permissions"

async function run(permission: Permission, failure: string, work: (actor: MandantesActor, session: Session) => Promise<ActionState>): Promise<ActionState> {
  const { session, error } = await guardPermission(permission, "/mandantes")
  if (error) return error
  try {
    const result = await work(mandantesActor(session), session)
    revalidatePath("/mandantes", "layout")
    return result
  } catch (cause) {
    if (cause instanceof ClientPortalError) {
      return cause.fieldErrors ? { ok: false, message: "Revisa los campos marcados", fieldErrors: cause.fieldErrors } : { ok: false, message: cause.message }
    }
    return { ok: false, message: safeActionMessage(cause, failure) }
  }
}

/** Sin correo configurado o si falló el envío, el enlace se muestra para mandarlo a mano. */
const invitationState = (email: string, { sent, inviteUrl }: InvitationOutcome): ActionState => sent
  ? { ok: true, message: `Invitación enviada a ${email}` }
  : { ok: true, message: "El correo no salió. Copia el enlace y mándaselo tú.", data: { inviteUrl } }

export async function publishReportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const file = formData.get("file")
  return run("mandantes:publish", "No se pudo subir el informe", async (actor) => {
    const { clientName } = await publishClientReport(
      actor,
      { clientId: formData.get("clientId"), title: formData.get("title"), target: formData.get("target") },
      file instanceof File ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : null,
    )
    return { ok: true, message: `Informe subido al portal de ${clientName}` }
  })
}

export async function withdrawReportAction(reportId: string): Promise<ActionState> {
  return run("mandantes:publish", "No se pudo retirar el informe", async (actor) => {
    await withdrawClientReport(actor, reportId)
    return { ok: true, message: "Informe retirado" }
  })
}

export async function invitePersonAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run("mandantes:manage_access", "No se pudo invitar a la persona", async (actor) => {
    const input = Object.fromEntries(["clientId", "name", "email", "jobTitle"].map((key) => [key, formData.get(key)]))
    return invitationState(String(input.email ?? "").trim(), await invitePortalPerson(actor, input))
  })
}

export async function resendInvitationAction(userId: string): Promise<ActionState> {
  return run("mandantes:manage_access", "No se pudo reenviar la invitación", async (actor) => {
    const { email, ...invitation } = await resendPortalInvitation(actor, userId)
    return invitationState(email, invitation)
  })
}

export async function revokeAccessAction(userId: string): Promise<ActionState> {
  return run("mandantes:manage_access", "No se pudo quitar el acceso", async (actor) => {
    const { name } = await revokePortalAccess(actor, userId)
    return { ok: true, message: `${name} ya no puede entrar` }
  })
}

export async function restoreAccessAction(userId: string): Promise<ActionState> {
  return run("mandantes:manage_access", "No se pudo devolver el acceso", async (actor) => {
    const { name, invitation } = await restorePortalAccess(actor, userId)
    if (invitation && !invitation.sent) return invitationState(name, invitation)
    return { ok: true, message: invitation ? `${name} recibió una invitación nueva` : `${name} puede entrar otra vez` }
  })
}
