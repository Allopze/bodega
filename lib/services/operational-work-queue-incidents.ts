/**
 * Fuente «incidentes» de la cola (PV-3, F1): una fila por paso pendiente del RE-20 (D7), cada una sólo para quien
 * puede darlo. Antes la cola no tenía ni una línea de incidentes: el siguiente de la cadena no se enteraba.
 *
 * Los pasos pendientes salen de lo que el expediente ya guarda: `data.tasks` del RE-20 (una tarea sin materializar
 * está pendiente), los carriles legales, las difusiones por confirmar y el estado «reportado» del evento. Qué
 * tareas aplican a cada tipo de evento lo decide `re20ApplicableTaskIds`, la misma función que usa el expediente:
 * el SQL la evalúa para cada tipo y no la copia.
 *
 * Fecha de vencimiento (F91): la fila lleva el plazo que muestra el expediente (`re20StageDeadlines` /
 * `calculateRe20Deadlines`): el preliminar, las declaraciones, la investigación y la difusión salen de las horas de la
 * política del expediente (`policyHours`), y la DIAT/DIEP del plazo legal de 24 h del carril. La cola es de días
 * (`source_due_at` es `YYYY-MM-DD`, día de Chile): la hora exacta sigue en el expediente.
 *
 * Datos reservados (F90): las declaraciones, la entrevista y la DIAT/DIEP viven tras el velo de datos reservados; sus
 * filas exigen también `view_sensitive` (`WORK_QUEUE_ALSO_REQUIRED`), igual que el aviso de traspaso.
 *
 * Quien es sólo del comité (F106): el rol `cphs` trae `incidents:investigate` de fábrica, pero su parte es la reunión
 * post accidente y el seguimiento (etapa 7). El informe preliminar y la investigación no se le ofrecen como tarea
 * (`COMMITTEE_ONLY_SKIPPED_ACTIONS`, `work-queue-eligibility.ts`). «Sólo del comité» lo decide `committeeOnlyUserSql`, la
 * misma regla del aviso «Te toca»: quien además investiga por otro rol (`jefe_terreno`, `supervisor_terreno`) conserva sus filas.
 */
import type { Session } from "next-auth"
import { inArray, sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import {
  preventionIncidentNotifications,
  preventionIncidentRe20Policy,
  preventionIncidentRe20QualityReviews,
  preventionIncidentRe20Workspaces,
  preventionIncidentShiftDiffusions,
  preventionIncidents,
  worksites,
} from "@/db/schema"
import { committeeOnlyUserSql } from "./incident-committee-only"
import { DEFAULT_RE20_SLA_POLICY, INCIDENT_EVENT_LABELS, re20ApplicableTaskIds, type Re20SlaPolicy } from "@/lib/prevention/incidents"
import type { OperationalSourceBranch } from "./operational-work-queue"
import { canActOnQueueSource, COMMITTEE_ONLY_SKIPPED_ACTIONS } from "./work-queue-eligibility"

const incident = preventionIncidents
const EVENT_TYPES = Object.keys(INCIDENT_EVENT_LABELS)

/** Gravedad con la que el expediente decide qué tareas aplican (`incidentIsFatalOrSerious`). */
const serious = sql`(${incident.isFatalOrSerious} OR ${incident.actualSeverity} IN ('serious', 'fatal'))`

/** ¿La tarea aplica a este evento? Evalúa `re20ApplicableTaskIds` por tipo, con y sin gravedad. */
function applies(taskId: string): SQL {
  const types = (isSerious: boolean) => EVENT_TYPES.filter((type) => re20ApplicableTaskIds(type, { isFatalOrSerious: isSerious }).includes(taskId))
  const list = (isSerious: boolean) => types(isSerious).length > 0 ? inArray(incident.eventType, types(isSerious)) : sql`false`
  return sql`(CASE WHEN ${serious} THEN ${list(true)} ELSE ${list(false)} END)`
}

const tasksOfWorkspace = sql`(CASE WHEN jsonb_typeof(w.data->'tasks') = 'array' THEN w.data->'tasks' ELSE '[]'::jsonb END)`

/** La tarea ya está completada en el expediente. Sin expediente o sin materializar, no lo está. */
function taskDone(taskId: string): SQL {
  return sql`EXISTS (
    SELECT 1 FROM ${preventionIncidentRe20Workspaces} w, jsonb_array_elements(${tasksOfWorkspace}) AS t(task)
    WHERE w.incident_id = ${incident.id} AND t.task->>'id' = ${taskId} AND t.task->>'status' = 'completed'
  )`
}

/** Alguna de estas tareas aplica a este evento y todavía no está completa. */
function anyPending(taskIds: readonly string[]): SQL {
  return sql`(${sql.join(taskIds.map((id) => sql`(${applies(id)} AND NOT ${taskDone(id)})`), sql` OR `)})`
}

/** La última revisión de calidad del expediente aprueba (con o sin observaciones). */
const latestReviewApproves = sql`COALESCE((
  SELECT r.decision IN ('approved', 'approved_with_observations') FROM ${preventionIncidentRe20QualityReviews} r
  WHERE r.incident_id = ${incident.id} ORDER BY r.reviewed_at DESC LIMIT 1
), false)`

/** Día de Chile (YYYY-MM-DD) de un instante: la fecha límite que ve la cola, no la de UTC. */
const chileDate = (instant: SQL): SQL => sql`TO_CHAR(${instant} AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`

/** `from` más `hours` horas (sin `from`, sin plazo). */
const plusHours = (from: SQL, hours: SQL): SQL => sql`(${from} + (${hours})::double precision * INTERVAL '1 hour')`

type PolicyKey = Exclude<keyof Re20SlaPolicy, "version">

/**
 * Las horas del plazo `key`, de donde las lee el expediente (`policyForSnapshot`): la política con la que se abrió el
 * expediente; sin expediente, la vigente (`prevention_incident_re20_policy`); y la de fábrica si ninguna trae el valor.
 */
function policyHours(key: PolicyKey): SQL {
  const factory = sql`${DEFAULT_RE20_SLA_POLICY[key]}::numeric`
  return sql`(CASE
    WHEN EXISTS (SELECT 1 FROM ${preventionIncidentRe20Workspaces} pw WHERE pw.incident_id = ${incident.id})
      THEN COALESCE((SELECT (pw.policy_snapshot->>${key}::text)::numeric FROM ${preventionIncidentRe20Workspaces} pw
        WHERE pw.incident_id = ${incident.id} LIMIT 1), ${factory})
    ELSE COALESCE((SELECT (pg.policy->>${key}::text)::numeric FROM ${preventionIncidentRe20Policy} pg WHERE pg.id = 'default' LIMIT 1), ${factory})
  END)`
}

/** Cuándo se completó la tarea en el expediente (NULL si no está completada o no trae una fecha ISO). */
function taskCompletedAt(taskId: string): SQL {
  return sql`(SELECT CASE WHEN t.task->>'completedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' THEN (t.task->>'completedAt')::timestamptz END
    FROM ${preventionIncidentRe20Workspaces} w, jsonb_array_elements(${tasksOfWorkspace}) AS t(task)
    WHERE w.incident_id = ${incident.id} AND t.task->>'id' = ${taskId} AND t.task->>'status' = 'completed' LIMIT 1)`
}

/** Cuándo se aprobó la calidad por última vez (la que cuenta para el plazo de la difusión). */
const latestApprovalAt = sql`(SELECT MAX(r.reviewed_at) FROM ${preventionIncidentRe20QualityReviews} r
  WHERE r.incident_id = ${incident.id} AND r.decision IN ('approved', 'approved_with_observations'))`

/**
 * El vencimiento de cada paso, el mismo que calcula el expediente (`calculateRe20Deadlines`):
 * - preliminar: horas desde que ocurrió el evento;
 * - declaraciones: las de testigos cuentan desde el evento; con ellas hechas, la entrevista cuenta desde el preliminar;
 * - investigación: horas desde el preliminar;
 * - difusión: horas desde la aprobación de la calidad.
 * La calidad, el triage y el seguimiento no tienen plazo de política: quedan sin fecha.
 */
const DUE = {
  preliminar: plusHours(sql`${incident.occurredAt}`, policyHours("preliminaryHours")),
  declaraciones: sql`(CASE WHEN NOT ${taskDone("witness_statements")}
    THEN ${plusHours(sql`${incident.occurredAt}`, policyHours("witnessStatementsHours"))}
    ELSE ${plusHours(taskCompletedAt("preliminary_report"), policyHours("injuredInterviewHours"))} END)`,
  investigacion: plusHours(taskCompletedAt("preliminary_report"), policyHours("definitiveHours")),
  difusion: plusHours(latestApprovalAt, policyHours("diffusionHours")),
}

type Step = {
  action: string; title: string; status: string; cta: string; stage?: string; where: SQL; priority?: SQL
  /** Plazo del paso (un instante): la fila muestra su día de Chile. Sin él, «Sin fecha». */
  due?: SQL
  /** D17: la difusión y el seguimiento se registran DESPUÉS del cierre (etapas 6 y 7); las demás excluyen cerrados. */
  afterClose?: boolean
}

/** Un paso del expediente: una fila por evento abierto que lo tiene pendiente. */
function stepBranch(inScope: (column: AnyPgColumn) => SQL, step: Step): OperationalSourceBranch {
  return {
    module: "incidentes",
    query: sql`
      SELECT 'incident'::text AS source_type, ${incident.id} AS source_id, ${step.action}::text AS action_key,
        'incidentes'::text AS module, ${incident.code} AS code, CONCAT(${step.title}::text, ' ', ${incident.code}) AS title,
        ${incident.location} AS subtitle, ${incident.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
        ${step.action}::text AS status, ${step.status}::text AS status_label,
        ${step.priority ?? sql`CASE WHEN ${serious} THEN 'critical' ELSE 'high' END`} AS priority,
        false AS blocked, ${incident.knownAt}::text AS created_at, ${step.due ? chileDate(step.due) : sql`NULL::text`} AS source_due_at,
        NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
        CONCAT('/prevencion/incidentes/', ${incident.id}, ${step.stage ? `?etapa=${step.stage}` : ""}::text) AS href,
        ${step.cta}::text AS cta_label
      FROM ${incident}
      INNER JOIN ${worksites} ON ${worksites.id} = ${incident.worksiteId}
      WHERE ${inScope(incident.worksiteId)} AND ${step.afterClose ? sql`true` : sql`${incident.status} <> 'closed'`} AND ${step.where}
    `,
  }
}

export function incidentsSourceBranches(
  session: Session,
  inScope: (column: AnyPgColumn) => SQL,
): OperationalSourceBranch[] {
  const permissions = session.user.permissions
  const me = session.user.id
  const branches: OperationalSourceBranch[] = []

  if (canActOnQueueSource(permissions, "incident_triage")) {
    branches.push(stepBranch(inScope, {
      action: "triage", title: "Clasificar", status: "Sin clasificar", cta: "Clasificar evento",
      where: sql`${incident.status} = 'reported'`,
    }))
  }

  if (canActOnQueueSource(permissions, "incident_work")) {
    // F106: el integrante sólo del comité no recibe el preliminar ni la investigación; sí la difusión y el seguimiento (etapa 7).
    // Sin el rol `cphs` en la sesión no hay nada que consultar. Con él, la regla se resuelve en la misma consulta de la fila.
    const notCommitteeOnly: SQL = (session.user.roles ?? []).includes("cphs") ? sql`NOT ${committeeOnlyUserSql(me)}` : sql`true`
    // Etapas 1, 4, 6 y 7 del expediente. La investigación espera al preliminar: sus plazos cuentan desde él.
    const steps: Step[] = [
      {
        action: "preliminar", stage: "preliminar", title: "Informe preliminar de", status: "Preliminar pendiente",
        cta: "Completar preliminar", where: anyPending(["notify", "preliminary_report"]), due: DUE.preliminar,
      },
      {
        action: "investigacion", stage: "investigacion", title: "Investigar", status: "Investigación pendiente",
        cta: "Investigar", where: sql`${taskDone("preliminary_report")} AND ${anyPending(["definitive_report"])}`,
        due: DUE.investigacion,
      },
      // La difusión se prepara cuando la calidad aprobó el informe y nadie la ha marcado todavía.
      {
        action: "difusion", stage: "difusion", title: "Difundir lo aprendido de", status: "Difusión pendiente",
        cta: "Preparar difusión", afterClose: true, due: DUE.difusion,
        where: sql`${latestReviewApproves} AND ${anyPending(["diffusion"])} AND NOT EXISTS (
          SELECT 1 FROM ${preventionIncidentShiftDiffusions} d WHERE d.incident_id = ${incident.id})`,
      },
      {
        action: "seguimiento", stage: "seguimiento", title: "Seguimiento de", status: "Seguimiento pendiente",
        cta: "Registrar seguimiento", afterClose: true,
        where: sql`${taskDone("definitive_report")} AND ${anyPending(["accident_followup", "effectiveness_verification"])}`,
      },
    ]
    for (const step of steps) {
      branches.push(stepBranch(inScope, COMMITTEE_ONLY_SKIPPED_ACTIONS.includes(step.action)
        ? { ...step, where: sql`(${step.where}) AND ${notCommitteeOnly}` }
        : step))
    }
  }

  if (canActOnQueueSource(permissions, "incident_declarations")) {
    // Etapa 2 del expediente: las declaraciones y la entrevista identifican a personas y se abren con datos reservados
    // (F90). Quien investiga sin poder abrirlos no recibe esta fila: es la que le abre un velo.
    branches.push(stepBranch(inScope, {
      action: "declaraciones", stage: "declaraciones", title: "Declaraciones de", status: "Declaraciones pendientes",
      cta: "Tomar declaraciones", where: anyPending(["witness_statements", "injured_interview"]), due: DUE.declaraciones,
    }))
  }

  if (canActOnQueueSource(permissions, "incident_meeting")) {
    branches.push(stepBranch(inScope, {
      action: "reunion", stage: "seguimiento", title: "Reunión post accidente de", status: "Reunión pendiente",
      cta: "Registrar reunión", where: sql`${taskDone("definitive_report")} AND ${anyPending(["post_accident_meeting"])}`,
    }))
  }

  if (canActOnQueueSource(permissions, "incident_quality")) {
    // Quien investigó o modificó el expediente no revisa su propia calidad (`reviewPreventionIncidentRe20Quality`).
    branches.push(stepBranch(inScope, {
      action: "calidad", stage: "calidad", title: "Revisar la calidad de", status: "Revisión de calidad pendiente",
      cta: "Revisar calidad",
      where: sql`${taskDone("definitive_report")} AND ${anyPending(["quality_review"])} AND NOT ${latestReviewApproves}
        AND NOT EXISTS (
          SELECT 1 FROM ${preventionIncidentRe20Workspaces} w
          WHERE w.incident_id = ${incident.id} AND (
            w.updated_by_user_id = ${me}
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w.data->'team') = 'array' THEN w.data->'team' ELSE '[]'::jsonb END) AS m(member)
              WHERE m.member->>'userId' = ${me}
            )
          ))`,
    }))
  }

  if (canActOnQueueSource(permissions, "incident_notify")) {
    // Carriles legales (DIAT, DIEP, DT, SEREMI, mandante). La autorización de reinicio tiene su propio permiso. La DIAT y
    // la DIEP se preparan en la etapa tras el velo de datos reservados (F90): sin `view_sensitive` no se ofrecen.
    const lane = preventionIncidentNotifications
    const openedByMe = canActOnQueueSource(permissions, "incident_diat")
      ? sql`true`
      : sql`${lane.notificationType} NOT IN ('diat', 'diep')`
    branches.push({
      module: "incidentes",
      query: sql`
        SELECT 'incident_notice'::text AS source_type, ${lane.id} AS source_id, 'notify'::text AS action_key,
          'incidentes'::text AS module, ${incident.code} AS code,
          CONCAT(CASE ${lane.notificationType} WHEN 'diat' THEN 'Registrar la DIAT de ' WHEN 'diep' THEN 'Registrar la DIEP de '
            WHEN 'fatal_dt' THEN 'Avisar a la Inspección del Trabajo por ' WHEN 'fatal_seremi' THEN 'Avisar a la SEREMI de Salud por '
            ELSE 'Registrar el aviso al mandante de ' END, ${incident.code}) AS title,
          ${incident.location} AS subtitle, ${incident.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
          ${lane.status} AS status, CASE WHEN ${lane.status} = 'overdue' THEN 'Atrasado' ELSE 'Por registrar' END AS status_label,
          CASE WHEN ${lane.status} = 'overdue' OR ${serious} THEN 'critical' ELSE 'high' END AS priority,
          false AS blocked, ${incident.knownAt}::text AS created_at,
          CASE WHEN ${lane.notificationType} IN ('diat', 'diep') THEN ${chileDate(sql`${lane.deadlineAt}`)} END AS source_due_at,
          ${lane.responsibleUserId} AS native_assignee_user_id,
          (SELECT u.name FROM users u WHERE u.id = ${lane.responsibleUserId} LIMIT 1) AS native_assignee_name,
          CONCAT('/prevencion/incidentes/', ${incident.id}, '?etapa=diat') AS href, 'Registrar aviso'::text AS cta_label
        FROM ${lane}
        INNER JOIN ${incident} ON ${incident.id} = ${lane.incidentId}
        INNER JOIN ${worksites} ON ${worksites.id} = ${incident.worksiteId}
        WHERE ${inScope(incident.worksiteId)} AND ${incident.status} <> 'closed'
          AND ${lane.status} IN ('pending', 'overdue') AND ${lane.notificationType} <> 'restart_authorization'
          AND ${openedByMe}
      `,
    })
  }

  if (canActOnQueueSource(permissions, "incident_diffuse")) {
    // La difusión marcada la confirma OTRA persona (`confirmIncidentDiffusion`), también con el incidente ya cerrado (D17).
    const diffusion = preventionIncidentShiftDiffusions
    branches.push({
      module: "incidentes",
      query: sql`
        SELECT 'incident_diffusion'::text AS source_type, ${diffusion.id} AS source_id, 'diffuse'::text AS action_key,
          'incidentes'::text AS module, ${incident.code} AS code, CONCAT('Confirmar la difusión de ', ${incident.code}) AS title,
          ${incident.location} AS subtitle, ${incident.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
          ${diffusion.status} AS status, 'Por confirmar'::text AS status_label, 'high'::text AS priority,
          false AS blocked, ${diffusion.markedAt}::text AS created_at, NULL::text AS source_due_at,
          NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
          CONCAT('/prevencion/incidentes/', ${incident.id}, '?etapa=difusion') AS href, 'Confirmar difusión'::text AS cta_label
        FROM ${diffusion}
        INNER JOIN ${incident} ON ${incident.id} = ${diffusion.incidentId}
        INNER JOIN ${worksites} ON ${worksites.id} = ${incident.worksiteId}
        WHERE ${inScope(incident.worksiteId)}
          AND ${diffusion.status} = 'pending_confirmation' AND ${diffusion.markedByUserId} <> ${me}
      `,
    })
  }

  return branches
}
