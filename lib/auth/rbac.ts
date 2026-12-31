import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { clientPortalUsers, users, userRoles, roles, rolePermissions, permissions, userPermissions, worksites, worksiteUsers } from "@/db/schema"
import { DEPOT_ACCESS_PERMISSION } from "@/lib/auth/scope"
import { isTemporaryAccountExpired } from "@/lib/auth/temporary-account"

export interface UserRbacSnapshot {
  id: string
  name: string
  email: string
  avatarColor: string | null
  isActive: boolean
  isGlobal: boolean
  roles: string[]
  permissions: string[]
  worksiteIds: string[]
  /** Depósitos activos que atiende sin tenerlos asignados (ver `withDepots` en `lib/auth/scope.ts`). */
  depotWorksiteIds: string[]
  primaryWorksiteId: string | null
  /**
   * Mandante al que pertenece la cuenta: es de otra empresa y sólo usa el portal (`lib/auth/client-portal.ts`).
   * Con él, roles, permisos y faenas van siempre vacíos.
   */
  clientId: string | null
  /**
   * AUTH-003: instante desde el cual las sesiones de esta persona son válidas.
   * Viaja en el snapshot porque el callback JWT ya lo relee en cada request con
   * `bypassCache`, así que revocar no cuesta una consulta extra.
   */
  sessionsValidFrom: string | null
}

// Security audit S-03: keep cache TTL short (5s). Admin role/permission
// mutations always call clearUserRbacCache(userId) immediately, which
// collapses the window from up to 60s to effectively zero for the
// instance that handled the mutation. For other replicas behind a
// load balancer, the worst-case window is the TTL.
const RBAC_CACHE_TTL_MS = 5_000

// Security audit S-13: cap the cache so it can't grow without bound on an
// instance that sees many distinct users. Map preserves insertion order, so
// eviction drops expired entries first and then the oldest survivors.
const RBAC_CACHE_MAX_ENTRIES = 1_000

const rbacCache = new Map<string, { snapshot: UserRbacSnapshot | null; expiresAt: number }>()

function setRbacCache(userId: string, entry: { snapshot: UserRbacSnapshot | null; expiresAt: number }) {
  // Re-insert so this key becomes the most-recently-added (LRU-ish order).
  rbacCache.delete(userId)
  rbacCache.set(userId, entry)
  if (rbacCache.size <= RBAC_CACHE_MAX_ENTRIES) return

  const now = Date.now()
  for (const [key, value] of rbacCache) {
    if (rbacCache.size <= RBAC_CACHE_MAX_ENTRIES) break
    if (key === userId) continue // never evict the entry we just set
    if (value.expiresAt <= now) rbacCache.delete(key)
  }
  // Still over budget after dropping expired entries → drop oldest survivors.
  for (const key of rbacCache.keys()) {
    if (rbacCache.size <= RBAC_CACHE_MAX_ENTRIES) break
    if (key === userId) continue
    rbacCache.delete(key)
  }
}

export async function getUserRbacById(
  userId: string,
  bypassCache = false,
): Promise<UserRbacSnapshot | null> {
  if (!bypassCache) {
    const cached = rbacCache.get(userId)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.snapshot
    }
  }

  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  })
  if (!user || !user.isActive || isTemporaryAccountExpired(user)) return null

  // Security audit A-05: fire all four independent reads in parallel.
  // The role→permissions query depends on user_roles' roleIds, but we
  // build a two-stage promise: userRoles/direct/worksites run together,
  // and once userRoles resolves we issue rolePermissions in a chained
  // .then. The total round-trip cost drops from (1+1+1+1) to (1+1).
  const userRoleRowsPromise = db
    .select({ roleId: userRoles.roleId, roleName: roles.name, isGlobal: roles.isGlobal })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, user.id))

  const directPermissionRowsPromise = db
    .select({ permissionName: permissions.name })
    .from(userPermissions)
    .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
    .where(eq(userPermissions.userId, user.id))

  const worksiteRowsPromise = db
    .select({ worksiteId: worksiteUsers.worksiteId, isPrimary: worksiteUsers.isPrimary })
    .from(worksiteUsers)
    .where(eq(worksiteUsers.userId, user.id))

  const rolePermissionRowsPromise = userRoleRowsPromise.then((userRoleRows) => {
    const roleIds = userRoleRows.map((r) => r.roleId)
    if (roleIds.length === 0) return []
    return db
      .select({ permissionName: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(inArray(rolePermissions.roleId, roleIds))
  })

  const clientLinkRowsPromise = db
    .select({ clientId: clientPortalUsers.clientId })
    .from(clientPortalUsers)
    .where(eq(clientPortalUsers.userId, user.id))

  const [userRoleRows, rolePermissionRows, directPermissionRows, wsRows, clientLinkRows] = await Promise.all([
    userRoleRowsPromise,
    rolePermissionRowsPromise,
    directPermissionRowsPromise,
    worksiteRowsPromise,
    clientLinkRowsPromise,
  ])

  // Una persona de un mandante nunca lleva acceso interno. Se corta aquí, donde nace la sesión, y no en la pantalla que
  // asigna roles: un rol puesto por error, por un script o por una suplencia no alcanza a servir de nada.
  const clientId = clientLinkRows[0]?.clientId ?? null
  if (clientId) {
    const external: UserRbacSnapshot = {
      id: user.id,
      name: user.name,
      email: user.email,
      avatarColor: user.avatarColor,
      isActive: user.isActive,
      isGlobal: false,
      roles: [],
      permissions: [],
      worksiteIds: [],
      depotWorksiteIds: [],
      primaryWorksiteId: null,
      clientId,
      sessionsValidFrom: user.sessionsValidFrom,
    }
    setRbacCache(userId, { snapshot: external, expiresAt: Date.now() + RBAC_CACHE_TTL_MS })
    return external
  }

  const permissionNames = [
    ...new Set([
      ...rolePermissionRows.map((p) => p.permissionName),
      ...directPermissionRows.map((p) => p.permissionName),
    ]),
  ]

  const isGlobal = userRoleRows.some((r) => r.isGlobal)
  // Un rol global ya ve todas las faenas; al resto sólo le cuesta la consulta si puede trasladar equipos.
  const depotRows = !isGlobal && permissionNames.includes(DEPOT_ACCESS_PERMISSION)
    ? await db.select({ id: worksites.id }).from(worksites).where(and(eq(worksites.kind, "deposito"), eq(worksites.isActive, true)))
    : []

  const snapshot = {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarColor: user.avatarColor,
    isActive: user.isActive,
    isGlobal,
    roles: userRoleRows.map((r) => r.roleName),
    permissions: permissionNames,
    worksiteIds: wsRows.map((w) => w.worksiteId),
    depotWorksiteIds: depotRows.map((row) => row.id),
    primaryWorksiteId: wsRows.find((w) => w.isPrimary)?.worksiteId ?? wsRows[0]?.worksiteId ?? null,
    clientId: null,
    sessionsValidFrom: user.sessionsValidFrom,
  }

  setRbacCache(userId, { snapshot, expiresAt: Date.now() + RBAC_CACHE_TTL_MS })
  return snapshot
}

export function applyRbacToToken(
  token: Record<string, unknown>,
  snapshot: UserRbacSnapshot | null,
) {
  if (!snapshot || !snapshot.isActive) {
    token.roles = []
    token.permissions = []
    token.worksiteIds = []
    token.depotWorksiteIds = []
    token.primaryWorksiteId = null
    // `clientId` se conserva: borrarlo dejaría a la persona de un mandante, ya sin acceso, como una cuenta interna sin
    // permisos. El callback `jwt` además termina esa sesión.
    token.avatarColor = null
    token.isActive = false
    token.isGlobal = false
    return token
  }

  token.id = snapshot.id
  token.name = snapshot.name
  token.email = snapshot.email
  token.roles = snapshot.roles
  token.permissions = snapshot.permissions
  token.worksiteIds = snapshot.worksiteIds
  token.depotWorksiteIds = snapshot.depotWorksiteIds
  token.primaryWorksiteId = snapshot.primaryWorksiteId
  token.clientId = snapshot.clientId ?? null
  token.avatarColor = snapshot.avatarColor
  token.isActive = true
  token.isGlobal = snapshot.isGlobal
  return token
}

export function clearUserRbacCache(userId: string) {
  rbacCache.delete(userId)
}
