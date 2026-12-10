import { relations, sql } from "drizzle-orm"
import { boolean, check, index, integer, jsonb, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { pgTable, type AnyPgColumn } from "drizzle-orm/pg-core"
import { users } from "../users"
import { workers, worksites } from "../worksites"
import { fuelVehicles } from "../fuel-vehicles"

export const sstDocumentCategories = pgTable("sst_document_categories", {
  slug:        text("slug").primaryKey(),
  name:        text("name").notNull(),
  description: text("description"),
  sortOrder:   integer("sort_order").notNull().default(0),
  isActive:    boolean("is_active").notNull().default(true),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:   timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
})

export const sstDocumentTypes = pgTable("sst_document_types", {
  id:            text("id").primaryKey(),
  categorySlug:  text("category_slug").notNull().references(() => sstDocumentCategories.slug, { onDelete: "restrict" }),
  code:          text("code").notNull(),
  name:          text("name").notNull(),
  description:   text("description"),
  defaultConfidentiality: text("default_confidentiality").notNull().default("publico_interno"),
  defaultValidityMonths:  integer("default_validity_months"),
  requiresApproval:       boolean("requires_approval").notNull().default(true),
  requiresAcknowledgment: boolean("requires_acknowledgment").notNull().default(false),
  /**
   * Qué actividades del PDTP acredita **publicar** una versión de un documento
   * de este tipo. El hecho es que existe una versión vigente — la N°43, los
   * procedimientos de trabajo seguro.
   *
   * Va en el **tipo** y no en el documento porque el tipo es el catálogo —igual
   * que un curso de capacitación frente a una sesión—: declarar que los
   * "procedimientos de trabajo seguro" acreditan la N°43 vale para todos, sin
   * configurar uno por uno. Sigue el mismo patrón que las plantillas de
   * inspección, los cursos, las campañas y los planes de emergencia: el módulo
   * origen declara su relación con el programa anual.
   *
   * `null` significa que el tipo no está vinculado al programa, que es el caso
   * de la enorme mayoría.
   */
  pdtpActivityNumbers: jsonb("pdtp_activity_numbers").$type<number[]>(),
  /**
   * Qué actividades acredita cada **acuse de recibo**, que es un hecho
   * distinto y posterior.
   *
   * Son dos columnas y no una porque son dos momentos: publicar prueba que el
   * documento existe, acusar prueba que la gente lo recibió. La N°36 —difusión
   * de la matriz MIPER— es lo segundo y se mide por cobertura sobre los
   * destinatarios. Con una sola columna, declarar la N°36 la habría acreditado
   * **al publicar**, sin un solo acuse: con una unidad planificada al mes,
   * publicar habría saldado el mes entero de una difusión que nadie recibió.
   *
   * Es la misma separación que las plantillas de inspección ya tienen entre
   * `pdtpActivityNumbers` y `pdtpReviewActivityNumbers`.
   */
  pdtpAcknowledgmentActivityNumbers: jsonb("pdtp_acknowledgment_activity_numbers").$type<number[]>(),
  /**
   * Plazo, en días desde que una versión queda vigente, para entregarla a toda
   * la dotación de cada faena. Hoy sólo lo usa el RIOHS: una versión nueva abre
   * la entrega N°18 del PDTP y ésta vence a los N días (ver
   * `lib/services/pdtp-adapters/riohs-rollout-connector.ts`). Vive en el tipo y
   * no en el programa porque el disparador es el tipo, y porque el mismo plazo
   * fija el vencimiento de cada asignación de acuse.
   *
   * `null` = el tipo no se reparte a la dotación al publicarse.
   */
  distributionDueDays: integer("distribution_due_days"),
  isActive:      boolean("is_active").notNull().default(true),
  createdAt:     timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:     timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("sst_document_types_category_code_unique").on(table.categorySlug, table.code),
  check("sst_document_types_distribution_due_days_check", sql`${table.distributionDueDays} IS NULL OR ${table.distributionDueDays} BETWEEN 1 AND 365`),
])

export const sstDocumentFolders = pgTable("sst_document_folders", {
  id:          text("id").primaryKey(),
  parentId:    text("parent_id").references((): AnyPgColumn => sstDocumentFolders.id, { onDelete: "set null" }),
  name:        text("name").notNull(),
  slug:        text("slug").notNull(),
  worksiteId:  text("worksite_id").references(() => worksites.id, { onDelete: "set null" }),
  createdBy:   text("created_by").notNull().references(() => users.id),
  archivedAt:  timestamp("archived_at", { withTimezone: true, mode: "string" }),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:   timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  /**
   * Este índice se crea con `NULLS NOT DISTINCT` en la migración 0181, propiedad
   * que drizzle 0.45 no sabe expresar para `uniqueIndex` (sólo para `unique()`).
   * Sin ella el índice NO aplica a las carpetas raíz (`parent_id IS NULL`),
   * porque en Postgres dos NULL no colisionan: `getOrCreateSystemFolder` podía
   * crear dos "Evaluaciones SST" para la misma faena y las actas se repartían
   * entre ambas. No la quites de la migración al regenerar el esquema.
   */
  uniqueIndex("sst_document_folders_parent_slug_unique").on(table.parentId, table.slug),
  index("sst_document_folders_parent_idx").on(table.parentId),
  index("sst_document_folders_worksite_idx").on(table.worksiteId),
])

export const sstDocuments = pgTable("sst_documents", {
  id:               text("id").primaryKey(),
  categorySlug:     text("category_slug").notNull().references(() => sstDocumentCategories.slug, { onDelete: "restrict" }),
  typeId:           text("type_id").references(() => sstDocumentTypes.id, { onDelete: "set null" }),
  folderId:         text("folder_id").references(() => sstDocumentFolders.id, { onDelete: "set null" }),
  internalCode:     text("internal_code"),
  title:            text("title").notNull(),
  description:      text("description"),
  worksiteId:       text("worksite_id").references(() => worksites.id, { onDelete: "set null" }),
  /** GOB-26: equipo o máquina de la flota al que aplica el PTS (sólo lectura de flota). */
  equipmentVehicleId: text("equipment_vehicle_id").references(() => fuelVehicles.id, { onDelete: "set null" }),
  status:           text("status").notNull().default("borrador"),
  confidentiality:  text("confidentiality").notNull().default("publico_interno"),
  dataClass:         text("data_class").notNull().default("operational"),
  currentVersionId: text("current_version_id"),
  effectiveFrom:    text("effective_from"),
  expiresAt:        text("expires_at"),
  responsibleUserId:text("responsible_user_id").references(() => users.id, { onDelete: "set null" }),
  uploadedBy:       text("uploaded_by").notNull().references(() => users.id),
  reviewedBy:       text("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  approvedBy:       text("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt:       timestamp("approved_at", { withTimezone: true, mode: "string" }),
  requiresAcknowledgment: boolean("requires_acknowledgment").notNull().default(false),
  tags:             jsonb("tags").notNull().default(sql`'[]'::jsonb`),
  extraMetadata:    jsonb("extra_metadata").notNull().default(sql`'{}'::jsonb`),
  checksum:         text("checksum"),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:        timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("sst_documents_category_status_idx").on(table.categorySlug, table.status),
  index("sst_documents_folder_status_idx").on(table.folderId, table.status),
  index("sst_documents_worksite_status_idx").on(table.worksiteId, table.status),
  index("sst_documents_expires_idx").on(table.expiresAt),
  index("sst_documents_responsible_idx").on(table.responsibleUserId),
  check("sst_documents_status_valid", sql`${table.status} IN ('borrador', 'en_revision', 'observado', 'aprobado', 'vigente', 'vencido', 'reemplazado', 'archivado')`),
  check("sst_documents_confidentiality_valid", sql`${table.confidentiality} IN ('publico_interno', 'restringido', 'sensible')`),
  check("sst_documents_data_class_valid", sql`${table.dataClass} IN ('operational', 'personal', 'sensitive_preventive', 'client_secret')`),
])

export const sstDocumentVersions = pgTable("sst_document_versions", {
  id:            text("id").primaryKey(),
  documentId:    text("document_id").notNull().references(() => sstDocuments.id, { onDelete: "cascade" }),
  version:       integer("version").notNull(),
  status:        text("status").notNull().default("borrador"),
  fileName:      text("file_name").notNull(),
  storageName:   text("storage_name").notNull(),
  filePath:      text("file_path").notNull(),
  mimeType:      text("mime_type").notNull(),
  fileSize:      integer("file_size").notNull(),
  checksum:      text("checksum").notNull(),
  effectiveFrom: text("effective_from"),
  effectiveTo:   text("effective_to"),
  changelog:     text("changelog"),
  uploadedBy:    text("uploaded_by").notNull().references(() => users.id),
  reviewedBy:    text("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  approvedBy:    text("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt:    timestamp("approved_at", { withTimezone: true, mode: "string" }),
  supersedesId:  text("supersedes_id"),
  /**
   * Cómo llegó a vigente. `workflow` = revisión → aprobación → publicación, el
   * ciclo segregado de siempre. `not_required` = el tipo no requiere aprobación
   * (un registro externo: una carta timbrada por la SEREMI, un certificado) y la
   * versión quedó vigente al cargarla. Sin esta marca, la integridad no puede
   * distinguir una publicación sin aprobador legítima de una que se saltó el
   * ciclo, y marcaría crítica cada carta cargada.
   */
  approvalMode:  text("approval_mode").notNull().default("workflow"),
  createdAt:     timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:     timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("sst_document_versions_doc_version_unique").on(table.documentId, table.version),
  check("sst_document_versions_approval_mode_valid", sql`${table.approvalMode} IN ('workflow', 'not_required')`),
  index("sst_document_versions_doc_status_idx").on(table.documentId, table.status),
  index("sst_document_versions_checksum_idx").on(table.checksum),
  check("sst_document_versions_status_valid", sql`${table.status} IN ('borrador', 'en_revision', 'observado', 'aprobado', 'vigente', 'reemplazado', 'archivado')`),
  check("sst_document_versions_size_positive", sql`${table.fileSize} > 0`),
])

export const sstDocumentLinks = pgTable("sst_document_links", {
  id:              text("id").primaryKey(),
  documentId:      text("document_id").notNull().references(() => sstDocuments.id, { onDelete: "cascade" }),
  entityType:      text("entity_type").notNull(),
  entityId:        text("entity_id").notNull(),
  notes:           text("notes"),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  removedByUserId: text("removed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  removedAt:       timestamp("removed_at", { withTimezone: true, mode: "string" }),
  removalReason:   text("removal_reason"),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("sst_document_links_doc_entity_unique")
    .on(table.documentId, table.entityType, table.entityId)
    .where(sql`${table.removedAt} IS NULL`),
  index("sst_document_links_entity_idx").on(table.entityType, table.entityId),
  check("sst_document_links_entity_type_valid", sql`${table.entityType} IN ('worker', 'worksite', 'vehicle', 'equipment', 'incident', 'training', 'committee', 'epp_delivery', 'corrective_action', 'emergency_plan', 'pdtp_activity', 'pdtp_execution', 'pdtp_checklist', 'sst_evaluation', 'ppa', 'external_engagement', 'grd_committee', 'grd_matrix', 'grd_meeting')`),
  check("sst_document_links_removal_valid", sql`(${table.removedAt} IS NULL AND ${table.removedByUserId} IS NULL AND ${table.removalReason} IS NULL) OR (${table.removedAt} IS NOT NULL AND ${table.removedByUserId} IS NOT NULL AND length(${table.removalReason}) >= 3)`),
])

export const sstDocumentAcknowledgments = pgTable("sst_document_acks", {
  id:          text("id").primaryKey(),
  versionId:   text("version_id").notNull().references(() => sstDocumentVersions.id, { onDelete: "cascade" }),
  userId:      text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  method:      text("method").notNull().default("digital"),
  signature:   text("signature").notNull(),
  ip:          text("ip"),
  userAgent:   text("user_agent"),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("sst_document_acks_version_user_unique").on(table.versionId, table.userId),
  index("sst_document_acks_user_idx").on(table.userId),
])

export const sstDocumentDistributionTargets = pgTable("sst_document_distribution_targets", {
  id:              text("id").primaryKey(),
  versionId:       text("version_id").notNull().references(() => sstDocumentVersions.id, { onDelete: "cascade" }),
  userId:          text("user_id").references(() => users.id, { onDelete: "cascade" }),
  workerId:        text("worker_id").references(() => workers.id, { onDelete: "cascade" }),
  assignmentReason:text("assignment_reason").notNull(),
  worksiteId:      text("worksite_id").references(() => worksites.id, { onDelete: "set null" }),
  positionSnapshot:text("position_snapshot"),
  companySnapshot: text("company_snapshot"),
  assignedByUserId:text("assigned_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  assignedAt:      timestamp("assigned_at", { withTimezone: true, mode: "string" }).notNull(),
  dueAt:           timestamp("due_at", { withTimezone: true, mode: "string" }),
  status:          text("status").notNull().default("pendiente"),
  exemptedByUserId:text("exempted_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  exemptedAt:      timestamp("exempted_at", { withTimezone: true, mode: "string" }),
  exemptionReason: text("exemption_reason"),
  // GOB-02/03 (RIOHS): la exención individual deja constancia de cómo se entregó y con qué archivo.
  exemptionMedium: text("exemption_medium"),
  exemptionEvidencePath: text("exemption_evidence_path"),
  lastReminderAt:  timestamp("last_reminder_at", { withTimezone: true, mode: "string" }),
  reminderCount:   integer("reminder_count").notNull().default(0),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("sst_document_distribution_version_user_unique")
    .on(table.versionId, table.userId)
    .where(sql`${table.userId} IS NOT NULL`),
  uniqueIndex("sst_document_distribution_version_worker_unique")
    .on(table.versionId, table.workerId)
    .where(sql`${table.workerId} IS NOT NULL`),
  index("sst_document_distribution_version_status_idx").on(table.versionId, table.status),
  index("sst_document_distribution_user_status_idx").on(table.userId, table.status),
  index("sst_document_distribution_worker_status_idx").on(table.workerId, table.status),
  check("sst_document_distribution_recipient_valid", sql`${table.userId} IS NOT NULL OR ${table.workerId} IS NOT NULL`),
  check("sst_document_distribution_status_valid", sql`${table.status} IN ('pendiente', 'acusado', 'exento')`),
  check("sst_document_distribution_exemption_valid", sql`
    (${table.status} <> 'exento' AND ${table.exemptedByUserId} IS NULL AND ${table.exemptedAt} IS NULL AND ${table.exemptionReason} IS NULL)
    OR
    (${table.status} = 'exento' AND ${table.exemptedByUserId} IS NOT NULL AND ${table.exemptedAt} IS NOT NULL AND length(${table.exemptionReason}) >= 3)
  `),
  check("sst_document_distribution_reminder_count_valid", sql`${table.reminderCount} >= 0`),
  check("sst_document_distribution_exemption_medium_valid", sql`${table.exemptionMedium} IS NULL OR ${table.exemptionMedium} IN ('entrega_personal', 'correo_certificado', 'correo_electronico', 'otro')`),
  check("sst_document_distribution_exemption_constancy", sql`(${table.exemptionMedium} IS NULL AND ${table.exemptionEvidencePath} IS NULL) OR (${table.status} = 'exento' AND ${table.exemptionMedium} IS NOT NULL AND ${table.exemptionEvidencePath} IS NOT NULL)`),
])

export const sstDocumentAudit = pgTable("sst_document_audit", {
  id:          text("id").primaryKey(),
  documentId:  text("document_id").notNull().references(() => sstDocuments.id, { onDelete: "cascade" }),
  versionId:   text("version_id").references(() => sstDocumentVersions.id, { onDelete: "set null" }),
  action:      text("action").notNull(),
  userId:      text("user_id").references(() => users.id, { onDelete: "set null" }),
  fromStatus:  text("from_status"),
  toStatus:    text("to_status"),
  comment:     text("comment"),
  metadata:    jsonb("metadata"),
  ip:          text("ip"),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  index("sst_document_audit_doc_created_idx").on(table.documentId, table.createdAt),
  index("sst_document_audit_user_idx").on(table.userId),
  check("sst_document_audit_action_valid", sql`${table.action} IN ('create', 'upload', 'view', 'download', 'edit', 'status_change', 'approve', 'observe', 'replace', 'archive', 'ack', 'distribute', 'exempt', 'link', 'unlink', 'delete', 'permission_change')`),
])

/* ── Relations ───────────────────────────────────────────────────────────── */
export const sstDocumentsRelations = relations(sstDocuments, ({ one, many }) => ({
  category:        one(sstDocumentCategories, { fields: [sstDocuments.categorySlug], references: [sstDocumentCategories.slug] }),
  type:            one(sstDocumentTypes, { fields: [sstDocuments.typeId], references: [sstDocumentTypes.id] }),
  folder:          one(sstDocumentFolders, { fields: [sstDocuments.folderId], references: [sstDocumentFolders.id] }),
  worksite:        one(worksites, { fields: [sstDocuments.worksiteId], references: [worksites.id] }),
  uploader:        one(users, { fields: [sstDocuments.uploadedBy], references: [users.id], relationName: "sstDocumentUploader" }),
  reviewer:        one(users, { fields: [sstDocuments.reviewedBy], references: [users.id], relationName: "sstDocumentReviewer" }),
  approver:        one(users, { fields: [sstDocuments.approvedBy], references: [users.id], relationName: "sstDocumentApprover" }),
  responsible:     one(users, { fields: [sstDocuments.responsibleUserId], references: [users.id], relationName: "sstDocumentResponsible" }),
  versions:        many(sstDocumentVersions),
  links:           many(sstDocumentLinks),
  audit:           many(sstDocumentAudit),
}))

export const sstDocumentFoldersRelations = relations(sstDocumentFolders, ({ one, many }) => ({
  parent:    one(sstDocumentFolders, { fields: [sstDocumentFolders.parentId], references: [sstDocumentFolders.id], relationName: "sstDocumentFolderParent" }),
  children:  many(sstDocumentFolders, { relationName: "sstDocumentFolderParent" }),
  worksite:  one(worksites, { fields: [sstDocumentFolders.worksiteId], references: [worksites.id] }),
  creator:   one(users, { fields: [sstDocumentFolders.createdBy], references: [users.id] }),
  documents: many(sstDocuments),
}))

export const sstDocumentVersionsRelations = relations(sstDocumentVersions, ({ one, many }) => ({
  document:     one(sstDocuments, { fields: [sstDocumentVersions.documentId], references: [sstDocuments.id] }),
  uploader:     one(users, { fields: [sstDocumentVersions.uploadedBy], references: [users.id], relationName: "sstDocVersionUploader" }),
  reviewer:     one(users, { fields: [sstDocumentVersions.reviewedBy], references: [users.id], relationName: "sstDocVersionReviewer" }),
  approver:     one(users, { fields: [sstDocumentVersions.approvedBy], references: [users.id], relationName: "sstDocVersionApprover" }),
  supersedes:   one(sstDocumentVersions, { fields: [sstDocumentVersions.supersedesId], references: [sstDocumentVersions.id], relationName: "sstDocVersionSupersedes" }),
  acks:         many(sstDocumentAcknowledgments),
  distributionTargets: many(sstDocumentDistributionTargets),
}))

export const sstDocumentLinksRelations = relations(sstDocumentLinks, ({ one }) => ({
  document: one(sstDocuments, { fields: [sstDocumentLinks.documentId], references: [sstDocuments.id] }),
  createdByUser: one(users, { fields: [sstDocumentLinks.createdByUserId], references: [users.id], relationName: "sstDocumentLinkCreatedBy" }),
  removedByUser: one(users, { fields: [sstDocumentLinks.removedByUserId], references: [users.id], relationName: "sstDocumentLinkRemovedBy" }),
}))

export const sstDocumentAcknowledgmentsRelations = relations(sstDocumentAcknowledgments, ({ one }) => ({
  version: one(sstDocumentVersions, { fields: [sstDocumentAcknowledgments.versionId], references: [sstDocumentVersions.id] }),
  user:    one(users, { fields: [sstDocumentAcknowledgments.userId], references: [users.id] }),
}))

export const sstDocumentDistributionTargetsRelations = relations(sstDocumentDistributionTargets, ({ one }) => ({
  version: one(sstDocumentVersions, { fields: [sstDocumentDistributionTargets.versionId], references: [sstDocumentVersions.id] }),
  user: one(users, { fields: [sstDocumentDistributionTargets.userId], references: [users.id], relationName: "sstDocumentDistributionUser" }),
  worker: one(workers, { fields: [sstDocumentDistributionTargets.workerId], references: [workers.id] }),
  worksite: one(worksites, { fields: [sstDocumentDistributionTargets.worksiteId], references: [worksites.id] }),
  assignedBy: one(users, { fields: [sstDocumentDistributionTargets.assignedByUserId], references: [users.id], relationName: "sstDocumentDistributionAssignedBy" }),
  exemptedBy: one(users, { fields: [sstDocumentDistributionTargets.exemptedByUserId], references: [users.id], relationName: "sstDocumentDistributionExemptedBy" }),
}))

export const sstDocumentAuditRelations = relations(sstDocumentAudit, ({ one }) => ({
  document: one(sstDocuments, { fields: [sstDocumentAudit.documentId], references: [sstDocuments.id] }),
  version:  one(sstDocumentVersions, { fields: [sstDocumentAudit.versionId], references: [sstDocumentVersions.id] }),
  user:     one(users, { fields: [sstDocumentAudit.userId], references: [users.id] }),
}))

/* ── Types ───────────────────────────────────────────────────────────────── */
export type SstDocumentCategory = typeof sstDocumentCategories.$inferSelect
export type NewSstDocumentCategory = typeof sstDocumentCategories.$inferInsert
export type SstDocumentType = typeof sstDocumentTypes.$inferSelect
export type NewSstDocumentType = typeof sstDocumentTypes.$inferInsert
export type SstDocumentFolder = typeof sstDocumentFolders.$inferSelect
export type NewSstDocumentFolder = typeof sstDocumentFolders.$inferInsert
export type SstDocument = typeof sstDocuments.$inferSelect
export type NewSstDocument = typeof sstDocuments.$inferInsert
export type SstDocumentVersion = typeof sstDocumentVersions.$inferSelect
export type NewSstDocumentVersion = typeof sstDocumentVersions.$inferInsert
export type SstDocumentLink = typeof sstDocumentLinks.$inferSelect
export type NewSstDocumentLink = typeof sstDocumentLinks.$inferInsert
export type SstDocumentAcknowledgment = typeof sstDocumentAcknowledgments.$inferSelect
export type NewSstDocumentAcknowledgment = typeof sstDocumentAcknowledgments.$inferInsert
export type SstDocumentDistributionTarget = typeof sstDocumentDistributionTargets.$inferSelect
export type NewSstDocumentDistributionTarget = typeof sstDocumentDistributionTargets.$inferInsert
export type SstDocumentAudit = typeof sstDocumentAudit.$inferSelect
export type NewSstDocumentAudit = typeof sstDocumentAudit.$inferInsert
