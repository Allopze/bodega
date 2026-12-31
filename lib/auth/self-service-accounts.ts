/**
 * Cuentas de sólo lo propio: las que invita Recursos Humanos para que cada persona pida sus vacaciones y permisos en
 * `/mi`. Tienen el rol `trabajador` y nada más, y son una por trabajador.
 */
import { and, eq, not, sql, type SQL } from "drizzle-orm"
import { roles, userPermissions, userRoles, users } from "@/db/schema"
import { clientPortalAccountSql } from "@/lib/auth/client-portal"

export const SELF_SERVICE_ROLE = "trabajador"

/**
 * El rol `trabajador` y nada más: ni otro rol ni un permiso directo. Va en el `where` de una consulta sobre `users` sin
 * alias.
 *
 * Los alias `oa_*` con nombres de columna escritos no son un descuido: `db.query` reescribe toda columna de Drizzle que
 * encuentra en la condición como si fuera de `users`.
 */
export const onlySelfService: SQL = sql`(
  COALESCE((
    SELECT bool_and(oa_r.name = ${SELF_SERVICE_ROLE}) FROM ${userRoles} oa_ur
      INNER JOIN ${roles} oa_r ON oa_r.id = oa_ur.role_id WHERE oa_ur.user_id = ${users.id}
  ), false)
  AND NOT EXISTS (SELECT 1 FROM ${userPermissions} oa_up WHERE oa_up.user_id = ${users.id})
)`

/** Cuenta activa de alguien de Chome: deja fuera a las personas de un mandante, que sólo usan el portal. */
export const activeChomeAccount: SQL = and(eq(users.isActive, true), not(clientPortalAccountSql()))!

/**
 * Cuenta activa de alguien que trabaja en la plataforma. Es la condición de los selectores de personas: un responsable,
 * un técnico o un destinatario tiene que poder abrir lo que se le asigna.
 */
export const operatingAccount: SQL = and(activeChomeAccount, not(onlySelfService))!
