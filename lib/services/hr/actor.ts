/** Quién ejecuta un servicio de RR. HH. y a quién avisar. */
import { and, eq, inArray, notInArray, or, sql } from "drizzle-orm"
import type { Session } from "next-auth"
import { db, type Tx } from "@/db"
import { hrPeople, roles, userRoles, users, workers, worksiteUsers } from "@/db/schema"
import { resolveWorksiteScope, type WorksiteScope } from "@/lib/auth/scope"
import type { HrActor } from "@/lib/hr/types"
import { getUserIdsWithPermission } from "@/lib/services/notification-targeting"
import type { Permission } from "@/modules/permissions"

export type HrClient = typeof db | Tx

/** Error con texto para la persona. Las acciones muestran `message` tal cual; cualquier otro error es «inténtalo de nuevo». */
export class HrError extends Error {
  constructor(message: string, readonly code: "not_found" | "forbidden" | "conflict" | "invalid" = "invalid") {
    super(message)
    this.name = "HrError"
  }
}

/** Mismo texto cuando no existe y cuando está fuera de alcance: la diferencia no se cuenta. */
export const HR_NOT_FOUND = "No se encontró el registro o está fuera de tu alcance."
export const HR_VERSION_CONFLICT = "Alguien cambió este registro mientras lo mirabas. Vuelve a abrirlo."

export async function loadHrActor(session: Session, client: HrClient = db): Promise<HrActor> {
  const [row] = await client.select({ workerId: users.workerId, name: users.name }).from(users).where(eq(users.id, session.user.id)).limit(1)
  return {
    userId: session.user.id,
    name: row?.name ?? session.user.name ?? "",
    workerId: row?.workerId ?? null,
    permissions: session.user.permissions,
    scope: resolveWorksiteScope(session),
  }
}

export function hrCan(actor: HrActor, permission: Permission): boolean {
  return actor.permissions.includes(permission)
}

export function scopeAllows(scope: WorksiteScope, worksiteId: string): boolean {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

const ADMIN_ROLE = "administrador"

/**
 * A quién avisar en Recursos Humanos: quienes tienen el permiso por su cargo. El administrador del sistema tiene
 * todos los permisos y no es Recursos Humanos: sólo recibe el aviso si no hay nadie más. `exclude` saca a quien no
 * puede resolver el asunto (lo pidió él mismo): si era la única persona de RR. HH., le llega al administrador.
 */
export async function getHrRecipientIds(permission: Permission, options: { exclude?: readonly string[] } = {}): Promise<string[]> {
  const excluded = new Set(options.exclude ?? [])
  const holders = (await getUserIdsWithPermission(permission)).filter((userId) => !excluded.has(userId))
  if (holders.length === 0) return []
  const admins = await db.select({ userId: userRoles.userId }).from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(inArray(userRoles.userId, holders), eq(roles.name, ADMIN_ROLE)))
  const adminIds = new Set(admins.map((row) => row.userId))
  const others = holders.filter((userId) => !adminIds.has(userId))
  return others.length > 0 ? others : holders
}

/**
 * Cuentas que aprueban ausencias EN la faena: asignadas a ella y sin rol global. Los roles globales (administrador,
 * Recursos Humanos) también tienen el permiso, pero no son quienes conocen el turno.
 */
export async function getWorksiteAbsenceApproverIds(worksiteId: string, client: HrClient = db): Promise<string[]> {
  const holders = await getUserIdsWithPermission("rrhh:absences:approve")
  if (holders.length === 0) return []
  const globalRows = await client.select({ userId: userRoles.userId }).from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(inArray(userRoles.userId, holders), eq(roles.isGlobal, true)))
  const globals = [...new Set(globalRows.map((row) => row.userId))]
  const rows = await client.select({ userId: users.id }).from(users)
    .innerJoin(worksiteUsers, and(eq(worksiteUsers.userId, users.id), eq(worksiteUsers.worksiteId, worksiteId)))
    .where(and(inArray(users.id, holders), eq(users.isActive, true), globals.length > 0 ? notInArray(users.id, globals) : undefined))
    .orderBy(users.id)
  return rows.map((row) => row.userId)
}

/**
 * ¿Tiene algo que ver en `/mi`? Su faena ya está abierta, o es jefatura directa de alguien cuya faena lo está. Es una
 * consulta liviana: la hace el menú de la cuenta en cada página.
 */
export async function hasMyHr(userId: string): Promise<boolean> {
  const [row] = await db.select({ found: sql<number>`1` }).from(hrPeople)
    .innerJoin(workers, and(eq(workers.id, hrPeople.workerId), eq(workers.isActive, true)))
    .innerJoin(users, eq(users.id, userId))
    .where(and(eq(hrPeople.absencesSource, "chome"), or(
      eq(hrPeople.workerId, users.workerId),
      eq(hrPeople.managerWorkerId, users.workerId),
      eq(hrPeople.managerUserId, users.id),
    )))
    .limit(1)
  return !!row
}
