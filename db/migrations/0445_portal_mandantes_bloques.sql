CREATE TABLE "client_portal_settings" (
	"client_id" text PRIMARY KEY NOT NULL,
	"blocks" text[] NOT NULL,
	"updated_by_user_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_portal_settings_blocks_valid" CHECK ("client_portal_settings"."blocks" <@ ARRAY['equipos', 'documentos', 'mantencion', 'disponibilidad', 'uso', 'accidentes', 'capacitaciones', 'inspecciones', 'dotacion', 'licencias', 'cursos', 'informes']::text[])
);
--> statement-breakpoint
ALTER TABLE "client_portal_visits" DROP CONSTRAINT IF EXISTS "client_portal_visits_page_valid";--> statement-breakpoint
ALTER TABLE "client_portal_settings" ADD CONSTRAINT "client_portal_settings_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_portal_settings" ADD CONSTRAINT "client_portal_settings_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_portal_visits" ADD CONSTRAINT "client_portal_visits_page_valid" CHECK ("client_portal_visits"."page" IN ('equipos', 'equipo', 'operacion', 'seguridad', 'personal', 'informes', 'informe'));