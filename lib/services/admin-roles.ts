import { count, eq, inArray } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { permissions, rolePermissions, roles, userRoles } from "@/db/schema"
import { SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import { roleIdentifierLockReason, roleSlug } from "@/lib/auth/role-identifier"
import { nanoid } from "@/lib/id"

/** Roles that cannot be deleted and whose core permissions cannot be emptied. */
export const PROTECTED_ROLE_SLUGS = new Set(["administrador"])

/**
 * M-05 (auditoría de production readiness 2026-09-28): permisos que operan
 * sobre todas las faenas a la vez y que sus servicios no acotan por faena.
 * `prevention:pdtp:program:manage` edita el catálogo, el cronograma y las metas
 * de todo el programa: otorgarlo a un rol de faena le daría, sin decirlo, la
 * planificación de las faenas ajenas. Sólo un rol global puede tenerlo.
 */
export const GLOBAL_ONLY_PERMISSIONS = new Set(["prevention:pdtp:program:manage"])

async function assertScopedRoleHasNoGlobalOnlyPermissions(input: RoleInput, client: Tx | typeof db): Promise<void> {
  if (input.isGlobal || input.permissionIds.length === 0) return
  const rows = await (client as typeof db)
    .select({ name: permissions.name })
    .from(permissions)
    .where(inArray(permissions.id, [...new Set(input.permissionIds)]))
  const offending = rows.map((row) => row.name).filter((name) => GLOBAL_ONLY_PERMISSIONS.has(name))
  if (offending.length > 0) {
    throw new Error(`El permiso ${offending.join(", ")} abarca todas las faenas: sólo se puede otorgar a un rol con visibilidad global.`)
  }
}

export interface RoleInput {
  id?: string
  name: string
  label: string
  description?: string
  isGlobal: boolean
  permissionIds: string[]
}

export interface RoleWithPermissions {
  id: string
  name: string
  label: string
  description: string | null
  isGlobal: boolean
  permissionIds: string[]
}

export interface AdminActor {
  userId: string
  userEmail?: string
}

const toSlug = roleSlug

/**
 * D4 (revisión de Administración, 2026-12-19): el identificador de un rol en uso
 * no se cambia. El formulario lo muestra de sólo lectura con la razón, pero la
 * regla es de acá: un envío que lo altere igual se rechaza.
 */
export class RoleIdentifierInUseError extends Error {
  constructor(reason: string) {
    super(`El identificador no se puede cambiar. ${reason}`)
    this.name = "RoleIdentifierInUseError"
  }
}

/** Razón por la que el identificador del rol está bloqueado (usuarios asignados o rol de la plataforma), o `null`. */
export async function getRoleIdentifierLockReason(
  role: { id: string; name: string },
  client: Tx | typeof db = db,
): Promise<string | null> {
  const [row] = await (client as typeof db)
    .select({ total: count() })
    .from(userRoles)
    .where(eq(userRoles.roleId, role.id))
  return roleIdentifierLockReason({
    isSystem: SYSTEM_ROLES.some((system) => system.id === role.id || system.name === role.name),
    userCount: Number(row?.total ?? 0),
  })
}

/** Load every persisted role with its permission ids. */
export async function listRolesWithPermissions(): Promise<RoleWithPermissions[]> {
  const [roleRows, grants] = await Promise.all([
    db.query.roles.findMany({ orderBy: (r, { asc }) => [asc(r.label)] }),
    db.select().from(rolePermissions),
  ])
  return roleRows.map((r) => ({
    id: r.id,
    name: r.name,
    label: r.label,
    description: r.description ?? null,
    isGlobal: r.isGlobal,
    permissionIds: grants.filter((g) => g.roleId === r.id).map((g) => g.permissionId),
  }))
}

/** Reject missing roles and the protected `administrador` slug when deleting. */
export async function assertRoleCanBeModified(roleId: string, options?: { allowDelete?: boolean }): Promise<void> {
  const [row] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1)
  if (!row) throw new Error("Rol no encontrado")
  if (options?.allowDelete && PROTECTED_ROLE_SLUGS.has(row.name)) {
    throw new Error(`El rol "${row.name}" está protegido y no puede eliminarse`)
  }
}

/** Insert a new role and its permissions within a single transaction. */
export async function createRoleWithPermissions(input: RoleInput, _actor: AdminActor, client: Tx | typeof db = db): Promise<RoleWithPermissions> {
  const slug = toSlug(input.name)
  if (!slug) throw new Error("El nombre del rol es obligatorio")

  const existing = await (client as typeof db).query.roles.findFirst({ where: eq(roles.name, slug) })
  if (existing) throw new Error(`Ya existe un rol con el slug "${slug}"`)
  await assertScopedRoleHasNoGlobalOnlyPermissions(input, client)

  const id = input.id ?? `role-${nanoid()}`
  await (client as typeof db).insert(roles).values({
    id,
    name: slug,
    label: input.label.trim(),
    description: input.description ?? null,
    isGlobal: input.isGlobal,
  })

  if (input.permissionIds.length > 0) {
    await (client as typeof db).insert(rolePermissions).values(
      input.permissionIds.map((permissionId) => ({ roleId: id, permissionId })),
    )
  }

  return {
    id,
    name: slug,
    label: input.label.trim(),
    description: input.description ?? null,
    isGlobal: input.isGlobal,
    permissionIds: input.permissionIds,
  }
}

/** Update role metadata and replace its permission grants transactionally. */
export async function updateRoleWithPermissions(
  id: string,
  input: RoleInput,
  _actor: AdminActor,
  client?: Tx | typeof db,
): Promise<RoleWithPermissions> {
  await assertRoleCanBeModified(id)

  const work = async (tx: Tx | typeof db) => {
    const [current] = await tx.select().from(roles).where(eq(roles.id, id)).limit(1)
    if (!current) throw new Error("Rol no encontrado")
    if (PROTECTED_ROLE_SLUGS.has(current.name) && input.permissionIds.length === 0) {
      throw new Error("El rol administrador debe conservar al menos un permiso")
    }
    await assertScopedRoleHasNoGlobalOnlyPermissions(input, tx)

    const slug = toSlug(input.name) || current.name
    if (slug !== current.name) {
      const lockReason = await getRoleIdentifierLockReason(current, tx)
      if (lockReason) throw new RoleIdentifierInUseError(lockReason)
      const conflict = await tx.query.roles.findFirst({ where: eq(roles.name, slug) })
      if (conflict && conflict.id !== id) throw new Error(`Ya existe un rol con el slug "${slug}"`)
    }

    await tx
      .update(roles)
      .set({
        name: slug,
        label: input.label.trim(),
        description: input.description ?? null,
        isGlobal: input.isGlobal,
      })
      .where(eq(roles.id, id))

    await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, id))
    if (input.permissionIds.length > 0) {
      await tx.insert(rolePermissions).values(
        input.permissionIds.map((permissionId) => ({ roleId: id, permissionId })),
      )
    }

    return {
      id,
      name: slug,
      label: input.label.trim(),
      description: input.description ?? null,
      isGlobal: input.isGlobal,
      permissionIds: input.permissionIds,
    }
  }

  if (client) return work(client)
  return db.transaction(work)
}

/** Validate that every provided id resolves to a real permission. */
export async function assertPermissionsExist(permissionIds: string[], client: Tx | typeof db = db): Promise<void> {
  if (permissionIds.length === 0) return
  const rows = await (client as typeof db)
    .select({ id: permissions.id })
    .from(permissions)
    .where(inArray(permissions.id, [...new Set(permissionIds)]))
  if (rows.length !== new Set(permissionIds).size) {
    throw new Error("Uno o más permisos seleccionados no existen")
  }
}
