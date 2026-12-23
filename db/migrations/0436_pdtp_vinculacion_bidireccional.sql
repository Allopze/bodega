CREATE TABLE "pdtp_activity_instrument_links" (
	"id" text PRIMARY KEY NOT NULL,
	"program_id" text NOT NULL,
	"activity_id" text NOT NULL,
	"binding_id" text NOT NULL,
	"worksite_id" text,
	"requirement_key" text,
	"valid_from" date NOT NULL,
	"valid_until" date,
	"origin" text DEFAULT 'manual' NOT NULL,
	"reason" text,
	"created_by_user_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"ended_by_user_id" text,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	CONSTRAINT "pdtp_instr_links_validity_check" CHECK ("pdtp_activity_instrument_links"."valid_until" IS NULL OR "pdtp_activity_instrument_links"."valid_until" >= "pdtp_activity_instrument_links"."valid_from"),
	CONSTRAINT "pdtp_instr_links_end_check" CHECK (("pdtp_activity_instrument_links"."valid_until" IS NULL) = ("pdtp_activity_instrument_links"."ended_at" IS NULL)),
	CONSTRAINT "pdtp_instr_links_origin_check" CHECK ("pdtp_activity_instrument_links"."origin" IN ('manual', 'batch', 'copy', 'revision', 'legacy_migration')),
	CONSTRAINT "pdtp_instr_links_requirement_check" CHECK ("pdtp_activity_instrument_links"."requirement_key" IS NULL OR length(trim("pdtp_activity_instrument_links"."requirement_key")) BETWEEN 1 AND 60)
);
--> statement-breakpoint
ALTER TABLE "pdtp_accreditation_bindings" ADD COLUMN "application_scope" text DEFAULT 'catalog' NOT NULL;--> statement-breakpoint
ALTER TABLE "pdtp_activities" ADD COLUMN "coverage_counting" text DEFAULT 'quantity' NOT NULL;--> statement-breakpoint
ALTER TABLE "pdtp_activity_execution_configs" ADD COLUMN "accreditation_mode" text;--> statement-breakpoint
ALTER TABLE "pdtp_activity_execution_configs" ADD COLUMN "completion_event_key" text;--> statement-breakpoint
ALTER TABLE "pdtp_executions" ADD COLUMN "subject_key" text;--> statement-breakpoint
ALTER TABLE "pdtp_fulfillment_events" ADD COLUMN "instrument_binding_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pdtp_fulfillment_events" ADD COLUMN "subject_key" text;--> statement-breakpoint
ALTER TABLE "prevention_training_catalog_items" ADD COLUMN "origin" text DEFAULT 'catalog' NOT NULL;--> statement-breakpoint
ALTER TABLE "prevention_training_catalog_items" ADD COLUMN "created_by_user_id" text;--> statement-breakpoint
ALTER TABLE "prevention_course_sessions" ADD COLUMN "training_catalog_item_id" text;--> statement-breakpoint
ALTER TABLE "pdtp_activity_instrument_links" ADD CONSTRAINT "pdtp_activity_instrument_links_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdtp_activity_instrument_links" ADD CONSTRAINT "pdtp_activity_instrument_links_ended_by_user_id_users_id_fk" FOREIGN KEY ("ended_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdtp_activity_instrument_links" ADD CONSTRAINT "pdtp_instr_link_program_fk" FOREIGN KEY ("program_id") REFERENCES "public"."pdtp_programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdtp_activity_instrument_links" ADD CONSTRAINT "pdtp_instr_link_activity_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."pdtp_activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdtp_activity_instrument_links" ADD CONSTRAINT "pdtp_instr_link_binding_fk" FOREIGN KEY ("binding_id") REFERENCES "public"."pdtp_accreditation_bindings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdtp_activity_instrument_links" ADD CONSTRAINT "pdtp_instr_link_worksite_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pdtp_instr_links_open_all_unique" ON "pdtp_activity_instrument_links" USING btree ("activity_id","binding_id") WHERE "pdtp_activity_instrument_links"."worksite_id" IS NULL AND "pdtp_activity_instrument_links"."valid_until" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "pdtp_instr_links_open_worksite_unique" ON "pdtp_activity_instrument_links" USING btree ("activity_id","binding_id","worksite_id") WHERE "pdtp_activity_instrument_links"."worksite_id" IS NOT NULL AND "pdtp_activity_instrument_links"."valid_until" IS NULL;--> statement-breakpoint
CREATE INDEX "pdtp_instr_links_binding_idx" ON "pdtp_activity_instrument_links" USING btree ("binding_id");--> statement-breakpoint
CREATE INDEX "pdtp_instr_links_program_activity_idx" ON "pdtp_activity_instrument_links" USING btree ("program_id","activity_id");--> statement-breakpoint
ALTER TABLE "prevention_training_catalog_items" ADD CONSTRAINT "training_catalog_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_course_sessions" ADD CONSTRAINT "prevention_course_sessions_catalog_item_fk" FOREIGN KEY ("training_catalog_item_id") REFERENCES "public"."prevention_training_catalog_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pdtp_executions_subject_idx" ON "pdtp_executions" USING btree ("activity_id","worksite_id","year","subject_key") WHERE "pdtp_executions"."subject_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "prevention_course_sessions_catalog_item_idx" ON "prevention_course_sessions" USING btree ("training_catalog_item_id","status");--> statement-breakpoint
ALTER TABLE "pdtp_accreditation_bindings" ADD CONSTRAINT "pdtp_accreditation_bindings_scope_check" CHECK ("pdtp_accreditation_bindings"."application_scope" IN ('catalog', 'linked'));--> statement-breakpoint
ALTER TABLE "pdtp_activities" ADD CONSTRAINT "pdtp_activities_coverage_counting_check" CHECK ("pdtp_activities"."coverage_counting" IN ('quantity', 'distinct_subjects'));--> statement-breakpoint
ALTER TABLE "pdtp_activities" ADD CONSTRAINT "pdtp_activities_distinct_subjects_requires_coverage" CHECK ("pdtp_activities"."coverage_counting" = 'quantity' OR "pdtp_activities"."indicator_mode" = 'coverage');--> statement-breakpoint
ALTER TABLE "pdtp_activity_execution_configs" ADD CONSTRAINT "pdtp_activity_execution_configs_mode_check" CHECK ("pdtp_activity_execution_configs"."accreditation_mode" IS NULL OR "pdtp_activity_execution_configs"."accreditation_mode" IN ('instrument', 'native_event', 'manual'));--> statement-breakpoint
ALTER TABLE "pdtp_activity_execution_configs" ADD CONSTRAINT "pdtp_activity_execution_configs_completion_event_check" CHECK ("pdtp_activity_execution_configs"."completion_event_key" IS NULL OR (
    "pdtp_activity_execution_configs"."accreditation_mode" = 'native_event' AND "pdtp_activity_execution_configs"."completion_event_key" ~ '^[a-z_]+:[a-z_]+$'
  ));--> statement-breakpoint
ALTER TABLE "pdtp_fulfillment_events" ADD CONSTRAINT "pdtp_fulfillment_events_instrument_bindings_check" CHECK (jsonb_typeof("pdtp_fulfillment_events"."instrument_binding_ids") = 'array');--> statement-breakpoint
ALTER TABLE "prevention_training_catalog_items" ADD CONSTRAINT "prevention_training_catalog_origin_check" CHECK ("prevention_training_catalog_items"."origin" IN ('catalog', 'user'));