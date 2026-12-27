ALTER TABLE "hr_absences" DROP CONSTRAINT "hr_absences_health_without_text";--> statement-breakpoint
ALTER TABLE "hr_talana_outbox" DROP CONSTRAINT "hr_talana_outbox_attempts_valid";--> statement-breakpoint
DROP INDEX "hr_contracts_ending_idx";--> statement-breakpoint
DROP INDEX "hr_absences_dates_idx";--> statement-breakpoint
ALTER TABLE "hr_contracts" ADD COLUMN "ending_notice" text;--> statement-breakpoint
CREATE INDEX "hr_absences_dates_idx" ON "hr_absences" USING btree ("ends_on","starts_on") WHERE "hr_absences"."status" IN ('aprobada', 'solicitada');--> statement-breakpoint
ALTER TABLE "hr_absences" DROP COLUMN "last_seen_run_id";--> statement-breakpoint
ALTER TABLE "hr_contracts" DROP COLUMN "last_seen_run_id";--> statement-breakpoint
ALTER TABLE "hr_people" DROP COLUMN "talana_synced_at";--> statement-breakpoint
ALTER TABLE "hr_talana_outbox" DROP COLUMN "attempts";--> statement-breakpoint
ALTER TABLE "hr_absences" ADD CONSTRAINT "hr_absences_health_without_text" CHECK (
    ("hr_absences"."type" NOT IN ('licencia_medica', 'licencia_maternal')
      AND ("hr_absences"."legal_kind" IS NULL OR "hr_absences"."legal_kind" NOT IN ('salud', 'examenes_preventivos', 'vacunacion', 'muerte_hijo_gestacion')))
    OR ("hr_absences"."comment" IS NULL AND "hr_absences"."source_reason" IS NULL)
  );