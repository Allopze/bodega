/**
 * Fuente «comité paritario» de la cola (PV-10, F58 y F47): dos tareas del comité que ningún aviso dejaba a la vista.
 *
 * - **Sesión sin acta** (`cphs_minutes`): una sesión convocada cuya hora ya pasó y sigue «Convocada». Antes quedaba así hasta
 *   que el comité salía en rojo por cadencia, dos meses después. La fila dice «Cerrar el acta de la sesión del …».
 * - **Reunión extraordinaria por decidir** (`cphs_extraordinary`): la sugerencia que nace de un accidente grave o fatal o de un
 *   riesgo grave e inminente y que el comité aún no cita ni descarta (art. 39 DS 44). Antes sólo se veía dentro de la ficha.
 *
 * Patrón «permiso por fila» (`work-queue-eligibility.ts`): las dos filas se abren con el permiso de su ACCIÓN
 * (`prevention:cphs:manage`: convocar, citar, cerrar el acta), nunca con `cphs:view`. Es el mismo permiso del aviso
 * (`NOTICE_OWNER_RULES.cphs_manage`): quien recibe el aviso ve la fila. Ninguna es de ejecución con dueño nominal: no pasan a
 * «Del equipo».
 *
 * El recordatorio a los 3 y 7 días de cada una lo manda `runPreventionCphsReminders`, con la misma `dedupeKey` por umbral.
 */
import type { Session } from "next-auth"
import { sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { preventionCommitteeMeetingSuggestions, preventionCommitteeMeetings, preventionCommittees, worksites } from "@/db/schema"
import { EXTRAORDINARY_MEETING_REASON_LABEL } from "@/lib/prevention/cphs-deliveries"
import type { OperationalSourceBranch } from "./operational-work-queue"
import { canActOnQueueSource } from "./work-queue-eligibility"

const meeting = preventionCommitteeMeetings
const suggestion = preventionCommitteeMeetingSuggestions
const committee = preventionCommittees

/** El motivo de la sugerencia con las palabras de la pantalla (`EXTRAORDINARY_MEETING_REASON_LABEL`), no el código interno. */
const reasonLabel: SQL = sql`(CASE ${suggestion.reason} ${sql.join(
  Object.entries(EXTRAORDINARY_MEETING_REASON_LABEL).map(([reason, label]) => sql`WHEN ${reason} THEN ${label}`),
  sql` `,
)} ELSE ${suggestion.reason} END)`

export function cphsSourceBranches(
  session: Session,
  inScope: (column: AnyPgColumn) => SQL,
): OperationalSourceBranch[] {
  const permissions = session.user.permissions
  const branches: OperationalSourceBranch[] = []

  if (canActOnQueueSource(permissions, "cphs_minutes")) {
    branches.push({
      module: "cphs",
      query: sql`
        SELECT 'cphs_minutes'::text AS source_type, ${meeting.id} AS source_id, 'close_minutes'::text AS action_key,
          'cphs'::text AS module, ${meeting.code} AS code,
          CONCAT('Cerrar el acta de la sesión del ', TO_CHAR(${meeting.scheduledFor} AT TIME ZONE 'America/Santiago', 'DD-MM-YYYY')) AS title,
          ${committee.name} AS subtitle, ${committee.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
          'scheduled'::text AS status, 'Acta pendiente'::text AS status_label,
          CASE WHEN ${meeting.scheduledFor} < NOW() - INTERVAL '7 days' THEN 'high' ELSE 'normal' END AS priority,
          false AS blocked, ${meeting.createdAt}::text AS created_at,
          TO_CHAR(${meeting.scheduledFor} AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS source_due_at,
          NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
          CONCAT('/prevencion/cphs/', ${committee.id}, '#sesiones') AS href, 'Cerrar acta'::text AS cta_label
        FROM ${meeting}
        INNER JOIN ${committee} ON ${committee.id} = ${meeting.committeeId}
        INNER JOIN ${worksites} ON ${worksites.id} = ${committee.worksiteId}
        WHERE ${inScope(committee.worksiteId)} AND ${committee.status} = 'active'
          AND ${meeting.status} = 'scheduled' AND ${meeting.scheduledFor} <= NOW()
      `,
    })
  }

  if (canActOnQueueSource(permissions, "cphs_extraordinary")) {
    branches.push({
      module: "cphs",
      query: sql`
        SELECT 'cphs_suggestion'::text AS source_type, ${suggestion.id} AS source_id, 'decide'::text AS action_key,
          'cphs'::text AS module, NULL::text AS code,
          CONCAT('Decidir la reunión extraordinaria: ', ${reasonLabel}) AS title,
          ${committee.name} AS subtitle, ${committee.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
          'pending'::text AS status, 'Por decidir'::text AS status_label,
          CASE WHEN ${suggestion.reason} IN ('accidente_fatal', 'riesgo_grave_inminente') THEN 'critical' ELSE 'high' END AS priority,
          false AS blocked, ${suggestion.createdAt}::text AS created_at, NULL::text AS source_due_at,
          NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
          CONCAT('/prevencion/cphs/', ${committee.id}, '#reuniones-pendientes') AS href, 'Citar reunión'::text AS cta_label
        FROM ${suggestion}
        INNER JOIN ${committee} ON ${committee.id} = ${suggestion.committeeId}
        INNER JOIN ${worksites} ON ${worksites.id} = ${committee.worksiteId}
        WHERE ${inScope(committee.worksiteId)} AND ${committee.status} = 'active'
          AND ${suggestion.resolvedMeetingId} IS NULL AND ${suggestion.dismissedAt} IS NULL
      `,
    })
  }

  return branches
}
