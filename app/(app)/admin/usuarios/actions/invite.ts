"use server"

import { revalidatePath } from "next/cache"
import { and, eq, isNull } from "drizzle-orm"
import { db } from "@/db"
import { users, userInvitations } from "@/db/schema"
import { createUserInvitation } from "@/lib/services/user-invitations"
import { userInvitationSchema, type ActionState } from "@/lib/validation/masters"
import {
  buildWorksiteAssignments,
  validateWorksiteAssignmentScope,
  validateRoleWorksiteRules,
} from "../actions.helpers"
import { grantCeilingFor } from "@/lib/auth/grant-ceiling"
import { canLinkWorkerAccount, WORKER_LINK_BLOCK } from "@/lib/auth/worker-account-link"
import { requireAdminPermission } from "./helpers"
import { REVALIDATE } from "./revalidate"
import { validateWorkerAssociation } from "./worker-association"

export async function inviteUser(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireAdminPermission()
  if (!session) return { ok: false, message: "Sin permisos para invitar usuarios" }

  const raw = {
    name: formData.get("name") || "",
    email: formData.get("email"),
    roleIds: formData.getAll("roleIds"),
    workerId: formData.get("workerId") || "",
    expiresInDays: formData.get("expiresInDays") || 7,
    worksiteAssignments: buildWorksiteAssignments(formData),
  }

  const parsed = userInvitationSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]> }
  }

  const d = parsed.data
  const worksiteScopeError = validateWorksiteAssignmentScope(session, d.worksiteAssignments)
  if (worksiteScopeError) return worksiteScopeError
  const roleError = await validateRoleWorksiteRules(
    d.roleIds,
    d.worksiteAssignments,
    grantCeilingFor(session),
  )
  if (roleError) return roleError
  if (d.workerId && !canLinkWorkerAccount(session)) return { ok: false, fieldErrors: { workerId: [WORKER_LINK_BLOCK] } }
  const workerAssociation = await validateWorkerAssociation(session, d.workerId || undefined, d.worksiteAssignments)
  if (workerAssociation.error) return workerAssociation.error
  if (d.workerId) {
    const pendingWorkerInvitation = await db.query.userInvitations.findFirst({
      where: and(
        eq(userInvitations.workerId, d.workerId),
        isNull(userInvitations.acceptedAt),
        isNull(userInvitations.cancelledAt),
        isNull(userInvitations.replacedAt),
      ),
    })
    if (pendingWorkerInvitation) {
      return { ok: false, fieldErrors: { workerId: ["Este trabajador ya tiene una invitación pendiente"] } }
    }
  }

  const existing = await db.query.users.findFirst({ where: eq(users.email, d.email) })
  if (existing) {
    return { ok: false, fieldErrors: { email: ["Este correo ya tiene una cuenta"] } }
  }

  const invitation = await createUserInvitation({
    email: d.email,
    name: workerAssociation.worker ? `${workerAssociation.worker.firstName} ${workerAssociation.worker.lastName}` : d.name || null,
    workerId: d.workerId || null,
    roleIds: d.roleIds,
    worksiteAssignments: d.worksiteAssignments,
    expiresInDays: d.expiresInDays,
    invitedBy: { id: session.user.id, email: session.user.email, name: session.user.name },
  })

  const deliveryMessage = invitation.sent
    ? `Invitación enviada a ${d.email}`
    : invitation.failure
      ? `Invitación creada, pero no se pudo enviar el correo (${invitation.failure}).`
      : "Invitación creada. SMTP no está configurado; revisa la invitación pendiente."
  const pendingInviteUrl = invitation.sent ? undefined : invitation.inviteUrl

  revalidatePath(REVALIDATE)
  return {
    ok: true,
    message: deliveryMessage,
    data: pendingInviteUrl ? { email: d.email, inviteUrl: pendingInviteUrl } : undefined,
  }
}
