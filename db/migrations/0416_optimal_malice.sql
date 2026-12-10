CREATE TABLE "prevention_inspection_intake_pages" (
	"id" text PRIMARY KEY NOT NULL,
	"worksite_id" text NOT NULL,
	"template_code" text DEFAULT 'reporte_equipos' NOT NULL,
	"batch_id" text NOT NULL,
	"source_file_name" text,
	"page_number" integer NOT NULL,
	"path" text NOT NULL,
	"mime_type" text NOT NULL,
	"file_size" integer NOT NULL,
	"checksum_sha256" text NOT NULL,
	"extraction" jsonb NOT NULL,
	"suggested_date" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"run_id" text,
	"discarded_reason" text,
	"uploaded_by_user_id" text,
	"registered_by_user_id" text,
	"registered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_inspection_intake_page_status_valid" CHECK ("prevention_inspection_intake_pages"."status" IN ('pending', 'registered', 'discarded')),
	CONSTRAINT "prevention_inspection_intake_page_checksum_valid" CHECK (length("prevention_inspection_intake_pages"."checksum_sha256") = 64),
	CONSTRAINT "prevention_inspection_intake_page_size_valid" CHECK ("prevention_inspection_intake_pages"."file_size" > 0)
);
--> statement-breakpoint
ALTER TABLE "prevention_inspection_intake_pages" ADD CONSTRAINT "pii_page_worksite_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_inspection_intake_pages" ADD CONSTRAINT "pii_page_run_fk" FOREIGN KEY ("run_id") REFERENCES "public"."prevention_inspection_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_inspection_intake_pages" ADD CONSTRAINT "pii_page_uploader_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_inspection_intake_pages" ADD CONSTRAINT "pii_page_registrar_fk" FOREIGN KEY ("registered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_inspection_intake_page_checksum_uq" ON "prevention_inspection_intake_pages" USING btree ("worksite_id","checksum_sha256") WHERE "prevention_inspection_intake_pages"."status" <> 'discarded';--> statement-breakpoint
CREATE INDEX "prevention_inspection_intake_page_queue_idx" ON "prevention_inspection_intake_pages" USING btree ("worksite_id","status","created_at");