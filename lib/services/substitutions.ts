import { and, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { permissions, rolePermissions, roles, userInvitations, userRoles, users, worksiteUsers } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { generateInvitationToken, hashInvitationToken } from "@/lib/auth/bootstrap"
import { canGrantRole, rolePermissionsBeyondCeiling, type GrantCeiling, type PermissionLike } from "@/lib/auth/grant-ceiling"
import { createPendingPasswordMarker } from "@/lib/auth/password-setup"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"

/** Tope de días de una suplencia, al crearla y en cada extensión. */
export const MAX_SUBSTITUTE_VALIDITY_DAYS = 90

export const createSubstituteSchema = z.object({
  name: z.string().trim().min(3).max(100),
  email: z.string().trim().email(),
  substituteForUserId: z.string().min(1),
  validUntilDays: z.number().int().min(1).max(MAX_SUBSTITUTE_VALIDITY_DAYS).default(30),
})

/**
 * Extender reactiva la cuenta: sin tope, `36500` dejaba una suplencia viva un
 * siglo y un negativo la revivía ya vencida. Mismo tope que la creación.
 */
export const extendSubstituteSchema = z.object({
  userId: z.string().min(1),
  additionalDays: z.number().int().min(1).max(MAX_SUBSTITUTE_VALIDITY_DAYS),
})

const ENTITY_TYPE = "user"
const SYSTEM_ACTOR_EMAIL = "sistema@chome.cl"

async function actorEmailFor(client: Pick<typeof db, "select">, userId: string) {
  const [actor] = await client.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1)
  return actor?.email
}

async function inheritedRoleIds(client: Pick<typeof db, "select">, userId: string) {
  const rows = await client.select({ roleId: userRoles.roleId }).from(userRoles).where(eq(userRoles.userId, userId))
  return rows.map((row) => row.roleId)
}

/**
 * Impide que quien no puede gestionar administradores cree o reactive una
 * suplencia que hereda el rol `administrador` (escalada vertical).
 * Misma regla que validateRoleWorksiteRules en /admin/usuarios: compara por
 * nombre de rol, no por id.
 */
async function assertNoAdminEscalation(
  tx: Pick<typeof db, "select">,
  userId: string,
  canManageAdmins: boolean,
) {
  if (canManageAdmins) return
  const [adminRole] = await tx
    .select({ roleId: userRoles.roleId })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(userRoles.userId, userId), eq(roles.name, "administrador")))
    .limit(1)
  if (adminRole) throw new Error("Solo un administrador puede gestionar una suplencia de un usuario administrador.")
}

/**
 * Lo que quien crea la suplencia puede conceder. La suplencia es un alta de
 * usuario que hereda los roles y las faenas del titular, así que se mide igual
 * que `createUser`/`inviteUser` en /admin/usuarios (UIUX-04): cada rol heredado
 * bajo el techo de concesión (`canGrantRole`) y cada faena dentro del alcance de
 * quien crea (`validateWorksiteAssignmentScope`). Sin esto, quien tiene
 * `admin:users` sin `admin:manage_admins` se fabricaba, vía un suplente, una
 * cuenta con roles que no puede asignar.
 */
export interface SubstituteGrantScope {
  ceiling: GrantCeiling
  canAssignWorksite: (worksiteId: string) => boolean
}

export const SUBSTITUTE_WORKSITE_SCOPE_MESSAGE =
  "El usuario a reemplazar tiene faenas fuera de tu alcance: solo puedes crear la suplencia de quien trabaja en tus faenas."

/**
 * Se evalúa dentro de la transacción y sobre las mismas filas que se copian:
 * un rol que se le agregue al titular entre la validación y el alta no se cuela.
 */
async function assertSubstituteWithinGrantScope(
  tx: Pick<typeof db, "select">,
  roleIds: readonly string[],
  worksiteIds: readonly string[],
  grant: SubstituteGrantScope,
) {
  if (worksiteIds.some((worksiteId) => !grant.canAssignWorksite(worksiteId))) {
    throw new Error(SUBSTITUTE_WORKSITE_SCOPE_MESSAGE)
  }
  if (grant.ceiling.canManageAdmins || roleIds.length === 0) return

  const rows = await tx
    .select({
      roleId: roles.id,
      roleName: roles.name,
      roleLabel: roles.label,
      permissionName: permissions.name,
      permissionModule: permissions.module,
    })
    .from(roles)
    .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .leftJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .where(inArray(roles.id, [...roleIds]))

  const byRole = new Map<string, { name: string; label: string; permissions: PermissionLike[] }>()
  for (const row of rows) {
    const role = byRole.get(row.roleId) ?? { name: row.roleName, label: row.roleLabel, permissions: [] }
    if (row.permissionName && row.permissionModule) {
      role.permissions.push({ name: row.permissionName, module: row.permissionModule })
    }
    byRole.set(row.roleId, role)
  }
  const inherited = [...byRole.values()]
  if (inherited.some((role) => role.name === "administrador")) {
    throw new Error("Solo un administrador puede gestionar una suplencia de un usuario administrador.")
  }
  const beyondCeiling = inherited.filter((role) => !canGrantRole(role, grant.ceiling))
  if (beyondCeiling.length === 0) return
  const faltantes = [...new Set(beyondCeiling.flatMap((role) => rolePermissionsBeyondCeiling(role, grant.ceiling)))]
    .slice(0, 3)
    .join(", ")
  const labels = beyondCeiling.map((role) => role.label).join(", ")
  throw new Error(faltantes
    ? `Solo puedes crear la suplencia de quien tiene roles que tú puedes asignar: ${labels} (incluye ${faltantes}).`
    : `Solo puedes crear la suplencia de quien tiene roles que tú puedes asignar: ${labels}.`)
}

export async function createTemporarySubstituteUser(input: unknown, createdByUserId: string, grant: SubstituteGrantScope) {
  const data = createSubstituteSchema.parse(input)
  const now = new Date()
  const nowIso = now.toISOString()
  const validUntilDate = new Date(now.getTime() + data.validUntilDays * 24 * 60 * 60 * 1000)
  const id = `sub-${nanoid()}`
  const invitationId = nanoid()
  const invitationToken = generateInvitationToken()

  const created = await db.transaction(async (tx) => {
    const [originalUser] = await tx.select().from(users).where(eq(users.id, data.substituteForUserId)).limit(1)
    if (!originalUser || !originalUser.isActive) throw new Error("Usuario a reemplazar no encontrado o inactivo.")

    const [existingUser] = await tx.select({ id: users.id }).from(users).where(eq(users.email, data.email)).limit(1)
    if (existingUser) throw new Error("Este correo ya está registrado.")

    const [newUser] = await tx.insert(users).values({
      id,
      name: data.name,
      email: data.email,
      hashedPassword: createPendingPasswordMarker(),
      isActive: true,
      isTemporary: true,
      validUntil: validUntilDate.toISOString(),
      substituteForUserId: originalUser.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    }).returning()
    if (!newUser) throw new Error("No se pudo crear el usuario temporal.")

    const [roleRows, worksiteRows] = await Promise.all([
      tx.select({ roleId: userRoles.roleId }).from(userRoles).where(eq(userRoles.userId, originalUser.id)),
      tx.select({ worksiteId: worksiteUsers.worksiteId, isPrimary: worksiteUsers.isPrimary }).from(worksiteUsers).where(eq(worksiteUsers.userId, originalUser.id)),
    ])
    await assertSubstituteWithinGrantScope(
      tx,
      roleRows.map((role) => role.roleId),
      worksiteRows.map((worksite) => worksite.worksiteId),
      grant,
    )
    if (roleRows.length > 0) {
      await tx.insert(userRoles).values(roleRows.map((role) => ({ userId: id, roleId: role.roleId })))
    }
    if (worksiteRows.length > 0) {
      await tx.insert(worksiteUsers).values(worksiteRows.map((worksite) => ({
        userId: id,
        worksiteId: worksite.worksiteId,
        isPrimary: worksite.isPrimary,
      })))
    }

    await tx.update(userInvitations)
      .set({ replacedAt: nowIso, replacedByInvitationId: invitationId })
      .where(and(
        eq(userInvitations.email, data.email),
        isNull(userInvitations.acceptedAt),
        isNull(userInvitations.cancelledAt),
        isNull(userInvitations.replacedAt),
      ))
    await tx.insert(userInvitations).values({
      id: invitationId,
      email: data.email,
      name: data.name,
      tokenHash: hashInvitationToken(invitationToken),
      roleIdsJson: JSON.stringify(roleRows.map((role) => role.roleId)),
      worksiteAssignmentsJson: JSON.stringify(worksiteRows.map((worksite) => ({
        worksiteId: worksite.worksiteId,
        isPrimary: worksite.isPrimary,
      }))),
      invitedByUserId: createdByUserId,
      expiresAt: validUntilDate.toISOString(),
      lastSentAt: nowIso,
      sendCount: 1,
    })

    await recordAudit({
      userId: createdByUserId,
      userEmail: await actorEmailFor(tx, createdByUserId),
      action: "create",
      entityType: ENTITY_TYPE,
      entityId: newUser.id,
      newState: {
        name: newUser.name,
        email: newUser.email,
        validUntil: newUser.validUntil,
        isActive: newUser.isActive,
        substituteForUserId: originalUser.id,
        substituteForName: originalUser.name,
        roles: roleRows.map((role) => role.roleId),
        worksites: worksiteRows.map((worksite) => worksite.worksiteId),
        invitationId,
      },
      reason: `Cuenta temporal en reemplazo de ${originalUser.name} por ${data.validUntilDays} días`,
    }, tx)

    return newUser
  })

  logger.info(
    { temporaryUserId: created.id, substituteForUserId: data.substituteForUserId, createdByUserId, validUntil: validUntilDate.toISOString() },
    "[Substitutions] Cuenta temporal de reemplazo creada.",
  )

  return { ...created, invitationToken, invitationExpiresAt: validUntilDate.toISOString() }
}

export async function extendTemporarySubstituteValidity(userId: string, additionalDays: number, updatedByUserId: string, canManageAdmins: boolean) {
  if (!extendSubstituteSchema.safeParse({ userId, additionalDays }).success) {
    throw new Error(`La extensión debe ser de 1 a ${MAX_SUBSTITUTE_VALIDITY_DAYS} días.`)
  }
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    if (!user || !user.isTemporary) throw new Error("Cuenta temporal no encontrada.")
    // Extender reactiva la cuenta (isActive: true): sin esta guarda se podría
    // revivir una suplencia de administrador ya revocada con sólo admin:users.
    await assertNoAdminEscalation(tx, userId, canManageAdmins)
    const currentValidUntil = user.validUntil ? new Date(user.validUntil) : new Date()
    const newValidUntil = new Date(currentValidUntil.getTime() + additionalDays * 24 * 60 * 60 * 1000)
    const [updated] = await tx.update(users).set({
      validUntil: newValidUntil.toISOString(),
      isActive: true,
      updatedAt: new Date().toISOString(),
    }).where(eq(users.id, userId)).returning()

    const roles = await inheritedRoleIds(tx, userId)
    await recordAudit({
      userId: updatedByUserId,
      userEmail: await actorEmailFor(tx, updatedByUserId),
      action: "update",
      entityType: ENTITY_TYPE,
      entityId: userId,
      oldState: {
        validUntil: user.validUntil,
        isActive: user.isActive,
        substituteForUserId: user.substituteForUserId,
        roles,
      },
      newState: {
        validUntil: updated?.validUntil,
        isActive: updated?.isActive,
        substituteForUserId: user.substituteForUserId,
        roles,
      },
      reason: `Vigencia extendida por ${additionalDays} días`,
    }, tx)

    logger.info({ userId, extendedTo: newValidUntil.toISOString(), updatedByUserId }, "[Substitutions] Vigencia de cuenta temporal extendida.")
    return updated
  })
}

export async function revokeTemporarySubstitute(userId: string, revokedByUserId: string) {
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    if (!user || !user.isTemporary) throw new Error("Cuenta temporal no encontrada.")

    const [updated] = await tx.update(users).set({
      isActive: false,
      updatedAt: new Date().toISOString(),
    }).where(eq(users.id, userId)).returning()

    const roles = await inheritedRoleIds(tx, userId)
    await recordAudit({
      userId: revokedByUserId,
      userEmail: await actorEmailFor(tx, revokedByUserId),
      action: "update",
      entityType: ENTITY_TYPE,
      entityId: userId,
      oldState: {
        validUntil: user.validUntil,
        isActive: user.isActive,
        substituteForUserId: user.substituteForUserId,
        roles,
      },
      newState: {
        validUntil: updated?.validUntil,
        isActive: updated?.isActive,
        substituteForUserId: user.substituteForUserId,
        roles,
      },
      reason: "Cuenta temporal de reemplazo revocada",
    }, tx)

    logger.info({ userId, revokedByUserId }, "[Substitutions] Cuenta temporal revocada.")
    return updated
  })
}

export async function listActiveSubstitutions() {
  return db.select({
    user: users,
    substituteForName: sql<string>`(SELECT u2.name FROM users u2 WHERE u2.id = ${users.substituteForUserId})`,
  })
    .from(users)
    .where(eq(users.isTemporary, true))
    .orderBy(desc(users.createdAt))
}

/** Desactiva automáticamente cuentas temporales vencidas */
export async function expireLapsedTemporaryUsers() {
  const now = new Date().toISOString()

  const updated = await db.transaction(async (tx) => {
    const lapsed = await tx.update(users)
      .set({ isActive: false, updatedAt: now })
      .where(and(
        eq(users.isTemporary, true),
        eq(users.isActive, true),
        lte(users.validUntil, now),
      ))
      .returning({
        id: users.id,
        name: users.name,
        validUntil: users.validUntil,
        substituteForUserId: users.substituteForUserId,
      })

    if (lapsed.length === 0) return []

    const roleRows = await tx.select({ userId: userRoles.userId, roleId: userRoles.roleId })
      .from(userRoles)
      .where(inArray(userRoles.userId, lapsed.map((row) => row.id)))
    const rolesByUser = new Map<string, string[]>()
    for (const role of roleRows) {
      const list = rolesByUser.get(role.userId) ?? []
      list.push(role.roleId)
      rolesByUser.set(role.userId, list)
    }

    for (const row of lapsed) {
      await recordAudit({
        userId: null,
        userEmail: SYSTEM_ACTOR_EMAIL,
        action: "update",
        entityType: ENTITY_TYPE,
        entityId: row.id,
        oldState: {
          validUntil: row.validUntil,
          isActive: true,
          substituteForUserId: row.substituteForUserId,
          roles: rolesByUser.get(row.id) ?? [],
        },
        newState: {
          validUntil: row.validUntil,
          isActive: false,
          substituteForUserId: row.substituteForUserId,
          roles: rolesByUser.get(row.id) ?? [],
        },
        reason: `Vencimiento automático de la cuenta temporal de ${row.name}`,
      }, tx)
    }

    return lapsed
  })

  if (updated.length > 0) {
    logger.info({ count: updated.length }, "[Substitutions] Cuentas temporales vencidas desactivadas.")
  }

  return { expiredCount: updated.length }
}
