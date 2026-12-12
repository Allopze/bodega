CREATE TABLE "mant_record_oil_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"record_id" text NOT NULL,
	"vehicle_id" text NOT NULL,
	"work_date" text NOT NULL,
	"oil_id" text NOT NULL,
	"component" text NOT NULL,
	"liters" numeric(8, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mant_record_oil_changes_liters_valid" CHECK ("mant_record_oil_changes"."liters" IS NULL OR ("mant_record_oil_changes"."liters" > 0 AND "mant_record_oil_changes"."liters" <= 5000))
);
--> statement-breakpoint
ALTER TABLE "mant_record_oil_changes" ADD CONSTRAINT "mant_record_oil_changes_record_id_mant_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."mant_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_record_oil_changes" ADD CONSTRAINT "mant_record_oil_changes_vehicle_id_fuel_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."fuel_vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_record_oil_changes" ADD CONSTRAINT "mant_record_oil_changes_oil_id_mant_oils_id_fk" FOREIGN KEY ("oil_id") REFERENCES "public"."mant_oils"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mant_record_oil_changes_record_oil_unique" ON "mant_record_oil_changes" USING btree ("record_id","oil_id");--> statement-breakpoint
CREATE INDEX "mant_record_oil_changes_vehicle_date_idx" ON "mant_record_oil_changes" USING btree ("vehicle_id","work_date");--> statement-breakpoint
-- SQL custom (2026-12-11): las correctivas ya firmadas que declaraban aceites (componentes, por nombre) pasan a eventos de cambio
-- de aceite SIN litros (no se sabían). Así el historial del equipo los muestra igual que los nuevos. Idempotente: id determinista y
-- ON CONFLICT DO NOTHING. Un nombre que ya no calza con el catálogo se omite (queda en `mant_record_correctives.oils`, como antes).
INSERT INTO "mant_record_oil_changes" ("id", "record_id", "vehicle_id", "work_date", "oil_id", "component", "liters", "created_at")
SELECT 'oc-' || r."id" || '-' || o."id", r."id", r."vehicle_id", r."work_date", o."id", o."name", NULL, r."signed_at"
FROM "mant_record_correctives" c
JOIN "mant_records" r ON r."id" = c."record_id"
CROSS JOIN LATERAL jsonb_array_elements_text(c."oils") AS declared(name)
JOIN "mant_oils" o ON lower(o."name") = lower(declared.name)
ON CONFLICT DO NOTHING;
