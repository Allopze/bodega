ALTER TABLE "prevention_incident_notifications" DROP CONSTRAINT IF EXISTS "prevention_incident_notification_type_valid";--> statement-breakpoint
ALTER TABLE "prevention_incident_notifications" ADD COLUMN "channel" text;--> statement-breakpoint
ALTER TABLE "prevention_incident_notifications" ADD COLUMN "notified_by_name" text;--> statement-breakpoint
ALTER TABLE "prevention_incident_notifications" ADD COLUMN "received_by_name" text;--> statement-breakpoint
ALTER TABLE "prevention_incident_notifications" ADD COLUMN "registered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_incidents" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_incidents" ADD COLUMN "suspended_by_user_id" text;--> statement-breakpoint
ALTER TABLE "prevention_incidents" ADD COLUMN "suspended_by_name" text;--> statement-breakpoint
ALTER TABLE "prevention_incidents" ADD COLUMN "serious_criteria" jsonb;--> statement-breakpoint
ALTER TABLE "prevention_committees" ADD COLUMN "parity_note" text;--> statement-breakpoint
ALTER TABLE "prevention_committees" ADD COLUMN "parity_noted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prevention_committees" ADD COLUMN "parity_noted_by_user_id" text;--> statement-breakpoint
ALTER TABLE "prevention_incidents" ADD CONSTRAINT "prevention_incidents_suspended_by_user_id_users_id_fk" FOREIGN KEY ("suspended_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_committees" ADD CONSTRAINT "prevention_committees_parity_noted_by_user_id_users_id_fk" FOREIGN KEY ("parity_noted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prevention_incident_notifications" ADD CONSTRAINT "prevention_incident_notification_channel_valid" CHECK ("prevention_incident_notifications"."channel" IS NULL OR "prevention_incident_notifications"."channel" IN ('telefono', 'portal', 'correo', 'presencial', 'otro'));--> statement-breakpoint
ALTER TABLE "prevention_incident_notifications" ADD CONSTRAINT "prevention_incident_notification_type_valid" CHECK ("prevention_incident_notifications"."notification_type" IN ('diat', 'diep', 'fatal_dt', 'fatal_seremi', 'restart_authorization', 'mandante'));--> statement-breakpoint
-- Datos (Tanda 0 del plan de Prevención normativa, 2026-12-09).
-- CTL-12: el DS 54 está derogado desde el 01-02-2025 (art. segundo del DS 44).
-- Las sesiones mensuales ya sembradas por `ensureMonthlySessionActivities`
-- (que usa onConflictDoNothing) conservan el texto viejo; se reescribe el mismo
-- texto que hoy genera el código. Idempotente: tras el primer paso ya no hay
-- filas con «DS 54».
UPDATE "prevention_committee_program_activities"
SET "description" = replace("description", 'exigidas por el DS 54', 'exigidas por el art. 39 del DS 44')
WHERE "is_mandatory_session" AND "description" LIKE '%exigidas por el DS 54%';
--> statement-breakpoint
-- GOB-24: el PTS es parte de la información del art. 15 DS 44 y debe
-- difundirse con acuse. El tipo se resiembra en cada deploy desde
-- `taxonomy.ts`; los documentos ya creados heredaron `false` al crearse.
UPDATE "sst_document_types" SET "requires_acknowledgment" = true
WHERE "code" = 'PTS' AND "requires_acknowledgment" = false;
--> statement-breakpoint
UPDATE "sst_documents" AS d SET "requires_acknowledgment" = true
FROM "sst_document_types" AS t
WHERE d."type_id" = t."id"
  AND t."code" = 'PTS'
  AND d."requires_acknowledgment" = false
  AND d."status" IN ('borrador', 'en_revision', 'observado', 'aprobado', 'vigente');
