/**
 * Fuente «PPA» de la cola (PV-5, F84): una fila por caso detenido, con el permiso de SU paso. Antes la rama se
 * abría con cualquiera de los permisos del PPA y mostraba las tres etapas a todos: quien declaró los controles veía
 * «Verificar corrección» sin poder verificar, y la jefa que sí podía no lo tenía (el caso sin plazo se hundía al
 * final de la página). Ahora cada etapa existe sólo para quien puede darla y un trabajo detenido va primero.
 */
import type { Session } from "next-auth"
import { sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { ppaSubmissions, worksites } from "@/db/schema"
import type { OperationalSourceBranch } from "./operational-work-queue"
import { canActOnQueueSource } from "./work-queue-eligibility"

const ppa = ppaSubmissions

export function ppaSourceBranches(session: Session, inScope: (column: AnyPgColumn) => SQL): OperationalSourceBranch[] {
  const permissions = session.user.permissions
  if (!canActOnQueueSource(permissions, "ppa")) return []
  const has = (name: string) => permissions.includes(name)
  const verified = sql`${ppa.verifiedAt} IS NOT NULL`
  // Un paso por estado y permiso: la fila sólo existe si esta sesión puede darlo.
  const steps: SQL[] = []
  if (has("ppa:review")) steps.push(sql`${ppa.estado} = 'detenido'`)
  if (has("ppa:correct")) steps.push(sql`${ppa.estado} = 'en_correccion'`)
  if (has("ppa:verify")) steps.push(sql`(${ppa.estado} = 'pendiente_verificacion' AND NOT ${verified})`)
  if (has("ppa:authorize_restart")) steps.push(sql`(${ppa.estado} = 'pendiente_verificacion' AND ${verified})`)
  if (steps.length === 0) return []
  return [{
    module: "ppa",
    query: sql`
      SELECT 'ppa'::text AS source_type, ${ppa.id} AS source_id, 'review'::text AS action_key,
        'ppa'::text AS module, NULL::text AS code, 'Caso PPA requiere revisión'::text AS title, ''::text AS subtitle,
        ${ppa.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name, ${ppa.estado} AS status,
        -- PPAI-001: pendiente_verificacion cubre dos tramos con permisos distintos (verificar y autorizar el
        -- reinicio); verified_at los separa, igual que la ficha.
        CASE
          WHEN ${ppa.estado} = 'detenido' THEN 'Trabajo detenido'
          WHEN ${ppa.estado} = 'pendiente_verificacion' AND ${verified} THEN 'Verificado · pendiente de autorización'
          ELSE REPLACE(${ppa.estado}, '_', ' ')
        END AS status_label,
        -- Un trabajo detenido espera a la persona en terreno: va arriba, no tras decenas de filas sin plazo.
        CASE WHEN ${ppa.esCritica} OR ${ppa.estado} = 'detenido' THEN 'critical' ELSE 'high' END AS priority,
        (${ppa.estado} = 'detenido') AS blocked, ${ppa.createdAt}::text AS created_at, NULL::text AS source_due_at,
        NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
        CONCAT('/prevencion/ppa/', ${ppa.id}) AS href,
        CASE
          WHEN ${ppa.estado} = 'en_correccion' THEN 'Declarar controles'
          WHEN ${ppa.estado} = 'pendiente_verificacion' AND ${verified} THEN 'Autorizar reinicio'
          WHEN ${ppa.estado} = 'pendiente_verificacion' THEN 'Verificar corrección'
          ELSE 'Revisar caso PPA'
        END::text AS cta_label
      FROM ${ppa}
      INNER JOIN ${worksites} ON ${worksites.id} = ${ppa.worksiteId}
      WHERE ${inScope(ppa.worksiteId)} AND (${sql.join(steps, sql` OR `)})
    `,
  }]
}
