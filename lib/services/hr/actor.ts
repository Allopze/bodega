/** Quién ejecuta un servicio de RR. HH. y a quién avisar. */
import { and, eq, inArray, isNull, not, or, sql } from "drizzle-orm"
import type { Session } from "next-auth"
import { db, type Tx } from "@/db"
import { hrPeople, permissions, rolePermissions, roles, userPermissions, userRoles, users, workers, worksiteUsers } from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { mayBeSamePerson, nameTokens } from "@/lib/hr/names"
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
export const HR_VERSION_CONFLICT = "Alguien cambió estos datos mientras los mirabas. Vuelve a abrirlos."
export const HR_GONE = "Esta persona ya no trabaja en la empresa."

/**
 * Un rol global no amplía las faenas donde se aprueba: quien administra un contrato y además tiene, por ejemplo, el rol
 * que aprueba notas de pedido sigue aprobando sólo en las suyas. Todas es de Recursos Humanos.
 */
function absenceScope(session: Session, retired: boolean): WorksiteScope {
  if (session.user.permissions.includes("rrhh:absences:manage")) return { mode: "all", ids: [] }
  const ids = session.user.worksiteIds
  return retired || ids.length === 0 ? { mode: "none", ids: [] } : { mode: "some", ids }
}

export async function loadHrActor(session: Session, client: HrClient = db): Promise<HrActor> {
  const [row] = await client.select({
    workerId: users.workerId, name: users.name, isActive: workers.isActive,
    manages: sql<boolean>`EXISTS (SELECT 1 FROM ${hrPeople} team WHERE team.manager_user_id = ${users.id})`,
  }).from(users)
    .leftJoin(workers, eq(workers.id, users.workerId))
    .where(eq(users.id, session.user.id)).limit(1)
  const name = row?.name ?? session.user.name ?? ""
  const workerId = row?.workerId ?? null
  const retired = workerId !== null && row?.isActive !== true
  // Sólo le importa a quien decide sobre otros: es una lectura de todas las fichas.
  const decides = row?.manages || session.user.permissions.some((permission) => permission.startsWith("rrhh:") && permission !== "rrhh:self:use")
  const lookalikeWorkerIds = workerId || !decides ? [] : await workersNamedLike(client, name)
  return {
    userId: session.user.id,
    name,
    workerId,
    permissions: session.user.permissions,
    scope: absenceScope(session, retired),
    ...(retired && { retired }),
    ...(lookalikeWorkerIds.length > 0 && { lookalikeWorkerIds }),
  }
}

async function workersNamedLike(client: HrClient, name: string): Promise<string[]> {
  const mine = nameTokens(name)
  const rows = await client.select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName }).from(workers)
    .where(eq(workers.isActive, true))
  return rows.filter((row) => mayBeSamePerson(mine, nameTokens(`${row.firstName} ${row.lastName}`))).map((row) => row.id)
}

/**
 * Las cuentas de una persona: las vinculadas a su ficha y las que están sin vincular con su mismo nombre. Es el revés
 * de `mayBeSelf`: a ninguna de ellas se le manda a resolver lo suyo.
 */
export async function accountIdsOf(client: HrClient, workerId: string): Promise<string[]> {
  const [worker] = await client.select({ firstName: workers.firstName, lastName: workers.lastName }).from(workers).where(eq(workers.id, workerId))
  const rows = await client.select({ id: users.id, name: users.name, workerId: users.workerId }).from(users)
    .where(or(eq(users.workerId, workerId), and(isNull(users.workerId), eq(users.isActive, true))))
  const theirs = nameTokens(worker ? `${worker.firstName} ${worker.lastName}` : "")
  return rows.filter((row) => row.workerId === workerId || mayBeSamePerson(theirs, nameTokens(row.name))).map((row) => row.id)
}

export function hrCan(actor: HrActor, permission: Permission): boolean {
  return actor.permissions.includes(permission)
}

/**
 * Es la persona de esa ficha, o puede serlo: su cuenta no tiene ficha y se llama igual. Nadie resuelve lo suyo, tampoco
 * desde una cuenta que quedó sin vincular. Nunca da acceso: para ver lo propio la cuenta tiene que estar vinculada.
 */
export function mayBeSelf(actor: HrActor, workerId: string): boolean {
  return workerId === actor.workerId || (actor.lookalikeWorkerIds?.includes(workerId) ?? false)
}

const LOOKALIKE_MESSAGE = "Tu cuenta se llama igual que esta persona y no está vinculada a ninguna ficha: por si es la "
  + "tuya, lo tiene que hacer alguien más. Se arregla vinculándola en Administración › Usuarios."

/** Por qué esta cuenta no puede decidir sobre esa persona: `own` si es la suya. Nulo si puede. */
export function selfBlock(actor: HrActor, workerId: string, own: string): string | null {
  if (!mayBeSelf(actor, workerId)) return null
  return workerId === actor.workerId ? own : LOOKALIKE_MESSAGE
}

export function assertNotSelf(actor: HrActor, workerId: string, own: string): void {
  const block = selfBlock(actor, workerId, own)
  if (block) throw new HrError(block, "forbidden")
}

export function scopeAllows(scope: WorksiteScope, worksiteId: string): boolean {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

const ADMIN_ROLE = "administrador"

/**
 * A quién avisar en Recursos Humanos: quienes tienen el permiso por su cargo. Quien sólo administra el sistema no es
 * Recursos Humanos y recibe el aviso si no hay nadie más. `exclude` saca a quien no puede resolver el asunto (lo pidió
 * él mismo): si era la única persona de RR. HH., le llega al administrador.
 */
export async function getHrRecipientIds(permission: Permission, options: { exclude?: readonly string[] } = {}): Promise<string[]> {
  const excluded = new Set(options.exclude ?? [])
  const holders = (await getUserIdsWithPermission(permission)).filter((userId) => !excluded.has(userId))
  if (holders.length === 0) return []
  const byPosition = await db.select({ userId: users.id }).from(users)
    .where(and(inArray(users.id, holders), holdsByPosition(permission)))
    .orderBy(users.id)
  return byPosition.length > 0 ? byPosition.map((row) => row.userId) : holders
}

/**
 * La cuenta tiene el permiso por su cargo: directo o por un rol que no sea el de administrador del sistema, que los trae
 * todos. Administrar además el sistema no le quita a nadie su cargo.
 */
const holdsByPosition = (permission: Permission) => sql`EXISTS (
  SELECT 1 FROM ${permissions} p WHERE p.name = ${permission} AND (
    EXISTS (SELECT 1 FROM ${userPermissions} up WHERE up.permission_id = p.id AND up.user_id = ${users.id})
    OR EXISTS (SELECT 1 FROM ${userRoles} ur INNER JOIN ${rolePermissions} rp ON rp.role_id = ur.role_id
      INNER JOIN ${roles} r ON r.id = ur.role_id AND r.name <> ${ADMIN_ROLE}
      WHERE rp.permission_id = p.id AND ur.user_id = ${users.id})
  )
)`

/** La cuenta no es de alguien que ya no trabaja. Las cuentas sin ficha cuentan. */
export const accountStillWorks = sql`NOT EXISTS (SELECT 1 FROM ${workers} gone WHERE gone.id = ${users.workerId} AND NOT gone.is_active)`

/**
 * Cuentas que aprueban ausencias EN la faena: asignadas a ella y que, por su cargo, aprueban y no son Recursos Humanos,
 * que también tiene el permiso y no conoce el turno. Es una sola consulta sobre el cliente recibido: se llama dentro de
 * transacciones, y salir por `db` pediría otra conexión con filas bloqueadas.
 */
export async function getWorksiteAbsenceApproverIds(worksiteId: string, client: HrClient = db): Promise<string[]> {
  const rows = await client.select({ userId: users.id }).from(users)
    .innerJoin(worksiteUsers, and(eq(worksiteUsers.userId, users.id), eq(worksiteUsers.worksiteId, worksiteId)))
    .where(and(
      eq(users.isActive, true),
      accountStillWorks,
      holdsByPosition("rrhh:absences:approve"),
      not(holdsByPosition("rrhh:absences:manage")),
    ))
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
      and(accountStillWorks, or(eq(hrPeople.managerWorkerId, users.workerId), eq(hrPeople.managerUserId, users.id))),
    )))
    .limit(1)
  return !!row
}
