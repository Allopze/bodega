/**
 * Fuente «casos reservados» de la cola (C1): una fila por caso abierto del que esta persona es investigadora, con su
 * código, su etapa y su plazo. Antes Legal y RRHH veía el caso en su lista, pero «Mis pendientes» no traía ninguna fila
 * suya y el Inicio le decía «Nada urgente» mientras corría el plazo de 3 días para derivar a la Inspección del Trabajo.
 *
 * Permiso por fila (`work-queue-eligibility.ts`): la rama exige `reserved_case:investigate` (registrar una etapa es de
 * quien investiga) y además `reserved_case:view` (`WORK_QUEUE_ALSO_REQUIRED`), igual que la pantalla del caso. Y no
 * basta con el permiso: la fila sólo existe para quien es MIEMBRO activo del caso como investigador, que es lo que exige
 * `recordReservedCaseStep`. Quien tiene el permiso y no es miembro no ve ni el código.
 *
 * Reserva: la fila nunca toca el contenido cifrado. Sólo trae lo que la lista de casos ya muestra a un miembro (código,
 * faena, categoría, etapa y plazo): ni relato, ni nombres, ni el tipo de denuncia.
 *
 * Plazo (`source_due_at`, día de Chile): en un caso Ley Karin recibido, los 3 días para derivar a la Inspección del
 * Trabajo; con la investigación interna iniciada, los 30 días desde la recepción. Derivado, con informe enviado o en una
 * categoría sin reloj legal, el caso sólo espera su cierre y no lleva fecha (mismo criterio que `karinListCountdown`).
 */
import type { Session } from "next-auth"
import { sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { preventionReservedCaseMembers, preventionReservedCases, worksites } from "@/db/schema"
import { CASE_CATEGORY_LABELS, KARIN_STAGE_LABELS } from "@/lib/prevention/karin"
import type { OperationalSourceBranch } from "./operational-work-queue"
import { canActOnQueueSource } from "./work-queue-eligibility"

const reserved = preventionReservedCases
const member = preventionReservedCaseMembers

/** Un `CASE <columna> WHEN 'clave' THEN 'rótulo' … END` con las palabras de la pantalla, no los códigos internos. */
function labelCase(column: AnyPgColumn | SQL, labels: Record<string, string>): SQL {
  return sql`(CASE ${column} ${sql.join(
    Object.entries(labels).map(([key, label]) => sql`WHEN ${key} THEN ${label}`),
    sql` `,
  )} ELSE ${column} END)`
}

/** Día de Chile (YYYY-MM-DD) de un instante: la fecha límite que ve la cola, no la de UTC. */
const chileDate = (column: AnyPgColumn): SQL => sql`TO_CHAR(${column} AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`

export function reservedCasesSourceBranches(
  session: Session,
  inScope: (column: AnyPgColumn) => SQL,
): OperationalSourceBranch[] {
  if (!canActOnQueueSource(session.user.permissions, "reserved_case")) return []

  // La misma lectura que `karinCaseStage`: el cierre manda; luego el informe a la DT, la investigación, la derivación.
  const karin = sql`${reserved.category} = 'ley_karin'`
  const inInvestigation = sql`${reserved.status} = 'en_investigacion'`
  const awaitingDecision = sql`(${reserved.derivedToDtAt} IS NULL AND ${reserved.reportSentToDtAt} IS NULL AND NOT ${inInvestigation})`
  const stage = sql`(CASE
    WHEN ${reserved.reportSentToDtAt} IS NOT NULL THEN 'informe_dt'
    WHEN ${inInvestigation} THEN 'investigacion_interna'
    WHEN ${reserved.derivedToDtAt} IS NOT NULL THEN 'derivada_it'
    ELSE 'recibida'
  END)`
  // Los plazos de Ley Karin corren sólo mientras el caso espera decisión o se investiga.
  const dueAt = sql`(CASE
    WHEN ${karin} AND ${awaitingDecision} THEN ${chileDate(reserved.derivationDueAt)}
    WHEN ${karin} AND ${inInvestigation} AND ${reserved.reportSentToDtAt} IS NULL THEN ${chileDate(reserved.investigationDueAt)}
  END)`
  // Con reloj legal corriendo, la fila es urgente; si el plazo ya pasó, crítica. Sin reloj, un pendiente normal.
  const clockRuns = sql`(${karin} AND (${awaitingDecision} OR (${inInvestigation} AND ${reserved.reportSentToDtAt} IS NULL)))`
  const todayInChile = sql`TO_CHAR(NOW() AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`

  return [{
    module: "casos_reservados",
    query: sql`
      SELECT 'reserved_case'::text AS source_type, ${reserved.id} AS source_id, 'step'::text AS action_key,
        'casos_reservados'::text AS module, ${reserved.code} AS code,
        (CASE
          WHEN NOT ${karin} THEN CONCAT('Cerrar el caso ', ${reserved.code})
          WHEN ${awaitingDecision} THEN CONCAT('Derivar a la IT o iniciar la investigación del caso ', ${reserved.code})
          WHEN ${inInvestigation} AND ${reserved.reportSentToDtAt} IS NULL THEN CONCAT('Enviar el informe a la DT del caso ', ${reserved.code})
          ELSE CONCAT('Cerrar el caso ', ${reserved.code})
        END)::text AS title,
        CONCAT(${labelCase(reserved.category, CASE_CATEGORY_LABELS)}, ' · ', ${labelCase(stage, KARIN_STAGE_LABELS)})::text AS subtitle,
        ${reserved.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
        ${reserved.status} AS status, ${labelCase(stage, KARIN_STAGE_LABELS)}::text AS status_label,
        (CASE
          WHEN NOT ${clockRuns} THEN 'normal'
          WHEN ${dueAt} < ${todayInChile} THEN 'critical'
          ELSE 'high'
        END)::text AS priority,
        false AS blocked, ${reserved.createdAt}::text AS created_at, ${dueAt} AS source_due_at,
        NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
        CONCAT('/prevencion/casos-reservados/', ${reserved.id}) AS href,
        (CASE
          WHEN NOT ${karin} THEN 'Cerrar caso'
          WHEN ${awaitingDecision} THEN 'Derivar o investigar'
          WHEN ${inInvestigation} AND ${reserved.reportSentToDtAt} IS NULL THEN 'Registrar informe a la DT'
          ELSE 'Cerrar caso'
        END)::text AS cta_label
      FROM ${reserved}
      INNER JOIN ${member} ON ${member.caseId} = ${reserved.id}
        AND ${member.userId} = ${session.user.id}
        AND ${member.memberRole} = 'investigador'
        AND ${member.removedAt} IS NULL
      INNER JOIN ${worksites} ON ${worksites.id} = ${reserved.worksiteId}
      WHERE ${inScope(reserved.worksiteId)}
        AND ${reserved.closedAt} IS NULL AND ${reserved.status} NOT IN ('cerrado', 'archivado')
    `,
  }]
}
