import { sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { users } from "../users"
import { workers, worksites } from "../worksites"
import { workerPositions } from "../worker-positions"
import { sstDocuments, sstDocumentVersions } from "./library"
import { preventionEvidenceUploads } from "./evidence-uploads"
import { preventionRiskMatrices, preventionRiskPositions } from "./risk-legal"
import { preventionTrainingCatalogItems, preventionTrainingOccurrences } from "./training-occurrences"
import { sstEvaluations } from "../sst"

/* ── Firmas (plan Prevención normativa, Tanda 1) ──────────────────────────
 * Una fila por firmante y documento. Firmar en pantalla deja la imagen en
 * `prevention_evidence_uploads` (dominio `signature`); el respaldo en papel
 * deja el escaneo. «No pudo firmar» exige motivo y queda visible como
 * pendiente. Es prueba de presencia, no firma electrónica avanzada.
 *
 * `subject_type` no tiene CHECK a propósito: cada tanda suma documentos que se
 * firman (EPP, actas del CPHS, liberación de equipos) y el dominio lo valida
 * el servicio (`SIGNATURE_SUBJECT_TYPES`).
 */
export const preventionSignatures = pgTable("prevention_signatures", {
  id: text("id").primaryKey(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  role: text("role").notNull(),
  signerName: text("signer_name").notNull(),
  signerWorkerId: text("signer_worker_id").references(() => workers.id, { onDelete: "restrict" }),
  signerUserId: text("signer_user_id").references(() => users.id, { onDelete: "restrict" }),
  method: text("method").notNull(),
  imagePath: text("image_path"),
  imageSha256: text("image_sha256"),
  paperEvidencePath: text("paper_evidence_path"),
  unableReason: text("unable_reason"),
  worksiteId: text("worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
  signedAt: timestamp("signed_at", { withTimezone: true, mode: "string" }).notNull(),
  capturedByUserId: text("captured_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  voidedAt: timestamp("voided_at", { withTimezone: true, mode: "string" }),
  voidedByUserId: text("voided_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  voidReason: text("void_reason"),
  /* Rastro del dispositivo ante una firma impugnada: IP con el último octeto
   * (o los últimos 80 bits en IPv6) en cero y agente de usuario cortado a 200. */
  clientIp: text("client_ip"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.imagePath], foreignColumns: [preventionEvidenceUploads.path], name: "prevention_signatures_image_upload_fk" }).onDelete("restrict"),
  /* Una imagen firmada en pantalla firma un solo documento: reusarla para otro
   * (otra persona, otro control) es justo lo que la firma debe impedir. */
  uniqueIndex("prevention_signatures_image_active_unique").on(table.imagePath).where(sql`${table.imagePath} IS NOT NULL AND ${table.voidedAt} IS NULL`),
  foreignKey({ columns: [table.paperEvidencePath], foreignColumns: [preventionEvidenceUploads.path], name: "prevention_signatures_paper_upload_fk" }).onDelete("restrict"),
  index("prevention_signatures_subject_idx").on(table.subjectType, table.subjectId),
  index("prevention_signatures_worker_idx").on(table.signerWorkerId),
  check("prevention_signatures_method_valid", sql`${table.method} IN ('pantalla', 'papel', 'no_pudo_firmar')`),
  check("prevention_signatures_role_valid", sql`${table.role} IN ('trabajador', 'informante', 'supervisor', 'prevencionista', 'representante_legal', 'receptor', 'asistente', 'relator', 'experto')`),
  check("prevention_signatures_method_consistent", sql`(${table.method} = 'pantalla' AND ${table.imagePath} IS NOT NULL AND ${table.imageSha256} IS NOT NULL) OR (${table.method} = 'papel' AND ${table.paperEvidencePath} IS NOT NULL) OR (${table.method} = 'no_pudo_firmar' AND length(${table.unableReason}) >= 5)`),
  check("prevention_signatures_void_consistent", sql`(${table.voidedAt} IS NULL) = (${table.voidedByUserId} IS NULL)`),
])

/* ── Información de riesgos laborales (art. 15 DS 44) ─────────────────────
 * Registro por persona: antes de iniciar labores y ante cada cambio de puesto,
 * proceso, tecnología, materiales o sustancias (PER-01, PER-05). Congela el
 * contenido informado (`content_snapshot`) y la versión de la MIPER usada.
 */
export const preventionRiskInformationRecords = pgTable("prevention_risk_info_records", {
  id: text("id").primaryKey(),
  workerId: text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  workerPositionId: text("worker_position_id"),
  riskPositionId: text("risk_position_id"),
  matrixId: text("matrix_id"),
  matrixHashSha256: text("matrix_hash_sha256"),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("pendiente"),
  dueOn: text("due_on"),
  workStartedOn: text("work_started_on"),
  workStartedSource: text("work_started_source"),
  informedAt: timestamp("informed_at", { withTimezone: true, mode: "string" }),
  informerUserId: text("informer_user_id").references(() => users.id, { onDelete: "restrict" }),
  informerName: text("informer_name"),
  informerRole: text("informer_role"),
  medium: text("medium"),
  contentSnapshot: jsonb("content_snapshot"),
  sstEvaluationId: text("sst_evaluation_id"),
  triggerRef: text("trigger_ref"),
  /* N°15 del PDTP: resultado de acreditar el registro firmado. `sin_obligacion`
   * y `error` se reintentan en el barrido diario y se ven en la ficha. */
  pdtpAccreditationStatus: text("pdtp_accreditation_status"),
  pdtpAccreditationCheckedAt: timestamp("pdtp_accreditation_checked_at", { withTimezone: true, mode: "string" }),
  voidedAt: timestamp("voided_at", { withTimezone: true, mode: "string" }),
  voidedByUserId: text("voided_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  voidReason: text("void_reason"),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.workerPositionId], foreignColumns: [workerPositions.id], name: "prevention_risk_info_records_worker_position_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.riskPositionId], foreignColumns: [preventionRiskPositions.id], name: "prevention_risk_info_records_risk_position_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.matrixId], foreignColumns: [preventionRiskMatrices.id], name: "prevention_risk_info_records_matrix_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.sstEvaluationId], foreignColumns: [sstEvaluations.id], name: "prevention_risk_info_records_sst_evaluation_fk" }).onDelete("set null"),
  index("prevention_risk_info_worksite_status_idx").on(table.worksiteId, table.status),
  index("prevention_risk_info_worker_idx").on(table.workerId, table.createdAt),
  uniqueIndex("prevention_risk_info_trigger_unique").on(table.workerId, table.triggerRef).where(sql`${table.triggerRef} IS NOT NULL`),
  check("prevention_risk_info_reason_valid", sql`${table.reason} IN ('ingreso', 'traslado', 'reactivacion', 'cambio_puesto', 'cambio_proceso', 'cambio_tecnologia', 'cambio_materiales_sustancias', 'reinduccion')`),
  check("prevention_risk_info_status_valid", sql`${table.status} IN ('pendiente', 'firma_pendiente', 'firmado', 'anulado')`),
  check("prevention_risk_info_source_valid", sql`${table.workStartedSource} IS NULL OR ${table.workStartedSource} IN ('talana', 'alta', 'manual')`),
  check("prevention_risk_info_medium_valid", sql`${table.medium} IS NULL OR ${table.medium} IN ('presencial', 'videollamada', 'documento_entregado')`),
  check("prevention_risk_info_informed_consistent", sql`${table.status} = 'pendiente' OR ${table.status} = 'anulado' OR (${table.informedAt} IS NOT NULL AND ${table.informerName} IS NOT NULL AND ${table.contentSnapshot} IS NOT NULL)`),
  check("prevention_risk_info_void_consistent", sql`(${table.status} = 'anulado') = (${table.voidedAt} IS NOT NULL)`),
  check("prevention_risk_info_pdtp_status_valid", sql`${table.pdtpAccreditationStatus} IS NULL OR ${table.pdtpAccreditationStatus} IN ('acreditada', 'sin_obligacion', 'error')`),
])

/* ── Cursos y capacitaciones por persona ──────────────────────────────────
 * Reemplaza el modelo de asistentes retirado en 0310 (nombres nuevos a
 * propósito). `curso_art16`: curso de 8 h del art. 16 DS 44 (Res. Ex.
 * 1.117/2026). `epp_art13`: capacitación de 1 h en EPP (art. 13). Una sesión
 * puede acreditar una ocurrencia del PDTP (`training_occurrence_id`).
 */
export const preventionCourseSessions = pgTable("prevention_course_sessions", {
  id: text("id").primaryKey(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  topics: text("topics").array().notNull().default(sql`'{}'::text[]`),
  startsOn: text("starts_on").notNull(),
  endsOn: text("ends_on"),
  durationMinutes: integer("duration_minutes").notNull(),
  modality: text("modality").notNull().default("presencial"),
  executorType: text("executor_type").notNull().default("empresa"),
  executorName: text("executor_name"),
  facilitatorName: text("facilitator_name").notNull(),
  facilitatorRut: text("facilitator_rut"),
  facilitatorTitle: text("facilitator_title"),
  certificatePath: text("certificate_path"),
  isPriorRecord: boolean("is_prior_record").notNull().default(false),
  trainingOccurrenceId: text("training_occurrence_id"),
  /** Curso del catálogo de Capacitación al que pertenece la sesión. Es el
   *  instrumento que el PDTP vincula: sus sesiones cerradas y sus asistencias
   *  válidas son los hechos que acreditan. Con ocurrencia, se hereda de ella. */
  trainingCatalogItemId: text("training_catalog_item_id"),
  status: text("status").notNull().default("borrador"),
  closedAt: timestamp("closed_at", { withTimezone: true, mode: "string" }),
  closedByUserId: text("closed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.certificatePath], foreignColumns: [preventionEvidenceUploads.path], name: "prevention_course_sessions_certificate_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.trainingOccurrenceId], foreignColumns: [preventionTrainingOccurrences.id], name: "prevention_course_sessions_occurrence_fk" }).onDelete("set null"),
  index("prevention_course_sessions_worksite_idx").on(table.worksiteId, table.startsOn),
  index("prevention_course_sessions_occurrence_idx").on(table.trainingOccurrenceId),
  foreignKey({ columns: [table.trainingCatalogItemId], foreignColumns: [preventionTrainingCatalogItems.id], name: "prevention_course_sessions_catalog_item_fk" }).onDelete("set null"),
  index("prevention_course_sessions_catalog_item_idx").on(table.trainingCatalogItemId, table.status),
  check("prevention_course_sessions_kind_valid", sql`${table.kind} IN ('curso_art16', 'epp_art13', 'especifica', 'orientacion_cphs')`),
  check("prevention_course_sessions_modality_valid", sql`${table.modality} IN ('presencial', 'e_learning', 'mixta')`),
  check("prevention_course_sessions_executor_valid", sql`${table.executorType} IN ('empresa', 'otec', 'organismo_administrador')`),
  check("prevention_course_sessions_status_valid", sql`${table.status} IN ('borrador', 'cerrada', 'anulada')`),
  check("prevention_course_sessions_duration_positive", sql`${table.durationMinutes} > 0`),
  check("prevention_course_sessions_prior_needs_certificate", sql`NOT ${table.isPriorRecord} OR ${table.certificatePath} IS NOT NULL`),
])

export const preventionCourseAttendees = pgTable("prevention_course_attendees", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  workerId: text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  attended: boolean("attended").notNull().default(true),
  minutes: integer("minutes"),
  evaluationResult: text("evaluation_result"),
  evaluationNote: text("evaluation_note"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.sessionId], foreignColumns: [preventionCourseSessions.id], name: "prevention_course_attendees_session_fk" }).onDelete("cascade"),
  uniqueIndex("prevention_course_attendees_session_worker_unique").on(table.sessionId, table.workerId),
  index("prevention_course_attendees_worker_idx").on(table.workerId),
  check("prevention_course_attendees_result_valid", sql`${table.evaluationResult} IS NULL OR ${table.evaluationResult} IN ('aprobado', 'reprobado', 'no_aplica')`),
  check("prevention_course_attendees_minutes_valid", sql`${table.minutes} IS NULL OR ${table.minutes} > 0`),
])

/* ── Tramitación del RIOHS (art. 57 DS 44) ────────────────────────────────
 * Remisión con 30 días de anticipación, observaciones dentro de 10 días
 * corridos, ingreso en la web de la DT y revisión anual (GOB-02).
 */
export const preventionRiohsFilings = pgTable("prevention_riohs_filings", {
  id: text("id").primaryKey(),
  documentId: text("document_id").notNull().references(() => sstDocuments.id, { onDelete: "restrict" }),
  versionId: text("version_id").references(() => sstDocumentVersions.id, { onDelete: "restrict" }),
  consultationSentOn: text("consultation_sent_on"),
  consultationRecipients: jsonb("consultation_recipients").notNull().default([]),
  consultationMedium: text("consultation_medium"),
  observationsDueOn: text("observations_due_on"),
  observationsSummary: text("observations_summary"),
  observationsResolution: text("observations_resolution"),
  effectiveFrom: text("effective_from"),
  dtFiledOn: text("dt_filed_on"),
  dtFilingReference: text("dt_filing_reference"),
  dtEvidencePath: text("dt_evidence_path"),
  nextReviewDueOn: text("next_review_due_on"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.dtEvidencePath], foreignColumns: [preventionEvidenceUploads.path], name: "prevention_riohs_filings_dt_evidence_fk" }).onDelete("restrict"),
  uniqueIndex("prevention_riohs_filings_document_version_unique").on(table.documentId, table.versionId),
  check("prevention_riohs_filings_effective_after_consultation", sql`${table.effectiveFrom} IS NULL OR ${table.consultationSentOn} IS NULL OR ${table.effectiveFrom} >= ${table.consultationSentOn}`),
  check("prevention_riohs_filings_dt_reference", sql`${table.dtFiledOn} IS NULL OR length(${table.dtFilingReference}) >= 3`),
])

export type PreventionSignature = typeof preventionSignatures.$inferSelect
export type PreventionRiskInformationRecord = typeof preventionRiskInformationRecords.$inferSelect
export type PreventionCourseSession = typeof preventionCourseSessions.$inferSelect
export type PreventionCourseAttendee = typeof preventionCourseAttendees.$inferSelect
export type PreventionRiohsFiling = typeof preventionRiohsFilings.$inferSelect
