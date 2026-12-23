/**
 * Permission-based notification targeting.
 * Resolves which users should receive a notification based on their roles/permissions.
 */

import { eq, and, inArray } from "drizzle-orm"
import { db } from "@/db"
import { permissions, rolePermissions, roles, userPermissions, userRoles, users, worksiteUsers } from "@/db/schema"
import { activeDepotIds, depotAttendantIds, reachesDepots } from "@/lib/services/depot-access"

/**
 * Returns user IDs who have at least one of the given permissions.
 * Considers both role-based grants and direct user-permission grants.
 */
export async function getUserIdsWithPermission(permissionName: string): Promise<string[]> {
  const perm = await db.query.permissions.findFirst({
    where: eq(permissions.name, permissionName),
  })
  if (!perm) return []

  const userIds = new Set<string>()

  // Users with the permission via roles
  const rolePerm = await db.query.rolePermissions.findMany({
    where: eq(rolePermissions.permissionId, perm.id),
  })
  if (rolePerm.length > 0) {
    const roleIds = rolePerm.map((rp) => rp.roleId)
    const userRole = await db.query.userRoles.findMany({
      where: (ur, { inArray }) => inArray(ur.roleId, roleIds),
    })
    const roleUserIds = [...new Set(userRole.map((ur) => ur.userId))]
    if (roleUserIds.length > 0) {
      const activeRoleUsers = await db.query.users.findMany({
        where: (u, { and, inArray }) => and(
          inArray(u.id, roleUserIds),
          eq(u.isActive, true),
        ),
        columns: { id: true },
      })
      for (const u of activeRoleUsers) userIds.add(u.id)
    }
  }

  // Users with direct permission grants (userPermissions table)
  const directGrants = await db.query.userPermissions.findMany({
    where: eq(userPermissions.permissionId, perm.id),
  })
  if (directGrants.length > 0) {
    const directUserIds = [...new Set(directGrants.map((up) => up.userId))]
    const activeDirect = await db.query.users.findMany({
      where: (u, { and, inArray }) => and(
        inArray(u.id, directUserIds),
        eq(u.isActive, true),
      ),
      columns: { id: true },
    })
    for (const u of activeDirect) userIds.add(u.id)
  }

  return [...userIds]
}

/** Rol que recibe las alertas técnicas de la plataforma. */
export const TECH_ALERT_ROLE = "tecnico_ti"

/**
 * Destinatarios de una alerta técnica (respaldos, sincronización DTE, sesión de
 * OnWay): usuarios activos con el rol `tecnico_ti` que además tienen
 * `permissionName`, el que abre la pantalla a la que lleva el aviso.
 *
 * Antes iban a todo quien tuviera el permiso, y como `administrador` recibe
 * todos los permisos y `jefa_chome` éstos, gerencia recibía cada noche avisos
 * que sólo TI puede resolver. Filtrar por un permiso no alcanza para excluir a
 * `administrador`; por eso se exige el rol (decisión del usuario, 2026-12-16).
 * Sin nadie así devuelve `[]` y quien llama lo registra.
 */
export async function getTechAlertRecipientIds(permissionName: string): Promise<string[]> {
  const candidateIds = await getUserIdsWithPermission(permissionName)
  if (candidateIds.length === 0) return []
  const rows = await db.select({ userId: userRoles.userId })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(inArray(userRoles.userId, candidateIds), eq(roles.name, TECH_ALERT_ROLE)))
  return [...new Set(rows.map((row) => row.userId))]
}

/** Destinatarios activos que además poseen al menos un rol de alcance global. */
export async function getGlobalUserIdsWithPermission(permissionName: string): Promise<string[]> {
  return getGlobalUserIdsWithAllPermissions(permissionName)
}

/**
 * Destinatarios activos, globales y con la intersección completa de permisos.
 * Evita que notificaciones sensibles traten permisos compuestos como OR.
 */
export async function getGlobalUserIdsWithAllPermissions(...permissionNames: string[]): Promise<string[]> {
  const names = [...new Set(permissionNames.filter(Boolean))]
  if (names.length === 0) return []
  const candidatesByPermission = await Promise.all(names.map(getUserIdsWithPermission))
  const [first = [], ...rest] = candidatesByPermission
  const candidateIds = first.filter((userId) => rest.every((ids) => ids.includes(userId)))
  if (candidateIds.length === 0) return []
  const rows = await db.select({ userId: userRoles.userId })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(inArray(userRoles.userId, candidateIds), eq(roles.isGlobal, true)))
  return [...new Set(rows.map((row) => row.userId))]
}

/**
 * Returns user IDs who have the given permission AND are scoped to a specific worksite.
 * Un aviso de Mantención sobre un depósito llega además a quienes lo atienden (`depot-access.ts`).
 */
export async function getUserIdsWithPermissionForWorksite(
  permissionName: string,
  worksiteId: string,
): Promise<string[]> {
  if (!worksiteId) return []

  const candidateIds = await getUserIdsWithPermission(permissionName)
  if (candidateIds.length === 0) return []

  // Las dos lecturas dependen sólo de `candidateIds`: se resuelven en paralelo.
  const [activeScopeRows, globalRoleRows] = await Promise.all([
    db
      .select({
        userId: users.id,
        assignedWorksiteId: worksiteUsers.worksiteId,
      })
      .from(users)
      .leftJoin(
        worksiteUsers,
        and(
          eq(worksiteUsers.userId, users.id),
          eq(worksiteUsers.worksiteId, worksiteId),
        ),
      )
      .where(and(
        inArray(users.id, candidateIds),
        eq(users.isActive, true),
      )),
    db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(
        inArray(userRoles.userId, candidateIds),
        eq(roles.isGlobal, true),
      )),
  ])

  const globalUserIds = new Set(globalRoleRows.map((row) => row.userId))
  const attendants = reachesDepots(permissionName) && (await activeDepotIds()).includes(worksiteId)
    ? await depotAttendantIds(candidateIds)
    : new Set<string>()

  return [...new Set(
    activeScopeRows
      .filter((row) => globalUserIds.has(row.userId) || attendants.has(row.userId) || row.assignedWorksiteId === worksiteId)
      .map((row) => row.userId)
  )]
}

/**
 * Como `getUserIdsWithPermissionForWorksite` para varios permisos a la vez (basta uno,
 * es un OR): una sola resolución de alcance en vez de una por permiso.
 */
export async function getUserIdsWithPermissionsForWorksite(
  permissionNames: readonly string[],
  worksiteId: string,
): Promise<string[]> {
  const lists = await Promise.all([...new Set(permissionNames)].map((name) => getUserIdsWithPermissionForWorksite(name, worksiteId)))
  return [...new Set(lists.flat())]
}
