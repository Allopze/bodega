ALTER TABLE "hr_absences" DROP CONSTRAINT IF EXISTS "hr_absences_times_valid";--> statement-breakpoint
DROP INDEX IF EXISTS "hr_vacation_entries_progressive_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "hr_absences_replaces_unique" ON "hr_absences" USING btree ("replaces_absence_id") WHERE "hr_absences"."replaces_absence_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "hr_documents_certificate_unique" ON "hr_documents" USING btree ("absence_id") WHERE "hr_documents"."kind" = 'certificado' AND "hr_documents"."status" = 'vigente' AND "hr_documents"."absence_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "hr_vacation_entries_refund_unique" ON "hr_vacation_entries" USING btree ("absence_id") WHERE "hr_vacation_entries"."kind" = 'ajuste' AND "hr_vacation_entries"."absence_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "hr_vacation_entries_progressive_unique" ON "hr_vacation_entries" USING btree ("worker_id",left("effective_on", 4)) WHERE "hr_vacation_entries"."kind" = 'progresivo_anual';--> statement-breakpoint
ALTER TABLE "hr_absences" ADD CONSTRAINT "hr_absences_times_valid" CHECK (
    ("hr_absences"."start_time" IS NULL AND "hr_absences"."end_time" IS NULL)
    OR ("hr_absences"."unit" = 'horas' AND "hr_absences"."start_time" IS NOT NULL AND "hr_absences"."end_time" IS NOT NULL AND "hr_absences"."start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "hr_absences"."end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "hr_absences"."end_time" > "hr_absences"."start_time")
  );