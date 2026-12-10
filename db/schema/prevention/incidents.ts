import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { relations, sql } from "drizzle-orm"
import { users } from "../users"
import { workers, worksites } from "../worksites"

export const preventionIncidents = pgTable("prevention_incidents", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  /* Código aleatorio previo a la serie correlativa `EV-AAAA-NNNN`, renumerado en
   * 2026-11. Se conserva porque ya fue citado en notificaciones, tareas CAPA y
   * documentos generados: esos textos son históricos y no se reescriben, y esta
   * columna es lo que vincula el código viejo con el vigente. */
  legacyCode: text("legacy_code"),
  clientSubmissionId: text("client_submission_id").notNull().unique(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  companyName: text("company_name").notNull(),
  companyTaxId: text("company_tax_id"),
  eventType: text("event_type").notNull(),
  status: text("status").notNull().default("reported"),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "string" }).notNull(),
  knownAt: timestamp("known_at", { withTimezone: true, mode: "string" }).notNull(),
  location: text("location").notNull(),
  initialNarrative: text("initial_narrative").notNull(),
  reportedByUserId: text("reported_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  processName: text("process_name"),
  taskName: text("task_name"),
  shiftName: text("shift_name"),
  vehicleReference: text("vehicle_reference"),
  equipmentReference: text("equipment_reference"),
  wasteReference: text("waste_reference"),
  substanceReference: text("substance_reference"),
  actualSeverity: text("actual_severity").notNull().default("none"),
  potentialSeverity: text("potential_severity").notNull().default("low"),
  immediateMeasures: text("immediate_measures"),
  operationsSuspended: boolean("operations_suspended").notNull().default(false),
  /* Cuándo y quién suspendió la faena (art. 76 Ley 16.744). El booleano solo no
   * permite probar que la suspensión fue inmediata (INC-23). Nulos en eventos
   * anteriores a 2026-12: no se inventa la hora. */
  suspendedAt: timestamp("suspended_at", { withTimezone: true, mode: "string" }),
  suspendedByUserId: text("suspended_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  suspendedByName: text("suspended_by_name"),
  evacuated: boolean("evacuated").notNull().default(false),
  isFatalOrSerious: boolean("is_fatal_or_serious").notNull().default(false),
  /* Criterios de accidente grave del Compendio SUSESO marcados al reportar
   * (INC-02): caída de más de 1,8 m, rescate o reanimación, amputación,
   * condición hiperbárica, afectación masiva o «no lo sé». Forma en
   * `SeriousCriteria` (`lib/prevention/incidents.ts`). Basta uno para que el
   * evento se trate como grave aunque no haya lesión aparente. */
  seriousCriteria: jsonb("serious_criteria"),
  source: text("source").notNull().default("platform"),
  version: integer("version").notNull().default(1),
  triagedAt: timestamp("triaged_at", { withTimezone: true, mode: "string" }),
  triagedByUserId: text("triaged_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  closedAt: timestamp("closed_at", { withTimezone: true, mode: "string" }),
  closedByUserId: text("closed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  closureReason: text("closure_reason"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_incidents_worksite_status_idx").on(table.worksiteId, table.status),
  index("prevention_incidents_occurred_idx").on(table.occurredAt),
  index("prevention_incidents_known_idx").on(table.knownAt),
  check("prevention_incident_type_valid", sql`${table.eventType} IN ('dangerous_incident', 'work_accident', 'commute_accident', 'suspected_occupational_disease', 'material_damage', 'environmental_spill', 'vehicle_event', 'contractor_or_third_party')`),
  check("prevention_incident_status_valid", sql`${table.status} IN ('reported', 'triage', 'immediate_measures', 'under_investigation', 'pending_capa', 'pending_verification', 'closed')`),
  check("prevention_incident_actual_severity_valid", sql`${table.actualSeverity} IN ('none', 'minor', 'medical_treatment', 'lost_time', 'serious', 'fatal')`),
  check("prevention_incident_potential_severity_valid", sql`${table.potentialSeverity} IN ('low', 'medium', 'high', 'critical', 'fatal')`),
  check("prevention_incident_source_valid", sql`${table.source} IN ('platform', 'offline_sync')`),
  check("prevention_incident_version_positive", sql`${table.version} >= 1`),
  check("prevention_incident_times_consistent", sql`${table.knownAt} >= ${table.occurredAt}`),
])

export const preventionIncidentPeople = pgTable("prevention_incident_people", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  workerId: text("worker_id").references(() => workers.id, { onDelete: "restrict" }),
  displayLabel: text("display_label").notNull(),
  employerName: text("employer_name").notNull(),
  sex: text("sex"),
  /** INC-05 (Tanda 3): cargo tal como estaba al registrar a la persona. */
  positionSnapshot: text("position_snapshot"),
  /** INC-05: antigüedad en meses al momento del evento (contrato Talana o alta). */
  seniorityMonths: integer("seniority_months"),
  relationshipType: text("relationship_type").notNull(),
  absenceAtLeastNormalShift: boolean("absence_at_least_normal_shift").notNull().default(false),
  absenceDays: integer("absence_days").notNull().default(0),
  chargeDays: integer("charge_days").notNull().default(0),
  /**
   * Cómo se atribuyen los días perdidos a los períodos del indicador.
   *
   * `periods`: hay fechas reales en `prevention_incident_absence_periods` y los
   * días se reparten por el mes en que efectivamente hubo incapacidad — que es
   * lo que exige el DS 44, sobre todo para la gravedad, que es semestral.
   * `legacy_unallocated`: registro antiguo del que sólo se conoce el total.
   * Conserva el algoritmo histórico (todo al mes de ocurrencia) porque no hay
   * información para distribuirlo, y queda explícito que es dato heredado: no
   * se inventan fechas.
   */
  absenceAllocation: text("absence_allocation").notNull().default("legacy_unallocated"),
  administratorQualification: text("administrator_qualification"),
  indicatorInclusionStatus: text("indicator_inclusion_status").notNull().default("pending"),
  indicatorInclusionReason: text("indicator_inclusion_reason"),
  indicatorClassifiedByUserId: text("indicator_classified_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  indicatorClassifiedAt: timestamp("indicator_classified_at", { withTimezone: true, mode: "string" }),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_incident_people_incident_idx").on(table.incidentId),
  index("prevention_incident_people_worker_idx").on(table.workerId),
  check("prevention_incident_person_sex_valid", sql`${table.sex} IS NULL OR ${table.sex} IN ('male', 'female', 'other')`),
  check("prevention_incident_person_relationship_valid", sql`${table.relationshipType} IN ('employee', 'contractor', 'subcontractor', 'visitor', 'third_party')`),
  check("prevention_incident_person_days_nonnegative", sql`${table.absenceDays} >= 0 AND ${table.chargeDays} >= 0`),
  check("prevention_incident_person_indicator_status_valid", sql`${table.indicatorInclusionStatus} IN ('pending', 'included', 'excluded')`),
  check("prevention_incident_person_indicator_classification_consistent", sql`${table.indicatorInclusionStatus} = 'pending' OR (${table.indicatorInclusionReason} IS NOT NULL AND ${table.indicatorClassifiedByUserId} IS NOT NULL AND ${table.indicatorClassifiedAt} IS NOT NULL)`),
  check("prevention_incident_person_version_positive", sql`${table.version} >= 1`),
  check("prevention_incident_person_absence_allocation_valid", sql`${table.absenceAllocation} IN ('periods', 'legacy_unallocated')`),
])

/**
 * Períodos efectivos de incapacidad laboral de una persona accidentada.
 *
 * El total en `absence_days` no basta: el DS 44 atribuye los días perdidos al
 * período en que existió la incapacidad, y la gravedad se calcula por semestre.
 * Un accidente del 25 de junio con 45 días de reposo cargaba los 45 al primer
 * semestre y dejaba el segundo en cero.
 *
 * Es una tabla y no dos columnas porque el reposo se prolonga: una licencia
 * inicial y sus extensiones son períodos sucesivos del mismo caso.
 * `end_date` nulo = reposo vigente.
 */
export const preventionIncidentAbsencePeriods = pgTable("prevention_incident_absence_periods", {
  id: text("id").primaryKey(),
  personId: text("person_id").notNull().references(() => preventionIncidentPeople.id, { onDelete: "cascade" }),
  startDate: text("start_date").notNull(),
  endDate: text("end_date"),
  note: text("note"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_incident_absence_period_person_idx").on(table.personId, table.startDate),
  check("prevention_incident_absence_period_range_valid", sql`${table.endDate} IS NULL OR ${table.endDate} >= ${table.startDate}`),
])

export const preventionIncidentPersonSensitivePayloads = pgTable("prevention_incident_person_sensitive_payloads", {
  id: text("id").primaryKey(),
  personId: text("person_id").notNull().unique().references(() => preventionIncidentPeople.id, { onDelete: "cascade" }),
  encryptedPayload: text("encrypted_payload").notNull(),
  iv: text("iv").notNull(),
  authTag: text("auth_tag").notNull(),
  keyVersion: text("key_version").notNull(),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedByUserId: text("updated_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
})

export const preventionIncidentNotifications = pgTable("prevention_incident_notifications", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  notificationType: text("notification_type").notNull(),
  deadlineAt: timestamp("deadline_at", { withTimezone: true, mode: "string" }),
  status: text("status").notNull().default("pending"),
  administratorName: text("administrator_name"),
  responsibleUserId: text("responsible_user_id").references(() => users.id, { onDelete: "restrict" }),
  sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
  /* Cómo y entre quiénes se hizo el aviso (INC-04). `sent_at` es la hora real
   * del aviso, que puede ser anterior al registro; `registered_at` es cuándo se
   * anotó en la plataforma. */
  channel: text("channel"),
  notifiedByName: text("notified_by_name"),
  receivedByName: text("received_by_name"),
  registeredAt: timestamp("registered_at", { withTimezone: true, mode: "string" }),
  evidenceReference: text("evidence_reference"),
  evidenceChecksumSha256: text("evidence_checksum_sha256"),
  observations: text("observations"),
  escalatedAt: timestamp("escalated_at", { withTimezone: true, mode: "string" }),
  restartAuthorizedAt: timestamp("restart_authorized_at", { withTimezone: true, mode: "string" }),
  restartAuthorizedByUserId: text("restart_authorized_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  restartAuthorizationReason: text("restart_authorization_reason"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("prevention_incident_notification_type_unique").on(table.incidentId, table.notificationType),
  index("prevention_incident_notification_deadline_idx").on(table.deadlineAt, table.status),
  index("prevention_incident_notification_responsible_idx").on(table.responsibleUserId, table.status),
  check("prevention_incident_notification_type_valid", sql`${table.notificationType} IN ('diat', 'diep', 'fatal_dt', 'fatal_seremi', 'restart_authorization', 'mandante')`),
  check("prevention_incident_notification_channel_valid", sql`${table.channel} IS NULL OR ${table.channel} IN ('telefono', 'portal', 'correo', 'presencial', 'otro')`),
  check("prevention_incident_notification_status_valid", sql`${table.status} IN ('pending', 'sent', 'acknowledged', 'not_required', 'overdue', 'authorized')`),
  check("prevention_incident_notification_checksum_valid", sql`${table.evidenceChecksumSha256} IS NULL OR length(${table.evidenceChecksumSha256}) = 64`),
])

export const preventionIncidentInvestigations = pgTable("prevention_incident_investigations", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().unique().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("draft"),
  methodology: text("methodology").notNull(),
  team: jsonb("team").$type<Array<{ userId: string; role: string }>>().notNull().default([]),
  evidenceSummary: text("evidence_summary"),
  immediateCauses: jsonb("immediate_causes").$type<string[]>().notNull().default([]),
  basicCauses: jsonb("basic_causes").$type<string[]>().notNull().default([]),
  organizationalCauses: jsonb("organizational_causes").$type<string[]>().notNull().default([]),
  failedControls: jsonb("failed_controls").$type<string[]>().notNull().default([]),
  conclusions: text("conclusions"),
  preliminaryReportText: text("preliminary_report_text"),
  preliminaryReportAt: timestamp("preliminary_report_at", { withTimezone: true, mode: "string" }),
  definitiveReportSentAt: timestamp("definitive_report_sent_at", { withTimezone: true, mode: "string" }),
  riskProbability: integer("risk_probability"),
  riskConsequence: integer("risk_consequence"),
  riskLevel: text("risk_level"),
  interviewsEncrypted: text("interviews_encrypted"),
  interviewsIv: text("interviews_iv"),
  interviewsAuthTag: text("interviews_auth_tag"),
  interviewsKeyVersion: text("interviews_key_version"),
  miperUpdateRequired: boolean("miper_update_required").notNull().default(false),
  miperUpdatedAt: timestamp("miper_updated_at", { withTimezone: true, mode: "string" }),
  procedureUpdateRequired: boolean("procedure_update_required").notNull().default(false),
  procedureUpdatedAt: timestamp("procedure_updated_at", { withTimezone: true, mode: "string" }),
  trainingRequired: boolean("training_required").notNull().default(false),
  trainingCompletedAt: timestamp("training_completed_at", { withTimezone: true, mode: "string" }),
  startedByUserId: text("started_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).notNull(),
  completedByUserId: text("completed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  check("prevention_incident_investigation_status_valid", sql`${table.status} IN ('draft', 'in_progress', 'completed', 'reopened')`),
  check("prevention_incident_investigation_version_positive", sql`${table.version} >= 1`),
])

/* ── RE-20: Catálogo de Clasificación Taxonómica (~180 filas RE-20) ─────── */
export const preventionIncidentClassificationCatalog = pgTable("prevention_incident_classification_catalog", {
  id: text("id").primaryKey(),
  category: text("category").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  /** Orden del libro RE-20 (fila de la lista en «Clasificación»). */
  sortOrder: integer("sort_order").notNull().default(0),
  /** Relación agente → categoría (Clasificación columna K): `code` de la fila padre en `agent_category`. */
  parentCode: text("parent_code"),
}, (table) => [
  uniqueIndex("prevention_incident_classification_cat_code_unique").on(table.category, table.code),
  check("prevention_incident_classification_cat_valid", sql`${table.category} IN (
    'event_type', 'mutual_classification', 'potential_severity', 'mutual_status', 'situation', 'activity', 'accident_type', 'causal_agent', 'agent_category', 'source', 'body_zone', 'loss',
    'temperature', 'weather', 'shift_system', 'physical_conditions', 'causal_event_id', 'causal_relation', 'control_type', 'corrective_preventive', 'action_scope', 'priority',
    'action_status', 'effectiveness', 'residual_risk', 'evidence_type', 'declarant_quality', 'investigation_role', 'quality_result', 'review_result', 'cphs_decision',
    'yes_no', 'yes_no_unverified', 'yes_no_not_applicable', 'authorization_license', 'worker_sex', 'legacy_substandard_act', 'legacy_substandard_condition',
    'legacy_personal_factor', 'legacy_work_factor', 'legacy_root_cause', 'legacy_probability', 'legacy_severity', 'legacy_marital_status', 'legacy_incident_type'
  )`),
])

/* ── RE-20: Declaraciones y Entrevistas (Actividad 69 - SLA 24h) ────────── */
export const preventionIncidentStatements = pgTable("prevention_incident_statements", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  deponentName: text("deponent_name"),
  deponentRole: text("deponent_role"),
  statementText: text("statement_text"),
  encryptedPayload: text("encrypted_payload"),
  encryptedIv: text("encrypted_iv"),
  encryptedAuthTag: text("encrypted_auth_tag"),
  encryptedKeyVersion: text("encrypted_key_version"),
  signedAt: timestamp("signed_at", { withTimezone: true, mode: "string" }),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_incident_statements_incident_idx").on(table.incidentId),
  check("prevention_incident_statement_kind_valid", sql`${table.kind} IN ('involved', 'witness', 'cphs')`),
  check("prevention_incident_statement_payload_complete", sql`
    (${table.encryptedPayload} IS NULL AND ${table.encryptedIv} IS NULL AND ${table.encryptedAuthTag} IS NULL AND ${table.encryptedKeyVersion} IS NULL AND ${table.statementText} IS NOT NULL)
    OR (${table.encryptedPayload} IS NOT NULL AND ${table.encryptedIv} IS NOT NULL AND ${table.encryptedAuthTag} IS NOT NULL AND ${table.encryptedKeyVersion} IS NOT NULL AND ${table.statementText} IS NULL)
  `),
])

/* ── RE-20: Difusión ONE PAGE RE-20-06 (Actividad 78 - SLA 24h) ────────── */
export const preventionIncidentDiffusion = pgTable("prevention_incident_diffusion", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  onePageSummary: text("one_page_summary").notNull(),
  rootCauseText: text("root_cause_text").notNull(),
  actionPlanSummary: text("action_plan_summary").notNull(),
  diffusedAt: timestamp("diffused_at", { withTimezone: true, mode: "string" }).notNull(),
  evidenceRef: text("evidence_ref"),
  /** RE-20-06 C16:L23: causa / medida / responsable / plazo / estatus, generada desde las medidas del expediente. */
  measuresTable: jsonb("measures_table").$type<Array<{
    rootCauseId: string | null
    rootCause: string
    measure: string
    responsible: string | null
    dueAt: string | null
    status: string | null
  }>>().notNull().default([]),
  /** RE-20-06 D24: aprendizaje para otras faenas. */
  learning: text("learning"),
  /** Versión del expediente RE-20 desde la que se generó la tabla. */
  workspaceVersion: integer("workspace_version"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_incident_diffusion_incident_idx").on(table.incidentId),
])

/* ── RE-20: Seguimiento Quincenal de Medidas (Actividad 76) ──────────────── */
export const preventionIncidentFollowups = pgTable("prevention_incident_followups", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  followupDate: text("followup_date").notNull(),
  note: text("note").notNull(),
  status: text("status").notNull().default("completed"),
  evidenceRef: text("evidence_ref"),
  /** RE-20-08 (accidente) / RE-20-09 (daño). */
  kind: text("kind").notNull().default("accident"),
  /** ID de la medida del expediente RE-20 a la que se da seguimiento. */
  measureId: text("measure_id"),
  rootCauseId: text("root_cause_id"),
  controlType: text("control_type"),
  verifierUserId: text("verifier_user_id").references(() => users.id, { onDelete: "restrict" }),
  verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }),
  residualRisk: text("residual_risk"),
  /** Estado triple: implementada (hay evidencia de ejecución) ⊂ verificada (otra persona lo confirma) ⊂ eficaz. */
  implementedAt: timestamp("implemented_at", { withTimezone: true, mode: "string" }),
  verified: boolean("verified").notNull().default(false),
  effective: boolean("effective").notNull().default(false),
  lostDays: integer("lost_days"),
  lossDescription: text("loss_description"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_incident_followups_incident_idx").on(table.incidentId),
  check("prevention_incident_followup_kind_valid", sql`${table.kind} IN ('accident', 'damage')`),
  check("prevention_incident_followup_triple_state", sql`
    (${table.effective} = false OR ${table.verified} = true)
    AND (${table.verified} = false OR ${table.implementedAt} IS NOT NULL)
  `),
])

/* ── RE-20: Difusiones en turnos (Act. 71) y de medidas correctivas (Act. 75) ──
 * Doble confirmación: la prevencionista de faena marca la difusión como
 * completada y el supervisor de faena la confirma. La auto-acreditación PDTP
 * ocurre recién al confirmar. */
export const preventionIncidentShiftDiffusions = pgTable("prevention_incident_shift_diffusions", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  summary: text("summary").notNull(),
  evidenceRef: text("evidence_ref"),
  status: text("status").notNull().default("pending_confirmation"),
  markedByUserId: text("marked_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  markedAt: timestamp("marked_at", { withTimezone: true, mode: "string" }).notNull(),
  confirmedByUserId: text("confirmed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_incident_shift_diffusions_incident_idx").on(table.incidentId),
  check("prevention_incident_shift_diffusion_kind_valid", sql`${table.kind} IN ('shift', 'corrective_measures')`),
  check("prevention_incident_shift_diffusion_status_valid", sql`${table.status} IN ('pending_confirmation', 'confirmed')`),
])

export const preventionIncidentEvidence = pgTable("prevention_incident_evidence", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  investigationId: text("investigation_id").references(() => preventionIncidentInvestigations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  reference: text("reference").notNull(),
  description: text("description"),
  checksumSha256: text("checksum_sha256"),
  isSensitive: boolean("is_sensitive").notNull().default(false),
  capturedAt: timestamp("captured_at", { withTimezone: true, mode: "string" }),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_incident_evidence_incident_idx").on(table.incidentId, table.createdAt),
  check("prevention_incident_evidence_kind_valid", sql`${table.kind} IN ('document', 'photo', 'video', 'interview', 'diagram', 'external_reference', 'note')`),
  check("prevention_incident_evidence_checksum_valid", sql`${table.checksumSha256} IS NULL OR length(${table.checksumSha256}) = 64`),
])

export const preventionIncidentHistory = pgTable("prevention_incident_history", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id").notNull().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  changeType: text("change_type").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  reason: text("reason"),
  changeSet: jsonb("change_set").$type<Record<string, unknown>>(),
  actorUserId: text("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_incident_history_incident_idx").on(table.incidentId, table.createdAt),
  check("prevention_incident_history_type_valid", sql`${table.changeType} IN ('reported', 'status', 'triage', 'immediate_measures', 'person', 'notification', 'investigation', 'evidence', 'capa', 'restart', 'closure', 'import', 'correction')`),
])



export const preventionIncidentsRelations = relations(preventionIncidents, ({ one, many }) => ({
  worksite: one(worksites, { fields: [preventionIncidents.worksiteId], references: [worksites.id] }),
  reporter: one(users, { fields: [preventionIncidents.reportedByUserId], references: [users.id], relationName: "preventionIncidentReporter" }),
  people: many(preventionIncidentPeople),
  notifications: many(preventionIncidentNotifications),
  investigation: one(preventionIncidentInvestigations, { fields: [preventionIncidents.id], references: [preventionIncidentInvestigations.incidentId] }),
  evidence: many(preventionIncidentEvidence),
  history: many(preventionIncidentHistory),
}))

export const preventionIncidentPeopleRelations = relations(preventionIncidentPeople, ({ one }) => ({
  incident: one(preventionIncidents, { fields: [preventionIncidentPeople.incidentId], references: [preventionIncidents.id] }),
  worker: one(workers, { fields: [preventionIncidentPeople.workerId], references: [workers.id] }),
  sensitivePayload: one(preventionIncidentPersonSensitivePayloads, { fields: [preventionIncidentPeople.id], references: [preventionIncidentPersonSensitivePayloads.personId] }),
}))

export const preventionIncidentNotificationsRelations = relations(preventionIncidentNotifications, ({ one }) => ({
  incident: one(preventionIncidents, { fields: [preventionIncidentNotifications.incidentId], references: [preventionIncidents.id] }),
  responsible: one(users, { fields: [preventionIncidentNotifications.responsibleUserId], references: [users.id] }),
}))

export const preventionIncidentInvestigationsRelations = relations(preventionIncidentInvestigations, ({ one, many }) => ({
  incident: one(preventionIncidents, { fields: [preventionIncidentInvestigations.incidentId], references: [preventionIncidents.id] }),
  evidence: many(preventionIncidentEvidence),
}))

export const preventionIncidentEvidenceRelations = relations(preventionIncidentEvidence, ({ one }) => ({
  incident: one(preventionIncidents, { fields: [preventionIncidentEvidence.incidentId], references: [preventionIncidents.id] }),
  investigation: one(preventionIncidentInvestigations, { fields: [preventionIncidentEvidence.investigationId], references: [preventionIncidentInvestigations.id] }),
}))

export const preventionIncidentHistoryRelations = relations(preventionIncidentHistory, ({ one }) => ({
  incident: one(preventionIncidents, { fields: [preventionIncidentHistory.incidentId], references: [preventionIncidents.id] }),
  actor: one(users, { fields: [preventionIncidentHistory.actorUserId], references: [users.id] }),
}))



export type PreventionIncident = typeof preventionIncidents.$inferSelect
export type PreventionIncidentPerson = typeof preventionIncidentPeople.$inferSelect
export type PreventionIncidentNotification = typeof preventionIncidentNotifications.$inferSelect
export type PreventionIncidentInvestigation = typeof preventionIncidentInvestigations.$inferSelect

/**
 * INC-001 (auditoría 2026-09-14) — El canal de reporte del trabajador.
 *
 * Reportar un incidente exigía `prevention:incidents:report`, concedido sólo a
 * roles internos: un trabajador que presenciaba un cuasi accidente dependía de
 * que un mando lo registrara. No había ruta pública ni vía anónima, y el
 * sistema de gestión exige que las personas puedan comunicar peligros e
 * incidentes.
 *
 * Esta tabla es el **buzón**, no el expediente: un reporte no es todavía un
 * incidente. Quien tiene el permiso lo tría y, si corresponde, abre el
 * incidente formal —que sigue teniendo todos sus controles intactos—.
 *
 * **La vía anónima es anónima de verdad.** La fila no guarda usuario, sesión,
 * IP, user agent ni ninguna huella que permita volver al denunciante, y la
 * acción pública tampoco los audita: la cuota por IP se consume en memoria
 * para frenar el abuso, pero no se escribe en ninguna parte junto al reporte.
 * Un canal de denuncia rastreable no es un canal de denuncia. Cuando el
 * reporte NO es anónimo, el contacto lo escribe la persona a mano y es el
 * único vínculo, porque decidió darlo.
 */
export const preventionIncidentPublicReports = pgTable("prevention_incident_public_reports", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  /** Código aleatorio previo a la serie correlativa `RPT-AAAA-NNNN`, renumerado en
   *  2026-11. Quien reportó sin identificarse sólo tiene este código como acuse,
   *  así que el buzón lo sigue encontrando por él. */
  legacyCode: text("legacy_code"),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  /** Qué se está reportando; el triage decide después si es un incidente. */
  category: text("category").notNull(),
  occurredAt: text("occurred_at").notNull(),
  location: text("location").notNull(),
  narrative: text("narrative").notNull(),
  isAnonymous: boolean("is_anonymous").notNull().default(true),
  /** Sólo cuando la persona decide identificarse. Texto libre: no se cruza con `workers`. */
  reporterName: text("reporter_name"),
  reporterContact: text("reporter_contact"),
  status: text("status").notNull().default("pending"),
  /*
   * Estas dos claves foráneas se declaran abajo con nombre propio: el que
   * drizzle deriva del nombre de la tabla pasa de 63 caracteres y Postgres lo
   * trunca en silencio, así que un `DROP CONSTRAINT "<nombre largo>"` generado
   * más adelante falla en el despliegue. `verify-migration-chain.mjs` lo vigila.
   */
  triagedByUserId: text("triaged_by_user_id"),
  triagedAt: timestamp("triaged_at", { withTimezone: true, mode: "string" }),
  triageNotes: text("triage_notes"),
  /** El incidente formal que salió de este reporte, si el triage abrió uno. */
  incidentId: text("incident_id"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.triagedByUserId], foreignColumns: [users.id],
    name: "prevention_incident_public_reports_triaged_by_fk",
  }).onDelete("restrict"),
  foreignKey({
    columns: [table.incidentId], foreignColumns: [preventionIncidents.id],
    name: "prevention_incident_public_reports_incident_fk",
  }).onDelete("set null"),
  index("prevention_incident_public_reports_status_idx").on(table.status, table.createdAt),
  index("prevention_incident_public_reports_worksite_idx").on(table.worksiteId, table.createdAt),
  check("prevention_incident_public_report_category_valid", sql`${table.category} IN ('cuasi_accidente', 'condicion_insegura', 'acto_inseguro', 'accidente', 'otro')`),
  check("prevention_incident_public_report_status_valid", sql`${table.status} IN ('pending', 'triaged', 'discarded')`),
  /**
   * La garantía del anonimato, escrita en la base: un reporte anónimo no puede
   * llevar nombre ni contacto. Si alguna pantalla futura intenta rellenarlos
   * "por comodidad", el insert falla en vez de romper la promesa en silencio.
   */
  check("prevention_incident_public_report_anonymous_has_no_identity", sql`
    ${table.isAnonymous} = false
    OR (${table.reporterName} IS NULL AND ${table.reporterContact} IS NULL)
  `),
  check("prevention_incident_public_report_triage_consistent", sql`
    (${table.status} = 'pending' AND ${table.triagedAt} IS NULL AND ${table.triagedByUserId} IS NULL)
    OR (${table.status} <> 'pending' AND ${table.triagedAt} IS NOT NULL AND ${table.triagedByUserId} IS NOT NULL)
  `),
])

export const preventionIncidentPublicReportsRelations = relations(preventionIncidentPublicReports, ({ one }) => ({
  worksite: one(worksites, { fields: [preventionIncidentPublicReports.worksiteId], references: [worksites.id] }),
  incident: one(preventionIncidents, { fields: [preventionIncidentPublicReports.incidentId], references: [preventionIncidents.id] }),
  triagedBy: one(users, { fields: [preventionIncidentPublicReports.triagedByUserId], references: [users.id] }),
}))

export type PreventionIncidentPublicReport = typeof preventionIncidentPublicReports.$inferSelect
