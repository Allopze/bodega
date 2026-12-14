import { asc, eq, and, inArray } from "drizzle-orm"
import { db } from "@/db"
import { users } from "@/db/schema"
import { SYSTEM_PERMISSIONS } from "@/lib/auth/system-rbac"
import { resolveWorksiteOwners, type NoticeOwnerRule } from "@/lib/services/notification-owners"
import {
  getUserIdsWithPermission,
  getUserIdsWithPermissionForWorksite,
} from "@/lib/services/notification-targeting"

/**
 * Quién tiene un permiso, con nombre, para decirlo en las colas de aprobación
 * (patrón 8 de la auditoría de Prevención 2026-12-09: FR-08, FR-15, FR-20,
 * FR-27). Con un prevencionista por faena el ciclo no se cerraba porque nadie
 * aprueba lo propio y la pantalla no decía quién sí podía.
 *
 * Reusa la resolución de `notification-targeting` (roles, permisos directos,
 * usuarios activos y alcance por faena), así que el resultado coincide con a
 * quién le llegan los avisos.
 */
export interface PermissionHolder {
  id: string
  name: string
}

export interface PermissionHoldersResult {
  permission: string
  /** Descripción del permiso según el manifest, para nombrarlo al pedirlo a TI. */
  permissionDescription: string | null
  holders: PermissionHolder[]
  /** Personas distintas de `excludeUserId`: si es 0, nadie más puede aprobar. */
  othersCount: number
  /** Titulares activos que `excludeUserIds` dejó fuera (p. ej. por segregación): con ellos y sin otros, «nadie puede». */
  excludedCount: number
}

export async function listPermissionHolders(args: {
  permission: string
  worksiteId?: string | null
  /** Quien mira la pantalla: no cuenta como «otro» aprobador. */
  excludeUserId?: string | null
  /**
   * Quienes tienen el permiso pero no pueden resolver ESTA tarea (segregación de funciones):
   * no se nombran ni cuentan. Distinto de `excludeUserId`, que sólo quita a quien mira.
   */
  excludeUserIds?: readonly string[]
  limit?: number
}): Promise<PermissionHoldersResult> {
  const ids = args.worksiteId
    ? await getUserIdsWithPermissionForWorksite(args.permission, args.worksiteId)
    : await getUserIdsWithPermission(args.permission)

  const permissionDescription =
    SYSTEM_PERMISSIONS.find((permission) => permission.name === args.permission)?.description ?? null

  if (ids.length === 0) {
    return { permission: args.permission, permissionDescription, holders: [], othersCount: 0, excludedCount: 0 }
  }

  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.isActive, true)))
    .orderBy(asc(users.name))

  const blocked = new Set(args.excludeUserIds ?? [])
  const eligible = rows.filter((row) => !blocked.has(row.id))
  const others = eligible.filter((row) => row.id !== args.excludeUserId)
  return {
    excludedCount: rows.length - eligible.length,
    permission: args.permission,
    permissionDescription,
    holders: others.slice(0, args.limit ?? 6),
    othersCount: others.length,
  }
}

/**
 * Nombres de quienes reciben el aviso de `rule` en la faena: el mismo reparto de `resolveWorksiteOwners` (titulares
 * de la faena y, sólo si no hay, los globales). Es lo que hay que decir en pantalla cuando se promete «lo recibe X»:
 * `listPermissionHolders` junta locales y globales y nombraría a quien no recibe el aviso.
 */
export async function listNoticeOwnerNames(args: {
  rule: NoticeOwnerRule
  worksiteId: string
  /** Quien mira la pantalla, quien actuó antes: no cuentan como dueños. */
  exclude?: readonly (string | null | undefined)[]
  limit?: number
}): Promise<string[]> {
  const ids = await resolveWorksiteOwners(args.rule, args.worksiteId, {
    exclude: (args.exclude ?? []).filter((id): id is string => Boolean(id)),
  })
  if (ids.length === 0) return []
  const rows = await db
    .select({ name: users.name })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.isActive, true)))
    .orderBy(asc(users.name))
    .limit(args.limit ?? 6)
  return rows.map((row) => row.name)
}
