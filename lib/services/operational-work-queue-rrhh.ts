/**
 * Fuente «Recursos Humanos» de la cola: las ausencias que esta sesión puede resolver, con las mismas reglas que la
 * bandeja `por_resolver` (`lib/services/hr/absence-queries.ts`). Ser jefatura directa no es un permiso: la rama se abre
 * también con `rrhh:self:use` y cada fila la decide el SQL. El título nunca dice de qué es una ausencia de salud.
 */
import type { Session } from "next-auth"
import { sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { hrAbsences, hrPeople, users, workers, worksites } from "@/db/schema"
import { isHealthAbsence } from "@/lib/hr/catalog"
import { ABSENCE_TYPES, LEGAL_KINDS } from "@/lib/hr/types"
import type { OperationalSourceBranch } from "./operational-work-queue"
import { canActOnQueueSource } from "./work-queue-eligibility"

const HEALTH_TYPES = ABSENCE_TYPES.filter((type) => isHealthAbsence({ type }))
const HEALTH_KINDS = LEGAL_KINDS.filter((legalKind) => isHealthAbsence({ type: "permiso_con_goce", legalKind }))

const list = (values: readonly string[]) => sql.join(values.map((value) => sql`${value}`), sql`, `)
const chileText = (column: AnyPgColumn): SQL => sql`TO_CHAR(${column}::date, 'DD-MM-YYYY')`

export function rrhhSourceBranches(session: Session, inScope: (column: AnyPgColumn) => SQL): OperationalSourceBranch[] {
  const permissions = session.user.permissions
  if (!canActOnQueueSource(permissions, "rrhh_absence")) return []
  const me = session.user.id
  // La ficha de la cuenta no viene en la sesión.
  const myWorker = sql`(SELECT ${users.workerId} FROM ${users} WHERE ${users.id} = ${me})`
  const manager = sql`(${hrPeople.managerUserId} = ${me} OR ${hrPeople.managerWorkerId} = ${myWorker})`
  const faena = permissions.includes("rrhh:absences:approve") ? inScope(workers.worksiteId) : sql`false`
  const canResolve = permissions.includes("rrhh:absences:manage")
    ? sql`true`
    : sql`(${hrAbsences.approverLevel} IN ('jefatura', 'faena') AND (${manager} OR ${faena}))`
  const byManager = sql`(${hrAbsences.approverLevel} IN ('jefatura', 'faena') AND ${manager})`
  const health = sql`(${hrAbsences.type} IN (${list(HEALTH_TYPES)}) OR COALESCE(${hrAbsences.legalKind}, '') IN (${list(HEALTH_KINDS)}))`

  return [{
    module: "rrhh",
    query: sql`
      SELECT 'hr_absence'::text AS source_type, ${hrAbsences.id} AS source_id, 'resolve'::text AS action_key,
        'rrhh'::text AS module, NULL::text AS code,
        CONCAT('Resolver ', CASE WHEN ${health} THEN 'ausencia' WHEN ${hrAbsences.type} = 'vacaciones' THEN 'vacaciones' ELSE 'permiso' END,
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
      WHERE ${hrAbsences.status} = 'solicitada' AND ${hrPeople.absencesSource} = 'chome'
        AND ${hrAbsences.workerId} IS DISTINCT FROM ${myWorker} AND ${canResolve}
    `,
  }]
}
