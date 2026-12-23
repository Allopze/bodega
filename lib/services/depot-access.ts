import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { roles, userRoles, users, worksites } from "@/db/schema"
import { DEPOT_ACCESS_PERMISSION } from "@/lib/auth/scope"
import { userHasPermissionSql } from "@/lib/services/mantencion/sync-app-users"

/**
 * Los depósitos (Flor del Laja) no tienen administrador propio: sus equipos los atiende cualquiera que pueda trasladar
 * equipos (decisión 2026-12-23). La sesión lo resuelve con `withDepots`; aquí, lo mismo para quien reparte pendientes y
 * avisos, que parte de una lista de personas y no de una sesión.
 */
export async function activeDepotIds(): Promise<string[]> {
  const rows = await db.select({ id: worksites.id }).from(worksites)
    .where(and(eq(worksites.kind, "deposito"), eq(worksites.isActive, true)))
  return rows.map((row) => row.id)
}

/** De estas personas, las que atienden los depósitos sin tenerlos asignados. Un rol global ya los ve: no se cuenta. */
export async function depotAttendantIds(userIds: readonly string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set()
  const ids = [...userIds]
  const [holders, globals] = await Promise.all([
    db.select({ id: users.id }).from(users)
      .where(and(inArray(users.id, ids), eq(users.isActive, true), userHasPermissionSql(DEPOT_ACCESS_PERMISSION))),
    db.select({ userId: userRoles.userId }).from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(inArray(userRoles.userId, ids), eq(roles.isGlobal, true))),
  ])
  const globalIds = new Set(globals.map((row) => row.userId))
  return new Set(holders.map((row) => row.id).filter((id) => !globalIds.has(id)))
}

/** Sólo los permisos de Mantención llegan al depósito: en Prevención, por ejemplo, no es una faena de nadie. */
export const reachesDepots = (permission: string): boolean => permission.startsWith("mant:")
