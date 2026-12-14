CREATE TABLE "prevention_reserved_case_step_records" (
	"id" text PRIMARY KEY NOT NULL,
	"case_id" text NOT NULL,
	"step" text NOT NULL,
	"step_date" text NOT NULL,
	"dt_intake_number" text,
	"note_encrypted" text,
	"note_iv" text,
	"note_auth_tag" text,
	"note_key_version" text,
	"recorded_by_user_id" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prevention_reserved_case_step_record_step_valid" CHECK ("prevention_reserved_case_step_records"."step" IN ('derivacion_it', 'inicio_investigacion', 'medidas_resguardo', 'informe_dt', 'cierre')),
	CONSTRAINT "prevention_reserved_case_step_record_note_consistent" CHECK (("prevention_reserved_case_step_records"."note_encrypted" IS NULL) = ("prevention_reserved_case_step_records"."note_iv" IS NULL) AND ("prevention_reserved_case_step_records"."note_encrypted" IS NULL) = ("prevention_reserved_case_step_records"."note_auth_tag" IS NULL) AND ("prevention_reserved_case_step_records"."note_encrypted" IS NULL) = ("prevention_reserved_case_step_records"."note_key_version" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "prevention_reserved_case_step_records" ADD CONSTRAINT "prc_step_records_case_fk" FOREIGN KEY ("case_id") REFERENCES "public"."prevention_reserved_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_reserved_case_step_records" ADD CONSTRAINT "prc_step_records_user_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_reserved_case_step_record_unique" ON "prevention_reserved_case_step_records" USING btree ("case_id","step");