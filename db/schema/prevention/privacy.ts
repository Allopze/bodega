import { relations, sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, integer, jsonb, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { pgTable } from "drizzle-orm/pg-core"
import { users } from "../users"
import { workers, worksites } from "../worksites"
import { sstDocuments, sstDocumentVersions } from "./library"

export const preventionHealthRecords = pgTable("prevention_health_records", {
  id:                  text("id").primaryKey(),
  workerId:            text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  worksiteId:          text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  recordType:          text("record_type").notNull(),
  status:              text("status").notNull().default("vigente"),
  fitnessStatus:       text("fitness_status").notNull().default("pendiente"),
  restrictionsSummary:text("restrictions_summary"),
  validFrom:           text("valid_from"),
  validUntil:          text("valid_until"),
  issuerName:          text("issuer_name"),
  providerName:        text("provider_name"),
  createdByUserId:     text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:           timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:           timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_health_worker_status_idx").on(table.workerId, table.status),
  index("prevention_health_worksite_status_idx").on(table.worksiteId, table.status),
  index("prevention_health_valid_until_idx").on(table.validUntil),
  check("prevention_health_record_type_valid", sql`${table.recordType} IN ('aptitud', 'vigilancia', 'examen_ocupacional', 'evaluacion_exposicion')`),
  check("prevention_health_status_valid", sql`${table.status} IN ('borrador', 'vigente', 'reemplazado', 'archivado')`),
  check("prevention_health_fitness_valid", sql`${table.fitnessStatus} IN ('pendiente', 'apto', 'apto_con_restricciones', 'no_apto')`),
])

export const preventionHealthClinicalPayloads = pgTable("prevention_health_clinical_payloads", {
  id:              text("id").primaryKey(),
  healthRecordId:  text("health_record_id").notNull().references(() => preventionHealthRecords.id, { onDelete: "cascade" }),
  encryptedPayload:text("encrypted_payload").notNull(),
  iv:              text("iv").notNull(),
  authTag:         text("auth_tag").notNull(),
  keyVersion:      text("key_version").notNull(),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("prevention_health_clinical_record_unique").on(table.healthRecordId),
])

export const preventionReservedCases = pgTable("prevention_reserved_cases", {
  id:              text("id").primaryKey(),
  code:            text("code").notNull().unique(),
  worksiteId:      text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  category:        text("category").notNull(),
  status:          text("status").notNull().default("abierto"),
  encryptedPayload:text("encrypted_payload").notNull(),
  iv:              text("iv").notNull(),
  authTag:         text("auth_tag").notNull(),
  keyVersion:      text("key_version").notNull(),
  /*
   * Plazos y etapas en claro (Ley Karin, arts. 211-A y 211-C CT): el contenido
   * sigue cifrado, pero la lista y las alertas necesitan saber qué vence sin
   * descifrar nada. Ningún dato de personas vive aquí.
   */
  receivedAt:           timestamp("received_at", { withTimezone: true, mode: "string" }),
  channel:              text("channel"),
  derivationDueAt:      timestamp("derivation_due_at", { withTimezone: true, mode: "string" }),
  derivedToDtAt:        timestamp("derived_to_dt_at", { withTimezone: true, mode: "string" }),
  investigationDueAt:   timestamp("investigation_due_at", { withTimezone: true, mode: "string" }),
  /** Tanda 3: cuándo empezó la investigación interna («Registrar inicio»). */
  investigationStartedAt: timestamp("investigation_started_at", { withTimezone: true, mode: "string" }),
  reportSentToDtAt:     timestamp("report_sent_to_dt_at", { withTimezone: true, mode: "string" }),
  protectiveMeasuresAt: timestamp("protective_measures_at", { withTimezone: true, mode: "string" }),
  closedAt:             timestamp("closed_at", { withTimezone: true, mode: "string" }),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_reserved_case_worksite_status_idx").on(table.worksiteId, table.status),
  index("prevention_reserved_case_investigation_due_idx").on(table.investigationDueAt),
  check("prevention_reserved_case_channel_valid", sql`${table.channel} IS NULL OR ${table.channel} IN ('presencial', 'correo', 'formulario', 'telefono', 'otro')`),
  check("prevention_reserved_case_category_valid", sql`${table.category} IN ('ley_karin', 'denuncia_reservada', 'investigacion_interna')`),
  check("prevention_reserved_case_status_valid", sql`${table.status} IN ('abierto', 'en_investigacion', 'cerrado', 'archivado')`),
])

/**
 * Difusión semestral de los canales de denuncia (art. 211-A CT). Es un acto de
 * la empresa, no de una faena: una fila por semestre.
 */
export const preventionKarinChannelNotices = pgTable("prevention_karin_channel_notices", {
  id:              text("id").primaryKey(),
  period:          text("period").notNull(),
  noticedOn:       text("noticed_on").notNull(),
  medium:          text("medium").notNull(),
  evidencePath:    text("evidence_path"),
  notes:           text("notes"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_karin_channel_notices_period_unique").on(table.period),
  check("prevention_karin_channel_notices_period_valid", sql`${table.period} ~ '^[0-9]{4}-S[12]$'`),
  check("prevention_karin_channel_notices_medium_valid", sql`${table.medium} IN ('correo', 'intranet', 'diario_mural', 'reunion', 'otro')`),
])

export const preventionReservedCaseMembers = pgTable("prevention_reserved_case_members", {
  caseId:      text("case_id").notNull().references(() => preventionReservedCases.id, { onDelete: "cascade" }),
  userId:      text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  memberRole:  text("member_role").notNull(),
  purpose:     text("purpose").notNull(),
  assignedByUserId: text("assigned_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  assignedAt:  timestamp("assigned_at", { withTimezone: true, mode: "string" }).notNull(),
  /* Retiro auditado (conflicto de interés, p. ej. la persona denunciada tiene
   * `investigate`). La fila se conserva: quien fue retirado no vuelve a entrar
   * asumiendo el caso. */
  removedAt:   timestamp("removed_at", { withTimezone: true, mode: "string" }),
  removedByUserId: text("removed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  removalReason: text("removal_reason"),
}, (table) => [
  uniqueIndex("prevention_reserved_case_member_active_unique").on(table.caseId, table.userId).where(sql`${table.removedAt} IS NULL`),
  index("prevention_reserved_case_member_user_idx").on(table.userId),
  check("prevention_reserved_case_member_role_valid", sql`${table.memberRole} IN ('investigador', 'revisor', 'custodio')`),
  check("prevention_reserved_case_member_removal_consistent", sql`(${table.removedAt} IS NULL) = (${table.removedByUserId} IS NULL) AND (${table.removedAt} IS NULL OR length(${table.removalReason}) >= 5)`),
])

/**
 * GK-1: constancia escrita de cada etapa Ley Karin. La nota va cifrada (puede
 * nombrar personas y medidas) y se anula con la supresión; el número de ingreso
 * a la Dirección del Trabajo es un dato del trámite, no de personas, y queda en
 * claro para poder informárselo a quien denunció.
 */
export const preventionReservedCaseStepRecords = pgTable("prevention_reserved_case_step_records", {
  id:               text("id").primaryKey(),
  caseId:           text("case_id").notNull(),
  step:             text("step").notNull(),
  stepDate:         text("step_date").notNull(),
  dtIntakeNumber:   text("dt_intake_number"),
  noteEncrypted:    text("note_encrypted"),
  noteIv:           text("note_iv"),
  noteAuthTag:      text("note_auth_tag"),
  noteKeyVersion:   text("note_key_version"),
  recordedByUserId: text("recorded_by_user_id").notNull(),
  recordedAt:       timestamp("recorded_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  // Nombres explícitos: los autogenerados pasan de 63 caracteres y Postgres los truncaría.
  foreignKey({ name: "prc_step_records_case_fk", columns: [table.caseId], foreignColumns: [preventionReservedCases.id] }).onDelete("cascade"),
  foreignKey({ name: "prc_step_records_user_fk", columns: [table.recordedByUserId], foreignColumns: [users.id] }).onDelete("restrict"),
  uniqueIndex("prevention_reserved_case_step_record_unique").on(table.caseId, table.step),
  check("prevention_reserved_case_step_record_step_valid", sql`${table.step} IN ('derivacion_it', 'inicio_investigacion', 'medidas_resguardo', 'informe_dt', 'cierre')`),
  check("prevention_reserved_case_step_record_note_consistent", sql`(${table.noteEncrypted} IS NULL) = (${table.noteIv} IS NULL) AND (${table.noteEncrypted} IS NULL) = (${table.noteAuthTag} IS NULL) AND (${table.noteEncrypted} IS NULL) = (${table.noteKeyVersion} IS NULL)`),
])

export const preventionReservedCaseSubjects = pgTable("prevention_reserved_case_subjects", {
  id:              text("id").primaryKey(),
  caseId:          text("case_id").notNull().references(() => preventionReservedCases.id, { onDelete: "cascade" }),
  workerId:        text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  relationship:    text("relationship").notNull(),
  linkagePurpose:  text("linkage_purpose").notNull(),
  linkedByUserId:  text("linked_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  linkedAt:        timestamp("linked_at", { withTimezone: true, mode: "string" }).notNull(),
  removedByUserId: text("removed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  removedAt:       timestamp("removed_at", { withTimezone: true, mode: "string" }),
  removalReason:   text("removal_reason"),
}, (table) => [
  uniqueIndex("prevention_reserved_case_subject_active_unique")
    .on(table.caseId, table.workerId, table.relationship)
    .where(sql`${table.removedAt} IS NULL`),
  index("prevention_reserved_case_subject_worker_idx").on(table.workerId, table.linkedAt),
  check("prevention_reserved_case_subject_relationship_valid", sql`${table.relationship} IN ('titular', 'afectado', 'denunciante', 'denunciado', 'testigo')`),
  check("prevention_reserved_case_subject_removal_valid", sql`
    (${table.removedAt} IS NULL AND ${table.removedByUserId} IS NULL AND ${table.removalReason} IS NULL)
    OR (${table.removedAt} IS NOT NULL AND ${table.removedByUserId} IS NOT NULL AND length(${table.removalReason}) >= 5)
  `),
])

export const preventionSensitiveAccessAudit = pgTable("prevention_sensitive_access_audit", {
  id:              text("id").primaryKey(),
  domain:          text("domain").notNull(),
  entityId:        text("entity_id").notNull(),
  subjectWorkerId: text("subject_worker_id").references(() => workers.id, { onDelete: "set null" }),
  worksiteId:      text("worksite_id").references(() => worksites.id, { onDelete: "set null" }),
  actorUserId:     text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  action:          text("action").notNull(),
  purpose:         text("purpose").notNull(),
  outcome:         text("outcome").notNull(),
  reasonCode:      text("reason_code"),
  ip:              text("ip"),
  userAgent:       text("user_agent"),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_sensitive_audit_entity_idx").on(table.domain, table.entityId, table.createdAt),
  index("prevention_sensitive_audit_actor_idx").on(table.actorUserId, table.createdAt),
  index("prevention_sensitive_audit_subject_idx").on(table.subjectWorkerId, table.createdAt),
  check("prevention_sensitive_audit_domain_valid", sql`${table.domain} IN ('health', 'reserved_case', 'privacy_request', 'incident', 'hr')`),
  check("prevention_sensitive_audit_action_valid", sql`${table.action} IN ('create', 'read_restrictions', 'read_clinical', 'read_reserved', 'read_incident_sensitive', 'read_hr_document', 'update', 'export', 'archive', 'grant_access', 'revoke_access')`),
  check("prevention_sensitive_audit_outcome_valid", sql`${table.outcome} IN ('granted', 'denied')`),
])

export const preventionPrivacyRequests = pgTable("prevention_privacy_requests", {
  id:              text("id").primaryKey(),
  subjectWorkerId: text("subject_worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  rightType:       text("right_type").notNull(),
  status:          text("status").notNull().default("recibida"),
  requestScope:    text("request_scope").notNull(),
  receivedAt:      timestamp("received_at", { withTimezone: true, mode: "string" }).notNull(),
  dueAt:           timestamp("due_at", { withTimezone: true, mode: "string" }),
  handledByUserId: text("handled_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  identityVerifiedAt: timestamp("identity_verified_at", { withTimezone: true, mode: "string" }),
  identityVerifiedByUserId: text("identity_verified_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  completedAt:     timestamp("completed_at", { withTimezone: true, mode: "string" }),
  decisionReason:  text("decision_reason"),
  legalHold:       boolean("legal_hold").notNull().default(false),
  legalHoldReason: text("legal_hold_reason"),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_privacy_request_subject_status_idx").on(table.subjectWorkerId, table.status),
  check("prevention_privacy_request_right_valid", sql`${table.rightType} IN ('access', 'rectification', 'deletion', 'opposition', 'portability', 'restriction')`),
  check("prevention_privacy_request_status_valid", sql`${table.status} IN ('recibida', 'validando_identidad', 'en_proceso', 'suspendida_retencion', 'completada', 'rechazada')`),
  check("prevention_privacy_request_hold_valid", sql`(${table.legalHold} = false AND ${table.legalHoldReason} IS NULL) OR (${table.legalHold} = true AND length(${table.legalHoldReason}) >= 3)`),
])

export const preventionPrivacyRequestHistory = pgTable("prevention_privacy_request_history", {
  id:          text("id").primaryKey(),
  requestId:   text("request_id").notNull().references(() => preventionPrivacyRequests.id, { onDelete: "cascade" }),
  fromStatus:  text("from_status"),
  toStatus:    text("to_status").notNull(),
  reason:      text("reason"),
  actorUserId: text("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_privacy_request_history_idx").on(table.requestId, table.createdAt),
  check("prevention_privacy_request_history_from_valid", sql`${table.fromStatus} IS NULL OR ${table.fromStatus} IN ('recibida', 'validando_identidad', 'en_proceso', 'suspendida_retencion', 'completada', 'rechazada')`),
  check("prevention_privacy_request_history_to_valid", sql`${table.toStatus} IN ('recibida', 'validando_identidad', 'en_proceso', 'suspendida_retencion', 'completada', 'rechazada')`),
])

export const preventionPrivacyDeliveries = pgTable("prevention_privacy_deliveries", {
  id:                text("id").primaryKey(),
  requestId:         text("request_id").notNull().references(() => preventionPrivacyRequests.id, { onDelete: "restrict" }),
  format:            text("format").notNull().default("xlsx"),
  includesClinical:  boolean("includes_clinical").notNull().default(false),
  healthRecordCount: text("health_record_count").notNull().default("0"),
  checksumSha256:    text("checksum_sha256").notNull(),
  purpose:           text("purpose").notNull(),
  deliveredByUserId: text("delivered_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  deliveredAt:       timestamp("delivered_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_privacy_delivery_request_idx").on(table.requestId, table.deliveredAt),
  check("prevention_privacy_delivery_format_valid", sql`${table.format} = 'xlsx'`),
  check("prevention_privacy_delivery_checksum_valid", sql`length(${table.checksumSha256}) = 64`),
])

export const preventionPrivacyRequestExecutions = pgTable("prevention_privacy_request_executions", {
  id:          text("id").primaryKey(),
  requestId:   text("request_id").notNull().references(() => preventionPrivacyRequests.id, { onDelete: "restrict" }),
  domain:      text("domain").notNull(),
  entityId:    text("entity_id").notNull(),
  operation:   text("operation").notNull(),
  outcome:     text("outcome").notNull(),
  beforeHash:  text("before_hash").notNull(),
  afterHash:   text("after_hash").notNull(),
  reason:      text("reason").notNull(),
  details:     jsonb("details").notNull().default(sql`'{}'::jsonb`),
  actorUserId: text("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  /**
   * Clave de idempotencia del envío, namespaceada por solicitud y actor
   * (`<requestId>:<userId>:<clave del cliente>`). Ejecutar un derecho es
   * irreversible y la clave vivía en un `Map` del proceso: se perdía al
   * reiniciar y no se compartía entre instancias, así que un reintento podía
   * ejecutar dos veces. Nullable a propósito: las ejecuciones previas no
   * tuvieron clave persistida e inventarles una no prueba nada; Postgres admite
   * varios NULL bajo UNIQUE.
   */
  idempotencyKey: text("idempotency_key").unique(),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_privacy_execution_request_idx").on(table.requestId, table.createdAt),
  index("prevention_privacy_execution_entity_idx").on(table.domain, table.entityId, table.createdAt),
  check("prevention_privacy_execution_domain_valid", sql`${table.domain} IN ('health_record', 'reserved_case', 'ppa', 'document', 'processing_restriction')`),
  check("prevention_privacy_execution_operation_valid", sql`${table.operation} IN ('rectification', 'deletion', 'opposition', 'restriction')`),
  check("prevention_privacy_execution_outcome_valid", sql`${table.outcome} IN ('applied', 'partially_applied', 'blocked_retention', 'rejected')`),
  check("prevention_privacy_execution_hashes_valid", sql`length(${table.beforeHash}) = 64 AND length(${table.afterHash}) = 64`),
])

export const preventionSubjectProcessingRestrictions = pgTable("prevention_subject_processing_restrictions", {
  id:              text("id").primaryKey(),
  subjectWorkerId: text("subject_worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  requestId:       text("request_id").notNull().references(() => preventionPrivacyRequests.id, { onDelete: "restrict" }),
  domain:          text("domain").notNull(),
  entityId:        text("entity_id"),
  restrictionType:text("restriction_type").notNull(),
  purposeScope:    text("purpose_scope").notNull(),
  reason:          text("reason").notNull(),
  status:          text("status").notNull().default("active"),
  appliedByUserId: text("applied_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  appliedAt:       timestamp("applied_at", { withTimezone: true, mode: "string" }).notNull(),
  revokedByUserId: text("revoked_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  revokedAt:       timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  revocationReason:text("revocation_reason"),
}, (table) => [
  index("prevention_subject_restriction_subject_idx").on(table.subjectWorkerId, table.status),
  uniqueIndex("prevention_subject_restriction_active_unique")
    .on(table.requestId, table.domain, table.entityId, table.restrictionType)
    .where(sql`${table.status} = 'active'`),
  check("prevention_subject_restriction_domain_valid", sql`${table.domain} IN ('health', 'reserved_case', 'ppa', 'documents', 'all')`),
  check("prevention_subject_restriction_type_valid", sql`${table.restrictionType} IN ('opposition', 'restriction')`),
  check("prevention_subject_restriction_status_valid", sql`${table.status} IN ('active', 'revoked')`),
  check("prevention_subject_restriction_revoke_valid", sql`
    (${table.status} = 'active' AND ${table.revokedAt} IS NULL AND ${table.revokedByUserId} IS NULL AND ${table.revocationReason} IS NULL)
    OR (${table.status} = 'revoked' AND ${table.revokedAt} IS NOT NULL AND ${table.revokedByUserId} IS NOT NULL AND length(${table.revocationReason}) >= 5)
  `),
])

export const preventionSensitiveFiles = pgTable("prevention_sensitive_files", {
  id:                text("id").primaryKey(),
  domain:            text("domain").notNull(),
  entityId:          text("entity_id").notNull(),
  subjectWorkerId:   text("subject_worker_id").references(() => workers.id, { onDelete: "restrict" }),
  worksiteId:        text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  fileName:          text("file_name").notNull(),
  mimeType:          text("mime_type").notNull(),
  fileSize:          integer("file_size").notNull(),
  encryptedFilePath:text("encrypted_file_path").notNull(),
  sourceChecksum:    text("source_checksum").notNull(),
  encryptedChecksum:text("encrypted_checksum").notNull(),
  iv:                text("iv").notNull(),
  authTag:           text("auth_tag").notNull(),
  keyVersion:        text("key_version").notNull(),
  sourceDocumentId:  text("source_document_id").references(() => sstDocuments.id, { onDelete: "restrict" }),
  sourceVersionId:   text("source_version_id").references(() => sstDocumentVersions.id, { onDelete: "restrict" }),
  createdByUserId:   text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("prevention_sensitive_file_entity_idx").on(table.domain, table.entityId, table.createdAt),
  index("prevention_sensitive_file_subject_idx").on(table.subjectWorkerId, table.createdAt),
  check("prevention_sensitive_file_domain_valid", sql`${table.domain} IN ('health', 'reserved_case', 'incident_re20', 'hr')`),
  check("prevention_sensitive_file_size_valid", sql`${table.fileSize} > 0`),
  check("prevention_sensitive_file_checksums_valid", sql`length(${table.sourceChecksum}) = 64 AND length(${table.encryptedChecksum}) = 64`),
])

export const preventionDocumentRelocations = pgTable("prevention_document_relocations", {
  id:                text("id").primaryKey(),
  sourceDocumentId:  text("source_document_id").notNull().references(() => sstDocuments.id, { onDelete: "restrict" }),
  sourceVersionId:   text("source_version_id").notNull().references(() => sstDocumentVersions.id, { onDelete: "restrict" }),
  sensitiveFileId:   text("sensitive_file_id").references(() => preventionSensitiveFiles.id, { onDelete: "restrict" }),
  targetDomain:      text("target_domain").notNull(),
  targetEntityId:    text("target_entity_id").notNull(),
  status:            text("status").notNull().default("copying"),
  reason:            text("reason").notNull(),
  sourceChecksum:    text("source_checksum").notNull(),
  targetChecksum:    text("target_checksum"),
  initiatedByUserId:text("initiated_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  initiatedAt:       timestamp("initiated_at", { withTimezone: true, mode: "string" }).notNull(),
  completedByUserId:text("completed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  completedAt:       timestamp("completed_at", { withTimezone: true, mode: "string" }),
  failureReason:     text("failure_reason"),
}, (table) => [
  index("prevention_document_relocation_source_idx").on(table.sourceDocumentId, table.initiatedAt),
  index("prevention_document_relocation_target_idx").on(table.targetDomain, table.targetEntityId, table.initiatedAt),
  check("prevention_document_relocation_target_valid", sql`${table.targetDomain} IN ('health', 'reserved_case')`),
  check("prevention_document_relocation_status_valid", sql`${table.status} IN ('copying', 'source_restricted', 'failed', 'cancelled')`),
  check("prevention_document_relocation_checksum_valid", sql`length(${table.sourceChecksum}) = 64 AND (${table.targetChecksum} IS NULL OR length(${table.targetChecksum}) = 64)`),
])

export const preventionHealthRecordsRelations = relations(preventionHealthRecords, ({ one }) => ({
  worker: one(workers, { fields: [preventionHealthRecords.workerId], references: [workers.id] }),
  worksite: one(worksites, { fields: [preventionHealthRecords.worksiteId], references: [worksites.id] }),
  creator: one(users, { fields: [preventionHealthRecords.createdByUserId], references: [users.id] }),
}))

export const preventionReservedCasesRelations = relations(preventionReservedCases, ({ one, many }) => ({
  worksite: one(worksites, { fields: [preventionReservedCases.worksiteId], references: [worksites.id] }),
  creator: one(users, { fields: [preventionReservedCases.createdByUserId], references: [users.id] }),
  members: many(preventionReservedCaseMembers),
  subjects: many(preventionReservedCaseSubjects),
}))

export const preventionReservedCaseSubjectsRelations = relations(preventionReservedCaseSubjects, ({ one }) => ({
  case: one(preventionReservedCases, { fields: [preventionReservedCaseSubjects.caseId], references: [preventionReservedCases.id] }),
  worker: one(workers, { fields: [preventionReservedCaseSubjects.workerId], references: [workers.id] }),
  linkedBy: one(users, { fields: [preventionReservedCaseSubjects.linkedByUserId], references: [users.id], relationName: "preventionReservedCaseSubjectLinkedBy" }),
  removedBy: one(users, { fields: [preventionReservedCaseSubjects.removedByUserId], references: [users.id], relationName: "preventionReservedCaseSubjectRemovedBy" }),
}))

export const preventionReservedCaseMembersRelations = relations(preventionReservedCaseMembers, ({ one }) => ({
  case: one(preventionReservedCases, { fields: [preventionReservedCaseMembers.caseId], references: [preventionReservedCases.id] }),
  user: one(users, { fields: [preventionReservedCaseMembers.userId], references: [users.id] }),
  assignedBy: one(users, { fields: [preventionReservedCaseMembers.assignedByUserId], references: [users.id], relationName: "preventionReservedCaseAssignedBy" }),
}))

export const preventionPrivacyRequestsRelations = relations(preventionPrivacyRequests, ({ one, many }) => ({
  subjectWorker: one(workers, { fields: [preventionPrivacyRequests.subjectWorkerId], references: [workers.id] }),
  handler: one(users, { fields: [preventionPrivacyRequests.handledByUserId], references: [users.id], relationName: "preventionPrivacyRequestHandler" }),
  creator: one(users, { fields: [preventionPrivacyRequests.createdByUserId], references: [users.id], relationName: "preventionPrivacyRequestCreator" }),
  identityVerifier: one(users, { fields: [preventionPrivacyRequests.identityVerifiedByUserId], references: [users.id], relationName: "preventionPrivacyRequestIdentityVerifier" }),
  history: many(preventionPrivacyRequestHistory),
  deliveries: many(preventionPrivacyDeliveries),
  executions: many(preventionPrivacyRequestExecutions),
}))

export const preventionPrivacyRequestExecutionsRelations = relations(preventionPrivacyRequestExecutions, ({ one }) => ({
  request: one(preventionPrivacyRequests, { fields: [preventionPrivacyRequestExecutions.requestId], references: [preventionPrivacyRequests.id] }),
  actor: one(users, { fields: [preventionPrivacyRequestExecutions.actorUserId], references: [users.id] }),
}))

export const preventionPrivacyRequestHistoryRelations = relations(preventionPrivacyRequestHistory, ({ one }) => ({
  request: one(preventionPrivacyRequests, { fields: [preventionPrivacyRequestHistory.requestId], references: [preventionPrivacyRequests.id] }),
  actor: one(users, { fields: [preventionPrivacyRequestHistory.actorUserId], references: [users.id] }),
}))

export const preventionPrivacyDeliveriesRelations = relations(preventionPrivacyDeliveries, ({ one }) => ({
  request: one(preventionPrivacyRequests, { fields: [preventionPrivacyDeliveries.requestId], references: [preventionPrivacyRequests.id] }),
  deliveredBy: one(users, { fields: [preventionPrivacyDeliveries.deliveredByUserId], references: [users.id] }),
}))

export type PreventionHealthRecord = typeof preventionHealthRecords.$inferSelect
export type PreventionHealthClinicalPayload = typeof preventionHealthClinicalPayloads.$inferSelect
export type PreventionReservedCase = typeof preventionReservedCases.$inferSelect
export type PreventionReservedCaseSubject = typeof preventionReservedCaseSubjects.$inferSelect
export type PreventionSensitiveAccessAudit = typeof preventionSensitiveAccessAudit.$inferSelect
export type PreventionPrivacyRequest = typeof preventionPrivacyRequests.$inferSelect
export type PreventionPrivacyRequestExecution = typeof preventionPrivacyRequestExecutions.$inferSelect
export type PreventionSubjectProcessingRestriction = typeof preventionSubjectProcessingRestrictions.$inferSelect
export type PreventionSensitiveFile = typeof preventionSensitiveFiles.$inferSelect
export type PreventionDocumentRelocation = typeof preventionDocumentRelocations.$inferSelect
