CREATE TABLE "hr_absences" (
	"id" text PRIMARY KEY NOT NULL,
	"worker_id" text NOT NULL,
	"type" text NOT NULL,
	"legal_kind" text,
	"vacation_bucket" text,
	"starts_on" text NOT NULL,
	"ends_on" text NOT NULL,
	"unit" text DEFAULT 'dias' NOT NULL,
	"half_day_part" text,
	"start_time" text,
	"end_time" text,
	"business_days" numeric(6, 2) NOT NULL,
	"calendar_days" integer NOT NULL,
	"status" text NOT NULL,
	"approver_level" text,
	"approver_user_id" text,
	"requested_by_user_id" text,
	"requested_at" timestamp with time zone,
	"decided_by_user_id" text,
	"decided_at" timestamp with time zone,
	"decision_reason" text,
	"cancelled_by_user_id" text,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"comment" text,
	"source_reason" text,
	"in_opening" boolean DEFAULT false NOT NULL,
	"replaces_absence_id" text,
	"source" text NOT NULL,
	"external_id" text,
	"fingerprint" text,
	"last_seen_run_id" text,
	"missing_since" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_absences_external_id_unique" UNIQUE("external_id"),
	CONSTRAINT "hr_absences_type_valid" CHECK ("hr_absences"."type" IN ('vacaciones', 'permiso_con_goce', 'permiso_sin_goce', 'licencia_medica', 'licencia_maternal')),
	CONSTRAINT "hr_absences_legal_kind_valid" CHECK ("hr_absences"."legal_kind" IS NULL OR (
    "hr_absences"."type" IN ('permiso_con_goce', 'permiso_sin_goce') AND "hr_absences"."legal_kind" IN (
      'muerte_hijo', 'muerte_conyuge', 'muerte_hijo_gestacion', 'muerte_padre_madre_hermano', 'muerte_familiar',
      'nacimiento', 'matrimonio', 'examenes_preventivos', 'vacunacion', 'administrativo', 'salud', 'otro'
    )
  )),
	CONSTRAINT "hr_absences_bucket_valid" CHECK (
    ("hr_absences"."type" = 'vacaciones' AND "hr_absences"."vacation_bucket" IS NOT NULL AND "hr_absences"."vacation_bucket" IN ('normal', 'progresivo'))
    OR ("hr_absences"."type" <> 'vacaciones' AND "hr_absences"."vacation_bucket" IS NULL)
  ),
	CONSTRAINT "hr_absences_dates_valid" CHECK (
    "hr_absences"."starts_on" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND "hr_absences"."ends_on" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND "hr_absences"."ends_on" >= "hr_absences"."starts_on"
  ),
	CONSTRAINT "hr_absences_unit_valid" CHECK ("hr_absences"."unit" IN ('dias', 'medio_dia', 'horas')),
	CONSTRAINT "hr_absences_partial_day_valid" CHECK ("hr_absences"."unit" = 'dias' OR "hr_absences"."starts_on" = "hr_absences"."ends_on"),
	CONSTRAINT "hr_absences_half_day_valid" CHECK ("hr_absences"."half_day_part" IS NULL OR ("hr_absences"."unit" = 'medio_dia' AND "hr_absences"."half_day_part" IN ('manana', 'tarde'))),
	CONSTRAINT "hr_absences_times_valid" CHECK (
    ("hr_absences"."start_time" IS NULL AND "hr_absences"."end_time" IS NULL)
    OR ("hr_absences"."unit" = 'horas' AND "hr_absences"."start_time" IS NOT NULL AND "hr_absences"."end_time" IS NOT NULL AND "hr_absences"."start_time" ~ '^[0-2][0-9]:[0-5][0-9]$' AND "hr_absences"."end_time" ~ '^[0-2][0-9]:[0-5][0-9]$' AND "hr_absences"."end_time" > "hr_absences"."start_time")
  ),
	CONSTRAINT "hr_absences_days_valid" CHECK ("hr_absences"."business_days" >= 0 AND "hr_absences"."calendar_days" >= 1),
	CONSTRAINT "hr_absences_status_valid" CHECK ("hr_absences"."status" IN ('solicitada', 'aprobada', 'rechazada', 'anulada')),
	CONSTRAINT "hr_absences_approver_valid" CHECK ("hr_absences"."approver_level" IS NULL OR "hr_absences"."approver_level" IN ('jefatura', 'faena', 'rrhh')),
	CONSTRAINT "hr_absences_pending_has_approver" CHECK ("hr_absences"."status" <> 'solicitada' OR "hr_absences"."approver_level" IS NOT NULL),
	CONSTRAINT "hr_absences_rejected_has_reason" CHECK ("hr_absences"."status" <> 'rechazada' OR "hr_absences"."source" = 'talana' OR ("hr_absences"."decision_reason" IS NOT NULL AND length(trim("hr_absences"."decision_reason")) >= 3)),
	CONSTRAINT "hr_absences_health_without_text" CHECK (
    ("hr_absences"."type" NOT IN ('licencia_medica', 'licencia_maternal') AND "hr_absences"."legal_kind" IS DISTINCT FROM 'salud')
    OR ("hr_absences"."comment" IS NULL AND "hr_absences"."source_reason" IS NULL)
  ),
	CONSTRAINT "hr_absences_source_valid" CHECK ("hr_absences"."source" IN ('talana', 'chome')),
	CONSTRAINT "hr_absences_external_id_valid" CHECK ("hr_absences"."external_id" IS NULL OR "hr_absences"."external_id" ~ '^(vac|aus):[0-9]+$'),
	CONSTRAINT "hr_absences_talana_has_id" CHECK ("hr_absences"."source" <> 'talana' OR "hr_absences"."external_id" IS NOT NULL),
	CONSTRAINT "hr_absences_text_lengths_valid" CHECK (
    ("hr_absences"."comment" IS NULL OR length("hr_absences"."comment") <= 500) AND ("hr_absences"."source_reason" IS NULL OR length("hr_absences"."source_reason") <= 160)
    AND ("hr_absences"."decision_reason" IS NULL OR length("hr_absences"."decision_reason") <= 500) AND ("hr_absences"."cancel_reason" IS NULL OR length("hr_absences"."cancel_reason") <= 500)
  )
);
--> statement-breakpoint
CREATE TABLE "hr_contracts" (
	"id" text PRIMARY KEY NOT NULL,
	"worker_id" text NOT NULL,
	"kind" text DEFAULT 'contrato' NOT NULL,
	"contract_type" text NOT NULL,
	"status" text NOT NULL,
	"position_label" text,
	"worksite_id" text,
	"cost_center_label" text,
	"employer_name" text,
	"schedule_label" text,
	"hired_on" text,
	"starts_on" text,
	"ends_on" text,
	"source" text NOT NULL,
	"external_id" text,
	"fingerprint" text,
	"last_seen_run_id" text,
	"missing_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_contracts_external_id_unique" UNIQUE("external_id"),
	CONSTRAINT "hr_contracts_kind_valid" CHECK ("hr_contracts"."kind" IN ('contrato', 'anexo')),
	CONSTRAINT "hr_contracts_type_valid" CHECK ("hr_contracts"."contract_type" IN ('indefinido', 'plazo_fijo', 'otro')),
	CONSTRAINT "hr_contracts_status_valid" CHECK ("hr_contracts"."status" IN ('vigente', 'terminado', 'finiquitado')),
	CONSTRAINT "hr_contracts_source_valid" CHECK ("hr_contracts"."source" IN ('talana', 'chome')),
	CONSTRAINT "hr_contracts_external_id_valid" CHECK ("hr_contracts"."external_id" IS NULL OR "hr_contracts"."external_id" ~ '^con:[0-9]+$'),
	CONSTRAINT "hr_contracts_talana_has_id" CHECK ("hr_contracts"."source" <> 'talana' OR "hr_contracts"."external_id" IS NOT NULL),
	CONSTRAINT "hr_contracts_hired_on_valid" CHECK ("hr_contracts"."hired_on" IS NULL OR "hr_contracts"."hired_on" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "hr_contracts_starts_on_valid" CHECK ("hr_contracts"."starts_on" IS NULL OR "hr_contracts"."starts_on" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "hr_contracts_ends_on_valid" CHECK ("hr_contracts"."ends_on" IS NULL OR "hr_contracts"."ends_on" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "hr_contracts_text_lengths_valid" CHECK (
    ("hr_contracts"."position_label" IS NULL OR length("hr_contracts"."position_label") <= 300) AND ("hr_contracts"."cost_center_label" IS NULL OR length("hr_contracts"."cost_center_label") <= 200)
    AND ("hr_contracts"."employer_name" IS NULL OR length("hr_contracts"."employer_name") <= 200) AND ("hr_contracts"."schedule_label" IS NULL OR length("hr_contracts"."schedule_label") <= 120)
  )
);
--> statement-breakpoint
CREATE TABLE "hr_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"worker_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"period" text,
	"status" text DEFAULT 'vigente' NOT NULL,
	"absence_id" text,
	"file_id" text NOT NULL,
	"visible_to_worker" boolean DEFAULT true NOT NULL,
	"source" text NOT NULL,
	"external_id" text,
	"uploaded_by_user_id" text,
	"voided_at" timestamp with time zone,
	"voided_by_user_id" text,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_documents_external_id_unique" UNIQUE("external_id"),
	CONSTRAINT "hr_documents_kind_valid" CHECK ("hr_documents"."kind" IN ('comprobante_vacaciones', 'certificado', 'contrato', 'anexo', 'liquidacion', 'otro')),
	CONSTRAINT "hr_documents_title_valid" CHECK (length(trim("hr_documents"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "hr_documents_period_valid" CHECK ("hr_documents"."period" IS NULL OR "hr_documents"."period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "hr_documents_status_valid" CHECK ("hr_documents"."status" IN ('vigente', 'anulado')),
	CONSTRAINT "hr_documents_void_valid" CHECK (("hr_documents"."status" = 'anulado') = ("hr_documents"."voided_at" IS NOT NULL)),
	CONSTRAINT "hr_documents_source_valid" CHECK ("hr_documents"."source" IN ('talana', 'chome')),
	CONSTRAINT "hr_documents_external_id_valid" CHECK ("hr_documents"."external_id" IS NULL OR "hr_documents"."external_id" ~ '^cvac:[0-9]+$')
);
--> statement-breakpoint
CREATE TABLE "hr_people" (
	"worker_id" text PRIMARY KEY NOT NULL,
	"talana_person_id" integer,
	"personal_email" text,
	"mobile" text,
	"phone" text,
	"address" text,
	"commune" text,
	"birth_date" text,
	"nationality" text,
	"manager_worker_id" text,
	"manager_user_id" text,
	"seniority_on" text,
	"prior_years" integer,
	"absences_source" text DEFAULT 'talana' NOT NULL,
	"absences_switched_at" timestamp with time zone,
	"absences_switched_by_user_id" text,
	"talana_base" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"talana_synced_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_people_talana_person_id_unique" UNIQUE("talana_person_id"),
	CONSTRAINT "hr_people_source_valid" CHECK ("hr_people"."absences_source" IN ('talana', 'chome')),
	CONSTRAINT "hr_people_switched_has_date" CHECK ("hr_people"."absences_source" <> 'chome' OR "hr_people"."absences_switched_at" IS NOT NULL),
	CONSTRAINT "hr_people_single_manager" CHECK ("hr_people"."manager_worker_id" IS NULL OR "hr_people"."manager_user_id" IS NULL),
	CONSTRAINT "hr_people_not_own_manager" CHECK ("hr_people"."manager_worker_id" IS NULL OR "hr_people"."manager_worker_id" <> "hr_people"."worker_id"),
	CONSTRAINT "hr_people_prior_years_valid" CHECK ("hr_people"."prior_years" IS NULL OR "hr_people"."prior_years" BETWEEN 0 AND 10),
	CONSTRAINT "hr_people_birth_date_valid" CHECK ("hr_people"."birth_date" IS NULL OR "hr_people"."birth_date" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "hr_people_seniority_on_valid" CHECK ("hr_people"."seniority_on" IS NULL OR "hr_people"."seniority_on" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "hr_people_base_valid" CHECK (jsonb_typeof("hr_people"."talana_base") = 'object'),
	CONSTRAINT "hr_people_text_lengths_valid" CHECK (
    ("hr_people"."personal_email" IS NULL OR length("hr_people"."personal_email") <= 200) AND ("hr_people"."mobile" IS NULL OR length("hr_people"."mobile") <= 40) AND ("hr_people"."phone" IS NULL OR length("hr_people"."phone") <= 40)
    AND ("hr_people"."address" IS NULL OR length("hr_people"."address") <= 300) AND ("hr_people"."commune" IS NULL OR length("hr_people"."commune") <= 120) AND ("hr_people"."nationality" IS NULL OR length("hr_people"."nationality") <= 80)
  )
);
--> statement-breakpoint
CREATE TABLE "hr_talana_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"absence_id" text NOT NULL,
	"operation" text NOT NULL,
	"status" text DEFAULT 'pendiente' NOT NULL,
	"external_id" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"handled_by_user_id" text,
	"handled_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_talana_outbox_operation_valid" CHECK ("hr_talana_outbox"."operation" IN ('crear', 'anular')),
	CONSTRAINT "hr_talana_outbox_status_valid" CHECK ("hr_talana_outbox"."status" IN ('pendiente', 'enviado', 'manual', 'confirmado', 'fallido', 'descartado')),
	CONSTRAINT "hr_talana_outbox_confirmed_has_date" CHECK (("hr_talana_outbox"."status" = 'confirmado') = ("hr_talana_outbox"."confirmed_at" IS NOT NULL)),
	CONSTRAINT "hr_talana_outbox_attempts_valid" CHECK ("hr_talana_outbox"."attempts" >= 0),
	CONSTRAINT "hr_talana_outbox_error_valid" CHECK ("hr_talana_outbox"."last_error" IS NULL OR length("hr_talana_outbox"."last_error") <= 300)
);
--> statement-breakpoint
CREATE TABLE "hr_transfer_items" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"entity" text NOT NULL,
	"outcome" text NOT NULL,
	"reason_code" text,
	"worker_id" text,
	"external_id" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"fingerprint" text,
	"explanation" text,
	"explained_at" timestamp with time zone,
	"explained_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_transfer_items_entity_valid" CHECK ("hr_transfer_items"."entity" IN ('persona', 'contrato', 'saldo', 'vacaciones', 'ausencia', 'comprobante')),
	CONSTRAINT "hr_transfer_items_outcome_valid" CHECK ("hr_transfer_items"."outcome" IN ('creado', 'actualizado', 'anulado', 'rechazado', 'conflicto', 'diferencia', 'por_resolver')),
	CONSTRAINT "hr_transfer_items_explanation_valid" CHECK (("hr_transfer_items"."explanation" IS NULL) = ("hr_transfer_items"."explained_at" IS NULL) AND ("hr_transfer_items"."explanation" IS NULL OR length("hr_transfer_items"."explanation") <= 500)),
	CONSTRAINT "hr_transfer_items_detail_valid" CHECK (jsonb_typeof("hr_transfer_items"."detail") = 'object')
);
--> statement-breakpoint
CREATE TABLE "hr_transfer_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text DEFAULT 'datos' NOT NULL,
	"trigger" text NOT NULL,
	"mode" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"actor_user_id" text,
	"error_code" text,
	"block_reason" text,
	"block_accepted_at" timestamp with time zone,
	"block_accepted_by" text,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "hr_transfer_runs_scope_valid" CHECK ("hr_transfer_runs"."scope" IN ('datos', 'comprobantes')),
	CONSTRAINT "hr_transfer_runs_trigger_valid" CHECK ("hr_transfer_runs"."trigger" IN ('cron', 'manual')),
	CONSTRAINT "hr_transfer_runs_mode_valid" CHECK ("hr_transfer_runs"."mode" IN ('simulate', 'apply')),
	CONSTRAINT "hr_transfer_runs_status_valid" CHECK ("hr_transfer_runs"."status" IN ('running', 'success', 'partial', 'failed', 'blocked')),
	CONSTRAINT "hr_transfer_runs_error_code_valid" CHECK ("hr_transfer_runs"."error_code" IS NULL OR "hr_transfer_runs"."error_code" ~ '^(TALANA|HR)_[A-Z_]+$'),
	CONSTRAINT "hr_transfer_runs_failed_has_code" CHECK ("hr_transfer_runs"."status" <> 'failed' OR "hr_transfer_runs"."error_code" IS NOT NULL),
	CONSTRAINT "hr_transfer_runs_blocked_has_reason" CHECK (("hr_transfer_runs"."status" = 'blocked') = ("hr_transfer_runs"."block_reason" IS NOT NULL)),
	CONSTRAINT "hr_transfer_runs_summary_valid" CHECK (jsonb_typeof("hr_transfer_runs"."summary") = 'object')
);
--> statement-breakpoint
CREATE TABLE "hr_vacation_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"worker_id" text NOT NULL,
	"bucket" text NOT NULL,
	"kind" text NOT NULL,
	"days" numeric(8, 4) NOT NULL,
	"effective_on" text NOT NULL,
	"reason" text,
	"absence_id" text,
	"run_id" text,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_vacation_entries_bucket_valid" CHECK ("hr_vacation_entries"."bucket" IN ('normal', 'progresivo')),
	CONSTRAINT "hr_vacation_entries_kind_valid" CHECK ("hr_vacation_entries"."kind" IN ('apertura', 'ajuste', 'progresivo_anual')),
	CONSTRAINT "hr_vacation_entries_progressive_bucket" CHECK ("hr_vacation_entries"."kind" <> 'progresivo_anual' OR "hr_vacation_entries"."bucket" = 'progresivo'),
	CONSTRAINT "hr_vacation_entries_effective_valid" CHECK ("hr_vacation_entries"."effective_on" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "hr_vacation_entries_adjustment_valid" CHECK ("hr_vacation_entries"."kind" <> 'ajuste' OR ("hr_vacation_entries"."days" <> 0 AND "hr_vacation_entries"."reason" IS NOT NULL AND length(trim("hr_vacation_entries"."reason")) BETWEEN 3 AND 500))
);
--> statement-breakpoint
CREATE TABLE "hr_worksites" (
	"worksite_id" text PRIMARY KEY NOT NULL,
	"absences_source" text DEFAULT 'talana' NOT NULL,
	"opened_at" timestamp with time zone,
	"opened_by_user_id" text,
	"closed_at" timestamp with time zone,
	"closed_by_user_id" text,
	"close_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_worksites_source_valid" CHECK ("hr_worksites"."absences_source" IN ('talana', 'chome')),
	CONSTRAINT "hr_worksites_open_has_date" CHECK ("hr_worksites"."absences_source" <> 'chome' OR "hr_worksites"."opened_at" IS NOT NULL),
	CONSTRAINT "hr_worksites_close_reason_valid" CHECK ("hr_worksites"."close_reason" IS NULL OR length("hr_worksites"."close_reason") <= 500)
);
--> statement-breakpoint
ALTER TABLE "prevention_sensitive_access_audit" DROP CONSTRAINT IF EXISTS "prevention_sensitive_audit_domain_valid";--> statement-breakpoint
ALTER TABLE "prevention_sensitive_access_audit" DROP CONSTRAINT IF EXISTS "prevention_sensitive_audit_action_valid";--> statement-breakpoint
ALTER TABLE "prevention_sensitive_files" DROP CONSTRAINT IF EXISTS "prevention_sensitive_file_domain_valid";--> statement-breakpoint
ALTER TABLE "hr_absences" ADD CONSTRAINT "hr_absences_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_absences" ADD CONSTRAINT "hr_absences_approver_user_id_users_id_fk" FOREIGN KEY ("approver_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_absences" ADD CONSTRAINT "hr_absences_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_absences" ADD CONSTRAINT "hr_absences_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_absences" ADD CONSTRAINT "hr_absences_cancelled_by_user_id_users_id_fk" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_absences" ADD CONSTRAINT "hr_absences_replaces_fk" FOREIGN KEY ("replaces_absence_id") REFERENCES "public"."hr_absences"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_contracts" ADD CONSTRAINT "hr_contracts_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_contracts" ADD CONSTRAINT "hr_contracts_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_documents" ADD CONSTRAINT "hr_documents_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_documents" ADD CONSTRAINT "hr_documents_absence_id_hr_absences_id_fk" FOREIGN KEY ("absence_id") REFERENCES "public"."hr_absences"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_documents" ADD CONSTRAINT "hr_documents_file_id_prevention_sensitive_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."prevention_sensitive_files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_documents" ADD CONSTRAINT "hr_documents_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_documents" ADD CONSTRAINT "hr_documents_voided_by_user_id_users_id_fk" FOREIGN KEY ("voided_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_people" ADD CONSTRAINT "hr_people_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_people" ADD CONSTRAINT "hr_people_manager_worker_id_workers_id_fk" FOREIGN KEY ("manager_worker_id") REFERENCES "public"."workers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_people" ADD CONSTRAINT "hr_people_manager_user_id_users_id_fk" FOREIGN KEY ("manager_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_people" ADD CONSTRAINT "hr_people_absences_switched_by_user_id_users_id_fk" FOREIGN KEY ("absences_switched_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_people" ADD CONSTRAINT "hr_people_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_talana_outbox" ADD CONSTRAINT "hr_talana_outbox_absence_id_hr_absences_id_fk" FOREIGN KEY ("absence_id") REFERENCES "public"."hr_absences"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_talana_outbox" ADD CONSTRAINT "hr_talana_outbox_handled_by_user_id_users_id_fk" FOREIGN KEY ("handled_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_transfer_items" ADD CONSTRAINT "hr_transfer_items_run_id_hr_transfer_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."hr_transfer_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_transfer_items" ADD CONSTRAINT "hr_transfer_items_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_transfer_items" ADD CONSTRAINT "hr_transfer_items_explained_by_user_id_users_id_fk" FOREIGN KEY ("explained_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_transfer_runs" ADD CONSTRAINT "hr_transfer_runs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_transfer_runs" ADD CONSTRAINT "hr_transfer_runs_block_accepted_by_users_id_fk" FOREIGN KEY ("block_accepted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_vacation_entries" ADD CONSTRAINT "hr_vacation_entries_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_vacation_entries" ADD CONSTRAINT "hr_vacation_entries_absence_id_hr_absences_id_fk" FOREIGN KEY ("absence_id") REFERENCES "public"."hr_absences"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_vacation_entries" ADD CONSTRAINT "hr_vacation_entries_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_worksites" ADD CONSTRAINT "hr_worksites_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_worksites" ADD CONSTRAINT "hr_worksites_opened_by_user_id_users_id_fk" FOREIGN KEY ("opened_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_worksites" ADD CONSTRAINT "hr_worksites_closed_by_user_id_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_absences_worker_dates_idx" ON "hr_absences" USING btree ("worker_id","starts_on","ends_on");--> statement-breakpoint
CREATE INDEX "hr_absences_dates_idx" ON "hr_absences" USING btree ("starts_on","ends_on") WHERE "hr_absences"."status" = 'aprobada';--> statement-breakpoint
CREATE INDEX "hr_absences_pending_idx" ON "hr_absences" USING btree ("approver_level","approver_user_id") WHERE "hr_absences"."status" = 'solicitada';--> statement-breakpoint
CREATE INDEX "hr_contracts_worker_idx" ON "hr_contracts" USING btree ("worker_id","starts_on");--> statement-breakpoint
CREATE INDEX "hr_contracts_ending_idx" ON "hr_contracts" USING btree ("ends_on") WHERE "hr_contracts"."status" = 'vigente' AND "hr_contracts"."ends_on" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "hr_documents_worker_idx" ON "hr_documents" USING btree ("worker_id","created_at");--> statement-breakpoint
CREATE INDEX "hr_documents_absence_idx" ON "hr_documents" USING btree ("absence_id") WHERE "hr_documents"."absence_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "hr_people_manager_worker_idx" ON "hr_people" USING btree ("manager_worker_id") WHERE "hr_people"."manager_worker_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "hr_people_manager_user_idx" ON "hr_people" USING btree ("manager_user_id") WHERE "hr_people"."manager_user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "hr_talana_outbox_absence_operation_unique" ON "hr_talana_outbox" USING btree ("absence_id","operation");--> statement-breakpoint
CREATE INDEX "hr_talana_outbox_open_idx" ON "hr_talana_outbox" USING btree ("created_at") WHERE "hr_talana_outbox"."status" IN ('pendiente', 'enviado', 'manual', 'fallido');--> statement-breakpoint
CREATE INDEX "hr_transfer_items_run_idx" ON "hr_transfer_items" USING btree ("run_id","entity","outcome");--> statement-breakpoint
CREATE INDEX "hr_transfer_items_worker_idx" ON "hr_transfer_items" USING btree ("worker_id");--> statement-breakpoint
CREATE INDEX "hr_transfer_runs_started_idx" ON "hr_transfer_runs" USING btree ("scope","started_at");--> statement-breakpoint
CREATE INDEX "hr_vacation_entries_worker_idx" ON "hr_vacation_entries" USING btree ("worker_id","effective_on");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_vacation_entries_opening_unique" ON "hr_vacation_entries" USING btree ("worker_id","bucket") WHERE "hr_vacation_entries"."kind" = 'apertura';--> statement-breakpoint
CREATE UNIQUE INDEX "hr_vacation_entries_progressive_unique" ON "hr_vacation_entries" USING btree ("worker_id","effective_on") WHERE "hr_vacation_entries"."kind" = 'progresivo_anual';--> statement-breakpoint
ALTER TABLE "prevention_sensitive_access_audit" ADD CONSTRAINT "prevention_sensitive_audit_domain_valid" CHECK ("prevention_sensitive_access_audit"."domain" IN ('health', 'reserved_case', 'privacy_request', 'incident', 'hr'));--> statement-breakpoint
ALTER TABLE "prevention_sensitive_access_audit" ADD CONSTRAINT "prevention_sensitive_audit_action_valid" CHECK ("prevention_sensitive_access_audit"."action" IN ('create', 'read_restrictions', 'read_clinical', 'read_reserved', 'read_incident_sensitive', 'read_hr_document', 'update', 'export', 'archive', 'grant_access', 'revoke_access'));--> statement-breakpoint
ALTER TABLE "prevention_sensitive_files" ADD CONSTRAINT "prevention_sensitive_file_domain_valid" CHECK ("prevention_sensitive_files"."domain" IN ('health', 'reserved_case', 'incident_re20', 'hr'));