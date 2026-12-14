/**
 * Fuente «permisos de trabajo» de la cola (PT-2 + PV-7, A14, F83): el permiso por aprobar y el permiso por habilitar o
 * reanudar llegan a «Mis pendientes» de quien puede darlos. Antes la cola no tenía ni una línea de permisos: el aprobador
 * y Prevención lo descubrían abriendo la pantalla, y el aviso «falta habilitarlo» iba a quien no veía el botón.
 *
 * Dos filas, cada una con el permiso de SU acto (patrón «permiso por fila», `work-queue-eligibility.ts`):
 * - «Aprobar» (`permits:approve`): el permiso pendiente de aprobación, sin quien lo solicitó (el servicio rechaza
 *   «Quien solicita el permiso no puede aprobarlo»: la cola no le ofrece una acción condenada a fallar).
 * - «Habilitar» o «Reanudar» (`permits:activate`): el permiso aprobado o detenido cuya ventana sigue abierta, con los
 *   acuses de la cuadrilla («Acuses n/m»). Uno vencido no se ofrece: la habilitación lo bloquea (`window_expired`) y no se puede
 *   extender desde suspendido.
 *
 * Ninguna fila es de ejecución con dueño nominal: nunca pasan a «Del equipo» (`teamRowSql`).
 */
import type { Session } from "next-auth"
import { sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { preventionPermitCrew, preventionPermitTypes, preventionWorkPermits, worksites } from "@/db/schema"
import type { OperationalSourceBranch } from "./operational-work-queue"
import { canActOnQueueSource } from "./work-queue-eligibility"

const permit = preventionWorkPermits

/** Día de Chile (YYYY-MM-DD) de un instante: la fecha límite que ve la cola, no la de UTC. */
const chileDate = (column: AnyPgColumn): SQL => sql`TO_CHAR(${column} AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`

export function permitsSourceBranches(
  session: Session,
  inScope: (column: AnyPgColumn) => SQL,
): OperationalSourceBranch[] {
  const permissions = session.user.permissions
  const me = session.user.id
  const branches: OperationalSourceBranch[] = []

  if (canActOnQueueSource(permissions, "permit_approve")) {
    branches.push({
      module: "permisos",
      query: sql`
        SELECT 'work_permit'::text AS source_type, ${permit.id} AS source_id, 'approve'::text AS action_key,
          'permisos'::text AS module, ${permit.code} AS code, CONCAT('Aprobar permiso ', ${permit.code}) AS title,
          CONCAT(${preventionPermitTypes.name}, ' · ', ${permit.location}) AS subtitle,
          ${permit.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
          ${permit.status} AS status, 'Por aprobar'::text AS status_label, 'high'::text AS priority,
          false AS blocked, COALESCE(${permit.submittedAt}, ${permit.createdAt})::text AS created_at,
          ${chileDate(permit.plannedStartAt)} AS source_due_at,
          NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
          CONCAT('/prevencion/permisos/', ${permit.id}) AS href, 'Aprobar permiso'::text AS cta_label
        FROM ${permit}
        INNER JOIN ${preventionPermitTypes} ON ${preventionPermitTypes.id} = ${permit.permitTypeId}
        INNER JOIN ${worksites} ON ${worksites.id} = ${permit.worksiteId}
        WHERE ${inScope(permit.worksiteId)} AND ${permit.status} = 'pending_approval'
          AND ${permit.requestedByUserId} <> ${me}
      `,
    })
  }

  if (canActOnQueueSource(permissions, "permit_activate")) {
    // Acuses de la cuadrilla en una sola pasada: cuántos integrantes hay y cuántos acusaron. Van en el subtítulo y no
    // en la etiqueta de estado: esa etiqueta alimenta el filtro «Estado» de la cola, y un valor por cada n/m lo ensuciaría.
    const resumed = sql`(${permit.status} = 'suspended')`
    const acks = sql`CASE WHEN crew.total > 0 THEN CONCAT('Acuses ', crew.acked, '/', crew.total) ELSE NULL END`
    branches.push({
      module: "permisos",
      query: sql`
        SELECT 'work_permit'::text AS source_type, ${permit.id} AS source_id, 'activate'::text AS action_key,
          'permisos'::text AS module, ${permit.code} AS code,
          CONCAT(CASE WHEN ${resumed} THEN 'Reanudar permiso ' ELSE 'Habilitar permiso ' END, ${permit.code}) AS title,
          CONCAT_WS(' · ', ${preventionPermitTypes.name}, ${permit.location}, ${acks}) AS subtitle,
          ${permit.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
          ${permit.status} AS status,
          CASE WHEN ${resumed} THEN 'Detenido' ELSE 'Por habilitar' END AS status_label,
          'high'::text AS priority, false AS blocked,
          COALESCE(${permit.approvedAt}, ${permit.createdAt})::text AS created_at,
          ${chileDate(permit.plannedStartAt)} AS source_due_at,
          NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
          CONCAT('/prevencion/permisos/', ${permit.id}) AS href,
          CASE WHEN ${resumed} THEN 'Reanudar permiso' ELSE 'Habilitar permiso' END AS cta_label
        FROM ${permit}
        INNER JOIN ${preventionPermitTypes} ON ${preventionPermitTypes.id} = ${permit.permitTypeId}
        INNER JOIN ${worksites} ON ${worksites.id} = ${permit.worksiteId}
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS total, COUNT(c.acknowledged_at)::int AS acked
          FROM ${preventionPermitCrew} c WHERE c.permit_id = ${permit.id}
        ) crew ON true
        WHERE ${inScope(permit.worksiteId)} AND ${permit.status} IN ('approved', 'suspended')
          AND COALESCE(${permit.extendedUntilAt}, ${permit.plannedEndAt}) > now()
      `,
    })
  }

  return branches
}
