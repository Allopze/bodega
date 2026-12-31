CREATE TABLE "client_portal_users" (
	"user_id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"job_title" text,
	"invited_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_portal_users_job_title_length" CHECK ("client_portal_users"."job_title" IS NULL OR length("client_portal_users"."job_title") BETWEEN 2 AND 120)
);
--> statement-breakpoint
CREATE TABLE "client_portal_visits" (
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"page" text NOT NULL,
	"target_id" text DEFAULT '' NOT NULL,
	"day" date NOT NULL,
	"views" integer DEFAULT 1 NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_portal_visits_user_id_page_target_id_day_pk" PRIMARY KEY("user_id","page","target_id","day"),
	CONSTRAINT "client_portal_visits_page_valid" CHECK ("client_portal_visits"."page" IN ('equipos', 'equipo', 'informes', 'informe')),
	CONSTRAINT "client_portal_visits_target_consistent" CHECK (("client_portal_visits"."page" IN ('equipo', 'informe')) = ("client_portal_visits"."target_id" <> '')),
	CONSTRAINT "client_portal_visits_views_positive" CHECK ("client_portal_visits"."views" >= 1)
);
--> statement-breakpoint
CREATE TABLE "client_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"worksite_id" text,
	"contract_id" text,
	"title" text NOT NULL,
	"file_path" text NOT NULL,
	"file_name" text NOT NULL,
	"file_size" integer NOT NULL,
	"mime_type" text NOT NULL,
	"published_by_user_id" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_by_user_id" text,
	"withdrawn_at" timestamp with time zone,
	CONSTRAINT "client_reports_title_length" CHECK (length(trim("client_reports"."title")) BETWEEN 3 AND 160),
	CONSTRAINT "client_reports_file_size_positive" CHECK ("client_reports"."file_size" > 0),
	CONSTRAINT "client_reports_contract_needs_worksite" CHECK ("client_reports"."contract_id" IS NULL OR "client_reports"."worksite_id" IS NOT NULL),
	CONSTRAINT "client_reports_withdrawal_complete" CHECK (("client_reports"."withdrawn_at" IS NULL) = ("client_reports"."withdrawn_by_user_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "client_portal_users" ADD CONSTRAINT "client_portal_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_portal_users" ADD CONSTRAINT "client_portal_users_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_portal_users" ADD CONSTRAINT "client_portal_users_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_portal_visits" ADD CONSTRAINT "client_portal_visits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_portal_visits" ADD CONSTRAINT "client_portal_visits_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_reports" ADD CONSTRAINT "client_reports_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_reports" ADD CONSTRAINT "client_reports_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_reports" ADD CONSTRAINT "client_reports_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_reports" ADD CONSTRAINT "client_reports_published_by_user_id_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_reports" ADD CONSTRAINT "client_reports_withdrawn_by_user_id_users_id_fk" FOREIGN KEY ("withdrawn_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_portal_users_client_idx" ON "client_portal_users" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "client_portal_visits_client_idx" ON "client_portal_visits" USING btree ("client_id","last_at");--> statement-breakpoint
CREATE INDEX "client_portal_visits_target_idx" ON "client_portal_visits" USING btree ("page","target_id");--> statement-breakpoint
CREATE INDEX "client_reports_client_idx" ON "client_reports" USING btree ("client_id","published_at");--> statement-breakpoint
CREATE INDEX "client_reports_worksite_idx" ON "client_reports" USING btree ("worksite_id");--> statement-breakpoint
-- Una cuenta del portal de mandantes es de otra empresa: no lleva roles, permisos ni faenas. La sesión ya los ignora
-- (`getUserRbacById`), pero los avisos y las listas de responsables leen estas tablas directo.
CREATE OR REPLACE FUNCTION "client_portal_account_without_grants"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "client_portal_users" WHERE "user_id" = NEW."user_id") THEN
    RAISE EXCEPTION 'CLIENT_PORTAL_ACCOUNT: la cuenta % es de un mandante y no lleva roles, permisos ni faenas (%)', NEW."user_id", TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "client_portal_account_without_grants" ON "user_roles";
--> statement-breakpoint
CREATE TRIGGER "client_portal_account_without_grants" BEFORE INSERT OR UPDATE ON "user_roles"
FOR EACH ROW EXECUTE FUNCTION "client_portal_account_without_grants"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "client_portal_account_without_grants" ON "user_permissions";
--> statement-breakpoint
CREATE TRIGGER "client_portal_account_without_grants" BEFORE INSERT OR UPDATE ON "user_permissions"
FOR EACH ROW EXECUTE FUNCTION "client_portal_account_without_grants"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "client_portal_account_without_grants" ON "worksite_users";
--> statement-breakpoint
CREATE TRIGGER "client_portal_account_without_grants" BEFORE INSERT OR UPDATE ON "worksite_users"
FOR EACH ROW EXECUTE FUNCTION "client_portal_account_without_grants"();
--> statement-breakpoint
-- Al revés: una cuenta de Chome no se convierte en la de un mandante.
CREATE OR REPLACE FUNCTION "client_portal_user_is_external"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "user_roles" WHERE "user_id" = NEW."user_id")
    OR EXISTS (SELECT 1 FROM "user_permissions" WHERE "user_id" = NEW."user_id")
    OR EXISTS (SELECT 1 FROM "worksite_users" WHERE "user_id" = NEW."user_id") THEN
    RAISE EXCEPTION 'CLIENT_PORTAL_ACCOUNT: la cuenta % es de Chome y no puede pasar a un mandante', NEW."user_id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "client_portal_user_is_external" ON "client_portal_users";
--> statement-breakpoint
CREATE TRIGGER "client_portal_user_is_external" BEFORE INSERT OR UPDATE ON "client_portal_users"
FOR EACH ROW EXECUTE FUNCTION "client_portal_user_is_external"();
