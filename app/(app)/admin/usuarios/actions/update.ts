"use server"

import { revalidatePath } from "next/cache"
import { and, eq, isNull } from "drizzle-orm"
import { db } from "@/db"
import { users, userInvitations, userRoles, userPermissions, worksiteUsers } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { clearUserRbacCache } from "@/lib/auth/rbac"
import { canManageUserInAdminScope } from "@/lib/auth/admin-user-scope"
import { userUpdateSchema, type ActionState } from "@/lib/validation/masters"
import {
  SELF_EDIT_GUARD_MESSAGE,
  accountPermissionNames,
  buildWorksiteAssignments,
  canManageAdministratorRole,
  validateWorksiteAssignmentScope,
  validateRoleWorksiteRules,
  validatePermissionRules,
  uniqueIds,
  userGrantIds,
  userHasAdministratorRole,
} from "../actions.helpers"
import { grantCeilingFor } from "@/lib/auth/grant-ceiling"
import { accountEmailBlock, canLinkWorkerAccount, WORKER_LINK_BLOCK } from "@/lib/auth/worker-account-link"
import { requireAdminPermission } from "./helpers"
import { REVALIDATE } from "./revalidate"
import { validateWorkerAssociation } from "./worker-association"

export async function updateUser(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireAdminPermission()
  if (!session) return { ok: false, message: "Sin permisos" }

  const raw = {
    id:       formData.get("id"),
    name:     formData.get("name"),
    email:    formData.get("email"),
    isActive: formData.get("isActive") === "on",
    emailNotifications: formData.get("emailNotifications") === "on",
    roleIds:  formData.getAll("roleIds"),
    permissionIds: formData.getAll("permissionIds"),
    workerId: formData.get("workerId") || "",
    worksiteAssignments: buildWorksiteAssignments(formData),
  }

  const parsed = userUpdateSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]> }
  }

  const d = parsed.data
  const permissionIds = uniqueIds(d.permissionIds)

  /*
   * UIUX-04 (auditoría UI/UX 2026-12-03): `deleteUser` y `toggleUserActive` ya
   * impedían operar sobre la propia cuenta, pero `updateUser` no. Por ahí
   * cualquiera con `admin:users` se cambiaba los roles y los permisos a sí
   * mismo, que es justo el acto que el techo de `validateRoleWorksiteRules`
   * quiere impedir: quien puede editar su propia ficha no necesita escalar por
   * la de otro. El aviso es propio: el de `toggleUserActive` hablaba de
   * desactivar, que no es lo que la persona intentó.
   */
  if (d.id === session.user.id) {
    return { ok: false, message: SELF_EDIT_GUARD_MESSAGE }
  }

  const current = await db.query.users.findFirst({ where: eq(users.id, d.id) })
  if (!current) return { ok: false, message: "Usuario no encontrado" }

  if (!await canManageUserInAdminScope(db, session, d.id)) {
    return { ok: false, message: "No tienes acceso para modificar este usuario" }
  }

  const ceiling = grantCeilingFor(session)
  if (!canManageAdministratorRole(session) && await userHasAdministratorRole(d.id)) {
    return { ok: false, message: "Solo un administrador puede modificar usuarios administradores" }
  }

  const currentGrants = await userGrantIds(d.id)
  const roleError = await validateRoleWorksiteRules(
    d.roleIds,
    d.worksiteAssignments,
    ceiling,
    currentGrants.roleIds,
  )
  if (roleError) return roleError
  const worksiteScopeError = validateWorksiteAssignmentScope(session, d.worksiteAssignments)
  if (worksiteScopeError) return worksiteScopeError
  const permissionError = await validatePermissionRules(permissionIds, ceiling, currentGrants.permissionIds)
  if (permissionError) return permissionError
  if ((d.workerId || null) !== (current.workerId ?? null) && !canLinkWorkerAccount(session)) {
    return { ok: false, fieldErrors: { workerId: [WORKER_LINK_BLOCK] } }
  }
  if (d.email !== current.email.toLowerCase()) {
    const emailBlock = accountEmailBlock(session, {
      workerId: current.workerId, permissionNames: await accountPermissionNames(d.id),
    })
    if (emailBlock) return { ok: false, fieldErrors: { email: [emailBlock] } }
  }
  const workerAssociation = await validateWorkerAssociation(session, d.workerId || undefined, d.worksiteAssignments, d.id)
  if (workerAssociation.error) return workerAssociation.error
  if (d.workerId && d.workerId !== current.workerId) {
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

  const emailConflict = await db.query.users.findFirst({ where: eq(users.email, d.email) })
  if (emailConflict && emailConflict.id !== d.id) {
    return { ok: false, fieldErrors: { email: ["Este correo ya está registrado"] } }
  }

  const updates: Partial<typeof users.$inferInsert> = {
    name:     d.name,
    email:    d.email,
    isActive: d.isActive,
    emailNotifications: d.emailNotifications,
    workerId: d.workerId || null,
    updatedAt: new Date().toISOString(),
  }

  await db.transaction(async (tx) => {
    await tx.update(users).set(updates).where(eq(users.id, d.id))
    await tx.delete(userRoles).where(eq(userRoles.userId, d.id))
    if (d.roleIds.length > 0) {
      await tx.insert(userRoles).values(d.roleIds.map((rid) => ({ userId: d.id, roleId: rid })))
    }
    await tx.delete(userPermissions).where(eq(userPermissions.userId, d.id))
    if (permissionIds.length > 0) {
      await tx.insert(userPermissions).values(permissionIds.map((pid) => ({ userId: d.id, permissionId: pid })))
    }
    await tx.delete(worksiteUsers).where(eq(worksiteUsers.userId, d.id))
    if (d.worksiteAssignments.length > 0) {
      await tx.insert(worksiteUsers).values(
        d.worksiteAssignments.map((a) => ({
          userId: d.id, worksiteId: a.worksiteId, isPrimary: a.isPrimary,
        }))
      )
    }
  })

  await recordAudit({
    userId: session.user.id, userEmail: session.user.email ?? undefined,
    action: "update", entityType: "user", entityId: d.id,
    oldState: { name: current.name, email: current.email, workerId: current.workerId, isActive: current.isActive, emailNotifications: current.emailNotifications },
    newState: { name: d.name, email: d.email, workerId: d.workerId || null, isActive: d.isActive, emailNotifications: d.emailNotifications, roles: d.roleIds, permissions: permissionIds },
  })

  clearUserRbacCache(d.id)
  revalidatePath(REVALIDATE)
  return { ok: true, message: `Usuario ${d.name} actualizado` }
}
