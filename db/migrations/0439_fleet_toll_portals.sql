CREATE TABLE "fleet_toll_query_shots" (
	"query_id" text PRIMARY KEY NOT NULL,
	"image" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX IF EXISTS "toll_query_active";--> statement-breakpoint
ALTER TABLE "fleet_toll_queries" ALTER COLUMN "month" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "fleet_toll_queries" ADD COLUMN "cancel_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fleet_toll_queries" ADD COLUMN "steps" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "fleet_toll_query_shots" ADD CONSTRAINT "fleet_toll_query_shots_query_id_fleet_toll_queries_id_fk" FOREIGN KEY ("query_id") REFERENCES "public"."fleet_toll_queries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "toll_query_created" ON "fleet_toll_queries" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "toll_query_active" ON "fleet_toll_queries" USING btree ("account",coalesce("month", '')) WHERE "fleet_toll_queries"."status" in ('pending', 'running');--> statement-breakpoint
-- Peajes salió de Flota: el módulo nuevo parte apagado donde su pantalla (o toda Flota) ya lo estaba.
INSERT INTO "system_settings" ("key", "value")
SELECT 'module.enabled:peajes', 'false'
WHERE EXISTS (
	SELECT 1 FROM "system_settings"
	WHERE "key" IN ('submodule.enabled:flota:/flota/peajes', 'module.enabled:flota') AND "value" = 'false'
)
ON CONFLICT ("key") DO NOTHING;
