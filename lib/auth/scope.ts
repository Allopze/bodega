import type { Session } from "next-auth"
import { eq, inArray, sql, type AnyColumn, type SQL } from "drizzle-orm"

/**
 * Roles with global worksite visibility (no faena scoping).
 * Kept as a static fallback; prefer session.isGlobal which is derived
 * from the roles.is_global DB column at login time.
 */
export const GLOBAL_ROLES = new Set([
  "administrador",
  "jefa_chome",
  "secretaria",
  "prevencionista",
  "jefe_mantencion",
  "gerente_legal_rrhh",
  "subgerente_operaciones",
  "tecnico_ti",
])

/**
 * Check if a user has global worksite visibility.
 * Prefers the session.isGlobal flag (derived from DB at login),
 * falls back to the static GLOBAL_ROLES set for backward compatibility.
 */
export function isGlobalRole(session: Session | null): boolean {
  if (!session?.user) return false
  if (typeof session.user.isGlobal === "boolean") return session.user.isGlobal
  // Fallback for sessions created before isGlobal was added
  return session.user.roles?.some((role) => GLOBAL_ROLES.has(role)) ?? false
}

/**
 * Check if a user has access to a specific worksite.
 * Operational leadership sees all worksites. Faena requesters are scoped.
 */
export function canAccessWorksite(session: Session | null, worksiteId: string): boolean {
  if (!session?.user) return false
  if (isGlobalRole(session)) return true
  return session.user.worksiteIds.includes(worksiteId)
}

/**
 * Returns the worksite ids the session is allowed to see. An empty array
 * for a faena requester means "no access" (caller should treat the result
 * as a no-rows predicate). An empty array for a global role means
 * "no filter" (caller should skip the WHERE).
 */
export function visibleWorksiteIds(session: Session | null): string[] {
  if (!session?.user) return []
  if (isGlobalRole(session)) return []
  return session.user.worksiteIds ?? []
}

/** Quien puede trasladar equipos atiende también los que están en un depósito. */
export const DEPOT_ACCESS_PERMISSION = "flota:transfer"

/**
 * La misma sesión con los depósitos activos (`worksites.kind = 'deposito'`, Flor del Laja) sumados a sus faenas.
 *
 * Un depósito no es una faena con administrador: es donde se dejan equipos para despiece o mantención, y los atiende
 * cualquiera que pueda trasladarlos (decisión 2026-12-23). Se pide explícitamente, y sólo donde se trata de esos
 * equipos —Mantención, la flota, la ficha, los traslados y la recepción de sus repuestos—: `worksiteIds` a secas no los
 * trae, para que el depósito no aparezca como una faena más en Prevención, Solicitudes o Bodega.
 */
export function withDepots<S extends Session | null>(session: S): S {
  const depots = session?.user?.depotWorksiteIds ?? []
  if (!session || depots.length === 0) return session
  return { ...session, user: { ...session.user, worksiteIds: [...new Set([...session.user.worksiteIds, ...depots])] } }
}

/** `canAccessWorksite`, contando los depósitos (ver `withDepots`). */
export function canAccessWorksiteOrDepot(session: Session | null, worksiteId: string): boolean {
  return canAccessWorksite(withDepots(session), worksiteId)
}

/** `serviceWorksiteScope`, contando los depósitos (ver `withDepots`). */
export function serviceScopeWithDepots(session: Session | null): string[] | "all" {
  return serviceWorksiteScope(withDepots(session))
}

export type WorksiteScope =
  | { mode: "all"; ids: [] }
  | { mode: "some"; ids: string[] }
  | { mode: "none"; ids: [] }

export function resolveWorksiteScope(session: Session | null): WorksiteScope {
  if (isGlobalRole(session)) return { mode: "all", ids: [] }
  const ids = visibleWorksiteIds(session)
  return ids.length > 0 ? { mode: "some", ids } : { mode: "none", ids: [] }
}

/**
 * ARQ-11: forma que los servicios (fuera de Drizzle/SQL) esperan el alcance
 * de faena — `"all"` o la lista concreta de ids. Estaba duplicada idéntica
 * en flota/compras/entregas/bodega/recepcion `actions.ts`.
 */
export function serviceWorksiteScope(session: Session | null): string[] | "all" {
  const scope = resolveWorksiteScope(session)
  return scope.mode === "all" ? "all" : scope.ids
}

/**
 * Predicado de faena para una consulta: alcance del rol, opcionalmente acotado a
 * una sola faena.
 *
 * `worksiteId` **se intersecta** con el alcance del rol, nunca lo reemplaza: una
 * faena fuera del permiso devuelve `false` (cero filas), no las filas de esa
 * faena. Es el techo de permisos del alcance global del dashboard.
 *
 * `undefined` significa "sin cláusula" y sólo lo devuelve un rol global sin
 * faena elegida.
 */
export function worksiteScopeSql(session: Session | null, column: AnyColumn | SQL, worksiteId?: string): SQL | undefined {
  return worksiteScopeSqlFor(serviceWorksiteScope(session), column, worksiteId)
}

/**
 * La misma intersección, para quien ya resolvió su alcance y no tiene sesión:
 * un job de cron no es un usuario y no puede fabricarse una.
 *
 * `"all"` es una afirmación explícita de quien llama, no un default: una lista
 * vacía sigue significando "ninguna faena" y devuelve cero filas. Escribirlo así
 * evita el error clásico de tratar `[]` como "sin filtro".
 */
export function worksiteScopeSqlFor(scope: string[] | "all", column: AnyColumn | SQL, worksiteId?: string): SQL | undefined {
  if (scope !== "all" && scope.length === 0) return sql`false`
  if (worksiteId) {
    if (scope !== "all" && !scope.includes(worksiteId)) return sql`false`
    return eq(column as AnyColumn, worksiteId)
  }
  if (scope === "all") return undefined
  return inArray(column as AnyColumn, scope)
}
