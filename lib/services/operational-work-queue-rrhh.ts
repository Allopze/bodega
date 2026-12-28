/**
 * Fuente «Recursos Humanos» de la cola: las ausencias que esta sesión puede resolver, con el mismo predicado que la
 * bandeja `por_resolver` (`resolvableBy`). Ser jefatura directa no es un permiso: la rama se abre también con
 * `rrhh:self:use` y cada fila la decide el SQL. El título nunca dice de qué es una ausencia reservada.
 */
import type { Session } from "next-auth"
import { sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { hrAbsences, hrPeople, workers, worksites } from "@/db/schema"
import { isReservedSql, managedBy, resolvableBy } from "./hr/absence-queries"
import { loadHrActor } from "./hr/actor"
import type { OperationalSourceBranch } from "./operational-work-queue"
import { canActOnQueueSource } from "./work-queue-eligibility"

const chileText = (column: AnyPgColumn): SQL => sql`TO_CHAR(${column}::date, 'DD-MM-YYYY')`

export async function rrhhSourceBranches(session: Session): Promise<OperationalSourceBranch[]> {
  if (!canActOnQueueSource(session.user.permissions, "rrhh_absence")) return []
  // La ficha de la cuenta no viene en la sesión.
  const actor = await loadHrActor(session)
  const byManager = sql`(${hrAbsences.approverLevel} IN ('jefatura', 'faena') AND ${managedBy(actor)})`

  return [{
    module: "rrhh",
    query: sql`
      SELECT 'hr_absence'::text AS source_type, ${hrAbsences.id} AS source_id, 'resolve'::text AS action_key,
        'rrhh'::text AS module, NULL::text AS code,
        CONCAT('Resolver ', CASE WHEN ${isReservedSql} THEN 'ausencia' WHEN ${hrAbsences.type} = 'vacaciones' THEN 'vacaciones' ELSE 'permiso' END,
          ' de ', ${workers.firstName}, ' ', ${workers.lastName}) AS title,
        CASE WHEN ${hrAbsences.endsOn} = ${hrAbsences.startsOn} THEN ${chileText(hrAbsences.startsOn)}
          ELSE CONCAT(${chileText(hrAbsences.startsOn)}, ' al ', ${chileText(hrAbsences.endsOn)}) END AS subtitle,
        ${workers.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
        ${hrAbsences.status} AS status, 'Por resolver'::text AS status_label, 'normal'::text AS priority,
        false AS blocked, COALESCE(${hrAbsences.requestedAt}, ${hrAbsences.createdAt})::text AS created_at,
        ${hrAbsences.startsOn} AS source_due_at,
        NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
        CONCAT(CASE WHEN ${byManager} THEN '/mi/equipo/' ELSE '/rrhh/ausencias/' END, ${hrAbsences.id}) AS href,
        'Resolver solicitud'::text AS cta_label
      FROM ${hrAbsences}
      INNER JOIN ${workers} ON ${workers.id} = ${hrAbsences.workerId}
      INNER JOIN ${worksites} ON ${worksites.id} = ${workers.worksiteId}
      INNER JOIN ${hrPeople} ON ${hrPeople.workerId} = ${hrAbsences.workerId}
      WHERE ${resolvableBy(actor)}
    `,
  }]
}
