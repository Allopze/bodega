CREATE TABLE "prevention_course_attendees" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"worker_id" text NOT NULL,
	"attended" boolean DEFAULT true NOT NULL,
	"minutes" integer,
	"evaluation_result" text,
	"evaluation_note" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prevention_course_attendees_result_valid" CHECK ("prevention_course_attendees"."evaluation_result" IS NULL OR "prevention_course_attendees"."evaluation_result" IN ('aprobado', 'reprobado', 'no_aplica')),
	CONSTRAINT "prevention_course_attendees_minutes_valid" CHECK ("prevention_course_attendees"."minutes" IS NULL OR "prevention_course_attendees"."minutes" > 0)
);
--> statement-breakpoint
CREATE TABLE "prevention_course_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"worksite_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"starts_on" text NOT NULL,
	"ends_on" text,
	"duration_minutes" integer NOT NULL,
	"modality" text DEFAULT 'presencial' NOT NULL,
	"executor_type" text DEFAULT 'empresa' NOT NULL,
	"executor_name" text,
	"facilitator_name" text NOT NULL,
	"facilitator_rut" text,
	"facilitator_title" text,
	"certificate_path" text,
	"is_prior_record" boolean DEFAULT false NOT NULL,
	"training_occurrence_id" text,
	"status" text DEFAULT 'borrador' NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by_user_id" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prevention_course_sessions_kind_valid" CHECK ("prevention_course_sessions"."kind" IN ('curso_art16', 'epp_art13', 'especifica', 'orientacion_cphs')),
	CONSTRAINT "prevention_course_sessions_modality_valid" CHECK ("prevention_course_sessions"."modality" IN ('presencial', 'e_learning', 'mixta')),
	CONSTRAINT "prevention_course_sessions_executor_valid" CHECK ("prevention_course_sessions"."executor_type" IN ('empresa', 'otec', 'organismo_administrador')),
	CONSTRAINT "prevention_course_sessions_status_valid" CHECK ("prevention_course_sessions"."status" IN ('borrador', 'cerrada', 'anulada')),
	CONSTRAINT "prevention_course_sessions_duration_positive" CHECK ("prevention_course_sessions"."duration_minutes" > 0),
	CONSTRAINT "prevention_course_sessions_prior_needs_certificate" CHECK (NOT "prevention_course_sessions"."is_prior_record" OR "prevention_course_sessions"."certificate_path" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "prevention_riohs_filings" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL,
	"version_id" text,
	"consultation_sent_on" text,
	"consultation_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"consultation_medium" text,
	"observations_due_on" text,
	"observations_summary" text,
	"observations_resolution" text,
	"effective_from" text,
	"dt_filed_on" text,
	"dt_filing_reference" text,
	"dt_evidence_path" text,
	"next_review_due_on" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prevention_riohs_filings_effective_after_consultation" CHECK ("prevention_riohs_filings"."effective_from" IS NULL OR "prevention_riohs_filings"."consultation_sent_on" IS NULL OR "prevention_riohs_filings"."effective_from" >= "prevention_riohs_filings"."consultation_sent_on"),
	CONSTRAINT "prevention_riohs_filings_dt_reference" CHECK ("prevention_riohs_filings"."dt_filed_on" IS NULL OR length("prevention_riohs_filings"."dt_filing_reference") >= 3)
);
--> statement-breakpoint
CREATE TABLE "prevention_risk_info_records" (
	"id" text PRIMARY KEY NOT NULL,
	"worker_id" text NOT NULL,
	"worksite_id" text NOT NULL,
	"worker_position_id" text,
	"risk_position_id" text,
	"matrix_id" text,
	"matrix_hash_sha256" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pendiente' NOT NULL,
	"due_on" text,
	"work_started_on" text,
	"work_started_source" text,
	"informed_at" timestamp with time zone,
	"informer_user_id" text,
	"informer_name" text,
	"informer_role" text,
	"medium" text,
	"content_snapshot" jsonb,
	"sst_evaluation_id" text,
	"trigger_ref" text,
	"voided_at" timestamp with time zone,
	"voided_by_user_id" text,
	"void_reason" text,
	"created_by_user_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prevention_risk_info_reason_valid" CHECK ("prevention_risk_info_records"."reason" IN ('ingreso', 'traslado', 'reactivacion', 'cambio_puesto', 'cambio_proceso', 'cambio_tecnologia', 'cambio_materiales_sustancias', 'reinduccion')),
	CONSTRAINT "prevention_risk_info_status_valid" CHECK ("prevention_risk_info_records"."status" IN ('pendiente', 'firma_pendiente', 'firmado', 'anulado')),
	CONSTRAINT "prevention_risk_info_source_valid" CHECK ("prevention_risk_info_records"."work_started_source" IS NULL OR "prevention_risk_info_records"."work_started_source" IN ('talana', 'alta', 'manual')),
	CONSTRAINT "prevention_risk_info_medium_valid" CHECK ("prevention_risk_info_records"."medium" IS NULL OR "prevention_risk_info_records"."medium" IN ('presencial', 'videollamada', 'documento_entregado')),
	CONSTRAINT "prevention_risk_info_informed_consistent" CHECK ("prevention_risk_info_records"."status" = 'pendiente' OR "prevention_risk_info_records"."status" = 'anulado' OR ("prevention_risk_info_records"."informed_at" IS NOT NULL AND "prevention_risk_info_records"."informer_name" IS NOT NULL AND "prevention_risk_info_records"."content_snapshot" IS NOT NULL)),
	CONSTRAINT "prevention_risk_info_void_consistent" CHECK (("prevention_risk_info_records"."status" = 'anulado') = ("prevention_risk_info_records"."voided_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "prevention_signatures" (
	"id" text PRIMARY KEY NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"role" text NOT NULL,
	"signer_name" text NOT NULL,
	"signer_worker_id" text,
	"signer_user_id" text,
	"method" text NOT NULL,
	"image_path" text,
	"image_sha256" text,
	"paper_evidence_path" text,
	"unable_reason" text,
	"worksite_id" text,
	"signed_at" timestamp with time zone NOT NULL,
	"captured_by_user_id" text NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_user_id" text,
	"void_reason" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prevention_signatures_method_valid" CHECK ("prevention_signatures"."method" IN ('pantalla', 'papel', 'no_pudo_firmar')),
	CONSTRAINT "prevention_signatures_role_valid" CHECK ("prevention_signatures"."role" IN ('trabajador', 'informante', 'supervisor', 'prevencionista', 'representante_legal', 'receptor', 'asistente', 'relator', 'experto')),
	CONSTRAINT "prevention_signatures_method_consistent" CHECK (("prevention_signatures"."method" = 'pantalla' AND "prevention_signatures"."image_path" IS NOT NULL AND "prevention_signatures"."image_sha256" IS NOT NULL) OR ("prevention_signatures"."method" = 'papel' AND "prevention_signatures"."paper_evidence_path" IS NOT NULL) OR ("prevention_signatures"."method" = 'no_pudo_firmar' AND length("prevention_signatures"."unable_reason") >= 5)),
	CONSTRAINT "prevention_signatures_void_consistent" CHECK (("prevention_signatures"."voided_at" IS NULL) = ("prevention_signatures"."voided_by_user_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "prevention_evidence_uploads" DROP CONSTRAINT IF EXISTS "prevention_evidence_uploads_domain_check";--> statement-breakpoint
ALTER TABLE "pdtp_approval_decisions" ADD COLUMN "acting_as" text;--> statement-breakpoint
ALTER TABLE "pdtp_approval_decisions" ADD COLUMN "acting_as_statement" text;--> statement-breakpoint
ALTER TABLE "sst_document_distribution_targets" ADD COLUMN "exemption_medium" text;--> statement-breakpoint
ALTER TABLE "sst_document_distribution_targets" ADD COLUMN "exemption_evidence_path" text;--> statement-breakpoint
ALTER TABLE "prevention_course_attendees" ADD CONSTRAINT "prevention_course_attendees_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_course_attendees" ADD CONSTRAINT "prevention_course_attendees_session_fk" FOREIGN KEY ("session_id") REFERENCES "public"."prevention_course_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_course_sessions" ADD CONSTRAINT "prevention_course_sessions_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_course_sessions" ADD CONSTRAINT "prevention_course_sessions_closed_by_user_id_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_course_sessions" ADD CONSTRAINT "prevention_course_sessions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_course_sessions" ADD CONSTRAINT "prevention_course_sessions_certificate_fk" FOREIGN KEY ("certificate_path") REFERENCES "public"."prevention_evidence_uploads"("path") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_course_sessions" ADD CONSTRAINT "prevention_course_sessions_occurrence_fk" FOREIGN KEY ("training_occurrence_id") REFERENCES "public"."prevention_training_occurrences"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_riohs_filings" ADD CONSTRAINT "prevention_riohs_filings_document_id_sst_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."sst_documents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_riohs_filings" ADD CONSTRAINT "prevention_riohs_filings_version_id_sst_document_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."sst_document_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_riohs_filings" ADD CONSTRAINT "prevention_riohs_filings_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_riohs_filings" ADD CONSTRAINT "prevention_riohs_filings_dt_evidence_fk" FOREIGN KEY ("dt_evidence_path") REFERENCES "public"."prevention_evidence_uploads"("path") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_informer_user_id_users_id_fk" FOREIGN KEY ("informer_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_voided_by_user_id_users_id_fk" FOREIGN KEY ("voided_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_worker_position_fk" FOREIGN KEY ("worker_position_id") REFERENCES "public"."worker_positions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_risk_position_fk" FOREIGN KEY ("risk_position_id") REFERENCES "public"."prevention_risk_positions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_matrix_fk" FOREIGN KEY ("matrix_id") REFERENCES "public"."prevention_risk_matrices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_records_sst_evaluation_fk" FOREIGN KEY ("sst_evaluation_id") REFERENCES "public"."sst_evaluations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD CONSTRAINT "prevention_signatures_signer_worker_id_workers_id_fk" FOREIGN KEY ("signer_worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD CONSTRAINT "prevention_signatures_signer_user_id_users_id_fk" FOREIGN KEY ("signer_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD CONSTRAINT "prevention_signatures_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD CONSTRAINT "prevention_signatures_captured_by_user_id_users_id_fk" FOREIGN KEY ("captured_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD CONSTRAINT "prevention_signatures_voided_by_user_id_users_id_fk" FOREIGN KEY ("voided_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD CONSTRAINT "prevention_signatures_image_upload_fk" FOREIGN KEY ("image_path") REFERENCES "public"."prevention_evidence_uploads"("path") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD CONSTRAINT "prevention_signatures_paper_upload_fk" FOREIGN KEY ("paper_evidence_path") REFERENCES "public"."prevention_evidence_uploads"("path") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_course_attendees_session_worker_unique" ON "prevention_course_attendees" USING btree ("session_id","worker_id");--> statement-breakpoint
CREATE INDEX "prevention_course_attendees_worker_idx" ON "prevention_course_attendees" USING btree ("worker_id");--> statement-breakpoint
CREATE INDEX "prevention_course_sessions_worksite_idx" ON "prevention_course_sessions" USING btree ("worksite_id","starts_on");--> statement-breakpoint
CREATE INDEX "prevention_course_sessions_occurrence_idx" ON "prevention_course_sessions" USING btree ("training_occurrence_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_riohs_filings_document_version_unique" ON "prevention_riohs_filings" USING btree ("document_id","version_id");--> statement-breakpoint
CREATE INDEX "prevention_risk_info_worksite_status_idx" ON "prevention_risk_info_records" USING btree ("worksite_id","status");--> statement-breakpoint
CREATE INDEX "prevention_risk_info_worker_idx" ON "prevention_risk_info_records" USING btree ("worker_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_risk_info_trigger_unique" ON "prevention_risk_info_records" USING btree ("worker_id","trigger_ref") WHERE "prevention_risk_info_records"."trigger_ref" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "prevention_signatures_subject_idx" ON "prevention_signatures" USING btree ("subject_type","subject_id");--> statement-breakpoint
CREATE INDEX "prevention_signatures_worker_idx" ON "prevention_signatures" USING btree ("signer_worker_id");--> statement-breakpoint
ALTER TABLE "pdtp_approval_decisions" ADD CONSTRAINT "pdtp_approval_decisions_acting_as_check" CHECK ("pdtp_approval_decisions"."acting_as" IS NULL OR ("pdtp_approval_decisions"."acting_as" = 'representante_legal' AND length("pdtp_approval_decisions"."acting_as_statement") >= 10));--> statement-breakpoint
ALTER TABLE "sst_document_distribution_targets" ADD CONSTRAINT "sst_document_distribution_exemption_medium_valid" CHECK ("sst_document_distribution_targets"."exemption_medium" IS NULL OR "sst_document_distribution_targets"."exemption_medium" IN ('entrega_personal', 'correo_certificado', 'correo_electronico', 'otro'));--> statement-breakpoint
ALTER TABLE "sst_document_distribution_targets" ADD CONSTRAINT "sst_document_distribution_exemption_constancy" CHECK (("sst_document_distribution_targets"."exemption_medium" IS NULL AND "sst_document_distribution_targets"."exemption_evidence_path" IS NULL) OR ("sst_document_distribution_targets"."status" = 'exento' AND "sst_document_distribution_targets"."exemption_medium" IS NOT NULL AND "sst_document_distribution_targets"."exemption_evidence_path" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "prevention_evidence_uploads" ADD CONSTRAINT "prevention_evidence_uploads_domain_check" CHECK ("prevention_evidence_uploads"."domain" IN ('campaign', 'cgrd', 'hygiene', 'capa', 'miper', 'signature', 'course', 'riohs', 'indicators'));--> statement-breakpoint
-- Prevención normativa T1 (datos, idempotente). RIE-07: factores del art. 7 DS 44 que el catálogo de 0344 no tenía.
INSERT INTO "prevention_risk_factors" ("id", "code", "name", "sort_order") VALUES
  ('riskfactor-calor', 'fisico_calor', 'Calor (altas temperaturas, art. 98 bis DS 594)', 120),
  ('riskfactor-radiacion-uv', 'fisico_uv', 'Radiación UV de origen solar', 130),
  ('riskfactor-violencia', 'violencia_acoso', 'Violencia y acoso, incluida la violencia externa', 140),
  ('riskfactor-emergencias', 'emergencias', 'Emergencias (incendio, sismo, incendio forestal, derrame)', 150)
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- PRG-02: el paso legal del PDTP lo firma Legal y RRHH como representante legal (art. 8 DS 44).
UPDATE "pdtp_approval_steps" SET "label" = 'Representante legal (Legal y RRHH)', "updated_at" = now()
WHERE "code" = 'legal' AND "label" = 'Aprobación Legal y RRHH';--> statement-breakpoint
-- INC-08 / RIE-27: nombres vigentes en el catálogo de evidencias del RE-20 (0352 los sembró con «ODI» y «Matriz IPER»).
UPDATE "prevention_incident_classification_catalog" SET "name" = 'Información de riesgos laborales'
WHERE "category" = 'evidence_type' AND "code" = 'r18' AND "name" = 'ODI';--> statement-breakpoint
UPDATE "prevention_incident_classification_catalog" SET "name" = 'MIPER'
WHERE "category" = 'evidence_type' AND "code" = 'r16' AND "name" = 'Matriz IPER';
