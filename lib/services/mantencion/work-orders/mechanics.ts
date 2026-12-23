import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { mantWorkOrders, roles, users, userRoles, worksites, worksiteUsers } from "@/db/schema"
import { isTemporaryAccountExpired } from "@/lib/auth/temporary-account"
import type { MechanicAppState } from "@/lib/mantencion/app-connection"
import { OT_OPEN_STATUSES, OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"
import { resolveAppStates } from "../../notification-channels"
import { listedAsMechanicSql, userHasPermissionSql } from "../sync-app-users"

/**
 * Mecánicos asignables a una OT: usuarios activos con `mant:ot:execute`, de
 * CUALQUIER faena, salvo quien administra el contrato sin ser mecánico
 * (`listedAsMechanicSql`). A diferencia de `findAppUsers` (que acota por faena porque
 * «otro mecánico» de una correctiva es alguien con quien se comparte faena), la
 * OT la puede trabajar cualquier mecánico en cualquier faena: la faena distinta
 * sólo marca `outOfWorksite`, nunca bloquea.
 */

type Reader = Pick<Tx, "select">

export interface AssignableMechanic {
  id: string
  name: string
}

export async function findAssignableMechanics(client: Reader, filter: { ids?: string[] } = {}): Promise<AssignableMechanic[]> {
  if (filter.ids && filter.ids.length === 0) return []
  const rows = await client
    .select({ id: users.id, name: users.name, isTemporary: users.isTemporary, validUntil: users.validUntil })
    .from(users)
    .where(and(
      eq(users.isActive, true),
      userHasPermissionSql(OT_PERMISSIONS.execute),
      listedAsMechanicSql(),
      filter.ids ? inArray(users.id, filter.ids) : undefined,
    ))
    .orderBy(asc(users.name))
  return rows.filter((row) => !isTemporaryAccountExpired(row)).map((row) => ({ id: row.id, name: row.name }))
}

/** Un mecánico asignable por su id, o `null` si no está entre los asignables (`findAssignableMechanics`). */
export async function findAssignableMechanic(client: Reader, id: string): Promise<AssignableMechanic | null> {
  const [mechanic] = await findAssignableMechanics(client, { ids: [id] })
  return mechanic ?? null
}

export interface WorksiteMechanic extends AssignableMechanic {
  worksiteId: string
}

/**
 * Mecánicos (rol `mecanico`, activos) de esas faenas. Es a quien queda asignada
 * la OT que crea el administrador de contrato: el mecánico de la faena del
 * equipo, que es la suya. La jefatura y la supervisión también ejecutan OT, pero
 * no son «el mecánico de la faena».
 */
export async function findWorksiteMechanics(client: Reader, worksiteIds: readonly string[] | "all"): Promise<WorksiteMechanic[]> {
  if (worksiteIds !== "all" && worksiteIds.length === 0) return []
  const rows = await client
    .select({ id: users.id, name: users.name, isTemporary: users.isTemporary, validUntil: users.validUntil, worksiteId: worksiteUsers.worksiteId })
    .from(users)
    .innerJoin(worksiteUsers, eq(worksiteUsers.userId, users.id))
    .where(and(
      eq(users.isActive, true),
      worksiteIds === "all" ? undefined : inArray(worksiteUsers.worksiteId, [...worksiteIds]),
      sql`exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = ${users.id} and r.name = 'mecanico')`,
      userHasPermissionSql(OT_PERMISSIONS.execute),
    ))
    .orderBy(asc(users.name))
  return rows
    .filter((row) => !isTemporaryAccountExpired(row))
    .map((row) => ({ id: row.id, name: row.name, worksiteId: row.worksiteId }))
}

/** Una opción del selector de asignación: quién es, de qué faenas es y cuánto trabajo tiene hoy. */
export interface AssignableMechanicOption extends AssignableMechanic {
  worksiteNames: string[]
  /** Ids de sus faenas activas, en el mismo orden que `worksiteNames`: el diálogo pone primero a los de la faena de la OT. */
  worksiteIds: string[]
  /** Carga: OT abiertas (ni cerradas ni anuladas) que tiene asignadas hoy, de cualquier faena. */
  openWorkOrders: number
  /**
   * Tiene el rol de mecánico (`mecanico`). El diálogo lo usa para mostrar primero a los mecánicos y luego, bajo un
   * separador, a quienes sólo tienen `mant:ot:execute` por otro rol (jefatura, supervisión, compras). No cambia quién es elegible.
   */
  isMechanicRole: boolean
  /**
   * Si tiene la app del mecánico conectada y cuándo sincronizó (AV-7, F9): al asignar, la jefatura sabe si la orden le llega a la app
   * o sólo por correo. La misma regla de vigencia que decide a dónde abre su aviso (`resolveAppStates`).
   */
  appState: MechanicAppState
}

/**
 * Para el selector de asignación: cada mecánico con las faenas que tiene asignadas (información, no restricción) y su
 * carga. Quién es elegible no cambia: lo decide `findAssignableMechanics`.
 */
export async function listAssignableMechanicsWithWorksites(): Promise<AssignableMechanicOption[]> {
  const mechanics = await findAssignableMechanics(db)
  if (mechanics.length === 0) return []
  const ids = mechanics.map((mechanic) => mechanic.id)
  const [rows, loads, mechanicRoleRows, appStates] = await Promise.all([
    db
      .select({ userId: worksiteUsers.userId, worksiteId: worksites.id, name: worksites.name })
      .from(worksiteUsers)
      .innerJoin(worksites, eq(worksites.id, worksiteUsers.worksiteId))
      .where(and(inArray(worksiteUsers.userId, ids), eq(worksites.isActive, true)))
      .orderBy(asc(worksites.name)),
    db
      .select({ userId: mantWorkOrders.assignedToUserId, count: sql<number>`count(*)::int` })
      .from(mantWorkOrders)
      .where(and(inArray(mantWorkOrders.assignedToUserId, ids), inArray(mantWorkOrders.status, [...OT_OPEN_STATUSES])))
      .groupBy(mantWorkOrders.assignedToUserId),
    db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(inArray(userRoles.userId, ids), eq(roles.name, "mecanico"))),
    resolveAppStates(ids),
  ])
  const mechanicRole = new Set(mechanicRoleRows.map((row) => row.userId))
  const byUser = new Map<string, Array<{ id: string; name: string }>>()
  for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), { id: row.worksiteId, name: row.name }])
  const loadOf = new Map(loads.map((row) => [row.userId, Number(row.count)]))
  return mechanics.map((mechanic) => {
    const own = byUser.get(mechanic.id) ?? []
    return {
      ...mechanic,
      worksiteNames: own.map((worksite) => worksite.name),
      worksiteIds: own.map((worksite) => worksite.id),
      openWorkOrders: loadOf.get(mechanic.id) ?? 0,
      isMechanicRole: mechanicRole.has(mechanic.id),
      appState: appStates.get(mechanic.id) ?? { connected: false, lastUsedAt: null },
    }
  })
}
