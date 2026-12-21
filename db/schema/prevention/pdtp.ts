import { relations, sql } from "drizzle-orm"
import { boolean, check, date, foreignKey, index, integer, jsonb, numeric, real, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { pgTable } from "drizzle-orm/pg-core"
import { roles, users } from "../users"
import { worksites } from "../worksites"
import { sstDocumentTypes } from "./library"
import { preventionExperts } from "./department"
import type { PdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"

export const pdtpPrograms = pgTable("pdtp_programs", {
  id:                    text("id").primaryKey(),
  year:                  integer("year").notNull(),
  version:               integer("version").notNull(),
  status:                text("status").notNull().default("draft"),
  title:                 text("title").notNull(),
  periodStart:           date("period_start", { mode: "string" }),
  periodEnd:             date("period_end", { mode: "string" }),
  documentCode:          text("document_code"),
  documentRevision:      text("document_revision"),
  validFrom:             date("valid_from", { mode: "string" }),
  validUntil:            date("valid_until", { mode: "string" }),
  indicatorName:         text("indicator_name"),
  indicatorType:         text("indicator_type"),
  indicatorFormula:      text("indicator_formula"),
  indicatorPeriodicity:  text("indicator_periodicity"),
  measurementOwner:      text("measurement_owner"),
  sourceMetadataJson:    jsonb("source_metadata_json").notNull().default({}),
  /**
   * PDTP-003: el programa declara que cubre TODAS las faenas, sin listarlas.
   *
   * Antes esto no se declaraba: no tener faenas asociadas significaba
   * implícitamente "todas", así que un programa a medio configurar y un
   * programa corporativo eran la misma fila. Ahora el alcance total se dice, y
   * un programa sin faenas ni declaración simplemente no acredita —el evento
   * queda visible en el libro de cumplimiento en vez de imputarse a un
   * programa que no lo contempla—.
   */
  appliesToAllWorksites: boolean("applies_to_all_worksites").notNull().default(false),
  creationMode:          text("creation_mode").notNull().default("blank"),
  sourceProgramId:       text("source_program_id"),
  sourceContentVersion:  integer("source_content_version"),
  sourceTemplateVersionId: text("source_template_version_id"),
  elaboratedByUserId:    text("elaborated_by_user_id").references(() => users.id),
  elaboratedByName:      text("elaborated_by_name").notNull(),
  elaboratedByTitle:     text("elaborated_by_title").notNull(),
  approvedByJdprUserId:  text("approved_by_jdpr_user_id").references(() => users.id),
  approvedByJdprAt:      timestamp("approved_by_jdpr_at", { withTimezone: true, mode: "string" }),
  approvedByLegalUserId: text("approved_by_legal_user_id").references(() => users.id),
  approvedByLegalAt:     timestamp("approved_by_legal_at", { withTimezone: true, mode: "string" }),
  contentVersion:        integer("content_version").notNull().default(1),
  contentDigest:         text("content_digest"),
  reviewSnapshotJson:    jsonb("review_snapshot_json"),
  reviewStartedByUserId: text("review_started_by_user_id").references(() => users.id),
  reviewStartedAt:       timestamp("review_started_at", { withTimezone: true, mode: "string" }),
  activatedByUserId:     text("activated_by_user_id").references(() => users.id),
  activatedAt:           timestamp("activated_at", { withTimezone: true, mode: "string" }),
  rejectedByUserId:      text("rejected_by_user_id").references(() => users.id),
  rejectedAt:            timestamp("rejected_at", { withTimezone: true, mode: "string" }),
  rejectionReason:       text("rejection_reason"),
  archivedByUserId:      text("archived_by_user_id").references(() => users.id),
  archivedAt:            timestamp("archived_at", { withTimezone: true, mode: "string" }),
  archiveReason:         text("archive_reason"),
  lastReopenedByUserId:  text("last_reopened_by_user_id").references(() => users.id),
  lastReopenedAt:        timestamp("last_reopened_at", { withTimezone: true, mode: "string" }),
  lastReopenReason:      text("last_reopen_reason"),
  /**
   * PREV-C03.6: cierre formal del año. Se marca en TODAS las versiones del año
   * a la vez; con el año cerrado el programa deja de aceptar hechos tardíos
   * (acreditación por evento, registros, desvíos) y no se puede archivar.
   * Solo una versión ya fuera de operación (closed/archived) puede tenerlo.
   */
  yearClosedAt:          timestamp("year_closed_at", { withTimezone: true, mode: "string" }),
  yearClosedByUserId:    text("year_closed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  yearCloseReason:       text("year_close_reason"),
  createdAt:             timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:             timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
  complianceTarget:      numeric("compliance_target", { precision: 5, scale: 2, mode: "number" }).notNull().default(0.9),
  // Pesos del cumplimiento integral (suma 1.0). Defaults 0.5/0.3/0.2.
  pesoEjecucion:         real("peso_ejecucion").notNull().default(0.5),
  pesoVerificacion:      real("peso_verificacion").notNull().default(0.3),
  pesoCierre:            real("peso_cierre").notNull().default(0.2),
}, (table) => [
  // La identidad documental es año + versión: una revisión correctiva v+1
  // convive con la evidencia de la versión que estaba activa.
  uniqueIndex("pdtp_programs_year_version_unique").on(table.year, table.version),
  // Un solo programa vigente por año (PREV-M01). `activatePdtpProgram` ya
  // cierra la versión anterior en la misma transacción; el índice es la
  // garantía ante dos activaciones concurrentes de versiones distintas.
  uniqueIndex("pdtp_programs_one_active_per_year_unique").on(table.year).where(sql`${table.status} = 'active'`),
  index("pdtp_programs_status_idx").on(table.status),
  check("pdtp_programs_status_check", sql`${table.status} IN ('draft', 'in_review', 'rejected', 'active', 'closed', 'archived')`),
  check("pdtp_programs_creation_mode_check", sql`${table.creationMode} IN ('blank', 'program_copy', 'template', 'xlsx_import', 'base_2026')`),
  check("pdtp_programs_content_version_check", sql`${table.contentVersion} >= 1`),
  check("pdtp_programs_content_digest_check", sql`${table.contentDigest} IS NULL OR length(${table.contentDigest}) = 64`),
  check("pdtp_programs_compliance_target_check", sql`${table.complianceTarget} >= 0 AND ${table.complianceTarget} <= 1`),
  check("pdtp_programs_year_check", sql`${table.year} BETWEEN 2024 AND 2100`),
  check("pdtp_programs_period_check", sql`${table.periodStart} IS NULL OR ${table.periodEnd} IS NULL OR ${table.periodStart} <= ${table.periodEnd}`),
  check("pdtp_programs_validity_check", sql`${table.validFrom} IS NULL OR ${table.validUntil} IS NULL OR ${table.validFrom} <= ${table.validUntil}`),
  check("pdtp_programs_year_closed_status_check", sql`${table.yearClosedAt} IS NULL OR ${table.status} IN ('closed', 'archived')`),
  check("pdtp_programs_pesos_sum_check", sql`${table.pesoEjecucion} + ${table.pesoVerificacion} + ${table.pesoCierre} = 1`),
])

export const pdtpProgramTemplates = pgTable("pdtp_program_templates", {
  id:          text("id").primaryKey(),
  code:        text("code").notNull(),
  name:        text("name").notNull(),
  description: text("description"),
  isActive:    boolean("is_active").notNull().default(true),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:   timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_program_templates_code_unique").on(table.code),
  check("pdtp_program_templates_code_check", sql`length(${table.code}) > 0`),
  check("pdtp_program_templates_name_check", sql`length(${table.name}) > 0`),
])

export const pdtpProgramTemplateVersions = pgTable("pdtp_program_template_versions", {
  id:                   text("id").primaryKey(),
  templateId:           text("template_id").notNull().references(() => pdtpProgramTemplates.id, { onDelete: "cascade" }),
  version:              integer("version").notNull(),
  sourceProgramId:      text("source_program_id").references(() => pdtpPrograms.id, { onDelete: "set null" }),
  sourceContentVersion: integer("source_content_version").notNull(),
  contentDigest:        text("content_digest").notNull(),
  snapshotJson:         jsonb("snapshot_json").notNull(),
  publishedByUserId:    text("published_by_user_id").references(() => users.id),
  publishedAt:          timestamp("published_at", { withTimezone: true, mode: "string" }).notNull(),
  createdAt:            timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_program_template_versions_template_version_unique").on(table.templateId, table.version),
  index("pdtp_program_template_versions_published_idx").on(table.templateId, table.publishedAt),
  check("pdtp_program_template_versions_version_check", sql`${table.version} >= 1`),
  check("pdtp_program_template_versions_digest_check", sql`length(${table.contentDigest}) = 64`),
])

export const pdtpImportBatches = pgTable("pdtp_import_batches", {
  id:                    text("id").primaryKey(),
  programId:             text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  status:                text("status").notNull().default("staged"),
  adapterCode:           text("adapter_code").notNull().default("pdtp_2026_xlsx_v1"),
  sourceFileName:        text("source_file_name").notNull(),
  sourceMimeType:        text("source_mime_type").notNull(),
  sourceSizeBytes:       integer("source_size_bytes").notNull(),
  sourceChecksumSha256:  text("source_checksum_sha256").notNull(),
  previewJson:           jsonb("preview_json").notNull(),
  metadataJson:          jsonb("metadata_json").notNull().default({}),
  warningsJson:          jsonb("warnings_json").notNull().default([]),
  preApplySnapshotJson:  jsonb("pre_apply_snapshot_json"),
  applyResultJson:       jsonb("apply_result_json"),
  targetWorksiteId:      text("target_worksite_id").references(() => worksites.id),
  acceptedMissingEvidence: boolean("accepted_missing_evidence").notNull().default(false),
  acceptanceReason:      text("acceptance_reason"),
  requestedByUserId:     text("requested_by_user_id").notNull().references(() => users.id),
  appliedByUserId:       text("applied_by_user_id").references(() => users.id),
  cancelledByUserId:     text("cancelled_by_user_id").references(() => users.id),
  rolledBackByUserId:    text("rolled_back_by_user_id").references(() => users.id),
  createdAt:             timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:             timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
  appliedAt:             timestamp("applied_at", { withTimezone: true, mode: "string" }),
  cancelledAt:           timestamp("cancelled_at", { withTimezone: true, mode: "string" }),
  cancellationReason:    text("cancellation_reason"),
  rolledBackAt:          timestamp("rolled_back_at", { withTimezone: true, mode: "string" }),
}, (table) => [
  uniqueIndex("pdtp_import_batches_program_checksum_unique").on(table.programId, table.sourceChecksumSha256).where(sql`${table.status} <> 'cancelled'`),
  index("pdtp_import_batches_program_status_idx").on(table.programId, table.status),
  check("pdtp_import_batches_status_check", sql`${table.status} IN ('staged', 'applied', 'cancelled', 'rolled_back', 'failed')`),
  check("pdtp_import_batches_size_check", sql`${table.sourceSizeBytes} > 0`),
  check("pdtp_import_batches_checksum_check", sql`length(${table.sourceChecksumSha256}) = 64`),
  check("pdtp_import_batches_acceptance_reason_check", sql`${table.acceptedMissingEvidence} = false OR length(trim(COALESCE(${table.acceptanceReason}, ''))) >= 10`),
  check("pdtp_import_batches_cancellation_reason_check", sql`${table.status} <> 'cancelled' OR length(trim(COALESCE(${table.cancellationReason}, ''))) >= 10`),
])

export const pdtpImportRows = pgTable("pdtp_import_rows", {
  id:             text("id").primaryKey(),
  batchId:        text("batch_id").notNull().references(() => pdtpImportBatches.id, { onDelete: "cascade" }),
  rowKind:        text("row_kind").notNull(),
  stableKey:      text("stable_key").notNull(),
  severity:       text("severity").notNull().default("info"),
  sourceSheet:    text("source_sheet"),
  sourceCell:     text("source_cell"),
  sourceRow:      integer("source_row"),
  activityNumber: integer("activity_number"),
  payloadJson:    jsonb("payload_json").notNull(),
  createdAt:      timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_import_rows_batch_key_unique").on(table.batchId, table.stableKey),
  index("pdtp_import_rows_batch_kind_idx").on(table.batchId, table.rowKind),
  check("pdtp_import_rows_kind_check", sql`${table.rowKind} IN ('activity', 'execution', 'metadata', 'warning')`),
  check("pdtp_import_rows_severity_check", sql`${table.severity} IN ('info', 'warning', 'error')`),
])

/** Historia documental declarada por una fuente externa. No equivale a las
 * aprobaciones nativas de Chome: conserva el texto original y solo vincula una
 * identidad interna mediante una reconciliacion explicita y auditada. */
export const pdtpDocumentHistory = pgTable("pdtp_document_history", {
  id:                    text("id").primaryKey(),
  programId:             text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  entryKind:             text("entry_kind").notNull(),
  stableKey:             text("stable_key").notNull(),
  sequence:              integer("sequence").notNull().default(1),
  declaredActorName:     text("declared_actor_name"),
  declaredActorTitle:    text("declared_actor_title"),
  declaredAtText:        text("declared_at_text"),
  description:           text("description"),
  linkedUserId:          text("linked_user_id").references(() => users.id, { onDelete: "set null" }),
  reconciledByUserId:    text("reconciled_by_user_id").references(() => users.id, { onDelete: "set null" }),
  reconciledAt:          timestamp("reconciled_at", { withTimezone: true, mode: "string" }),
  reconciliationReason:  text("reconciliation_reason"),
  sourceImportBatchId:   text("source_import_batch_id").references(() => pdtpImportBatches.id, { onDelete: "cascade" }),
  sourceMetadataJson:    jsonb("source_metadata_json").notNull().default({}),
  createdAt:             timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:             timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_document_history_source_key_unique").on(table.programId, table.sourceImportBatchId, table.stableKey),
  index("pdtp_document_history_program_kind_idx").on(table.programId, table.entryKind, table.sequence),
  check("pdtp_document_history_kind_check", sql`${table.entryKind} IN ('elaboration', 'review', 'approval', 'change_control')`),
  check("pdtp_document_history_sequence_check", sql`${table.sequence} >= 1`),
  check("pdtp_document_history_reconciliation_check", sql`${table.linkedUserId} IS NULL OR (${table.reconciledByUserId} IS NOT NULL AND ${table.reconciledAt} IS NOT NULL AND length(trim(COALESCE(${table.reconciliationReason}, ''))) >= 10)`),
])

/** Diccionario de roles declarado por una referencia importada. La version de
 * la referencia permanece en `pdtp_import_batches.adapter_code`. */
export const pdtpRoleLegendEntries = pgTable("pdtp_role_legend_entries", {
  id:                  text("id").primaryKey(),
  programId:           text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  code:                text("code").notNull(),
  label:               text("label").notNull(),
  sourceImportBatchId: text("source_import_batch_id").notNull().references(() => pdtpImportBatches.id, { onDelete: "cascade" }),
  createdAt:           timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_role_legend_source_code_unique").on(table.programId, table.sourceImportBatchId, table.code),
  index("pdtp_role_legend_program_idx").on(table.programId, table.code),
  check("pdtp_role_legend_code_check", sql`length(trim(${table.code})) > 0`),
  check("pdtp_role_legend_label_check", sql`length(trim(${table.label})) > 0`),
])

export const pdtpApprovalSteps = pgTable("pdtp_approval_steps", {
  id:                 text("id").primaryKey(),
  programId:          text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  stepOrder:          integer("step_order").notNull(),
  code:               text("code").notNull(),
  label:              text("label").notNull(),
  requiredPermission: text("required_permission").notNull(),
  isRequired:         boolean("is_required").notNull().default(true),
  segregationRules:   jsonb("segregation_rules").notNull().default([]),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_approval_steps_program_order_unique").on(table.programId, table.stepOrder),
  uniqueIndex("pdtp_approval_steps_program_code_unique").on(table.programId, table.code),
  index("pdtp_approval_steps_program_idx").on(table.programId),
  check("pdtp_approval_steps_order_check", sql`${table.stepOrder} >= 1`),
  check("pdtp_approval_steps_code_check", sql`length(${table.code}) > 0`),
  check("pdtp_approval_steps_label_check", sql`length(${table.label}) > 0`),
  check("pdtp_approval_steps_permission_check", sql`length(${table.requiredPermission}) > 0`),
])

export const pdtpApprovalDecisions = pgTable("pdtp_approval_decisions", {
  id:             text("id").primaryKey(),
  programId:      text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  stepId:         text("step_id").references(() => pdtpApprovalSteps.id, { onDelete: "set null" }),
  stepCode:       text("step_code").notNull(),
  stepLabel:      text("step_label").notNull(),
  stepOrder:      integer("step_order").notNull(),
  requiredPermission: text("required_permission").notNull(),
  segregationRulesSnapshot: jsonb("segregation_rules_snapshot").notNull().default([]),
  contentVersion: integer("content_version").notNull(),
  contentDigest:  text("content_digest").notNull(),
  decision:       text("decision").notNull(),
  actorUserId:    text("actor_user_id").notNull().references(() => users.id),
  reason:         text("reason"),
  /** PRG-02: quien firma el paso legal declara actuar como representante legal (art. 8 DS 44), según poder vigente. */
  actingAs:       text("acting_as"),
  actingAsStatement: text("acting_as_statement"),
  decidedAt:      timestamp("decided_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_approval_decisions_program_version_code_unique").on(table.programId, table.contentVersion, table.stepCode),
  index("pdtp_approval_decisions_program_version_idx").on(table.programId, table.contentVersion),
  check("pdtp_approval_decisions_step_order_check", sql`${table.stepOrder} >= 1`),
  check("pdtp_approval_decisions_content_version_check", sql`${table.contentVersion} >= 1`),
  check("pdtp_approval_decisions_digest_check", sql`length(${table.contentDigest}) = 64`),
  check("pdtp_approval_decisions_decision_check", sql`${table.decision} IN ('approved', 'rejected')`),
  check("pdtp_approval_decisions_acting_as_check", sql`${table.actingAs} IS NULL OR (${table.actingAs} = 'representante_legal' AND length(${table.actingAsStatement}) >= 10)`),
])

export const pdtpResponsibleCatalog = pgTable("pdtp_responsible_catalog", {
  slug:        text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  roleName:    text("role_name"),
  /**
   * Quién opera la plataforma por este responsable, cuando el responsable no
   * tiene cuenta.
   *
   * Los conductores y operadores son el responsable declarado de la N°25 —el
   * report de uso diario lo llena quien opera el equipo— pero no tienen cuenta,
   * así que su `roleName` es nulo y la cola de pendientes nunca les asignaba
   * trabajo: la actividad quedaba sin dueño visible. La responsabilidad es
   * documental (el nombre del operador va en el formulario) y la operación en la
   * plataforma la hace el jefe de terreno. Decisión D21 del 2026-09-02.
   *
   * No reemplaza al responsable: `displayName` sigue diciendo quién responde.
   */
  operatedByRoleName: text("operated_by_role_name"),
  kind:        text("kind").notNull(),
  notes:       text("notes"),
  isActive:    boolean("is_active").notNull().default(true),
}, (table) => [
  uniqueIndex("pdtp_responsible_catalog_display_unique").on(table.displayName),
])

/** Identidad corporativa estable de una actividad preventiva reutilizable. */
export const pdtpCatalogActivities = pgTable("pdtp_catalog_activities", {
  id:                  text("id").primaryKey(),
  code:                text("code").notNull(),
  status:              text("status").notNull().default("draft"),
  currentRevision:     integer("current_revision").notNull().default(1),
  retiredReason:       text("retired_reason"),
  retiredByUserId:     text("retired_by_user_id").references(() => users.id, { onDelete: "set null" }),
  retiredAt:           timestamp("retired_at", { withTimezone: true, mode: "string" }),
  createdByUserId:     text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt:           timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:           timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_catalog_activities_code_unique").on(table.code),
  index("pdtp_catalog_activities_status_idx").on(table.status),
  check("pdtp_catalog_activities_code_check", sql`${table.code} ~ '^PDT-[A-Z0-9][A-Z0-9-]{2,116}[A-Z0-9]$'`),
  check("pdtp_catalog_activities_status_check", sql`${table.status} IN ('draft', 'active', 'retired')`),
  check("pdtp_catalog_activities_revision_check", sql`${table.currentRevision} >= 1`),
  check("pdtp_catalog_activities_retirement_check", sql`${table.status} <> 'retired' OR (
    length(trim(COALESCE(${table.retiredReason}, ''))) >= 10 AND ${table.retiredAt} IS NOT NULL
  )`),
])

/** Contenido inmutable de una identidad del catálogo. */
export const pdtpCatalogActivityRevisions = pgTable("pdtp_catalog_activity_revisions", {
  id:                  text("id").primaryKey(),
  catalogActivityId:   text("catalog_activity_id").notNull(),
  revision:            integer("revision").notNull(),
  title:               text("title").notNull(),
  description:         text("description").notNull(),
  executionGuidance:   text("execution_guidance").notNull(),
  changeNote:          text("change_note"),
  createdByUserId:     text("created_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  createdAt:           timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.catalogActivityId], foreignColumns: [pdtpCatalogActivities.id], name: "pdtp_revision_catalog_activity_fk" }).onDelete("restrict"),
  uniqueIndex("pdtp_catalog_activity_revisions_identity_unique").on(table.catalogActivityId, table.revision),
  index("pdtp_catalog_activity_revisions_activity_idx").on(table.catalogActivityId, table.revision),
  check("pdtp_catalog_activity_revisions_revision_check", sql`${table.revision} >= 1`),
  check("pdtp_catalog_activity_revisions_title_check", sql`length(trim(${table.title})) BETWEEN 3 AND 80`),
  check("pdtp_catalog_activity_revisions_description_check", sql`length(trim(${table.description})) >= 3`),
  check("pdtp_catalog_activity_revisions_guidance_check", sql`length(trim(${table.executionGuidance})) >= 2`),
])

/**
 * Compatibilidad de catálogo: «los hechos de este instrumento y evento pueden
 * acreditar esta actividad de catálogo».
 *
 * `applicationScope` separa la compatibilidad de su aplicación:
 *
 *   `catalog` (histórico) aplica en todo programa que incorpore la actividad
 *             de catálogo. Es lo que escriben los selectores de origen
 *             (plantillas, planes, tipos documentales, campañas).
 *   `linked`  sólo aplica donde una fila de `pdtp_activity_instrument_links`
 *             la activa para un programa, actividad, faena y vigencia. Es lo
 *             que nace al vincular desde el PDTP o desde el submódulo, para no
 *             propagar una decisión local a otros programas, años o faenas.
 */
export const pdtpAccreditationBindings = pgTable("pdtp_accreditation_bindings", {
  id:                  text("id").primaryKey(),
  sourceType:          text("source_type").notNull(),
  sourceId:            text("source_id").notNull(),
  eventType:           text("event_type").notNull(),
  catalogActivityId:   text("catalog_activity_id").notNull(),
  isActive:            boolean("is_active").notNull().default(true),
  applicationScope:    text("application_scope").notNull().default("catalog"),
  createdByUserId:     text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt:           timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:           timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.catalogActivityId], foreignColumns: [pdtpCatalogActivities.id], name: "pdtp_binding_catalog_activity_fk" }).onDelete("restrict"),
  uniqueIndex("pdtp_accreditation_bindings_unique").on(table.sourceType, table.sourceId, table.eventType, table.catalogActivityId),
  index("pdtp_accreditation_bindings_source_idx").on(table.sourceType, table.sourceId, table.eventType),
  index("pdtp_accreditation_bindings_activity_idx").on(table.catalogActivityId),
  check("pdtp_accreditation_bindings_event_type_check", sql`${table.eventType} IN ('execute', 'review', 'publish', 'acknowledge', 'close', 'complete_drill')`),
  check("pdtp_accreditation_bindings_scope_check", sql`${table.applicationScope} IN ('catalog', 'linked')`),
])

/**
 * Objetivo del programa (banda vertical del Excel RE-36 que agrupa
 * actividades). Declarada aquí, antes de `pdtpActivities`, porque su FK
 * compuesta referencia estas columnas.
 */
export const pdtpObjectives = pgTable("pdtp_objectives", {
  id:           text("id").primaryKey(),
  programId:    text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  code:         text("code").notNull(),
  name:         text("name").notNull(),
  displayOrder: integer("display_order").notNull().default(0),
  createdAt:    timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:    timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_objectives_program_code_unique").on(table.programId, table.code),
  uniqueIndex("pdtp_objectives_program_id_unique").on(table.programId, table.id),
  check("pdtp_objectives_code_check", sql`length(trim(${table.code})) > 0`),
  check("pdtp_objectives_name_check", sql`length(trim(${table.name})) > 0`),
  check("pdtp_objectives_display_order_check", sql`${table.displayOrder} >= 0`),
])

export const pdtpActivities = pgTable("pdtp_activities", {
  id:                 text("id").primaryKey(),
  programId:          text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  n:                  integer("n").notNull(),
  catalogActivityId:  text("catalog_activity_id"),
  catalogRevision:    integer("catalog_revision"),
  objectiveId:        text("objective_id"),
  displayOrder:       integer("display_order").notNull().default(0),
  status:             text("status").notNull().default("active"),
  retiredReason:      text("retired_reason"),
  retiredEffectiveFrom: date("retired_effective_from", { mode: "string" }),
  retiredByUserId:    text("retired_by_user_id").references(() => users.id),
  retiredAt:          timestamp("retired_at", { withTimezone: true, mode: "string" }),
  activity:           text("activity").notNull(),
  program:            text("program").notNull(),
  responsibleSlugs:   jsonb("responsible_slugs").notNull(),
  responsibleDisplay: text("responsible_display").notNull(),
  audienceRoles:       jsonb("audience_roles").notNull().default([]),
  scheduleMode:        text("schedule_mode").notNull().default("scheduled"),
  scheduleClassificationStatus: text("schedule_classification_status").notNull().default("confirmed"),
  recurrenceRule:      jsonb("recurrence_rule"),
  /** Fuente de verdad para actividades creadas con el calendario nuevo.
   * `null` conserva filas antiguas hasta que el backfill las marque como
   * `legacy_grid`; nunca se reconstruyen fechas históricas a partir de la
   * grilla 1..4. */
  scheduleDefinition:  jsonb("schedule_definition").$type<PdtpScheduleDefinition | null>(),
  triggerType:         text("trigger_type"),
  triggerDescription:  text("trigger_description"),
  dueDays:             integer("due_days"),
  /**
   * Plazo en horas, para las obligaciones que la norma fija por debajo de un
   * día (la DIAT, el informe preliminar del RE-20). `dueDays` no alcanza para
   * "≤3 horas" porque es un entero de días — en vez de forzar esos casos a
   * redondear a un día completo, se agrega esta columna hermana. Sólo una de
   * las dos debe estar presente por actividad (ver el CHECK); el resolutor de
   * `dueAt` usa horas si están, si no cae a días.
   */
  dueHours:            integer("due_hours"),
  evidenceRequirement: text("evidence_requirement"),
  /**
   * Qué basta para declarar "Se hizo" a mano en la planilla (PREV-B02,
   * auditoría 2026-09-26). Por defecto un archivo real: una ejecución sin
   * evidencia verificable no puede contar como cumplida. `declaration_allowed`
   * es la excepción declarada —actividades cuyo respaldo vive fuera de la
   * plataforma (expediente físico del RE-20, por ejemplo)— y aun así exige una
   * observación escrita: nunca vacío.
   */
  manualEvidencePolicy: text("manual_evidence_policy").notNull().default("file_required"),
  /**
   * Cómo se cumple esta actividad (D4 del diseño 2026-08-12). Hasta ahora la
   * clasificación vivía sólo en el documento y el código no podía consultarla:
   *
   *   `enganche`   un registro de otro módulo la cierra; nadie marca en PDTP
   *   `constancia` se hizo o no se hizo + evidencia u observación
   *   `formulario` hay que crear el registro dentro de PDTP
   *   `compuesta`  se cumple cuando sus componentes están completos (N°52)
   *   `sin_definir` todavía no clasificada
   *
   * El submódulo Constancias lista exactamente las `constancia`.
   */
  mechanism:           text("mechanism").notNull().default("sin_definir"),
  indicatorMode:       text("indicator_mode").notNull().default("planned_vs_completed"),
  /**
   * De qué registro sale el padrón cuando `indicatorMode = 'coverage'`.
   *
   * Es la hermana de `indicatorMode`: esa columna dice "mídase cuántos de
   * cuántos" y esta dice contra qué. Sin ella la base declaraba el modo y no la
   * población, que para un programa que se firma y se audita es un hueco.
   *
   *   `dotacion`            trabajadores activos de la faena
   *   `extintores`          extintores del inventario de recursos de emergencia
   *   `expuestos_ges`       personas en un GES con vigilancia requerida
   *   `equipos`             vehículos y equipos activos de la faena
   *   `trabajadores_nuevos` actas de trabajador nuevo cerradas en el período
   *   `trabajadores_capacidad` trabajadores activos cuyo cargo o excepción
   *                            individual posee una capacidad configurada
   *   `null`                sin fuente: se usa el padrón cargado a mano y, si no
   *                         hay, la cantidad planificada del mes
   *
   * Las cuatro primeras son de **stock** —cuántos sujetos existen ahora— y la
   * última de **flujo**: cuántos casos ocurrieron en el mes. La diferencia
   * importa en el cálculo, porque un flujo debe contar en meses sin calendario.
   */
  subjectSource:       text("subject_source"),
  /** Códigos del catálogo `worker_capabilities` que se combinan como OR para
   *  `trabajadores_capacidad`. Se guardan en la actividad porque el método de
   *  selección forma parte del contenido que se revisa y firma. */
  subjectCapabilityCodes: text("subject_capability_codes").array(),
  targetValue:         numeric("target_value", { precision: 10, scale: 2, mode: "number" }),
  targetUnit:          text("target_unit"),
  /**
   * Mínimo de ejecuciones al año de una actividad "cuando corresponda".
   *
   * Una actividad a demanda o por evento sólo entra al indicador cuando hay un
   * caso: si en el año no ingresó nadie, la inducción (N°15) y su evaluación
   * (N°16) desaparecen del cumplimiento sin que nadie lo note. Con este piso,
   * cada faena debe acreditar al menos N ejecuciones en el año; lo que falte
   * para llegar al piso entra al denominador del mes de cierre (diciembre).
   *
   * Sólo tiene sentido en las medidas por caso (`closed_on_time`, `coverage`)
   * de actividades no calendarizadas: una calendarizada ya tiene su planificado.
   * `null` = sin mínimo, el comportamiento histórico.
   */
  minAnnualExecutions: integer("min_annual_executions"),
  /**
   * Cómo cuenta el numerador de una actividad `coverage` (esquema 21 de la
   * huella).
   *
   *   `quantity`          histórico: suma cantidades ejecutadas por celda.
   *   `distinct_subjects` personas (o equipos) distintas con evidencia válida
   *                       en el ciclo, contra el padrón nominal del mismo
   *                       alcance. Sólo la reciben hechos con `subjectKey`
   *                       (una asistencia, no la sesión), así que nunca
   *                       reinterpreta una cobertura existente.
   */
  coverageCounting:   text("coverage_counting").notNull().default("quantity"),
  sourceSheetRow:     integer("source_sheet_row").notNull(),
  notes:              text("notes"),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_activities_program_n_unique").on(table.programId, table.n),
  uniqueIndex("pdtp_activities_program_catalog_unique").on(table.programId, table.catalogActivityId),
  foreignKey({
    columns: [table.catalogActivityId, table.catalogRevision],
    foreignColumns: [pdtpCatalogActivityRevisions.catalogActivityId, pdtpCatalogActivityRevisions.revision],
    name: "pdtp_activities_catalog_revision_fk",
  }).onDelete("restrict"),
  // ⚠️ Esta declaración SUBREPRESENTA la constraint real. `ForeignKeyBuilder
  // .onDelete()` de Drizzle sólo acepta un string de acción ("cascade" |
  // "set null" | ...) — no hay forma de listar columnas — así que esta línea
  // sólo puede decir "ON DELETE SET NULL" a secas. En la base de datos, la
  // migración `0302_pdtp_objective_fk_set_null_column.sql` la redeclaró como
  // `ON DELETE SET NULL ("objective_id")` (columna específica, PG15+): sin
  // eso, Postgres nulifica TODAS las columnas de la FK compuesta al borrar
  // el objetivo referenciado, incluida `program_id`, que es NOT NULL, y
  // revienta con 23502 (ver I3, ronda de arreglos de la tarea 1.2 PDTP).
  // El snapshot de `drizzle-kit` tampoco distingue las dos formas —
  // `0301_snapshot.json` y `0302_snapshot.json` son idénticos en esta FK—,
  // así que NO hay ninguna herramienta que detecte una regeneración
  // accidental. Si algún día se regenera esta FK desde este archivo (p. ej.
  // `drizzle-kit generate` tras tocar esta tabla), va a volver a la forma
  // rota sin lista de columnas — hay que reescribir la migración generada a
  // mano con `ON DELETE SET NULL ("objective_id")`, igual que la 0302. La
  // red de seguridad es `db/schema-consistency.test.ts` ("borrar un objetivo
  // PDTP deja objective_id en NULL sin tocar program_id"): si esto se
  // revierte, ese test se cae.
  foreignKey({
    columns: [table.programId, table.objectiveId],
    foreignColumns: [pdtpObjectives.programId, pdtpObjectives.id],
    name: "pdtp_activities_objective_same_program_fk",
  }).onDelete("set null"),
  index("pdtp_activities_program_objective_idx").on(table.programId, table.objectiveId),
  index("pdtp_activities_program_display_order_idx").on(table.programId, table.displayOrder),
  check("pdtp_activities_n_check", sql`${table.n} >= 1`),
  check("pdtp_activities_catalog_revision_pair_check", sql`(${table.catalogActivityId} IS NULL) = (${table.catalogRevision} IS NULL)`),
  check("pdtp_activities_display_order_check", sql`${table.displayOrder} >= 0`),
  check("pdtp_activities_status_check", sql`${table.status} IN ('active', 'retired')`),
  check("pdtp_activities_retirement_check", sql`${table.status} = 'active' OR (
    length(trim(COALESCE(${table.retiredReason}, ''))) >= 10
    AND ${table.retiredEffectiveFrom} IS NOT NULL
    AND ${table.retiredAt} IS NOT NULL
  )`),
  check("pdtp_activities_schedule_mode_check", sql`${table.scheduleMode} IN ('scheduled', 'on_demand', 'triggered')`),
  check("pdtp_activities_schedule_classification_check", sql`${table.scheduleClassificationStatus} IN ('confirmed', 'needs_review')`),
  check("pdtp_activities_due_days_check", sql`${table.dueDays} IS NULL OR ${table.dueDays} >= 0`),
  check("pdtp_activities_due_hours_check", sql`${table.dueHours} IS NULL OR ${table.dueHours} >= 0`),
  // Un plazo se declara en una sola unidad. Las dos juntas serían ambiguas
  // (¿se suman? ¿manda la más corta?) y ninguna actividad del catálogo 2026
  // necesita ambas.
  check("pdtp_activities_due_days_hours_exclusive", sql`${table.dueDays} IS NULL OR ${table.dueHours} IS NULL`),
  check("pdtp_activities_manual_evidence_policy_check", sql`${table.manualEvidencePolicy} IN ('file_required', 'declaration_allowed')`),
  check("pdtp_activities_mechanism_check", sql`${table.mechanism} IN ('enganche', 'constancia', 'formulario', 'compuesta', 'sin_definir')`),
  check("prevention_pdtp_activity_indicator_mode_valid", sql`${table.indicatorMode} IN ('planned_vs_completed', 'closed_on_time', 'completed_count', 'not_applicable', 'coverage')`),
  check("pdtp_activities_subject_source_check", sql`${table.subjectSource} IS NULL OR ${table.subjectSource} IN ('dotacion', 'extintores', 'expuestos_ges', 'equipos', 'trabajadores_nuevos', 'trabajadores_capacidad')`),
  // Declarar una fuente de padrón sin medir por cobertura no significa nada: el
  // resto de los modos no tiene denominador de sujetos.
  check("pdtp_activities_subject_source_requires_coverage", sql`${table.subjectSource} IS NULL OR ${table.indicatorMode} = 'coverage'`),
  check("pdtp_activities_subject_capabilities_check", sql`(
    ${table.subjectSource} = 'trabajadores_capacidad'
    AND COALESCE(cardinality(${table.subjectCapabilityCodes}), 0) > 0
  ) OR (
    ${table.subjectSource} IS DISTINCT FROM 'trabajadores_capacidad'
    AND ${table.subjectCapabilityCodes} IS NULL
  )`),
  check("pdtp_activities_target_value_check", sql`${table.targetValue} IS NULL OR ${table.targetValue} >= 0`),
  check("pdtp_activities_min_annual_executions_check", sql`${table.minAnnualExecutions} IS NULL OR (
    ${table.minAnnualExecutions} >= 1
    AND ${table.scheduleMode} IN ('on_demand', 'triggered')
    AND ${table.indicatorMode} IN ('closed_on_time', 'coverage')
  )`),
  check("pdtp_activities_coverage_counting_check", sql`${table.coverageCounting} IN ('quantity', 'distinct_subjects')`),
  // Contar personas distintas sin padrón no tiene denominador.
  check("pdtp_activities_distinct_subjects_requires_coverage", sql`${table.coverageCounting} = 'quantity' OR ${table.indicatorMode} = 'coverage'`),
])

/**
 * Roles que acreditan el hecho operacional de una actividad.
 *
 * Esta asignación no reemplaza `responsibleSlugs`: éstos representan quién
 * planifica o responde por la medida. El ejecutor representa quién tiene que
 * entrar al módulo de destino y registrar el hecho, permitiendo flujos
 * segregados sin otorgar permisos ni alterar responsabilidades documentales.
 */
export const pdtpActivityExecutorAssignments = pgTable("pdtp_activity_executor_assignments", {
  id:          text("id").primaryKey(),
  activityId:  text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  roleId:      text("role_id").notNull().references(() => roles.id, { onDelete: "restrict" }),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:   timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_activity_executor_assignments_activity_role_unique").on(table.activityId, table.roleId),
  index("pdtp_activity_executor_assignments_role_idx").on(table.roleId),
])

/** Configuración anual del destino operacional y de su criterio de cierre. */
export const pdtpActivityExecutionConfigs = pgTable("pdtp_activity_execution_configs", {
  id:                     text("id").primaryKey(),
  activityId:             text("activity_id").notNull(),
  destinationConnectorKey: text("destination_connector_key").notNull(),
  accreditationBindingId: text("accreditation_binding_id"),
  completionPolicy:       text("completion_policy").notNull().default("manual_confirmed"),
  evidenceRequired:       boolean("evidence_required").notNull().default(false),
  acceptedEvidenceKinds:  jsonb("accepted_evidence_kinds").notNull().default([]),
  /**
   * Cómo se acredita la actividad (contenido firmado desde el esquema 21 de la
   * huella). Guarda la intención cuando no se puede derivar:
   *
   *   `instrument`   la regla necesita un instrumento (curso, plantilla, plan,
   *                  tipo documental). Sin vínculo operativo vigente queda
   *                  «Pendiente de vinculación» y ningún hecho la acredita:
   *                  sólo cuentan los instrumentos vinculados.
   *   `native_event` se acredita con un hecho propio del sistema
   *                  (`completionEventKey`), sin instrumento.
   *   `manual`       se registra con constancia y revisión.
   *   `null`         actividad histórica: conserva la resolución por catálogo
   *                  y números heredados.
   */
  accreditationMode:      text("accreditation_mode"),
  /** `<conector>:<evento>` que acredita cuando `accreditationMode = 'native_event'`. */
  completionEventKey:     text("completion_event_key"),
  createdAt:              timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:              timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_activity_execution_configs_activity_unique").on(table.activityId),
  index("pdtp_activity_execution_configs_connector_idx").on(table.destinationConnectorKey),
  foreignKey({ columns: [table.activityId], foreignColumns: [pdtpActivities.id], name: "pdtp_exec_cfg_activity_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.accreditationBindingId], foreignColumns: [pdtpAccreditationBindings.id], name: "pdtp_exec_cfg_binding_fk" }).onDelete("set null"),
  check("pdtp_activity_execution_configs_policy_check", sql`${table.completionPolicy} IN ('manual_confirmed', 'source_completed', 'source_approved', 'checklist_completed')`),
  check("pdtp_activity_execution_configs_evidence_kinds_check", sql`jsonb_typeof(${table.acceptedEvidenceKinds}) = 'array'`),
  check("pdtp_activity_execution_configs_mode_check", sql`${table.accreditationMode} IS NULL OR ${table.accreditationMode} IN ('instrument', 'native_event', 'manual')`),
  check("pdtp_activity_execution_configs_completion_event_check", sql`${table.completionEventKey} IS NULL OR (
    ${table.accreditationMode} = 'native_event' AND ${table.completionEventKey} ~ '^[a-z_]+:[a-z_]+$'
  )`),
])

/**
 * Aplicación operativa de una compatibilidad de catálogo a una actividad anual.
 *
 * Es la única relación entre una actividad del programa y un instrumento, la
 * misma para los dos sentidos de la interfaz (desde el PDTP y desde el
 * submódulo). No entra en la huella firmada: vincular un curso a una regla
 * abierta después de firmar no cambia el compromiso, igual que asignar
 * responsables por faena (`pdtp_activity_worksite_assignees`).
 *
 * **Vigencia por fecha, nunca borrado.** Desvincular o cambiar cierra la fila
 * (`validUntil`, exclusivo) y, si corresponde, abre otra: quién acreditaba qué
 * en una fecha pasada sigue contestándose y un período cerrado no se reescribe.
 *
 * `worksiteId = null` aplica a todas las faenas del programa donde la actividad
 * aplica; una fila con faena aplica sólo ahí (la faena A configurada y la B
 * pendiente). `requirementKey = null` es una alternativa («cualquiera»); filas
 * con clave declaran requisitos que deben cumplirse todos.
 */
export const pdtpActivityInstrumentLinks = pgTable("pdtp_activity_instrument_links", {
  id:               text("id").primaryKey(),
  programId:        text("program_id").notNull(),
  activityId:       text("activity_id").notNull(),
  bindingId:        text("binding_id").notNull(),
  worksiteId:       text("worksite_id"),
  requirementKey:   text("requirement_key"),
  validFrom:        date("valid_from", { mode: "string" }).notNull(),
  validUntil:       date("valid_until", { mode: "string" }),
  origin:           text("origin").notNull().default("manual"),
  reason:           text("reason"),
  createdByUserId:  text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  endedByUserId:    text("ended_by_user_id").references(() => users.id, { onDelete: "set null" }),
  endedAt:          timestamp("ended_at", { withTimezone: true, mode: "string" }),
  endReason:        text("end_reason"),
}, (table) => [
  // Nombres explícitos: los derivados superan los 63 bytes de Postgres.
  foreignKey({ columns: [table.programId], foreignColumns: [pdtpPrograms.id], name: "pdtp_instr_link_program_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.activityId], foreignColumns: [pdtpActivities.id], name: "pdtp_instr_link_activity_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.bindingId], foreignColumns: [pdtpAccreditationBindings.id], name: "pdtp_instr_link_binding_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.worksiteId], foreignColumns: [worksites.id], name: "pdtp_instr_link_worksite_fk" }).onDelete("cascade"),
  // Una sola aplicación abierta por (actividad, compatibilidad, faena): repetir
  // la misma petición no duplica. Dos índices porque NULL no choca con NULL.
  uniqueIndex("pdtp_instr_links_open_all_unique").on(table.activityId, table.bindingId)
    .where(sql`${table.worksiteId} IS NULL AND ${table.validUntil} IS NULL`),
  uniqueIndex("pdtp_instr_links_open_worksite_unique").on(table.activityId, table.bindingId, table.worksiteId)
    .where(sql`${table.worksiteId} IS NOT NULL AND ${table.validUntil} IS NULL`),
  index("pdtp_instr_links_binding_idx").on(table.bindingId),
  index("pdtp_instr_links_program_activity_idx").on(table.programId, table.activityId),
  check("pdtp_instr_links_validity_check", sql`${table.validUntil} IS NULL OR ${table.validUntil} >= ${table.validFrom}`),
  check("pdtp_instr_links_end_check", sql`(${table.validUntil} IS NULL) = (${table.endedAt} IS NULL)`),
  check("pdtp_instr_links_origin_check", sql`${table.origin} IN ('manual', 'batch', 'copy', 'revision', 'legacy_migration')`),
  check("pdtp_instr_links_requirement_check", sql`${table.requirementKey} IS NULL OR length(trim(${table.requirementKey})) BETWEEN 1 AND 60`),
])

/**
 * Decisión explícita sobre una diferencia entre una revisión anual y la Base
 * preventiva vigente. `kept` no altera el programa; `applied` es el registro
 * auditable de que el operador adoptó la diferencia concreta de la Base.
 */
export const pdtpRevisionDiffDecisions = pgTable("pdtp_revision_diff_decisions", {
  id:                    text("id").primaryKey(),
  programId:             text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  baseTemplateVersionId: text("base_template_version_id").notNull(),
  activityIdentity:      text("activity_identity").notNull(),
  decision:              text("decision").notNull(),
  decidedByUserId:       text("decided_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  decidedAt:             timestamp("decided_at", { withTimezone: true, mode: "string" }).notNull(),
  createdAt:             timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:             timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_revision_diff_decisions_program_base_identity_unique").on(table.programId, table.baseTemplateVersionId, table.activityIdentity),
  index("pdtp_revision_diff_decisions_program_idx").on(table.programId),
  foreignKey({
    columns: [table.baseTemplateVersionId],
    foreignColumns: [pdtpProgramTemplateVersions.id],
    name: "pdtp_rev_diff_base_version_fk",
  }).onDelete("restrict"),
  check("pdtp_revision_diff_decisions_identity_check", sql`length(trim(${table.activityIdentity})) > 0`),
  check("pdtp_revision_diff_decisions_decision_check", sql`${table.decision} IN ('applied', 'kept')`),
])

export const pdtpActivitySchedule = pgTable("pdtp_activity_schedule", {
  id:              text("id").primaryKey(),
  activityId:      text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  year:            integer("year").notNull(),
  month:           integer("month").notNull(),
  week:            integer("week").notNull(),
  plannedQuantity: numeric("planned_quantity", { precision: 10, scale: 2, mode: "number" }).notNull().default(0),
  sourceColumn:    text("source_column").notNull(),
}, (table) => [
  uniqueIndex("pdtp_activity_schedule_activity_period_unique").on(table.activityId, table.year, table.month, table.week),
  index("pdtp_activity_schedule_year_month_idx").on(table.year, table.month),
  check("pdtp_activity_schedule_month_check", sql`${table.month} BETWEEN 1 AND 12`),
  check("pdtp_activity_schedule_week_check", sql`${table.week} BETWEEN 1 AND 4`),
  check("pdtp_activity_schedule_quantity_check", sql`${table.plannedQuantity} >= 0`),
])

/** Ocurrencia fechada e independiente de la definición anual. */
export const pdtpScheduledInstances = pgTable("pdtp_scheduled_instances", {
  id:                    text("id").primaryKey(),
  programId:             text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  activityId:            text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  worksiteId:            text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  scheduledFor:          date("scheduled_for", { mode: "string" }).notNull(),
  isoWeekYear:           integer("iso_week_year").notNull(),
  isoWeek:               integer("iso_week").notNull(),
  plannedQuantity:       numeric("planned_quantity", { precision: 10, scale: 2, mode: "number" }).notNull().default(1),
  status:                text("status").notNull().default("pending"),
  responsibleSlug:       text("responsible_slug"),
  responsibleUserId:     text("responsible_user_id").references(() => users.id, { onDelete: "set null" }),
  responsibleRoleSnapshot: text("responsible_role_snapshot"),
  startedAt:             timestamp("started_at", { withTimezone: true, mode: "string" }),
  startedByUserId:       text("started_by_user_id").references(() => users.id, { onDelete: "set null" }),
  completedAt:           timestamp("completed_at", { withTimezone: true, mode: "string" }),
  completedByUserId:     text("completed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  notApplicableReason:   text("not_applicable_reason"),
  cancelledAt:           timestamp("cancelled_at", { withTimezone: true, mode: "string" }),
  cancelledByUserId:     text("cancelled_by_user_id").references(() => users.id, { onDelete: "set null" }),
  cancellationReason:    text("cancellation_reason"),
  idempotencyKey:        text("idempotency_key").notNull(),
  sourceMetadataJson:    jsonb("source_metadata_json").notNull().default({}),
  createdAt:             timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:             timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_scheduled_instances_idempotency_unique").on(table.idempotencyKey),
  uniqueIndex("pdtp_scheduled_instances_activity_worksite_date_unique").on(table.activityId, table.worksiteId, table.scheduledFor),
  index("pdtp_scheduled_instances_program_period_idx").on(table.programId, table.scheduledFor),
  index("pdtp_scheduled_instances_worksite_status_idx").on(table.worksiteId, table.status, table.scheduledFor),
  check("pdtp_scheduled_instances_status_check", sql`${table.status} IN ('pending', 'in_progress', 'submitted', 'completed', 'not_applicable', 'cancelled')`),
  check("pdtp_scheduled_instances_iso_week_check", sql`${table.isoWeek} BETWEEN 1 AND 53`),
  check("pdtp_scheduled_instances_quantity_check", sql`${table.plannedQuantity} > 0`),
  // M-09 (auditoría 2026-09-28): mismo mínimo de 10 caracteres que el resto
  // de los motivos del módulo (antes 3).
  check("pdtp_scheduled_instances_not_applicable_reason_check", sql`${table.status} <> 'not_applicable' OR length(trim(COALESCE(${table.notApplicableReason}, ''))) >= 10`),
  check("pdtp_scheduled_instances_cancel_reason_check", sql`${table.status} <> 'cancelled' OR length(trim(COALESCE(${table.cancellationReason}, ''))) >= 10`),
])

/**
 * PREV-C07 sobre ocurrencias (0334): solicitud de "no aplica" o de cancelación
 * de una ocurrencia programada. Las dos sacan la ocurrencia del denominador,
 * así que siguen la regla del N/A de celda (D8): nacen `pending_review` y la
 * ocurrencia no cambia de estado —sigue contando— hasta que otra persona con
 * `prevention:pdtp:approve` la aprueba (`approved`: recién ahí la ocurrencia
 * pasa a `not_applicable`/`cancelled`) o la rechaza (`rejected`). Quien la
 * pidió puede retirarla (`withdrawn`), y una ejecución aprobada que cumple la
 * ocurrencia también la retira.
 *
 * Es una tabla y no columnas en la ocurrencia para conservar el historial: una
 * ocurrencia puede tener una solicitud rechazada y después otra. Los "no
 * aplica" y cancelaciones anteriores a 0334 no tienen fila y quedan como están.
 */
export const pdtpScheduledInstanceOutcomeRequests = pgTable("pdtp_scheduled_instance_outcome_requests", {
  id:                 text("id").primaryKey(),
  instanceId:         text("instance_id").notNull(),
  outcome:            text("outcome").notNull(),
  reason:             text("reason").notNull(),
  /** Evidencia adjunta al pedirla; se copia a la ocurrencia al aprobar. */
  evidenceRef:        text("evidence_ref"),
  status:             text("status").notNull().default("pending_review"),
  requestedByUserId:  text("requested_by_user_id").notNull(),
  requestedAt:        timestamp("requested_at", { withTimezone: true, mode: "string" }).notNull(),
  /** SET NULL: dar de baja a quien revisó no borra la revisión. */
  reviewedByUserId:   text("reviewed_by_user_id"),
  reviewedAt:         timestamp("reviewed_at", { withTimezone: true, mode: "string" }),
  reviewReason:       text("review_reason"),
  withdrawnByUserId:  text("withdrawn_by_user_id"),
  withdrawnAt:        timestamp("withdrawn_at", { withTimezone: true, mode: "string" }),
  withdrawReason:     text("withdraw_reason"),
}, (table) => [
  // Nombres explícitos: los que arma Drizzle pasan los 63 caracteres de
  // Postgres y quedarían truncados.
  foreignKey({ columns: [table.instanceId], foreignColumns: [pdtpScheduledInstances.id], name: "pdtp_sched_outcome_requests_instance_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.requestedByUserId], foreignColumns: [users.id], name: "pdtp_sched_outcome_requests_requested_by_fk" }),
  foreignKey({ columns: [table.reviewedByUserId], foreignColumns: [users.id], name: "pdtp_sched_outcome_requests_reviewed_by_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.withdrawnByUserId], foreignColumns: [users.id], name: "pdtp_sched_outcome_requests_withdrawn_by_fk" }).onDelete("set null"),
  // Una sola solicitud en revisión por ocurrencia: dos pendientes dejarían al
  // revisor aprobando una sin ver la otra.
  uniqueIndex("pdtp_sched_outcome_requests_pending_unique").on(table.instanceId).where(sql`${table.status} = 'pending_review'`),
  index("pdtp_sched_outcome_requests_instance_idx").on(table.instanceId),
  index("pdtp_sched_outcome_requests_status_idx").on(table.status, table.requestedAt),
  check("pdtp_sched_outcome_requests_outcome_check", sql`${table.outcome} IN ('not_applicable', 'cancelled')`),
  check("pdtp_sched_outcome_requests_status_check", sql`${table.status} IN ('pending_review', 'approved', 'rejected', 'withdrawn')`),
  check("pdtp_sched_outcome_requests_reason_check", sql`length(trim(${table.reason})) >= 10`),
  // Segregación: quien pidió no revisa su propia solicitud.
  check("pdtp_sched_outcome_requests_reviewer_check", sql`${table.reviewedByUserId} IS NULL OR ${table.reviewedByUserId} <> ${table.requestedByUserId}`),
  check("pdtp_sched_outcome_requests_reviewed_check", sql`${table.status} NOT IN ('approved', 'rejected') OR ${table.reviewedAt} IS NOT NULL`),
  check("pdtp_sched_outcome_requests_rejected_check", sql`${table.status} <> 'rejected' OR length(trim(COALESCE(${table.reviewReason}, ''))) >= 10`),
  check("pdtp_sched_outcome_requests_withdrawn_check", sql`${table.status} <> 'withdrawn' OR ${table.withdrawnAt} IS NOT NULL`),
])

/**
 * PRV-05 / PRV-12 (auditoría 2026-09-28): cambios que sacan algo del
 * cumplimiento y que una sola persona podía hacer sin revisión.
 *
 * - `obligation_cancellation`: cancelar una obligación "cuando corresponda"
 *   la saca del indicador de plazos. Antes bastaba el permiso y un motivo, y
 *   ni siquiera se respetaba un mes cerrado.
 * - `execution_annulment`: anular una ejecución manual ya aprobada (un error
 *   del aprobador, una evidencia que resultó falsa). Antes no existía ninguna
 *   vía: la aprobación quedaba para siempre.
 * - `override_reduction` (M-06): bajar la meta de una faena en una celda saca
 *   planificado del denominador. `targetId` es el id determinista del override
 *   y `payloadJson` la celda y la cantidad pedida.
 *
 * Mismo contrato que `pdtp_scheduled_instance_outcome_requests`: la pide una
 * persona con motivo, la revisa otra, y la fila queda como historial.
 */
export const pdtpReviewRequests = pgTable("pdtp_review_requests", {
  id:                 text("id").primaryKey(),
  kind:               text("kind").notNull(),
  /** Obligación o ejecución, según `kind`. */
  targetId:           text("target_id").notNull(),
  programId:          text("program_id").notNull(),
  worksiteId:         text("worksite_id").notNull(),
  reason:             text("reason").notNull(),
  /** Datos propios del tipo (celda y cantidad de un `override_reduction`). */
  payloadJson:        jsonb("payload_json"),
  status:             text("status").notNull().default("pending_review"),
  requestedByUserId:  text("requested_by_user_id").notNull(),
  requestedAt:        timestamp("requested_at", { withTimezone: true, mode: "string" }).notNull(),
  reviewedByUserId:   text("reviewed_by_user_id"),
  reviewedAt:         timestamp("reviewed_at", { withTimezone: true, mode: "string" }),
  reviewReason:       text("review_reason"),
  withdrawnByUserId:  text("withdrawn_by_user_id"),
  withdrawnAt:        timestamp("withdrawn_at", { withTimezone: true, mode: "string" }),
}, (table) => [
  foreignKey({ columns: [table.programId], foreignColumns: [pdtpPrograms.id], name: "pdtp_review_requests_program_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.worksiteId], foreignColumns: [worksites.id], name: "pdtp_review_requests_worksite_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.requestedByUserId], foreignColumns: [users.id], name: "pdtp_review_requests_requested_by_fk" }),
  foreignKey({ columns: [table.reviewedByUserId], foreignColumns: [users.id], name: "pdtp_review_requests_reviewed_by_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.withdrawnByUserId], foreignColumns: [users.id], name: "pdtp_review_requests_withdrawn_by_fk" }).onDelete("set null"),
  uniqueIndex("pdtp_review_requests_pending_unique").on(table.kind, table.targetId).where(sql`${table.status} = 'pending_review'`),
  index("pdtp_review_requests_status_idx").on(table.status, table.worksiteId, table.requestedAt),
  check("pdtp_review_requests_kind_check", sql`${table.kind} IN ('obligation_cancellation', 'execution_annulment', 'override_reduction')`),
  check("pdtp_review_requests_status_check", sql`${table.status} IN ('pending_review', 'approved', 'rejected', 'withdrawn')`),
  check("pdtp_review_requests_reason_check", sql`length(trim(${table.reason})) >= 10`),
  check("pdtp_review_requests_reviewer_check", sql`${table.reviewedByUserId} IS NULL OR ${table.reviewedByUserId} <> ${table.requestedByUserId}`),
  check("pdtp_review_requests_reviewed_check", sql`${table.status} NOT IN ('approved', 'rejected') OR ${table.reviewedAt} IS NOT NULL`),
  check("pdtp_review_requests_rejected_check", sql`${table.status} <> 'rejected' OR length(trim(COALESCE(${table.reviewReason}, ''))) >= 10`),
  check("pdtp_review_requests_withdrawn_check", sql`${table.status} <> 'withdrawn' OR ${table.withdrawnAt} IS NOT NULL`),
])

export type PdtpReviewRequest = typeof pdtpReviewRequests.$inferSelect

/**
 * PREV-M02-B (0334): registro de cada archivo subido a
 * `storage/pdtp-evidence/` por `POST /api/prevencion/pdtp/evidence`. Un
 * archivo recién subido todavía no lo referencia ninguna fila, y antes
 * cualquiera que conociera su nombre podía vincularlo desde otra faena. Con
 * este registro, `assertPdtpEvidenceLinkable` exige que una ruta sin
 * referencias sea de la faena destino y de quien la subió.
 *
 * El sha256 es el del buffer que se escribió: el escaneo de integridad lo usa
 * cuando la fila que referencia el archivo no guardó uno.
 */
export const pdtpEvidenceUploads = pgTable("pdtp_evidence_uploads", {
  /** Ruta relativa tal como la devuelve la subida (`storage/pdtp-evidence/...`). */
  path:               text("path").primaryKey(),
  /** SET NULL: dar de baja a quien subió deja el archivo sin dueño vinculable. */
  uploadedByUserId:   text("uploaded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  worksiteId:         text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  activityId:         text("activity_id").references(() => pdtpActivities.id, { onDelete: "set null" }),
  sha256:             text("sha256").notNull(),
  sizeBytes:          integer("size_bytes").notNull(),
  mimeType:           text("mime_type").notNull(),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("pdtp_evidence_uploads_worksite_idx").on(table.worksiteId),
  check("pdtp_evidence_uploads_sha256_check", sql`${table.sha256} ~ '^[0-9a-f]{64}$'`),
  check("pdtp_evidence_uploads_size_check", sql`${table.sizeBytes} > 0`),
])

/** Ocurrencia ejecutable de una actividad. Para `triggered` y `on_demand`
 * constituye el denominador real; no se infiere una cuota cuando no hubo
 * casos. La fuente e idempotencyKey permiten enlazar eventos operacionales
 * sin duplicar cumplimiento. */
export const pdtpObligations = pgTable("pdtp_obligations", {
  id:                text("id").primaryKey(),
  programId:         text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  activityId:        text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  worksiteId:        text("worksite_id").notNull().references(() => worksites.id),
  mode:              text("mode").notNull(),
  status:            text("status").notNull().default("pending"),
  triggerType:       text("trigger_type"),
  sourceType:        text("source_type"),
  sourceId:          text("source_id"),
  sourceOccurredAt:  timestamp("source_occurred_at", { withTimezone: true, mode: "string" }),
  dueAt:             timestamp("due_at", { withTimezone: true, mode: "string" }),
  plannedQuantity:   numeric("planned_quantity", { precision: 10, scale: 2, mode: "number" }).notNull().default(1),
  completedQuantity: numeric("completed_quantity", { precision: 10, scale: 2, mode: "number" }).notNull().default(0),
  idempotencyKey:    text("idempotency_key").notNull(),
  origin:            text("origin").notNull(),
  manualReason:      text("manual_reason"),
  sourceMetadataJson: jsonb("source_metadata_json").notNull().default({}),
  createdByUserId:   text("created_by_user_id").references(() => users.id),
  reportedAt:        timestamp("reported_at", { withTimezone: true, mode: "string" }),
  completedAt:       timestamp("completed_at", { withTimezone: true, mode: "string" }),
  cancelledByUserId: text("cancelled_by_user_id").references(() => users.id),
  cancelledAt:       timestamp("cancelled_at", { withTimezone: true, mode: "string" }),
  cancellationReason: text("cancellation_reason"),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:         timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_obligations_idempotency_key_unique").on(table.idempotencyKey),
  index("pdtp_obligations_scope_status_due_idx").on(table.worksiteId, table.status, table.dueAt),
  index("pdtp_obligations_program_mode_idx").on(table.programId, table.mode),
  index("pdtp_obligations_source_idx").on(table.sourceType, table.sourceId),
  // PREV-M09: búsquedas por actividad y faena (obligación abierta por sujeto,
  // conectores RIOHS/RE-20) y el chequeo de la FK de `activity_id`.
  index("pdtp_obligations_activity_worksite_idx").on(table.activityId, table.worksiteId),
  check("pdtp_obligations_mode_check", sql`${table.mode} IN ('on_demand', 'triggered')`),
  check("pdtp_obligations_status_check", sql`${table.status} IN ('pending', 'overdue', 'reported', 'completed', 'cancelled')`),
  check("pdtp_obligations_origin_check", sql`${table.origin} IN ('manual', 'integration')`),
  check("pdtp_obligations_quantity_check", sql`${table.plannedQuantity} > 0 AND ${table.completedQuantity} >= 0`),
  check("pdtp_obligations_manual_reason_check", sql`${table.origin} <> 'manual' OR length(trim(COALESCE(${table.manualReason}, ''))) >= 10`),
  check("pdtp_obligations_cancel_reason_check", sql`${table.status} <> 'cancelled' OR length(trim(COALESCE(${table.cancellationReason}, ''))) >= 10`),
])

export const pdtpExecutions = pgTable("pdtp_executions", {
  id:               text("id").primaryKey(),
  /** `restrict` (PREV-M04): una ejecución aprobada es evidencia de cumplimiento.
   * Antes el borrado de un programa o actividad la arrastraba por cascada, y un
   * SQL manual se llevaba ejecuciones aprobadas sin rastro. Quien borra una
   * actividad debe borrar antes, explícitamente, lo que sí puede irse
   * (`deletePdtpProgram`, D26). */
  activityId:       text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "restrict" }),
  worksiteId:       text("worksite_id").notNull().references(() => worksites.id),
  year:             integer("year").notNull(),
  month:            integer("month").notNull(),
  week:             integer("week").notNull(),
  executedQuantity: numeric("executed_quantity", { precision: 10, scale: 2, mode: "number" }).notNull().default(0),
  status:           text("status").notNull().default("draft"),
  evidenceText:     text("evidence_text"),
  evidenceUrl:      text("evidence_url"),
  evidencePhotos:   jsonb("evidence_photos").notNull().default([]),
  executedByUserId: text("executed_by_user_id").references(() => users.id),
  executedAt:       timestamp("executed_at", { withTimezone: true, mode: "string" }),
  approvedByUserId: text("approved_by_user_id").references(() => users.id),
  approvedAt:       timestamp("approved_at", { withTimezone: true, mode: "string" }),
  rejectedByUserId: text("rejected_by_user_id").references(() => users.id),
  rejectedAt:       timestamp("rejected_at", { withTimezone: true, mode: "string" }),
  rejectionReason:  text("rejection_reason"),
  origin:            text("origin").notNull().default("manual"),
  sourceType:        text("source_type"),
  sourceId:          text("source_id"),
  idempotencyKey:    text("idempotency_key"),
  importBatchId:     text("import_batch_id").references(() => pdtpImportBatches.id, { onDelete: "set null" }),
  sourceMetadataJson: jsonb("source_metadata_json").notNull().default({}),
  evidenceStatus:    text("evidence_status").notNull().default("pending"),
  obligationId:      text("obligation_id").references(() => pdtpObligations.id, { onDelete: "set null" }),
  scheduledInstanceId: text("scheduled_instance_id"),
  /**
   * PRV-08 (auditoría 2026-09-28): orden de la carga manual dentro de su celda.
   * La 1 es la carga de siempre; una 2, 3… es un complemento que se registra
   * cuando la anterior ya está aprobada (4 charlas planificadas, 2 aprobadas: las
   * otras 2 se registran en la misma semana y pasan por aprobación). Antes la
   * celda quedaba cerrada y el resto sólo cabía con una fecha falsa.
   */
  sequence:         integer("sequence").notNull().default(1),
  /**
   * Identidad del sujeto que aporta esta ejecución (`worker:<id>`), sólo en
   * hechos nominales (una asistencia). Las actividades con
   * `coverageCounting = 'distinct_subjects'` cuentan sujetos distintos entre
   * sus ejecuciones aprobadas: dos asistencias de la misma persona son una
   * persona, y anular una conserva a la persona si la otra sigue válida.
   */
  subjectKey:       text("subject_key"),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:        timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("pdtp_executions_subject_idx").on(table.activityId, table.worksiteId, table.year, table.subjectKey).where(sql`${table.subjectKey} IS NOT NULL`),
  // Una sola carga editable/manual por celda y secuencia. Las integraciones tienen su propia
  // identidad (`idempotency_key`) y pueden coexistir en el mismo período: así
  // una inspección no aprueba ni sobrescribe una carga humana pendiente y dos
  // inspecciones simultáneas no compiten por la misma fila física.
  uniqueIndex("pdtp_executions_activity_scope_period_unique").on(table.activityId, table.worksiteId, table.year, table.month, table.week, table.sequence).where(sql`${table.obligationId} IS NULL AND ${table.origin} <> 'integration'`),
  check("pdtp_executions_sequence_check", sql`${table.sequence} >= 1`),
  uniqueIndex("pdtp_executions_obligation_unique").on(table.obligationId),
  index("pdtp_executions_worksite_period_idx").on(table.worksiteId, table.year, table.month),
  index("pdtp_executions_status_idx").on(table.status),
  uniqueIndex("pdtp_executions_idempotency_key_unique").on(table.idempotencyKey),
  uniqueIndex("pdtp_executions_scheduled_instance_unique").on(table.scheduledInstanceId),
  index("pdtp_executions_import_batch_idx").on(table.importBatchId),
  // PREV-M09: el único índice que empezaba por `activity_id` era el único
  // parcial de arriba, que no sirve fuera de su predicado (ni para el chequeo
  // de la FK de `activity_id`). El redundante
  // `pdtp_executions_scheduled_instance_idx` se retiró: el único
  // `pdtp_executions_scheduled_instance_unique` cubre la misma columna.
  index("pdtp_executions_activity_worksite_year_idx").on(table.activityId, table.worksiteId, table.year),
  foreignKey({ columns: [table.scheduledInstanceId], foreignColumns: [pdtpScheduledInstances.id], name: "pdtp_exec_scheduled_instance_fk" }).onDelete("set null"),
  check("pdtp_executions_status_check", sql`${table.status} IN ('draft', 'submitted', 'approved', 'rejected')`),
  check("pdtp_executions_month_check", sql`${table.month} BETWEEN 1 AND 12`),
  check("pdtp_executions_week_check", sql`${table.week} BETWEEN 1 AND 4`),
  check("pdtp_executions_quantity_check", sql`${table.executedQuantity} >= 0`),
  check("pdtp_executions_origin_check", sql`${table.origin} IN ('manual', 'xlsx_import', 'integration')`),
  check("pdtp_executions_evidence_status_check", sql`${table.evidenceStatus} IN ('pending', 'provided', 'not_required', 'migrated_without_attachment')`),
])

/** Offset configurable para avisar una instancia fechada. Un valor negativo
 * ocurre antes del vencimiento; cero el día/hora objetivo; positivo después. */
export const pdtpActivityReminderRules = pgTable("pdtp_activity_reminder_rules", {
  id:                text("id").primaryKey(),
  activityId:        text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  offsetValue:       integer("offset_value").notNull(),
  offsetUnit:        text("offset_unit").notNull().default("day"),
  recipientKind:     text("recipient_kind").notNull().default("responsible"),
  recipientUserId:   text("recipient_user_id").references(() => users.id, { onDelete: "set null" }),
  isActive:          boolean("is_active").notNull().default(true),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:         timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("pdtp_activity_reminder_rules_activity_idx").on(table.activityId, table.isActive),
  check("pdtp_activity_reminder_rules_unit_check", sql`${table.offsetUnit} IN ('hour', 'day')`),
  check("pdtp_activity_reminder_rules_recipient_check", sql`${table.recipientKind} IN ('responsible', 'role', 'user')`),
  check("pdtp_activity_reminder_rules_user_recipient_check", sql`${table.recipientKind} = 'user' OR ${table.recipientUserId} IS NULL`),
])

export const pdtpReminderDeliveries = pgTable("pdtp_reminder_deliveries", {
  id:                 text("id").primaryKey(),
  scheduledInstanceId: text("scheduled_instance_id").notNull(),
  reminderRuleId:     text("reminder_rule_id").notNull(),
  recipientUserId:    text("recipient_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status:             text("status").notNull().default("sent"),
  deliveredAt:        timestamp("delivered_at", { withTimezone: true, mode: "string" }),
  errorMessage:       text("error_message"),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_reminder_deliveries_dedupe_unique").on(table.scheduledInstanceId, table.reminderRuleId, table.recipientUserId),
  index("pdtp_reminder_deliveries_status_idx").on(table.status, table.createdAt),
  foreignKey({ columns: [table.scheduledInstanceId], foreignColumns: [pdtpScheduledInstances.id], name: "pdtp_reminder_delivery_instance_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.reminderRuleId], foreignColumns: [pdtpActivityReminderRules.id], name: "pdtp_reminder_delivery_rule_fk" }).onDelete("cascade"),
  check("pdtp_reminder_deliveries_status_check", sql`${table.status} IN ('sent', 'failed')`),
])

/** Libro durable de señales emitidas por conectores. La clave única permite
 * reintentar un evento sin crear obligaciones idénticas. */
export const pdtpTriggerEvents = pgTable("pdtp_trigger_events", {
  id:                 text("id").primaryKey(),
  connectorKey:       text("connector_key").notNull(),
  eventKey:           text("event_key").notNull(),
  sourceType:         text("source_type").notNull(),
  sourceId:           text("source_id").notNull(),
  // El libro es durable mientras la faena existe; si una faena se elimina de
  // una base de pruebas o por una purga administrativa, sus señales ya no
  // pueden reconciliarse y se eliminan junto con el alcance que las originó.
  worksiteId:         text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  occurredAt:         timestamp("occurred_at", { withTimezone: true, mode: "string" }).notNull(),
  idempotencyKey:     text("idempotency_key").notNull(),
  payloadJson:        jsonb("payload_json").notNull().default({}),
  status:             text("status").notNull().default("pending"),
  obligationId:      text("obligation_id").references(() => pdtpObligations.id, { onDelete: "set null" }),
  processedAt:        timestamp("processed_at", { withTimezone: true, mode: "string" }),
  attempts:           integer("attempts").notNull().default(0),
  lastError:          text("last_error"),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_trigger_events_idempotency_unique").on(table.idempotencyKey),
  index("pdtp_trigger_events_pending_idx").on(table.status, table.occurredAt),
  index("pdtp_trigger_events_connector_event_idx").on(table.connectorKey, table.eventKey),
  check("pdtp_trigger_events_status_check", sql`${table.status} IN ('pending', 'processed', 'ignored', 'error')`),
  check("pdtp_trigger_events_attempts_check", sql`${table.attempts} >= 0`),
])

/**
 * Desvíos por celda (actividad × faena × año/mes/semana): la explicación de
 * por qué una celda no tiene una ejecución "normal" — no se hizo, no aplica,
 * o se reprogramó para otra celda.
 *
 * No es un estado nuevo en `pdtp_executions` a propósito: esa tabla tiene un
 * índice único parcial que admite una sola fila manual por celda
 * (`pdtp_executions_activity_scope_period_unique`), pensado para que una
 * carga humana pendiente no compita con una integración. Meter "no
 * realizada" ahí colisionaría con esa fila manual y obligaría a tocar el
 * CHECK de `status` y todos los consumidores de `status IN ('submitted',
 * 'approved')`. Además un desvío es un hecho operacional, no contenido del
 * documento firmado: no debe entrar en la huella de `content-digest.ts`, así
 * que vive en su propia tabla, fuera de lo que el hash del programa cubre.
 */
export const pdtpExecutionDeviations = pgTable("pdtp_execution_deviations", {
  id:                 text("id").primaryKey(),
  /** `restrict` (PREV-M04): un desvío revisado explica el denominador de un
   * mes que pudo cerrarse; no se va por cascada con la actividad. */
  activityId:         text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "restrict" }),
  worksiteId:         text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  year:               integer("year").notNull(),
  month:              integer("month").notNull(),
  week:               integer("week").notNull(),
  kind:               text("kind").notNull(),
  reason:             text("reason").notNull(),
  /** Sólo para `kind = 'reprogrammed'`: la celda destino. */
  targetMonth:        integer("target_month"),
  targetWeek:         integer("target_week"),
  status:             text("status").notNull().default("active"),
  createdByUserId:    text("created_by_user_id").notNull().references(() => users.id),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  withdrawnByUserId:  text("withdrawn_by_user_id").references(() => users.id),
  withdrawnAt:        timestamp("withdrawn_at", { withTimezone: true, mode: "string" }),
  withdrawReason:     text("withdraw_reason"),
  /**
   * PREV-C07 (D8): revisión del "No aplica". Un N/A nuevo nace
   * `pending_review` y no toca el denominador hasta que otra persona con
   * `prevention:pdtp:approve` lo aprueba (`active`) o lo rechaza
   * (`rejected`). SET NULL: dar de baja a quien revisó no borra la revisión.
   */
  reviewedByUserId:   text("reviewed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  reviewedAt:         timestamp("reviewed_at", { withTimezone: true, mode: "string" }),
  reviewReason:       text("review_reason"),
}, (table) => [
  // Una sola celda puede tener un desvío abierto a la vez —vigente o esperando
  // revisión—; retirarlo o rechazarlo libera la celda para registrar otro. Un
  // N/A pendiente ocupa la celda: dos declaraciones en revisión sobre la misma
  // semana dejarían al revisor aprobando una sin ver la otra.
  uniqueIndex("pdtp_execution_deviations_cell_open_unique").on(table.activityId, table.worksiteId, table.year, table.month, table.week).where(sql`${table.status} IN ('active', 'pending_review')`),
  index("pdtp_execution_deviations_worksite_period_idx").on(table.worksiteId, table.year, table.month),
  check("pdtp_execution_deviations_month_check", sql`${table.month} BETWEEN 1 AND 12`),
  check("pdtp_execution_deviations_week_check", sql`${table.week} BETWEEN 1 AND 4`),
  check("pdtp_execution_deviations_kind_check", sql`${table.kind} IN ('not_performed', 'not_applicable', 'reprogrammed')`),
  check("pdtp_execution_deviations_reason_check", sql`length(trim(${table.reason})) >= 10`),
  check("pdtp_execution_deviations_status_check", sql`${table.status} IN ('active', 'pending_review', 'rejected', 'withdrawn')`),
  // Sólo el "No aplica" pasa por revisión: los otros dos tipos no sacan
  // planificado del denominador sin dejar rastro (D8).
  // M-06 (auditoría 2026-09-28): la reprogramación también nace en revisión.
  check("pdtp_execution_deviations_pending_review_kind_check", sql`${table.status} NOT IN ('pending_review', 'rejected') OR ${table.kind} IN ('not_applicable', 'reprogrammed')`),
  // Segregación: quien declaró no revisa su propia declaración.
  check("pdtp_execution_deviations_reviewer_not_creator_check", sql`${table.reviewedByUserId} IS NULL OR ${table.reviewedByUserId} <> ${table.createdByUserId}`),
  // Un rechazo explica por qué. El actor no se exige acá: la FK es SET NULL.
  check("pdtp_execution_deviations_rejected_check", sql`${table.status} <> 'rejected' OR (${table.reviewedAt} IS NOT NULL AND length(trim(COALESCE(${table.reviewReason}, ''))) >= 10)`),
  // Equivalencia, no implicación: un `reprogrammed` SIEMPRE trae destino, y
  // ningún otro tipo lo trae.
  check("pdtp_execution_deviations_target_check", sql`(${table.kind} <> 'reprogrammed') = (${table.targetMonth} IS NULL AND ${table.targetWeek} IS NULL)`),
  // La equivalencia de arriba sólo exige que no sean AMBOS NULL: un destino a
  // medias (mes sin semana o viceversa) la pasa igual. Y eso es peligroso, no
  // sólo incompleto: con un componente NULL, la comparación de tuplas del
  // CHECK "no reprogramar a la misma celda" evalúa a NULL en vez de a FALSE,
  // y Postgres considera satisfecho un CHECK que da NULL — dejando pasar un
  // `reprogrammed` que en realidad apunta a su propia celda de origen. Exigir
  // que ambos vengan o ninguno cierra el destino a medias y, con eso, le
  // devuelve su fuerza a la comparación de tuplas.
  check("pdtp_execution_deviations_target_both_or_neither_check", sql`(${table.targetMonth} IS NULL) = (${table.targetWeek} IS NULL)`),
  // Reprogramar a la misma celda de origen no tiene sentido.
  check("pdtp_execution_deviations_target_not_same_cell_check", sql`${table.kind} <> 'reprogrammed' OR (${table.targetMonth}, ${table.targetWeek}) <> (${table.month}, ${table.week})`),
  check("pdtp_execution_deviations_target_month_check", sql`${table.targetMonth} IS NULL OR ${table.targetMonth} BETWEEN 1 AND 12`),
  check("pdtp_execution_deviations_target_week_check", sql`${table.targetWeek} IS NULL OR ${table.targetWeek} BETWEEN 1 AND 4`),
  check("pdtp_execution_deviations_withdrawn_check", sql`${table.status} <> 'withdrawn' OR (${table.withdrawnByUserId} IS NOT NULL AND ${table.withdrawnAt} IS NOT NULL AND length(trim(COALESCE(${table.withdrawReason}, ''))) >= 10)`),
])

/**
 * Cierre mensual del programa por faena (Fase 4, G4).
 *
 * Un cierre existe para una sola cosa: que meses después alguien pueda
 * regenerar **exactamente** el documento que se firmó, sin depender de lo que
 * la base viva diga hoy. Por eso `snapshot_json` no es una caché sino el
 * producto: el RE-36 completo, los indicadores, el reporte de gestión, los
 * desvíos y el avance por objetivo, congelados al corte del mes. El export
 * del cierre se renderiza desde esa foto, nunca reconsultando.
 *
 * `digest` es el sha256 del JSON canónico de la foto. No entra en la huella
 * firmada del programa (`content-digest.ts`): un cierre es un hecho
 * operacional posterior a la firma, igual que overrides y desvíos. Sirve para
 * responder una sola pregunta —"¿cambió algo del mes desde que se cerró?"—
 * recomputando la foto y comparando (`driftedSinceClose`), que es lo que
 * permite que la acreditación por integración siga entrando a un mes cerrado
 * sin mentir sobre lo que se distribuyó.
 *
 * `status = 'reopened'` conserva el snapshot: reabrir no borra la foto que ya
 * se distribuyó, sólo vuelve a permitir escrituras. Un cierre posterior
 * incrementa `version` y reemplaza la foto.
 */
export const pdtpPeriodClosures = pgTable("pdtp_period_closures", {
  id:                 text("id").primaryKey(),
  /** `restrict` (PREV-M04): un cierre firmado y distribuido no se borra con su
   * programa. D26: un borrador con cierres no se puede borrar. */
  programId:          text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "restrict" }),
  /** `restrict`: un cierre es evidencia distribuida; borrar la faena que lo
   * originó lo dejaría sin sujeto. Las faenas se desactivan, no se borran. */
  worksiteId:         text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  year:               integer("year").notNull(),
  month:              integer("month").notNull(),
  status:             text("status").notNull().default("closed"),
  version:            integer("version").notNull().default(1),
  snapshotJson:       jsonb("snapshot_json").notNull(),
  digest:             text("digest").notNull(),
  closedByUserId:     text("closed_by_user_id").notNull().references(() => users.id),
  closedAt:           timestamp("closed_at", { withTimezone: true, mode: "string" }).notNull(),
  closeReason:        text("close_reason").notNull(),
  reopenedByUserId:   text("reopened_by_user_id").references(() => users.id),
  reopenedAt:         timestamp("reopened_at", { withTimezone: true, mode: "string" }),
  reopenReason:       text("reopen_reason"),
  /** Momento del último envío por notificación/correo, o NULL si nunca se
   * distribuyó. Reenviar lo actualiza; el `dedupeKey` por versión impide que
   * un reenvío duplique la notificación de quien ya la tiene. */
  distributedAt:      timestamp("distributed_at", { withTimezone: true, mode: "string" }),
  distributionJson:   jsonb("distribution_json").notNull().default([]),
  /** Informe mensual de avance (art. 52 N°15 DS 44): lo firma el experto vigente y se entrega al CPHS. */
  expertId:           text("expert_id").references(() => preventionExperts.id, { onDelete: "set null" }),
  expertSignedAt:     timestamp("expert_signed_at", { withTimezone: true, mode: "string" }),
  deliveredToCphsAt:  timestamp("delivered_to_cphs_at", { withTimezone: true, mode: "string" }),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_period_closures_period_unique").on(table.programId, table.worksiteId, table.year, table.month),
  check("pdtp_period_closures_expert_signature_check", sql`${table.expertSignedAt} IS NULL OR ${table.expertId} IS NOT NULL`),
  index("pdtp_period_closures_worksite_period_idx").on(table.worksiteId, table.year, table.month),
  check("pdtp_period_closures_year_check", sql`${table.year} BETWEEN 2024 AND 2100`),
  check("pdtp_period_closures_month_check", sql`${table.month} BETWEEN 1 AND 12`),
  check("pdtp_period_closures_status_check", sql`${table.status} IN ('closed', 'reopened')`),
  check("pdtp_period_closures_version_check", sql`${table.version} >= 1`),
  // sha256 en hexadecimal: 64 caracteres. Un digest recortado o vacío haría
  // que `driftedSinceClose` comparara contra basura y siempre diera "cambió".
  check("pdtp_period_closures_digest_check", sql`length(${table.digest}) = 64`),
  check("pdtp_period_closures_close_reason_check", sql`length(trim(${table.closeReason})) >= 10`),
  // Mismo patrón que el retiro de un desvío: el estado terminal no existe sin
  // quién, cuándo y por qué.
  check("pdtp_period_closures_reopened_check", sql`${table.status} <> 'reopened' OR (${table.reopenedByUserId} IS NOT NULL AND ${table.reopenedAt} IS NOT NULL AND length(trim(COALESCE(${table.reopenReason}, ''))) >= 10)`),
])

/**
 * Libro durable de eventos de cumplimiento (Fase 2 de la plataforma de
 * cumplimiento, 2026-09-02).
 *
 * `accreditPdtpFromEvent` lanza si el programa no está activo o si falta el
 * mapeo, y cada conector se lo traga con `logger.error`: mientras el programa
 * está en `draft`, todo hecho operacional que ocurre se pierde sin rastro.
 * Este libro es lo que evita eso — cada intento de acreditación queda
 * registrado, se pueda o no completar en el momento, y un reconciliador puede
 * reprocesar los `pending`/`error` más tarde sin perder el hecho original.
 *
 * No sustituye a `pdtp_executions`: cuando la acreditación se logra, esta fila
 * queda enlazada a la ejecución que produjo (`execution_id`), pero el libro
 * existe incluso cuando la acreditación falla — que es justamente el caso que
 * `pdtp_executions` no puede representar.
 */
export const pdtpFulfillmentEvents = pgTable("pdtp_fulfillment_events", {
  id:              text("id").primaryKey(),
  sourceType:      text("source_type").notNull(),
  sourceId:        text("source_id").notNull(),
  eventType:       text("event_type").notNull(),
  /** Versión del contrato anual que resolvió el destino (ver
   *  `fulfillment-contract-2026.ts`). Sin esto, un contrato 2027 con otro mapa
   *  de actividades no podría distinguirse de un evento 2026 reprocesado. */
  sourceVersion:   text("source_version"),
  worksiteId:      text("worksite_id").notNull().references(() => worksites.id),
  occurredAt:      timestamp("occurred_at", { withTimezone: true, mode: "string" }).notNull(),
  quantity:        numeric("quantity", { precision: 10, scale: 2, mode: "number" }).notNull().default(1),
  evidenceRef:     text("evidence_ref"),
  returnHref:      text("return_href"),
  idempotencyKey:  text("idempotency_key").notNull(),
  status:          text("status").notNull().default("pending"),
  programId:       text("program_id").references(() => pdtpPrograms.id, { onDelete: "set null" }),
  /** Usuario que originó una aprobación automática cuando el evento se
   * reconcilia después de que el programa queda activo. */
  autoApproveByUserId: text("auto_approve_by_user_id").references(() => users.id, { onDelete: "set null" }),
  /** PRV-02 (auditoría 2026-09-28): quién registró el hecho en su módulo. Se
   * reenvía al reconciliar para que la ejecución lo lleve en
   * `executed_by_user_id` y esa persona no pueda aprobar su propio
   * cumplimiento. */
  actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  /**
   * Números de actividad (`pdtp_activities.n`, no el id) que este evento
   * intenta acreditar — el mismo vocabulario que `AccreditationInput`. Un solo
   * hecho operacional puede acreditar más de una actividad (N°25 y N°26 juntas
   * desde un mismo reporte de uso diario), así que no hay una sola
   * `activity_id` que lo represente: sería falso para el caso compuesto y
   * arbitrario para elegir cuál de las dos.
   */
  activityNumbers: jsonb("activity_numbers").notNull().default([]),
  /** Año del cronograma fuente cuando el ítem no tiene mes/semana (por ejemplo,
   * una campaña anual). La fecha real del registro sigue conservándose en
   * `occurredAt`. */
  plannedYear:     integer("planned_year"),
  /** Posición del cronograma fuente cuando el hecho se marca después del mes
   * planificado. Así una corrección tardía sigue acreditando el período anual
   * que correspondía, sin falsear la fecha real de registro. */
  periodOverrideJson: jsonb("period_override_json").$type<{ year: number; month: number; week: number } | null>().default(null),
  /** Compatibilidades (`pdtp_accreditation_bindings.id`) del instrumento que
   *  originó el hecho. El reproceso las necesita para aplicar los vínculos
   *  operativos por programa y faena (`pdtp_activity_instrument_links`). */
  instrumentBindingIds: jsonb("instrument_binding_ids").$type<string[]>().notNull().default([]),
  /** Sujeto del hecho nominal (`worker:<id>`); ver `pdtpExecutions.subjectKey`. */
  subjectKey:      text("subject_key"),
  /** Snapshot del `AccreditationResult`: qué se acreditó, qué se omitió y por
   *  qué. Diagnóstico para el reconciliador y para la compuerta 81/81. */
  resultJson:      jsonb("result_json").notNull().default({}),
  attempts:        integer("attempts").notNull().default(0),
  lastError:       text("last_error"),
  reconciledAt:    timestamp("reconciled_at", { withTimezone: true, mode: "string" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_fulfillment_events_idempotency_key_unique").on(table.idempotencyKey),
  index("pdtp_fulfillment_events_status_idx").on(table.status),
  index("pdtp_fulfillment_events_worksite_period_idx").on(table.worksiteId, table.occurredAt),
  index("pdtp_fulfillment_events_source_idx").on(table.sourceType, table.sourceId),
  check("pdtp_fulfillment_events_event_type_check", sql`${table.eventType} IN ('completed', 'revoked')`),
  check("pdtp_fulfillment_events_status_check", sql`${table.status} IN ('pending', 'accredited', 'rejected', 'revoked', 'error')`),
  check("pdtp_fulfillment_events_quantity_check", sql`${table.quantity} >= 0`),
  check("pdtp_fulfillment_events_attempts_check", sql`${table.attempts} >= 0`),
  check("pdtp_fulfillment_events_planned_year_check", sql`${table.plannedYear} IS NULL OR ${table.plannedYear} BETWEEN 2024 AND 2100`),
  check("pdtp_fulfillment_events_instrument_bindings_check", sql`jsonb_typeof(${table.instrumentBindingIds}) = 'array'`),
])

/**
 * Objetivos normalizados de un evento de cumplimiento. `activityNumbers` en
 * el evento queda como snapshot histórico durante la transición, pero la
 * identidad resoluble vive aquí.
 */
export const pdtpFulfillmentEventTargets = pgTable("pdtp_fulfillment_event_targets", {
  id:                  text("id").primaryKey(),
  eventId:             text("event_id").notNull(),
  catalogActivityId:   text("catalog_activity_id").notNull(),
  resolvedActivityId:  text("resolved_activity_id"),
  activityNumberSnapshot: integer("activity_number_snapshot"),
  createdAt:           timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.eventId], foreignColumns: [pdtpFulfillmentEvents.id], name: "pdtp_event_target_event_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.catalogActivityId], foreignColumns: [pdtpCatalogActivities.id], name: "pdtp_event_target_catalog_activity_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.resolvedActivityId], foreignColumns: [pdtpActivities.id], name: "pdtp_event_target_annual_activity_fk" }).onDelete("set null"),
  uniqueIndex("pdtp_fulfillment_event_targets_identity_unique").on(table.eventId, table.catalogActivityId),
  index("pdtp_fulfillment_event_targets_catalog_idx").on(table.catalogActivityId),
  index("pdtp_fulfillment_event_targets_resolved_idx").on(table.resolvedActivityId),
  check("pdtp_fulfillment_event_targets_number_check", sql`${table.activityNumberSnapshot} IS NULL OR ${table.activityNumberSnapshot} >= 1`),
])

export const pdtpObligationReminders = pgTable("pdtp_obligation_reminders", {
  id:              text("id").primaryKey(),
  obligationId:    text("obligation_id").notNull().references(() => pdtpObligations.id, { onDelete: "cascade" }),
  recipientUserId: text("recipient_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reminderWindow:  text("reminder_window").notNull(),
  status:          text("status").notNull().default("sent"),
  sentAt:          timestamp("sent_at", { withTimezone: true, mode: "string" }),
  errorMessage:    text("error_message"),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_obligation_reminders_dedupe_unique").on(table.obligationId, table.recipientUserId, table.reminderWindow),
  index("pdtp_obligation_reminders_status_idx").on(table.status, table.createdAt),
  check("pdtp_obligation_reminders_window_check", sql`${table.reminderWindow} IN ('due_7d', 'due_1d', 'overdue')`),
  check("pdtp_obligation_reminders_status_check", sql`${table.status} IN ('sent', 'failed')`),
])

export const pdtpChangeLog = pgTable("pdtp_change_log", {
  id:              text("id").primaryKey(),
  programId:       text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  version:         integer("version").notNull(),
  changedByUserId: text("changed_by_user_id").references(() => users.id),
  changedAt:       timestamp("changed_at", { withTimezone: true, mode: "string" }).notNull(),
  section:         text("section").notNull(),
  before:          jsonb("before"),
  after:           jsonb("after"),
  note:            text("note"),
}, (table) => [
  index("pdtp_change_log_program_version_idx").on(table.programId, table.version),
  check("pdtp_change_log_section_check", sql`length(${table.section}) > 0`),
])

export const pdtpSheets = pgTable("pdtp_sheets", {
  id:                text("id").primaryKey(),
  code:              text("code").notNull(),
  programId:         text("program_id").references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  label:             text("label").notNull(),
  area:              text("area").notNull(),
  defaultScopeRoles: jsonb("default_scope_roles").notNull(),
  isActive:          boolean("is_active").notNull().default(true),
}, (table) => [
  uniqueIndex("pdtp_sheets_program_code_unique").on(table.programId, table.code),
])

export const pdtpSheetActivities = pgTable("pdtp_sheet_activities", {
  id:           text("id").primaryKey(),
  sheetId:      text("sheet_id").notNull().references(() => pdtpSheets.id, { onDelete: "cascade" }),
  sheetCode:    text("sheet_code").notNull(),
  activityId:   text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  sheetRow:     integer("sheet_row").notNull(),
  displayOrder: integer("display_order").notNull(),
}, (table) => [
  uniqueIndex("pdtp_sheet_activities_sheet_activity_unique").on(table.sheetId, table.activityId),
  index("pdtp_sheet_activities_sheet_order_idx").on(table.sheetId, table.displayOrder),
])

export const pdtpActivityScheduleOverrides = pgTable("pdtp_activity_schedule_overrides", {
  id:              text("id").primaryKey(),
  activityId:      text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  worksiteId:      text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  year:            integer("year").notNull(),
  month:           integer("month").notNull(),
  week:            integer("week").notNull(),
  plannedQuantity: numeric("planned_quantity", { precision: 10, scale: 2, mode: "number" }).notNull().default(0),
  updatedByUserId: text("updated_by_user_id").references(() => users.id),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_schedule_overrides_activity_scope_period_unique").on(table.activityId, table.worksiteId, table.year, table.month, table.week),
  index("pdtp_schedule_overrides_worksite_year_month_idx").on(table.worksiteId, table.year, table.month),
  check("pdtp_schedule_overrides_month_check", sql`${table.month} BETWEEN 1 AND 12`),
  check("pdtp_schedule_overrides_week_check", sql`${table.week} BETWEEN 1 AND 4`),
  check("pdtp_schedule_overrides_quantity_check", sql`${table.plannedQuantity} >= 0`),
])

/* ── PDTP Activity Checklists (plantilla de checklist por actividad) ──────── */
// definitionJson reutiliza ChecklistDefinition de lib/sst/types.ts.
export const pdtpActivityChecklists = pgTable("pdtp_activity_checklists", {
  id:             text("id").primaryKey(),
  activityId:     text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  programId:      text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  version:        text("version").notNull().default("01"),
  label:          text("label").notNull(),
  definitionJson: jsonb("definition_json").notNull(),
  isActive:       boolean("is_active").notNull().default(true),
  createdAt:      timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:      timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_activity_checklists_activity_active_unique").on(table.activityId).where(sql`${table.isActive} = true`),
  index("pdtp_activity_checklists_program_idx").on(table.programId),
  check("pdtp_activity_checklists_version_check", sql`length(${table.version}) > 0`),
])

/**
 * Membresía de faenas de un programa. Sin filas para un `programId`, el
 * programa aplica a todas las faenas del scope del usuario (comportamiento
 * histórico, retrocompatible). Con filas, solo esas faenas lo ven — la
 * herencia es "todas las actividades menos sus exclusiones" (ver
 * `pdtpActivityWorksiteExclusions`), no una copia del programa por faena.
 */
export const pdtpProgramWorksites = pgTable("pdtp_program_worksites", {
  id:            text("id").primaryKey(),
  programId:     text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  worksiteId:    text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  isActive:      boolean("is_active").notNull().default(true),
  addedByUserId: text("added_by_user_id").references(() => users.id),
  addedAt:       timestamp("added_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_program_worksites_program_worksite_unique").on(table.programId, table.worksiteId),
  index("pdtp_program_worksites_worksite_idx").on(table.worksiteId),
])

/**
 * Excepción de herencia: una faena miembro del programa (o cualquier faena,
 * si el programa no declara membresía) no ve esta actividad puntual. No
 * reemplaza el override de meta por faena (`pdtpActivityScheduleOverrides`,
 * que solo cambia la cantidad planificada) — esto excluye la actividad
 * completa para esa faena.
 */
export const pdtpActivityWorksiteExclusions = pgTable("pdtp_activity_worksite_exclusions", {
  id:              text("id").primaryKey(),
  activityId:      text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  worksiteId:      text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  reason:          text("reason").notNull(),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_activity_worksite_exclusions_activity_worksite_unique").on(table.activityId, table.worksiteId),
  index("pdtp_activity_worksite_exclusions_worksite_idx").on(table.worksiteId),
])

/**
 * Documentos que una actividad declara como su carpeta (N°19, "Mantener
 * carpetas de requisitos legales"). La actividad se acredita en un mes cuando
 * la faena tiene **todos** estos tipos vigentes en Documentación — ver
 * `lib/prevention/legal-folder.ts` y
 * `lib/services/pdtp-adapters/legal-folder-connector.ts`.
 *
 * Es contenido del programa: entra a la huella firmada (esquema 19) y sólo se
 * edita con el programa abierto. Por eso no reutiliza
 * `pdtp_accreditation_bindings`, que es global, no se firma y dice otra cosa
 * ("tal hecho acredita tal actividad", no "tal actividad exige tal conjunto").
 *
 *   `scope = 'faena'`       cada faena debe tener su propio documento.
 *   `scope = 'corporativo'` basta un documento corporativo vigente (o uno de la
 *                           propia faena) para todas las faenas.
 *
 * `mustFollowDocumentTypeId`: el documento sólo cuenta si su versión vigente es
 * posterior (o del mismo día) a la versión vigente del tipo indicado. Es lo que
 * hace que las cartas conductoras a la SEREMI y a la Inspección caduquen cuando
 * se publica un RIOHS nuevo.
 */
export const pdtpActivityDocumentRequirements = pgTable("pdtp_activity_document_requirements", {
  id:                       text("id").primaryKey(),
  activityId:               text("activity_id").notNull(),
  documentTypeId:           text("document_type_id").notNull(),
  scope:                    text("scope").notNull(),
  mustFollowDocumentTypeId: text("must_follow_document_type_id"),
  displayOrder:             integer("display_order").notNull().default(0),
  createdAt:                timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:                timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  // Nombres explícitos: los que deriva drizzle superan los 63 bytes y Postgres
  // los truncaría (ver `scripts/verify-migration-chain.mjs`).
  foreignKey({ columns: [table.activityId], foreignColumns: [pdtpActivities.id], name: "pdtp_act_doc_req_activity_fk" }).onDelete("cascade"),
  // `restrict`: borrar un tipo documental no puede vaciar en silencio la
  // carpeta de un programa firmado.
  foreignKey({ columns: [table.documentTypeId], foreignColumns: [sstDocumentTypes.id], name: "pdtp_act_doc_req_type_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.mustFollowDocumentTypeId], foreignColumns: [sstDocumentTypes.id], name: "pdtp_act_doc_req_must_follow_fk" }).onDelete("restrict"),
  uniqueIndex("pdtp_activity_document_requirements_activity_type_unique").on(table.activityId, table.documentTypeId),
  index("pdtp_activity_document_requirements_type_idx").on(table.documentTypeId),
  check("pdtp_activity_document_requirements_scope_check", sql`${table.scope} IN ('faena', 'corporativo')`),
  check("pdtp_activity_document_requirements_display_order_check", sql`${table.displayOrder} >= 0`),
  check("pdtp_activity_document_requirements_must_follow_check", sql`${table.mustFollowDocumentTypeId} IS NULL OR ${table.mustFollowDocumentTypeId} <> ${table.documentTypeId}`),
])

/* ── PDTP Activity Worksite Params (parámetros por faena: R1 sujetos, R2 cobertura) ── */
/**
 * PRV-11 (auditoría 2026-09-28): el padrón manual (`expected_subject_count`)
 * se edita con el programa activo porque es un hecho del mundo, no contenido
 * firmado. Pero se aplicaba a los doce meses: subirlo en septiembre recalculaba
 * enero a agosto. Cada cambio queda acá con el mes desde el que rige, y el
 * cálculo usa para cada mes el valor vigente en ese mes (`previous_count` para
 * los meses anteriores al cambio).
 */
export const pdtpActivityPadronChanges = pgTable("pdtp_activity_padron_changes", {
  id:              text("id").primaryKey(),
  activityId:      text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  worksiteId:      text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  year:            integer("year").notNull(),
  effectiveMonth:  integer("effective_month").notNull(),
  previousCount:   integer("previous_count"),
  newCount:        integer("new_count"),
  changedByUserId: text("changed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  changedAt:       timestamp("changed_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("pdtp_activity_padron_changes_lookup_idx").on(table.activityId, table.worksiteId, table.year, table.effectiveMonth),
  check("pdtp_activity_padron_changes_month_check", sql`${table.effectiveMonth} BETWEEN 1 AND 12`),
  check("pdtp_activity_padron_changes_counts_check", sql`(${table.previousCount} IS NULL OR ${table.previousCount} >= 0) AND (${table.newCount} IS NULL OR ${table.newCount} >= 0)`),
])

export const pdtpActivityWorksiteParams = pgTable("pdtp_activity_worksite_params", {
  id:                   text("id").primaryKey(),
  activityId:           text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  worksiteId:           text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  expectedSubjectCount: integer("expected_subject_count"),
  targetCoveragePercent: numeric("target_coverage_percent", { precision: 5, scale: 2, mode: "number" }),
  responsibleSlugs:     jsonb("responsible_slugs"),
  responsibleDisplay:   text("responsible_display"),
  responsibleReason:    text("responsible_reason"),
  updatedByUserId:      text("updated_by_user_id").references(() => users.id),
  createdAt:            timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:            timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("pdtp_activity_worksite_params_unique").on(table.activityId, table.worksiteId),
  index("pdtp_activity_worksite_params_worksite_idx").on(table.worksiteId),
  check("pdtp_activity_worksite_params_subject_count_check", sql`${table.expectedSubjectCount} IS NULL OR ${table.expectedSubjectCount} >= 0`),
  // El 0-100 lo imponía sólo Zod, y `setPdtpActivityWorksiteParams` escribe sin
  // pasar por ahí: un 900 % de meta habría bajado el umbral de acreditación a
  // un número imposible de alcanzar, callado.
  check("pdtp_activity_worksite_params_coverage_target_check", sql`${table.targetCoveragePercent} IS NULL OR (${table.targetCoveragePercent} > 0 AND ${table.targetCoveragePercent} <= 100)`),
  check("pdtp_activity_worksite_params_responsible_check", sql`${table.responsibleSlugs} IS NULL OR (
    jsonb_typeof(${table.responsibleSlugs}) = 'array'
    AND jsonb_array_length(${table.responsibleSlugs}) > 0
    AND length(trim(COALESCE(${table.responsibleDisplay}, ''))) > 0
    AND length(trim(COALESCE(${table.responsibleReason}, ''))) >= 10
  )`),
])

/* ── PDTP Asignación nominal por faena (Fase 5) ──────────────────────────── */
/**
 * Quién, con nombre y apellido, responde por una actividad del programa en una
 * faena concreta.
 *
 * El programa firmado dice el CARGO ("Jefe de terreno"), no la persona, y eso
 * es correcto: el documento sobrevive a la rotación. Pero la cola de pendientes
 * derivaba el dueño sólo del cargo, así que con dos jefes de terreno en la
 * misma faena la fila le aparecía a los dos y ninguno sabía si era suya. Esta
 * tabla es la capa de OPERACIÓN encima del documento: nombra a la persona sin
 * tocar el contenido.
 *
 * **No entra en la huella firmada** (`lib/services/pdtp/content-digest.ts`):
 * asignar una actividad a alguien no es un cambio de contenido y no debe abrir
 * una revisión v+1, igual que los overrides de meta y los desvíos por celda.
 *
 * **Vigencia por fecha, no por bandera.** Cuando alguien deja de ser el
 * responsable, la fila no se borra: se le pone `valid_until`. Quién respondía
 * por la actividad en la semana que el fiscalizador pregunta es exactamente lo
 * que un `DELETE` haría imposible de contestar. El índice único parcial cuida
 * que haya una sola asignación abierta por (actividad, faena, persona); varias
 * personas a la vez sí se permiten, que es el caso de los turnos.
 *
 * `roleId` es informativo: deja registrado con qué rol se ofreció a esa persona
 * como candidata. No manda sobre la visibilidad —esa la decide `userId`— y por
 * eso admite `SET NULL` si el rol se elimina.
 */
export const pdtpActivityWorksiteAssignees = pgTable("pdtp_activity_worksite_assignees", {
  id:              text("id").primaryKey(),
  // FK con nombre explícito: el que Drizzle derivaría
  // (`..._activity_id_pdtp_activities_id_fk`) mide 66 caracteres y Postgres lo
  // truncaría a 63 — `scripts/verify-migration-chain.mjs` lo rechaza.
  activityId:      text("activity_id").notNull(),
  worksiteId:      text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  // `restrict`: borrar una cuenta no puede borrar en silencio el registro de
  // quién era responsable. Una persona que se va se cierra por vigencia.
  userId:          text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  roleId:          text("role_id").references(() => roles.id, { onDelete: "set null" }),
  validFrom:       date("valid_from", { mode: "string" }).notNull(),
  validUntil:      date("valid_until", { mode: "string" }),
  note:            text("note"),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.activityId],
    foreignColumns: [pdtpActivities.id],
    name: "pdtp_activity_worksite_assignees_activity_fk",
  }).onDelete("cascade"),
  // Una sola asignación ABIERTA por persona y celda actividad×faena. El
  // historial cerrado (`valid_until IS NOT NULL`) se acumula sin estorbar.
  uniqueIndex("pdtp_activity_worksite_assignees_open_unique")
    .on(table.activityId, table.worksiteId, table.userId)
    .where(sql`valid_until IS NULL`),
  // "Qué le toca a esta persona en esta faena" — la pregunta de /pendientes.
  index("pdtp_activity_worksite_assignees_worksite_user_idx").on(table.worksiteId, table.userId),
  // "Quién responde por esta actividad acá" — la pregunta de la planilla y del RE-36.
  index("pdtp_activity_worksite_assignees_activity_worksite_idx").on(table.activityId, table.worksiteId),
  check(
    "pdtp_activity_worksite_assignees_validity_check",
    sql`${table.validUntil} IS NULL OR ${table.validUntil} >= ${table.validFrom}`,
  ),
])

/**
 * Toma de conocimiento del programa: la primera vez que una persona abre esta
 * versión del programa en la plataforma. Es el hecho que acredita la difusión
 * del plan (N°2 a gerencias, N°3 en faenas) cuando el padrón queda completo;
 * ver `lib/services/pdtp/program-acknowledgments.ts`.
 *
 * Es por versión (`programId`) y no por año: una revisión firmada es otro plan,
 * y conocer el anterior no es conocer éste.
 */
export const pdtpProgramAcknowledgments = pgTable("pdtp_program_acknowledgments", {
  id:             text("id").primaryKey(),
  programId:      text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "cascade" }),
  // `restrict`, igual que las asignaciones: borrar una cuenta no borra la
  // constancia de que esa persona conoció el plan.
  userId:         text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("pdtp_program_acknowledgments_program_user_unique").on(table.programId, table.userId),
])

/* ── Relations ───────────────────────────────────────────────────────────── */
export const pdtpProgramsRelations = relations(pdtpPrograms, ({ many, one }) => ({
  elaboratedByUser: one(users, { fields: [pdtpPrograms.elaboratedByUserId], references: [users.id] }),
  approvedByJdprUser: one(users, { fields: [pdtpPrograms.approvedByJdprUserId], references: [users.id] }),
  approvedByLegalUser: one(users, { fields: [pdtpPrograms.approvedByLegalUserId], references: [users.id] }),
  reviewStartedByUser: one(users, { fields: [pdtpPrograms.reviewStartedByUserId], references: [users.id] }),
  activatedByUser: one(users, { fields: [pdtpPrograms.activatedByUserId], references: [users.id] }),
  rejectedByUser: one(users, { fields: [pdtpPrograms.rejectedByUserId], references: [users.id] }),
  archivedByUser: one(users, { fields: [pdtpPrograms.archivedByUserId], references: [users.id] }),
  lastReopenedByUser: one(users, { fields: [pdtpPrograms.lastReopenedByUserId], references: [users.id] }),
  activities: many(pdtpActivities),
  objectives: many(pdtpObjectives),
  changeLog: many(pdtpChangeLog),
  sheets: many(pdtpSheets),
  approvalSteps: many(pdtpApprovalSteps),
  approvalDecisions: many(pdtpApprovalDecisions),
  documentHistory: many(pdtpDocumentHistory),
  roleLegendEntries: many(pdtpRoleLegendEntries),
  worksites: many(pdtpProgramWorksites),
  revisionDiffDecisions: many(pdtpRevisionDiffDecisions),
}))

export const pdtpProgramWorksitesRelations = relations(pdtpProgramWorksites, ({ one }) => ({
  program: one(pdtpPrograms, { fields: [pdtpProgramWorksites.programId], references: [pdtpPrograms.id] }),
  worksite: one(worksites, { fields: [pdtpProgramWorksites.worksiteId], references: [worksites.id] }),
  addedByUser: one(users, { fields: [pdtpProgramWorksites.addedByUserId], references: [users.id] }),
}))

export const pdtpActivityWorksiteAssigneesRelations = relations(pdtpActivityWorksiteAssignees, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpActivityWorksiteAssignees.activityId], references: [pdtpActivities.id] }),
  worksite: one(worksites, { fields: [pdtpActivityWorksiteAssignees.worksiteId], references: [worksites.id] }),
  user: one(users, { fields: [pdtpActivityWorksiteAssignees.userId], references: [users.id] }),
  role: one(roles, { fields: [pdtpActivityWorksiteAssignees.roleId], references: [roles.id] }),
}))

export const pdtpActivityWorksiteExclusionsRelations = relations(pdtpActivityWorksiteExclusions, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpActivityWorksiteExclusions.activityId], references: [pdtpActivities.id] }),
  worksite: one(worksites, { fields: [pdtpActivityWorksiteExclusions.worksiteId], references: [worksites.id] }),
  createdByUser: one(users, { fields: [pdtpActivityWorksiteExclusions.createdByUserId], references: [users.id] }),
}))

export const pdtpImportBatchesRelations = relations(pdtpImportBatches, ({ one, many }) => ({
  program: one(pdtpPrograms, { fields: [pdtpImportBatches.programId], references: [pdtpPrograms.id] }),
  documentHistory: many(pdtpDocumentHistory),
  roleLegendEntries: many(pdtpRoleLegendEntries),
}))

export const pdtpDocumentHistoryRelations = relations(pdtpDocumentHistory, ({ one }) => ({
  program: one(pdtpPrograms, { fields: [pdtpDocumentHistory.programId], references: [pdtpPrograms.id] }),
  linkedUser: one(users, { fields: [pdtpDocumentHistory.linkedUserId], references: [users.id], relationName: "pdtp_document_history_linked_user" }),
  reconciledByUser: one(users, { fields: [pdtpDocumentHistory.reconciledByUserId], references: [users.id], relationName: "pdtp_document_history_reconciled_by" }),
  sourceImportBatch: one(pdtpImportBatches, { fields: [pdtpDocumentHistory.sourceImportBatchId], references: [pdtpImportBatches.id] }),
}))

export const pdtpRoleLegendEntriesRelations = relations(pdtpRoleLegendEntries, ({ one }) => ({
  program: one(pdtpPrograms, { fields: [pdtpRoleLegendEntries.programId], references: [pdtpPrograms.id] }),
  sourceImportBatch: one(pdtpImportBatches, { fields: [pdtpRoleLegendEntries.sourceImportBatchId], references: [pdtpImportBatches.id] }),
}))

export const pdtpProgramTemplatesRelations = relations(pdtpProgramTemplates, ({ one, many }) => ({
  createdByUser: one(users, { fields: [pdtpProgramTemplates.createdByUserId], references: [users.id] }),
  versions: many(pdtpProgramTemplateVersions),
}))

export const pdtpProgramTemplateVersionsRelations = relations(pdtpProgramTemplateVersions, ({ one }) => ({
  template: one(pdtpProgramTemplates, { fields: [pdtpProgramTemplateVersions.templateId], references: [pdtpProgramTemplates.id] }),
  sourceProgram: one(pdtpPrograms, { fields: [pdtpProgramTemplateVersions.sourceProgramId], references: [pdtpPrograms.id] }),
  publishedByUser: one(users, { fields: [pdtpProgramTemplateVersions.publishedByUserId], references: [users.id] }),
}))

export const pdtpApprovalStepsRelations = relations(pdtpApprovalSteps, ({ one, many }) => ({
  program: one(pdtpPrograms, { fields: [pdtpApprovalSteps.programId], references: [pdtpPrograms.id] }),
  decisions: many(pdtpApprovalDecisions),
}))

export const pdtpApprovalDecisionsRelations = relations(pdtpApprovalDecisions, ({ one }) => ({
  program: one(pdtpPrograms, { fields: [pdtpApprovalDecisions.programId], references: [pdtpPrograms.id] }),
  step: one(pdtpApprovalSteps, { fields: [pdtpApprovalDecisions.stepId], references: [pdtpApprovalSteps.id] }),
  actor: one(users, { fields: [pdtpApprovalDecisions.actorUserId], references: [users.id] }),
}))

export const pdtpObjectivesRelations = relations(pdtpObjectives, ({ one, many }) => ({
  program: one(pdtpPrograms, { fields: [pdtpObjectives.programId], references: [pdtpPrograms.id] }),
  activities: many(pdtpActivities),
}))

export const pdtpActivitiesRelations = relations(pdtpActivities, ({ one, many }) => ({
  program: one(pdtpPrograms, { fields: [pdtpActivities.programId], references: [pdtpPrograms.id] }),
  objective: one(pdtpObjectives, { fields: [pdtpActivities.objectiveId], references: [pdtpObjectives.id] }),
  executionConfig: one(pdtpActivityExecutionConfigs, { fields: [pdtpActivities.id], references: [pdtpActivityExecutionConfigs.activityId] }),
  schedule: many(pdtpActivitySchedule),
  scheduledInstances: many(pdtpScheduledInstances),
  executions: many(pdtpExecutions),
  obligations: many(pdtpObligations),
  reminderRules: many(pdtpActivityReminderRules),
  sheetMemberships: many(pdtpSheetActivities),
  checklists: many(pdtpActivityChecklists),
  worksiteExclusions: many(pdtpActivityWorksiteExclusions),
  executorAssignments: many(pdtpActivityExecutorAssignments),
}))

export const pdtpActivityExecutionConfigsRelations = relations(pdtpActivityExecutionConfigs, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpActivityExecutionConfigs.activityId], references: [pdtpActivities.id] }),
  accreditationBinding: one(pdtpAccreditationBindings, { fields: [pdtpActivityExecutionConfigs.accreditationBindingId], references: [pdtpAccreditationBindings.id] }),
}))

export const pdtpScheduledInstancesRelations = relations(pdtpScheduledInstances, ({ one, many }) => ({
  program: one(pdtpPrograms, { fields: [pdtpScheduledInstances.programId], references: [pdtpPrograms.id] }),
  activity: one(pdtpActivities, { fields: [pdtpScheduledInstances.activityId], references: [pdtpActivities.id] }),
  worksite: one(worksites, { fields: [pdtpScheduledInstances.worksiteId], references: [worksites.id] }),
  responsibleUser: one(users, { fields: [pdtpScheduledInstances.responsibleUserId], references: [users.id] }),
  startedByUser: one(users, { fields: [pdtpScheduledInstances.startedByUserId], references: [users.id] }),
  completedByUser: one(users, { fields: [pdtpScheduledInstances.completedByUserId], references: [users.id] }),
  cancelledByUser: one(users, { fields: [pdtpScheduledInstances.cancelledByUserId], references: [users.id] }),
  execution: one(pdtpExecutions),
  reminderDeliveries: many(pdtpReminderDeliveries),
}))

export const pdtpActivityExecutorAssignmentsRelations = relations(pdtpActivityExecutorAssignments, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpActivityExecutorAssignments.activityId], references: [pdtpActivities.id] }),
  role: one(roles, { fields: [pdtpActivityExecutorAssignments.roleId], references: [roles.id] }),
}))

export const pdtpRevisionDiffDecisionsRelations = relations(pdtpRevisionDiffDecisions, ({ one }) => ({
  program: one(pdtpPrograms, { fields: [pdtpRevisionDiffDecisions.programId], references: [pdtpPrograms.id] }),
  baseTemplateVersion: one(pdtpProgramTemplateVersions, { fields: [pdtpRevisionDiffDecisions.baseTemplateVersionId], references: [pdtpProgramTemplateVersions.id] }),
  decidedByUser: one(users, { fields: [pdtpRevisionDiffDecisions.decidedByUserId], references: [users.id] }),
}))

export const pdtpActivityScheduleRelations = relations(pdtpActivitySchedule, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpActivitySchedule.activityId], references: [pdtpActivities.id] }),
}))

export const pdtpExecutionsRelations = relations(pdtpExecutions, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpExecutions.activityId], references: [pdtpActivities.id] }),
  worksite: one(worksites, { fields: [pdtpExecutions.worksiteId], references: [worksites.id] }),
  obligation: one(pdtpObligations, { fields: [pdtpExecutions.obligationId], references: [pdtpObligations.id] }),
  scheduledInstance: one(pdtpScheduledInstances, { fields: [pdtpExecutions.scheduledInstanceId], references: [pdtpScheduledInstances.id] }),
  executedByUser: one(users, { fields: [pdtpExecutions.executedByUserId], references: [users.id] }),
  approvedByUser: one(users, { fields: [pdtpExecutions.approvedByUserId], references: [users.id] }),
}))

export const pdtpActivityReminderRulesRelations = relations(pdtpActivityReminderRules, ({ one, many }) => ({
  activity: one(pdtpActivities, { fields: [pdtpActivityReminderRules.activityId], references: [pdtpActivities.id] }),
  recipientUser: one(users, { fields: [pdtpActivityReminderRules.recipientUserId], references: [users.id] }),
  deliveries: many(pdtpReminderDeliveries),
}))

export const pdtpReminderDeliveriesRelations = relations(pdtpReminderDeliveries, ({ one }) => ({
  scheduledInstance: one(pdtpScheduledInstances, { fields: [pdtpReminderDeliveries.scheduledInstanceId], references: [pdtpScheduledInstances.id] }),
  reminderRule: one(pdtpActivityReminderRules, { fields: [pdtpReminderDeliveries.reminderRuleId], references: [pdtpActivityReminderRules.id] }),
  recipientUser: one(users, { fields: [pdtpReminderDeliveries.recipientUserId], references: [users.id] }),
}))

export const pdtpTriggerEventsRelations = relations(pdtpTriggerEvents, ({ one }) => ({
  worksite: one(worksites, { fields: [pdtpTriggerEvents.worksiteId], references: [worksites.id] }),
  obligation: one(pdtpObligations, { fields: [pdtpTriggerEvents.obligationId], references: [pdtpObligations.id] }),
}))

export const pdtpExecutionDeviationsRelations = relations(pdtpExecutionDeviations, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpExecutionDeviations.activityId], references: [pdtpActivities.id] }),
  worksite: one(worksites, { fields: [pdtpExecutionDeviations.worksiteId], references: [worksites.id] }),
  createdByUser: one(users, { fields: [pdtpExecutionDeviations.createdByUserId], references: [users.id] }),
  withdrawnByUser: one(users, { fields: [pdtpExecutionDeviations.withdrawnByUserId], references: [users.id] }),
}))

export const pdtpPeriodClosuresRelations = relations(pdtpPeriodClosures, ({ one }) => ({
  program: one(pdtpPrograms, { fields: [pdtpPeriodClosures.programId], references: [pdtpPrograms.id] }),
  worksite: one(worksites, { fields: [pdtpPeriodClosures.worksiteId], references: [worksites.id] }),
  closedByUser: one(users, { fields: [pdtpPeriodClosures.closedByUserId], references: [users.id] }),
  reopenedByUser: one(users, { fields: [pdtpPeriodClosures.reopenedByUserId], references: [users.id] }),
}))

export const pdtpFulfillmentEventsRelations = relations(pdtpFulfillmentEvents, ({ one }) => ({
  worksite: one(worksites, { fields: [pdtpFulfillmentEvents.worksiteId], references: [worksites.id] }),
  program: one(pdtpPrograms, { fields: [pdtpFulfillmentEvents.programId], references: [pdtpPrograms.id] }),
}))

export const pdtpObligationsRelations = relations(pdtpObligations, ({ one, many }) => ({
  program: one(pdtpPrograms, { fields: [pdtpObligations.programId], references: [pdtpPrograms.id] }),
  activity: one(pdtpActivities, { fields: [pdtpObligations.activityId], references: [pdtpActivities.id] }),
  worksite: one(worksites, { fields: [pdtpObligations.worksiteId], references: [worksites.id] }),
  createdByUser: one(users, { fields: [pdtpObligations.createdByUserId], references: [users.id] }),
  cancelledByUser: one(users, { fields: [pdtpObligations.cancelledByUserId], references: [users.id] }),
  execution: one(pdtpExecutions),
  reminders: many(pdtpObligationReminders),
}))

export const pdtpObligationRemindersRelations = relations(pdtpObligationReminders, ({ one }) => ({
  obligation: one(pdtpObligations, { fields: [pdtpObligationReminders.obligationId], references: [pdtpObligations.id] }),
  recipientUser: one(users, { fields: [pdtpObligationReminders.recipientUserId], references: [users.id] }),
}))

export const pdtpChangeLogRelations = relations(pdtpChangeLog, ({ one }) => ({
  program: one(pdtpPrograms, { fields: [pdtpChangeLog.programId], references: [pdtpPrograms.id] }),
  changedByUser: one(users, { fields: [pdtpChangeLog.changedByUserId], references: [users.id] }),
}))

export const pdtpSheetsRelations = relations(pdtpSheets, ({ many, one }) => ({
  program: one(pdtpPrograms, { fields: [pdtpSheets.programId], references: [pdtpPrograms.id] }),
  activities: many(pdtpSheetActivities),
}))

export const pdtpSheetActivitiesRelations = relations(pdtpSheetActivities, ({ one }) => ({
  sheet: one(pdtpSheets, { fields: [pdtpSheetActivities.sheetId], references: [pdtpSheets.id] }),
  activity: one(pdtpActivities, { fields: [pdtpSheetActivities.activityId], references: [pdtpActivities.id] }),
}))

export const pdtpActivityScheduleOverridesRelations = relations(pdtpActivityScheduleOverrides, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpActivityScheduleOverrides.activityId], references: [pdtpActivities.id] }),
  worksite: one(worksites, { fields: [pdtpActivityScheduleOverrides.worksiteId], references: [worksites.id] }),
  updatedByUser: one(users, { fields: [pdtpActivityScheduleOverrides.updatedByUserId], references: [users.id] }),
}))

export const pdtpActivityChecklistsRelations = relations(pdtpActivityChecklists, ({ one }) => ({
  activity: one(pdtpActivities, { fields: [pdtpActivityChecklists.activityId], references: [pdtpActivities.id] }),
  program: one(pdtpPrograms, { fields: [pdtpActivityChecklists.programId], references: [pdtpPrograms.id] }),
}))


/* ── Relations (extiende pdtpExecutions y pdtpActivities con las nuevas tablas) ─ */

/* ── Types ───────────────────────────────────────────────────────────────── */
export type PdtpProgram = typeof pdtpPrograms.$inferSelect
export type NewPdtpProgram = typeof pdtpPrograms.$inferInsert
export type PdtpActivityExecutorAssignment = typeof pdtpActivityExecutorAssignments.$inferSelect
export type NewPdtpActivityExecutorAssignment = typeof pdtpActivityExecutorAssignments.$inferInsert
export type PdtpRevisionDiffDecision = typeof pdtpRevisionDiffDecisions.$inferSelect
export type NewPdtpRevisionDiffDecision = typeof pdtpRevisionDiffDecisions.$inferInsert
export type PdtpProgramTemplate = typeof pdtpProgramTemplates.$inferSelect
export type NewPdtpProgramTemplate = typeof pdtpProgramTemplates.$inferInsert
export type PdtpProgramTemplateVersion = typeof pdtpProgramTemplateVersions.$inferSelect
export type NewPdtpProgramTemplateVersion = typeof pdtpProgramTemplateVersions.$inferInsert
export type PdtpImportBatch = typeof pdtpImportBatches.$inferSelect
export type NewPdtpImportBatch = typeof pdtpImportBatches.$inferInsert
export type PdtpImportRow = typeof pdtpImportRows.$inferSelect
export type NewPdtpImportRow = typeof pdtpImportRows.$inferInsert
export type PdtpDocumentHistoryEntry = typeof pdtpDocumentHistory.$inferSelect
export type NewPdtpDocumentHistoryEntry = typeof pdtpDocumentHistory.$inferInsert
export type PdtpRoleLegendEntry = typeof pdtpRoleLegendEntries.$inferSelect
export type NewPdtpRoleLegendEntry = typeof pdtpRoleLegendEntries.$inferInsert
export type PdtpResponsibleCatalog = typeof pdtpResponsibleCatalog.$inferSelect
export type NewPdtpResponsibleCatalog = typeof pdtpResponsibleCatalog.$inferInsert
export type PdtpObjective = typeof pdtpObjectives.$inferSelect
export type NewPdtpObjective = typeof pdtpObjectives.$inferInsert
export type PdtpActivity = typeof pdtpActivities.$inferSelect
export type NewPdtpActivity = typeof pdtpActivities.$inferInsert
export type PdtpActivityExecutionConfig = typeof pdtpActivityExecutionConfigs.$inferSelect
export type NewPdtpActivityExecutionConfig = typeof pdtpActivityExecutionConfigs.$inferInsert
export type PdtpActivitySchedule = typeof pdtpActivitySchedule.$inferSelect
export type NewPdtpActivitySchedule = typeof pdtpActivitySchedule.$inferInsert
export type PdtpScheduledInstance = typeof pdtpScheduledInstances.$inferSelect
export type NewPdtpScheduledInstance = typeof pdtpScheduledInstances.$inferInsert
export type PdtpExecution = typeof pdtpExecutions.$inferSelect
export type NewPdtpExecution = typeof pdtpExecutions.$inferInsert
export type PdtpExecutionDeviation = typeof pdtpExecutionDeviations.$inferSelect
export type NewPdtpExecutionDeviation = typeof pdtpExecutionDeviations.$inferInsert
export type PdtpPeriodClosure = typeof pdtpPeriodClosures.$inferSelect
export type NewPdtpPeriodClosure = typeof pdtpPeriodClosures.$inferInsert
export type PdtpObligation = typeof pdtpObligations.$inferSelect
export type NewPdtpObligation = typeof pdtpObligations.$inferInsert
export type PdtpObligationReminder = typeof pdtpObligationReminders.$inferSelect
export type NewPdtpObligationReminder = typeof pdtpObligationReminders.$inferInsert
export type PdtpActivityReminderRule = typeof pdtpActivityReminderRules.$inferSelect
export type NewPdtpActivityReminderRule = typeof pdtpActivityReminderRules.$inferInsert
export type PdtpReminderDelivery = typeof pdtpReminderDeliveries.$inferSelect
export type NewPdtpReminderDelivery = typeof pdtpReminderDeliveries.$inferInsert
export type PdtpTriggerEvent = typeof pdtpTriggerEvents.$inferSelect
export type NewPdtpTriggerEvent = typeof pdtpTriggerEvents.$inferInsert
export type PdtpChangeLog = typeof pdtpChangeLog.$inferSelect
export type NewPdtpChangeLog = typeof pdtpChangeLog.$inferInsert
export type PdtpSheet = typeof pdtpSheets.$inferSelect
export type NewPdtpSheet = typeof pdtpSheets.$inferInsert
export type PdtpSheetActivity = typeof pdtpSheetActivities.$inferSelect
export type NewPdtpSheetActivity = typeof pdtpSheetActivities.$inferInsert
export type PdtpActivityScheduleOverride = typeof pdtpActivityScheduleOverrides.$inferSelect
export type NewPdtpActivityScheduleOverride = typeof pdtpActivityScheduleOverrides.$inferInsert
export type PdtpProgramWorksite = typeof pdtpProgramWorksites.$inferSelect
export type NewPdtpProgramWorksite = typeof pdtpProgramWorksites.$inferInsert
export type PdtpActivityWorksiteAssignee = typeof pdtpActivityWorksiteAssignees.$inferSelect
export type NewPdtpActivityWorksiteAssignee = typeof pdtpActivityWorksiteAssignees.$inferInsert
export type PdtpActivityWorksiteExclusion = typeof pdtpActivityWorksiteExclusions.$inferSelect
export type NewPdtpActivityWorksiteExclusion = typeof pdtpActivityWorksiteExclusions.$inferInsert

export type PdtpActivityChecklist = typeof pdtpActivityChecklists.$inferSelect
export type NewPdtpActivityChecklist = typeof pdtpActivityChecklists.$inferInsert

/* ── Enums de dominio PDTP Checklist/Plan de acción ───────────────────────── */
export type PdtpChecklistStatus = "pendiente" | "en_proceso" | "completado"
export type PdtpActionEstado =
  | "pendiente"
  | "en_proceso"
  | "completado"
  | "verificado"
  | "reabierto"
export type PdtpActionPrioridad = "alta" | "media" | "baja"
export type PdtpActionOrigen = "checklist_item" | "manual"

/**
 * Evaluación anual de eficacia del programa (art. 14 DS 44): una por programa y
 * año, con los indicadores congelados al cerrarla. `closePdtpProgramYear` la
 * exige y el programa siguiente parte de sus medidas de mejora.
 */
export const pdtpAnnualEvaluations = pgTable("pdtp_annual_evaluations", {
  id:                 text("id").primaryKey(),
  programId:          text("program_id").notNull().references(() => pdtpPrograms.id, { onDelete: "restrict" }),
  year:               integer("year").notNull(),
  objectives:         jsonb("objectives").$type<Array<{ objectiveId: string | null; label: string; target: string | null; achieved: string | null; met: "si" | "parcial" | "no" | null; comment: string | null }>>().notNull().default([]),
  indicatorsSnapshot: jsonb("indicators_snapshot").notNull().default({}),
  conclusions:        text("conclusions").notNull(),
  improvements:       jsonb("improvements").$type<Array<{ description: string; ownerName: string | null; dueOn: string | null }>>().notNull().default([]),
  expertId:           text("expert_id").references(() => preventionExperts.id, { onDelete: "set null" }),
  signedByUserId:     text("signed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  signedAt:           timestamp("signed_at", { withTimezone: true, mode: "string" }),
  /** Tanda 3: respaldo firmado en papel (antes en `indicators_snapshot.signedBackup`). */
  signedBackupPath:   text("signed_backup_path"),
  createdByUserId:    text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("pdtp_annual_evaluations_program_year_unique").on(table.programId, table.year),
  check("pdtp_annual_evaluations_year_check", sql`${table.year} BETWEEN 2024 AND 2100`),
  check("pdtp_annual_evaluations_conclusions_check", sql`length(trim(${table.conclusions})) >= 20`),
  check("pdtp_annual_evaluations_signature_check", sql`(${table.signedAt} IS NULL) = (${table.signedByUserId} IS NULL)`),
])

export type PdtpAnnualEvaluation = typeof pdtpAnnualEvaluations.$inferSelect
