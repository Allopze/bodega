DROP INDEX IF EXISTS "prevention_reserved_case_member_unique";--> statement-breakpoint
ALTER TABLE "prevention_reserved_case_members" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_reserved_case_members" ADD COLUMN "removed_by_user_id" text;--> statement-breakpoint
ALTER TABLE "prevention_reserved_case_members" ADD COLUMN "removal_reason" text;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD COLUMN "pdtp_accreditation_status" text;--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD COLUMN "pdtp_accreditation_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD COLUMN "client_ip" text;--> statement-breakpoint
ALTER TABLE "prevention_signatures" ADD COLUMN "user_agent" text;--> statement-breakpoint
ALTER TABLE "prevention_reserved_case_members" ADD CONSTRAINT "prevention_reserved_case_members_removed_by_user_id_users_id_fk" FOREIGN KEY ("removed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_reserved_case_member_active_unique" ON "prevention_reserved_case_members" USING btree ("case_id","user_id") WHERE "prevention_reserved_case_members"."removed_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "prevention_signatures_image_active_unique" ON "prevention_signatures" USING btree ("image_path") WHERE "prevention_signatures"."image_path" IS NOT NULL AND "prevention_signatures"."voided_at" IS NULL;--> statement-breakpoint
ALTER TABLE "prevention_reserved_case_members" ADD CONSTRAINT "prevention_reserved_case_member_removal_consistent" CHECK (("prevention_reserved_case_members"."removed_at" IS NULL) = ("prevention_reserved_case_members"."removed_by_user_id" IS NULL) AND ("prevention_reserved_case_members"."removed_at" IS NULL OR length("prevention_reserved_case_members"."removal_reason") >= 5));--> statement-breakpoint
ALTER TABLE "prevention_risk_info_records" ADD CONSTRAINT "prevention_risk_info_pdtp_status_valid" CHECK ("prevention_risk_info_records"."pdtp_accreditation_status" IS NULL OR "prevention_risk_info_records"."pdtp_accreditation_status" IN ('acreditada', 'sin_obligacion', 'error'));--> statement-breakpoint
-- Datos (correcciones de la revisión final de Prevención normativa, 2026-12-09).
-- CTL-14: los tipos de permiso anteriores a 0419 nacieron con `category = 'otro'`
-- y así no les aplicaban las reglas de su familia (plan de izaje, peligro de la
-- MIPER, licencia del operador). Se deduce la categoría del nombre o el código,
-- en orden de prioridad, sólo donde sigue en `otro`. Idempotente. Lo que no
-- calce queda en `otro` y se corrige en Configurar tipos.
UPDATE "prevention_permit_types" SET "category" = 'izaje', "updated_at" = now()
WHERE "category" = 'otro' AND (lower("name") LIKE '%izaje%' OR lower("code") LIKE '%iza%' OR lower("name") LIKE '%levante%');--> statement-breakpoint
UPDATE "prevention_permit_types" SET "category" = 'confinado', "updated_at" = now()
WHERE "category" = 'otro' AND lower("name") LIKE '%confinad%';--> statement-breakpoint
UPDATE "prevention_permit_types" SET "category" = 'caliente', "updated_at" = now()
WHERE "category" = 'otro' AND (lower("name") LIKE '%caliente%' OR lower("name") LIKE '%soldadura%' OR lower("name") LIKE '%oxicorte%');--> statement-breakpoint
UPDATE "prevention_permit_types" SET "category" = 'bloqueo', "updated_at" = now()
WHERE "category" = 'otro' AND (lower("name") LIKE '%bloqueo%' OR lower("name") LIKE '%loto%' OR lower("code") LIKE '%loto%');--> statement-breakpoint
UPDATE "prevention_permit_types" SET "category" = 'altura', "updated_at" = now()
WHERE "category" = 'otro' AND lower("name") LIKE '%altura%';--> statement-breakpoint
-- CTL-12: 0416 reescribió «DS 54» en todas las sesiones mensuales del CPHS. Las
-- planificadas antes del 01-02-2025 (vigencia del DS 44) sí se regían por el
-- DS 54: se les devuelve su texto. Idempotente.
UPDATE "prevention_committee_program_activities" AS a
SET "description" = replace(a."description", 'exigidas por el art. 39 del DS 44', 'exigidas por el DS 54')
FROM "prevention_committee_programs" AS p
WHERE a."program_id" = p."id"
  AND a."is_mandatory_session"
  AND (p."year" < 2025 OR (p."year" = 2025 AND a."planned_month" = 1))
  AND a."description" LIKE '%exigidas por el art. 39 del DS 44%';
