import type { Session } from "next-auth"
import { sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { clientPortalUsers, users } from "@/db/schema"

/**
 * Cuentas del portal de mandantes: personas de OTRA empresa.
 *
 * Lo que hace externa a una cuenta es su fila en `client_portal_users`, no un rol. El aislamiento va en cuatro capas y
 * ninguna depende de las otras:
 *
 * 1. `getUserRbacById` no le carga roles, permisos ni faenas, aunque alguien se los asigne (`can()` siempre es falso).
 * 2. El proxy sólo la deja llegar a `CLIENT_PORTAL_PATHS`.
 * 3. `requireAuth`, la puerta de lo que se abre con sólo tener sesión, la rechaza.
 * 4. Cada consulta del portal parte de `session.user.clientId`, que sale de la base en cada petición y nunca de la URL.
 */

/** Portada del portal; también a donde vuelve una cuenta externa que pide cualquier otra dirección. */
export const CLIENT_PORTAL_HOME = "/portal"

/** Lo único que una cuenta externa puede pedir con su sesión. */
const CLIENT_PORTAL_PATHS = [CLIENT_PORTAL_HOME, "/api/portal"] as const

/** ¿La sesión es de una persona de un mandante? */
export function isClientPortalSession(session: Session | null | undefined): boolean {
  return Boolean(session?.user?.clientId)
}

export function isClientPortalPath(pathname: string): boolean {
  return CLIENT_PORTAL_PATHS.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

/**
 * La cuenta es de un mandante. Va en el `where` de una consulta sobre `users` sin alias; para otra columna con el id de
 * la cuenta, pasarla.
 *
 * Los nombres escritos (`cp_u`) no son un descuido: `db.query` reescribe toda columna de Drizzle que encuentra en la
 * condición como si fuera de `users` (mismo caso que `onlySelfService`).
 */
export function clientPortalAccountSql(userId: AnyPgColumn | SQL = users.id): SQL {
  return sql`EXISTS (SELECT 1 FROM ${clientPortalUsers} cp_u WHERE cp_u.user_id = ${userId})`
}
