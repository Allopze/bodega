/**
 * Shared helpers for user management Server Actions.
 *
 * Extracted from actions.ts to reduce file size and enable reuse.
 */

import { and, eq, inArray } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { userRoles, roles, rolePermissions, permissions, userPermissions } from "@/db/schema"
import { canAccessWorksite, can } from "@/lib/auth/can"
import {
  canGrantPermission,
  canGrantRole,
  rolePermissionsBeyondCeiling,
  type GrantCeiling,
} from "@/lib/auth/grant-ceiling"
import { isSensitiveGrant } from "@/lib/auth/sensitive-permissions"
import { requiresWorksiteAssignment } from "@/lib/auth/role-scope"
import type { ActionState } from "@/lib/validation/masters"

export const SELF_ACCOUNT_GUARD_MESSAGE =
  "No puedes desactivar tu propia cuenta. Pídeselo a otro administrador."

/** Editar la propia ficha no es desactivarla: el aviso dice lo que pasó y adónde ir. */
export const SELF_EDIT_GUARD_MESSAGE =
  "Tu propia ficha la edita otro administrador. Tu contraseña y tus avisos se cambian en Mi perfil."

// ── Worksite assignments ──────────────────────────────────────────────────────

export function buildWorksiteAssignments(formData: FormData) {
  const selectedIds      = formData.getAll("worksiteId") as string[]
  const primaryWorksiteId = formData.get("primaryWorksiteId") as string | null
  return selectedIds.map((wsId) => ({
    worksiteId: wsId,
    isPrimary:  wsId === primaryWorksiteId,
  }))
}

// ── Scope guard ───────────────────────────────────────────────────────────────

export function validateWorksiteAssignmentScope(
  session: Session,
  worksiteAssignments: { worksiteId: string; isPrimary: boolean }[],
): ActionState | null {
  const outOfScope = worksiteAssignments.some(
    (a) => !canAccessWorksite(session, a.worksiteId),
  )
  if (!outOfScope) return null
  return {
    ok: false,
    fieldErrors: {
      worksiteAssignments: ["Solo puedes asignar faenas dentro de tu alcance"],
    },
  }
}

// ── Role rules ────────────────────────────────────────────────────────────────

export async function loadRolePermissions(roleIds: string[]) {
  const ids = [...new Set(roleIds)]
  const rows = ids.length === 0
    ? []
    : await db
      .select({ roleId: rolePermissions.roleId, name: permissions.name, module: permissions.module })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(inArray(rolePermissions.roleId, ids))
  const byRoleId = new Map<string, { name: string; module: string }[]>()
  for (const row of rows) {
    const granted = byRoleId.get(row.roleId) ?? []
    granted.push({ name: row.name, module: row.module })
    byRoleId.set(row.roleId, granted)
  }
  return byRoleId
}

/**
 * UIUX-04: `alreadyGrantedRoleIds` son los roles que la ficha del usuario ya
 * tiene. Sólo se mide lo que se **concede**: conservar un rol que otro ya
 * asignó no es una escalada, y exigir el techo sobre él dejaría a Secretaría
 * sin poder corregir un correo de una ficha de Jefatura.
 */
export async function validateRoleWorksiteRules(
  roleIds: string[],
  worksiteAssignments: { worksiteId: string; isPrimary: boolean }[],
  ceiling: GrantCeiling,
  alreadyGrantedRoleIds: readonly string[] = [],
): Promise<ActionState | null> {
  const allRoles = await db.query.roles.findMany()
  const selected = allRoles.filter((role) => roleIds.includes(role.id))
  const includesAdmin = selected.some((role) => role.name === "administrador")
  if (includesAdmin && !ceiling.canManageAdmins) {
    return {
      ok: false,
      fieldErrors: {
        roleIds: ["Solo un administrador puede asignar el rol Administrador"],
      },
    }
  }

  if (!ceiling.canManageAdmins) {
    const alreadyGranted = new Set(alreadyGrantedRoleIds)
    const permissionsByRole = await loadRolePermissions(selected.map((role) => role.id))
    const beyondCeiling = selected.filter((role) => !alreadyGranted.has(role.id) && !canGrantRole({
      name: role.name,
      permissions: permissionsByRole.get(role.id) ?? [],
    }, ceiling))
    if (beyondCeiling.length > 0) {
      const faltantes = [...new Set(beyondCeiling.flatMap((role) => rolePermissionsBeyondCeiling({
        name: role.name,
        permissions: permissionsByRole.get(role.id) ?? [],
      }, ceiling)))].slice(0, 3).join(", ")
      return {
        ok: false,
        fieldErrors: {
          roleIds: [faltantes
            ? `Solo puedes asignar roles cuyos permisos también tengas: ${beyondCeiling.map((role) => role.label).join(", ")} (incluye ${faltantes})`
            : `Solo puedes asignar roles cuyos permisos también tengas: ${beyondCeiling.map((role) => role.label).join(", ")}`],
        },
      }
    }
  }

  const isFaenaScoped = selected.some((role) => requiresWorksiteAssignment(role.name))
  if (isFaenaScoped && worksiteAssignments.length === 0) {
    return {
      ok: false,
      fieldErrors: {
        worksiteAssignments: ["Este rol de faena debe tener al menos una faena asignada"],
      },
    }
  }
  return null
}

// ── Permission rules ──────────────────────────────────────────────────────────

export async function validatePermissionRules(
  permissionIds: string[],
  ceiling: GrantCeiling,
  alreadyGrantedPermissionIds: readonly string[] = [],
): Promise<ActionState | null> {
  const uniqueIds = [...new Set(permissionIds)]
  if (uniqueIds.length === 0) return null

  const selected = await db.query.permissions.findMany({
    where: inArray(permissions.id, uniqueIds),
  })
  if (selected.length !== uniqueIds.length) {
    return {
      ok: false,
      fieldErrors: {
        permissionIds: ["Uno o más permisos seleccionados no existen"],
      },
    }
  }

  const alreadyGranted = new Set(alreadyGrantedPermissionIds)
  const granted = selected.filter((permission) => !alreadyGranted.has(permission.id))

  // USR-001: el filtro miraba sólo el módulo `admin`, y `admin:users` no es
  // exclusivo del administrador. Las llaves que desactivan la segregación de
  // Prevención viven en el módulo `prevention` y pasaban sin control.
  const sensitive = granted.filter(isSensitiveGrant)
  if (sensitive.length > 0 && !ceiling.canManageAdmins) {
    const isOnlyAdminModule = sensitive.every((p) => p.module === "admin")
    return {
      ok: false,
      fieldErrors: {
        permissionIds: [isOnlyAdminModule
          ? "Solo un administrador puede asignar permisos de administración"
          : `Solo un administrador puede asignar permisos de gobierno: ${sensitive.map((p) => p.name).join(", ")}`],
      },
    }
  }

  const beyondCeiling = granted.filter((permission) => !canGrantPermission(permission, ceiling))
  if (beyondCeiling.length > 0) {
    return {
      ok: false,
      fieldErrors: {
        permissionIds: [`Solo puedes asignar permisos que tú también tengas: ${beyondCeiling.map((p) => p.name).join(", ")}`],
      },
    }
  }

  return null
}

// ── Admin guard ───────────────────────────────────────────────────────────────

export function canManageAdministratorRole(session: Session) {
  return can(session, "admin:manage_admins")
}

export async function userGrantIds(userId: string) {
  const [roleRows, permissionRows] = await Promise.all([
    db.select({ roleId: userRoles.roleId }).from(userRoles).where(eq(userRoles.userId, userId)),
    db.select({ permissionId: userPermissions.permissionId }).from(userPermissions).where(eq(userPermissions.userId, userId)),
  ])
  return {
    roleIds: roleRows.map((row) => row.roleId),
    permissionIds: permissionRows.map((row) => row.permissionId),
  }
}

/** Permisos efectivos de una cuenta, por cargo o directos. Sirve también con la cuenta desactivada. */
export async function accountPermissionNames(userId: string): Promise<string[]> {
  const [byRole, direct] = await Promise.all([
    db.select({ name: permissions.name }).from(userRoles)
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(userRoles.userId, userId)),
    db.select({ name: permissions.name }).from(userPermissions)
      .innerJoin(permissions, eq(permissions.id, userPermissions.permissionId))
      .where(eq(userPermissions.userId, userId)),
  ])
  return [...byRole, ...direct].map((row) => row.name)
}

export function uniqueIds(ids: string[]) {
  return [...new Set(ids.filter((id) => id.length > 0))]
}

export async function userHasAdministratorRole(userId: string) {
  const rows = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(and(eq(roles.name, "administrador"), eq(userRoles.userId, userId)))
  return rows.length > 0
}

// ── Misc ──────────────────────────────────────────────────────────────────────

export function hashStr(str: string): number {
  let h = 0
  for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h)
  return h
}
