import { asc, eq, and, inArray } from "drizzle-orm"
import { db } from "@/db"
import { users } from "@/db/schema"
import { SYSTEM_PERMISSIONS } from "@/lib/auth/system-rbac"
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
}

export async function listPermissionHolders(args: {
  permission: string
  worksiteId?: string | null
  /** Quien mira la pantalla: no cuenta como «otro» aprobador. */
  excludeUserId?: string | null
  limit?: number
}): Promise<PermissionHoldersResult> {
  const ids = args.worksiteId
    ? await getUserIdsWithPermissionForWorksite(args.permission, args.worksiteId)
    : await getUserIdsWithPermission(args.permission)

  const permissionDescription =
    SYSTEM_PERMISSIONS.find((permission) => permission.name === args.permission)?.description ?? null

  if (ids.length === 0) {
    return { permission: args.permission, permissionDescription, holders: [], othersCount: 0 }
  }

  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.isActive, true)))
    .orderBy(asc(users.name))

  const others = rows.filter((row) => row.id !== args.excludeUserId)
  return {
    permission: args.permission,
    permissionDescription,
    holders: others.slice(0, args.limit ?? 6),
    othersCount: others.length,
  }
}
