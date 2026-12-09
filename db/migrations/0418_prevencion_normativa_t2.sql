CREATE TABLE "pdtp_annual_evaluations" (
	"id" text PRIMARY KEY NOT NULL,
	"program_id" text NOT NULL,
	"year" integer NOT NULL,
	"objectives" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"indicators_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"conclusions" text NOT NULL,
	"improvements" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expert_id" text,
	"signed_by_user_id" text,
	"signed_at" timestamp with time zone,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pdtp_annual_evaluations_year_check" CHECK ("pdtp_annual_evaluations"."year" BETWEEN 2024 AND 2100),
	CONSTRAINT "pdtp_annual_evaluations_conclusions_check" CHECK (length(trim("pdtp_annual_evaluations"."conclusions")) >= 20),
	CONSTRAINT "pdtp_annual_evaluations_signature_check" CHECK (("pdtp_annual_evaluations"."signed_at" IS NULL) = ("pdtp_annual_evaluations"."signed_by_user_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "prevention_karin_channel_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"period" text NOT NULL,
	"noticed_on" text NOT NULL,
	"medium" text NOT NULL,
	"evidence_path" text,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_karin_channel_notices_period_valid" CHECK ("prevention_karin_channel_notices"."period" ~ '^[0-9]{4}-S[12]$'),
	CONSTRAINT "prevention_karin_channel_notices_medium_valid" CHECK ("prevention_karin_channel_notices"."medium" IN ('correo', 'intranet', 'diario_mural', 'reunion', 'otro'))
);
--> statement-breakpoint
CREATE TABLE "sst_document_risk_links" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL,
	"risk_entry_id" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prevention_committee_document_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"committee_id" text NOT NULL,
	"kind" text NOT NULL,
	"ref_type" text,
	"ref_id" text,
	"title" text NOT NULL,
	"delivered_on" text NOT NULL,
	"received_by_name" text,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_committee_deliveries_kind_valid" CHECK ("prevention_committee_document_deliveries"."kind" IN ('miper', 'programa', 'pts', 'riohs', 'informe_mensual', 'acta', 'otro'))
);
--> statement-breakpoint
CREATE TABLE "prevention_committee_elections" (
	"id" text PRIMARY KEY NOT NULL,
	"committee_id" text NOT NULL,
	"held_on" text NOT NULL,
	"minutes_path" text,
	"eligible_voters" integer,
	"votes_cast" integer,
	"results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"dt_registration_due_on" text NOT NULL,
	"dt_registered_on" text,
	"dt_reference" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_committee_elections_votes_valid" CHECK ("prevention_committee_elections"."votes_cast" IS NULL OR "prevention_committee_elections"."eligible_voters" IS NULL OR ("prevention_committee_elections"."votes_cast" >= 0 AND "prevention_committee_elections"."votes_cast" <= "prevention_committee_elections"."eligible_voters")),
	CONSTRAINT "prevention_committee_elections_dt_valid" CHECK ("prevention_committee_elections"."dt_registered_on" IS NULL OR length(trim(coalesce("prevention_committee_elections"."dt_reference", ''))) >= 3)
);
--> statement-breakpoint
CREATE TABLE "prevention_committee_meeting_suggestions" (
	"id" text PRIMARY KEY NOT NULL,
	"committee_id" text NOT NULL,
	"worksite_id" text NOT NULL,
	"reason" text NOT NULL,
	"source_ref" text NOT NULL,
	"resolved_meeting_id" text,
	"dismissed_at" timestamp with time zone,
	"dismissed_by_user_id" text,
	"dismiss_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_committee_suggestions_reason_valid" CHECK ("prevention_committee_meeting_suggestions"."reason" IN ('accidente_grave', 'accidente_fatal', 'riesgo_grave_inminente', 'peticion_conjunta')),
	CONSTRAINT "prevention_committee_suggestions_dismiss_valid" CHECK (("prevention_committee_meeting_suggestions"."dismissed_at" IS NULL AND "prevention_committee_meeting_suggestions"."dismiss_reason" IS NULL) OR ("prevention_committee_meeting_suggestions"."dismissed_at" IS NOT NULL AND length(trim("prevention_committee_meeting_suggestions"."dismiss_reason")) >= 5))
);
--> statement-breakpoint
CREATE TABLE "prevention_experts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"worker_id" text,
	"full_name" text NOT NULL,
	"rut" text,
	"seremi_registration" text,
	"seremi_registration_path" text,
	"category" text NOT NULL,
	"weekly_hours" integer,
	"contract_kind" text NOT NULL,
	"transitory_art1" boolean DEFAULT false NOT NULL,
	"valid_from" text NOT NULL,
	"valid_to" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_experts_name_valid" CHECK (length(trim("prevention_experts"."full_name")) >= 3),
	CONSTRAINT "prevention_experts_category_valid" CHECK ("prevention_experts"."category" IN ('tecnico', 'profesional')),
	CONSTRAINT "prevention_experts_contract_valid" CHECK ("prevention_experts"."contract_kind" IN ('planta', 'honorarios', 'externo')),
	CONSTRAINT "prevention_experts_hours_valid" CHECK ("prevention_experts"."weekly_hours" IS NULL OR ("prevention_experts"."weekly_hours" > 0 AND "prevention_experts"."weekly_hours" <= 60)),
	CONSTRAINT "prevention_experts_validity_valid" CHECK ("prevention_experts"."valid_to" IS NULL OR "prevention_experts"."valid_to" >= "prevention_experts"."valid_from")
);
--> statement-breakpoint
ALTER TABLE "prevention_evidence_uploads" DROP CONSTRAINT IF EXISTS "prevention_evidence_uploads_domain_check";--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "initial_load" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pdtp_period_closures" ADD COLUMN "expert_id" text;--> statement-breakpoint
ALTER TABLE "pdtp_period_closures" ADD COLUMN "expert_signed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pdtp_period_closures" ADD COLUMN "delivered_to_cphs_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "received_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "channel" text;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "derivation_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "derived_to_dt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "investigation_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "report_sent_to_dt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "protective_measures_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_risk_entries" ADD COLUMN "sensitive_groups" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "prevention_risk_entries" ADD COLUMN "differentiated_measure" text;--> statement-breakpoint
ALTER TABLE "prevention_committee_meetings" ADD COLUMN "extraordinary_reason" text;--> statement-breakpoint
ALTER TABLE "prevention_committee_meetings" ADD COLUMN "trigger_ref" text;--> statement-breakpoint
ALTER TABLE "prevention_committee_members" ADD COLUMN "orientation_course_on" text;--> statement-breakpoint
ALTER TABLE "prevention_committee_members" ADD COLUMN "orientation_course_path" text;--> statement-breakpoint
ALTER TABLE "prevention_worksite_delegates" ADD COLUMN "assembly_minutes_path" text;--> statement-breakpoint
ALTER TABLE "prevention_external_engagements" ADD COLUMN "received_info_types" jsonb;--> statement-breakpoint
ALTER TABLE "prevention_external_engagements" ADD COLUMN "inspector_name" text;--> statement-breakpoint
ALTER TABLE "prevention_external_engagements" ADD COLUMN "act_date" text;--> statement-breakpoint
ALTER TABLE "prevention_external_engagements" ADD COLUMN "compliance_due_on" text;--> statement-breakpoint
ALTER TABLE "prevention_epp_requirements" ADD COLUMN "position_id" text;--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD COLUMN "selection_method" text;--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD COLUMN "consent" text;--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD COLUMN "numeric_result" numeric(6, 3);--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD COLUMN "result_unit" text;--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD COLUMN "riohs_version_id" text;--> statement-breakpoint
ALTER TABLE "pdtp_annual_evaluations" ADD CONSTRAINT "pdtp_annual_evaluations_program_id_pdtp_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."pdtp_programs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdtp_annual_evaluations" ADD CONSTRAINT "pdtp_annual_evaluations_expert_id_prevention_experts_id_fk" FOREIGN KEY ("expert_id") REFERENCES "public"."prevention_experts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdtp_annual_evaluations" ADD CONSTRAINT "pdtp_annual_evaluations_signed_by_user_id_users_id_fk" FOREIGN KEY ("signed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdtp_annual_evaluations" ADD CONSTRAINT "pdtp_annual_evaluations_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_karin_channel_notices" ADD CONSTRAINT "prevention_karin_channel_notices_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sst_document_risk_links" ADD CONSTRAINT "sst_document_risk_links_document_id_sst_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."sst_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sst_document_risk_links" ADD CONSTRAINT "sst_document_risk_links_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sst_document_risk_links" ADD CONSTRAINT "sst_doc_risk_link_entry_fk" FOREIGN KEY ("risk_entry_id") REFERENCES "public"."prevention_risk_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_document_deliveries" ADD CONSTRAINT "cphs_delivery_committee_fk" FOREIGN KEY ("committee_id") REFERENCES "public"."prevention_committees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_document_deliveries" ADD CONSTRAINT "cphs_delivery_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_elections" ADD CONSTRAINT "prevention_committee_elections_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_elections" ADD CONSTRAINT "cphs_election_committee_fk" FOREIGN KEY ("committee_id") REFERENCES "public"."prevention_committees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_meeting_suggestions" ADD CONSTRAINT "cphs_suggestion_committee_fk" FOREIGN KEY ("committee_id") REFERENCES "public"."prevention_committees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_meeting_suggestions" ADD CONSTRAINT "cphs_suggestion_worksite_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_meeting_suggestions" ADD CONSTRAINT "cphs_suggestion_meeting_fk" FOREIGN KEY ("resolved_meeting_id") REFERENCES "public"."prevention_committee_meetings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_meeting_suggestions" ADD CONSTRAINT "cphs_suggestion_dismisser_fk" FOREIGN KEY ("dismissed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_experts" ADD CONSTRAINT "prevention_experts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_experts" ADD CONSTRAINT "prevention_experts_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_experts" ADD CONSTRAINT "prevention_experts_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pdtp_annual_evaluations_program_year_unique" ON "pdtp_annual_evaluations" USING btree ("program_id","year");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_karin_channel_notices_period_unique" ON "prevention_karin_channel_notices" USING btree ("period");--> statement-breakpoint
CREATE UNIQUE INDEX "sst_document_risk_links_unique" ON "sst_document_risk_links" USING btree ("document_id","risk_entry_id");--> statement-breakpoint
CREATE INDEX "sst_document_risk_links_entry_idx" ON "sst_document_risk_links" USING btree ("risk_entry_id");--> statement-breakpoint
CREATE INDEX "prevention_committee_deliveries_committee_idx" ON "prevention_committee_document_deliveries" USING btree ("committee_id","delivered_on");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_committee_deliveries_ref_unique" ON "prevention_committee_document_deliveries" USING btree ("committee_id","kind","ref_type","ref_id") WHERE "prevention_committee_document_deliveries"."ref_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "prevention_committee_elections_committee_idx" ON "prevention_committee_elections" USING btree ("committee_id","held_on");--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_committee_suggestions_source_unique" ON "prevention_committee_meeting_suggestions" USING btree ("committee_id","source_ref");--> statement-breakpoint
CREATE INDEX "prevention_experts_active_idx" ON "prevention_experts" USING btree ("is_active","valid_from");--> statement-breakpoint
ALTER TABLE "pdtp_period_closures" ADD CONSTRAINT "pdtp_period_closures_expert_id_prevention_experts_id_fk" FOREIGN KEY ("expert_id") REFERENCES "public"."prevention_experts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_epp_requirements" ADD CONSTRAINT "prevention_epp_requirements_position_id_worker_positions_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."worker_positions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD CONSTRAINT "alcohol_tests_riohs_version_id_sst_document_versions_id_fk" FOREIGN KEY ("riohs_version_id") REFERENCES "public"."sst_document_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prevention_reserved_case_investigation_due_idx" ON "prevention_reserved_cases" USING btree ("investigation_due_at");--> statement-breakpoint
ALTER TABLE "pdtp_period_closures" ADD CONSTRAINT "pdtp_period_closures_expert_signature_check" CHECK ("pdtp_period_closures"."expert_signed_at" IS NULL OR "pdtp_period_closures"."expert_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "prevention_reserved_cases" ADD CONSTRAINT "prevention_reserved_case_channel_valid" CHECK ("prevention_reserved_cases"."channel" IS NULL OR "prevention_reserved_cases"."channel" IN ('presencial', 'correo', 'formulario', 'telefono', 'otro'));--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD CONSTRAINT "alcohol_tests_selection_method_valid" CHECK ("alcohol_tests"."selection_method" IS NULL OR "alcohol_tests"."selection_method" IN ('sorteo', 'sospecha_fundada', 'programado'));--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD CONSTRAINT "alcohol_tests_consent_valid" CHECK ("alcohol_tests"."consent" IS NULL OR "alcohol_tests"."consent" IN ('otorgado', 'rechazado'));--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD CONSTRAINT "alcohol_tests_numeric_result_valid" CHECK ("alcohol_tests"."numeric_result" IS NULL OR ("alcohol_tests"."numeric_result" >= 0 AND "alcohol_tests"."result_unit" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "alcohol_tests" ADD CONSTRAINT "alcohol_tests_result_unit_valid" CHECK ("alcohol_tests"."result_unit" IS NULL OR "alcohol_tests"."result_unit" IN ('mg_l', 'g_l'));--> statement-breakpoint
ALTER TABLE "prevention_evidence_uploads" ADD CONSTRAINT "prevention_evidence_uploads_domain_check" CHECK ("prevention_evidence_uploads"."domain" IN ('campaign', 'cgrd', 'hygiene', 'capa', 'miper', 'signature', 'course', 'riohs', 'indicators', 'karin', 'cphs', 'expert', 'pdtp_eval'));
--> statement-breakpoint
-- GOB-11: la política de SST (arts. 22 y 64 N°1 DS 44) como tipo documental propio.
-- Los tipos sólo llegan a la BD con scripts/apply-sst-document-taxonomy.ts (manual),
-- así que el tipo se siembra aquí. Idempotente: no pisa un tipo ya creado a mano.
INSERT INTO "sst_document_types" ("id", "category_slug", "code", "name", "description", "requires_approval", "requires_acknowledgment", "default_validity_months", "is_active", "created_at", "updated_at")
SELECT 'sstdt-gestion_preventiva-pol-sst', 'gestion_preventiva', 'POL-SST', 'Política de Seguridad y Salud en el Trabajo',
       'Política de SST firmada por la dirección, fechada y difundida a toda la dotación (arts. 22 y 64 N°1 DS 44). Se aprueba por la gerencia, se revisa cada año y se acusa recibo.',
       true, true, 12, true, now(), now()
WHERE EXISTS (SELECT 1 FROM "sst_document_categories" WHERE "slug" = 'gestion_preventiva')
  AND NOT EXISTS (SELECT 1 FROM "sst_document_types" WHERE "code" = 'POL-SST')
ON CONFLICT DO NOTHING;
