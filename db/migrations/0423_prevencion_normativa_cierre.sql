CREATE TABLE "prevention_transport_vehicle_checks" (
	"vehicle_id" text PRIMARY KEY NOT NULL,
	"has_speed_recorder" boolean NOT NULL,
	"notes" text,
	"checked_by_user_id" text NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prevention_waste_records" (
	"id" text PRIMARY KEY NOT NULL,
	"worksite_id" text NOT NULL,
	"waste_name" text NOT NULL,
	"hazard_class" text NOT NULL,
	"quantity" text NOT NULL,
	"unit" text NOT NULL,
	"generated_on" text,
	"removed_on" text,
	"carrier_name" text,
	"destination_name" text,
	"sidrep_reference" text,
	"evidence_path" text,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prevention_waste_records_class_valid" CHECK ("prevention_waste_records"."hazard_class" IN ('toxicidad', 'inflamabilidad', 'reactividad', 'corrosividad', 'otra'))
);
--> statement-breakpoint
CREATE TABLE "prevention_folio_counters" (
	"prefix" text NOT NULL,
	"year" integer NOT NULL,
	"last" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "prevention_folio_counters_pk" PRIMARY KEY("prefix","year"),
	CONSTRAINT "prevention_folio_counters_last_nonneg" CHECK ("prevention_folio_counters"."last" >= 0)
);
--> statement-breakpoint
ALTER TABLE "sst_documents" ADD COLUMN "equipment_vehicle_id" text;--> statement-breakpoint
ALTER TABLE "safety_indicator_denominators" ADD COLUMN "worker_count_female" integer;--> statement-breakpoint
ALTER TABLE "safety_indicator_denominators" ADD COLUMN "worker_count_male" integer;--> statement-breakpoint
ALTER TABLE "safety_indicator_denominators" ADD COLUMN "worked_hours_female" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "safety_indicator_denominators" ADD COLUMN "worked_hours_male" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "safety_indicator_denominators" ADD COLUMN "by_sex_source" text;--> statement-breakpoint
ALTER TABLE "prevention_incident_people" ADD COLUMN "seniority_months" integer;--> statement-breakpoint
ALTER TABLE "prevention_risk_controls" ADD COLUMN "verification_evidence_path" text;--> statement-breakpoint
ALTER TABLE "prevention_risk_entries" ADD COLUMN "isp_risk_code" text;--> statement-breakpoint
ALTER TABLE "prevention_risk_entries" ADD COLUMN "risk_kind" text;--> statement-breakpoint
ALTER TABLE "prevention_committee_agreements" ADD COLUMN "incident_id" text;--> statement-breakpoint
ALTER TABLE "prevention_committee_elections" ADD COLUMN "convened_on" text;--> statement-breakpoint
ALTER TABLE "prevention_committee_elections" ADD COLUMN "modality" text;--> statement-breakpoint
ALTER TABLE "prevention_committee_elections" ADD COLUMN "employer_designation" jsonb;--> statement-breakpoint
ALTER TABLE "prevention_committee_meetings" ADD COLUMN "minutes_path" text;--> statement-breakpoint
ALTER TABLE "prevention_transport_vehicle_checks" ADD CONSTRAINT "prev_transport_check_vehicle_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."fuel_vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_transport_vehicle_checks" ADD CONSTRAINT "prev_transport_check_user_fk" FOREIGN KEY ("checked_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_waste_records" ADD CONSTRAINT "prevention_waste_records_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_waste_records" ADD CONSTRAINT "prevention_waste_records_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prevention_waste_records_worksite_idx" ON "prevention_waste_records" USING btree ("worksite_id","removed_on");--> statement-breakpoint
ALTER TABLE "sst_documents" ADD CONSTRAINT "sst_documents_equipment_vehicle_id_fuel_vehicles_id_fk" FOREIGN KEY ("equipment_vehicle_id") REFERENCES "public"."fuel_vehicles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committee_agreements" ADD CONSTRAINT "cphs_agreement_incident_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."prevention_incidents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prevention_committee_agreement_incident_idx" ON "prevention_committee_agreements" USING btree ("incident_id");--> statement-breakpoint
ALTER TABLE "safety_indicator_denominators" ADD CONSTRAINT "safety_indicator_denominator_by_sex_source_check" CHECK ("safety_indicator_denominators"."by_sex_source" IS NULL OR "safety_indicator_denominators"."by_sex_source" IN ('talana', 'manual'));--> statement-breakpoint
ALTER TABLE "safety_indicator_denominators" ADD CONSTRAINT "safety_indicator_denominator_by_sex_values_check" CHECK (coalesce("safety_indicator_denominators"."worker_count_female", 0) >= 0 AND coalesce("safety_indicator_denominators"."worker_count_male", 0) >= 0 AND coalesce("safety_indicator_denominators"."worked_hours_female", 0) >= 0 AND coalesce("safety_indicator_denominators"."worked_hours_male", 0) >= 0);--> statement-breakpoint
ALTER TABLE "prevention_risk_entries" ADD CONSTRAINT "prevention_risk_entries_risk_kind_valid" CHECK ("prevention_risk_entries"."risk_kind" IS NULL OR "prevention_risk_entries"."risk_kind" IN ('seguridad', 'higienico', 'emergencia', 'psicosocial'));--> statement-breakpoint
ALTER TABLE "prevention_committee_elections" ADD CONSTRAINT "prevention_committee_elections_modality_valid" CHECK ("prevention_committee_elections"."modality" IS NULL OR "prevention_committee_elections"."modality" IN ('presencial', 'electronica', 'mixta'));--> statement-breakpoint
-- INC-25: el folio EV pasa de la secuencia `code_seq_ev_<año>` a un contador
-- transaccional. Se arranca en el mayor folio emitido de cada año para no
-- repetir números. Idempotente: si el contador ya existe, conserva el mayor.
INSERT INTO "prevention_folio_counters" ("prefix", "year", "last")
SELECT 'EV', (m[1])::int, max((m[2])::int)
FROM (
  SELECT regexp_match("code", '^EV-(\d{4})-(\d+)$') AS m FROM "prevention_incidents"
) AS codes
WHERE m IS NOT NULL
GROUP BY (m[1])::int
ON CONFLICT ("prefix", "year") DO UPDATE SET "last" = GREATEST("prevention_folio_counters"."last", EXCLUDED."last");
