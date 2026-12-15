import { and, eq, sql, type SQL } from "drizzle-orm"
import { db } from "@/db"
import { permissions, rolePermissions, roles, userPermissions, userRoles, users } from "@/db/schema"

/**
 * F106: quién es «sólo del comité» en los incidentes. La regla vive aquí y la usan, sin copiarla, la cola de «Mis pendientes»
 * (`operational-work-queue-incidents.ts`), el aviso «Te toca» (`prevention-incident-handoff.ts`) y la ficha del incidente.
 *
 * El rol `cphs` trae `prevention:incidents:investigate` de fábrica, pero su parte es la reunión post accidente y el
 * seguimiento (etapa 7), no el informe preliminar ni la investigación. Es «sólo del comité» quien:
 * - tiene el rol `cphs`, y
 * - `investigate` NO le llega por otro camino: ni por un rol distinto de `cphs` (`jefe_terreno` y `supervisor_terreno`
 *   investigan con su rol) ni por un permiso directo, y
 * - no clasifica ni revisa la calidad (`triage`, `review_quality`), que son de quien trabaja el expediente.
 *
 * Se calcula desde los permisos reales (`user_roles`, `role_permissions`, `user_permissions`) y no desde una lista de
 * roles: un rol propio de `/admin/roles` con `investigate` también cuenta como «otro camino».
 */
export const COMMITTEE_ROLE = "cphs"
const INVESTIGATE = "prevention:incidents:investigate"
const WORKS_THE_FILE = ["prevention:incidents:triage", "prevention:incidents:review_quality"] as const

const names = (list: readonly string[]) => sql.join(list.map((name) => sql`${name}`), sql`, `)

/**
 * Condición SQL (booleana) de «`userId` es sólo del comité». `userId` es un id o una columna (`userRoles.userId`).
 * Los alias `cm_*` no chocan con los de quien la usa; nada de lo que referencia es del `FROM` de afuera, salvo `userId`.
 */
export function committeeOnlyUserSql(userId: string | SQL): SQL {
  const id = typeof userId === "string" ? sql`${userId}` : userId
  return sql`(
    EXISTS (
      SELECT 1 FROM ${userRoles} cm_ur INNER JOIN ${roles} cm_r ON cm_r.id = cm_ur.role_id
      WHERE cm_ur.user_id = ${id} AND cm_r.name = ${COMMITTEE_ROLE}
    )
    AND NOT EXISTS (
      SELECT 1 FROM ${userRoles} cm_ur2
        INNER JOIN ${roles} cm_r2 ON cm_r2.id = cm_ur2.role_id
        INNER JOIN ${rolePermissions} cm_rp ON cm_rp.role_id = cm_r2.id
        INNER JOIN ${permissions} cm_p ON cm_p.id = cm_rp.permission_id
      WHERE cm_ur2.user_id = ${id}
        AND ((cm_r2.name <> ${COMMITTEE_ROLE} AND cm_p.name = ${INVESTIGATE}) OR cm_p.name IN (${names(WORKS_THE_FILE)}))
    )
    AND NOT EXISTS (
      SELECT 1 FROM ${userPermissions} cm_up INNER JOIN ${permissions} cm_p2 ON cm_p2.id = cm_up.permission_id
      WHERE cm_up.user_id = ${id} AND cm_p2.name IN (${names([INVESTIGATE, ...WORKS_THE_FILE])})
    )
  )`
}

/** ¿Esta persona es sólo del comité? (la ficha del incidente abre en su parte y no en el primer paso pendiente). */
export async function isCommitteeOnlyUser(userId: string): Promise<boolean> {
  const [row] = await db.select({ committeeOnly: sql<boolean>`${committeeOnlyUserSql(userId)}` }).from(users).where(eq(users.id, userId)).limit(1)
  return row?.committeeOnly === true
}

/** Las personas activas que son sólo del comité (a quienes el aviso «Te toca» del preliminar y la investigación no se manda). */
export async function listCommitteeOnlyUserIds(): Promise<string[]> {
  const rows = await db.selectDistinct({ userId: userRoles.userId }).from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(roles.name, COMMITTEE_ROLE), eq(users.isActive, true), committeeOnlyUserSql(sql`${userRoles.userId}`)))
  return rows.map((row) => row.userId)
}
