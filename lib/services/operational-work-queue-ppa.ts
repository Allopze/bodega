/**
 * Fuente «PPA» de la cola (PV-5, F84): una fila por caso abierto, con el permiso de SU paso. Antes la rama se abría
 * con cualquiera de los permisos del PPA y mostraba las tres etapas a todos: quien declaró los controles veía
 * «Verificar corrección» sin poder verificar.
 *
 * Y la jefa, que sí podía, no la veía: la fila no era suya por permiso sino por orden. La cola abre ordenada por
 * plazo (`DEFAULT_QUEUE_SORT = "due"`) y la fila de PPA no tenía plazo, así que `due_sort` la mandaba al final
 * (`9999-12-31`), detrás de cada acción con fecha; con unos 160 ítems y páginas de 50 caía en la cuarta. La prioridad
 * no la rescataba: en ese orden ni se mira. Ahora cada etapa trae el día desde el que espera a esa persona.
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
  // «Desde cuándo espera»: el día (de Chile) en que el caso llegó a esta etapa. Un trabajo detenido no tiene otro plazo
  // que «hoy»: el que lleva más tiempo detenido sale primero, no el que no tiene fecha.
  const day = (instant: SQL | AnyPgColumn) => sql`to_char((${instant}) AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`
  const waitingSince = sql`(CASE ${ppa.estado}
    WHEN 'detenido' THEN ${day(ppa.createdAt)}
    WHEN 'en_correccion' THEN ${day(sql`COALESCE(${ppa.reviewedAt}, ${ppa.createdAt})`)}
    ELSE ${day(sql`COALESCE(${ppa.verifiedAt}, ${ppa.correctionDeclaredAt}, ${ppa.createdAt})`)}
  END)`
  return [{
    module: "ppa",
    query: sql`
      SELECT 'ppa'::text AS source_type, ${ppa.id} AS source_id, 'review'::text AS action_key,
        'ppa'::text AS module, NULL::text AS code,
        -- El título dice el paso de esta fila, igual que la CTA: «requiere revisión» valía sólo para el primero.
        (CASE
          WHEN ${ppa.estado} = 'en_correccion' THEN 'PPA: declara los controles de la corrección'
          WHEN ${ppa.estado} = 'pendiente_verificacion' AND ${verified} THEN 'PPA: autoriza el reinicio de la tarea'
          WHEN ${ppa.estado} = 'pendiente_verificacion' THEN 'PPA: verifica la corrección en terreno'
          ELSE 'Caso PPA requiere revisión'
        END)::text AS title, ''::text AS subtitle,
        ${ppa.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name, ${ppa.estado} AS status,
        -- PPAI-001: pendiente_verificacion cubre dos tramos con permisos distintos (verificar y autorizar el
        -- reinicio); verified_at los separa, igual que la ficha.
        CASE
          WHEN ${ppa.estado} = 'detenido' THEN 'Trabajo detenido'
          WHEN ${ppa.estado} = 'pendiente_verificacion' AND ${verified} THEN 'Verificado · pendiente de autorización'
          WHEN ${ppa.estado} = 'pendiente_verificacion' THEN 'Pendiente de verificación'
          WHEN ${ppa.estado} = 'en_correccion' THEN 'En corrección'
          ELSE REPLACE(${ppa.estado}, '_', ' ')
        END AS status_label,
        -- La tarea sigue detenida en terreno hasta que se autoriza el reinicio, en las tres etapas: va entre las críticas.
        'critical'::text AS priority,
        (${ppa.estado} = 'detenido') AS blocked, ${ppa.createdAt}::text AS created_at, ${waitingSince} AS source_due_at,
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
