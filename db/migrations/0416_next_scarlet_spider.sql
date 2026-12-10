CREATE TABLE "setting_rate_versions" (
	"key" text NOT NULL,
	"effective_from" date NOT NULL,
	"value" numeric(14, 4) NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"created_by_email" text,
	CONSTRAINT "setting_rate_versions_pk" PRIMARY KEY("key","effective_from"),
	CONSTRAINT "setting_rate_versions_value_non_negative" CHECK ("setting_rate_versions"."value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "approval_tiers" (
	"id" text PRIMARY KEY NOT NULL,
	"request_type" text NOT NULL,
	"min_amount_clp" bigint NOT NULL,
	"max_amount_clp" bigint,
	"required_permission" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approval_tiers_request_type_nonempty" CHECK (length(trim("approval_tiers"."request_type")) > 0),
	CONSTRAINT "approval_tiers_required_permission_nonempty" CHECK (length(trim("approval_tiers"."required_permission")) > 0),
	CONSTRAINT "approval_tiers_min_amount_non_negative" CHECK ("approval_tiers"."min_amount_clp" >= 0),
	CONSTRAINT "approval_tiers_max_amount_range" CHECK ("approval_tiers"."max_amount_clp" IS NULL OR "approval_tiers"."max_amount_clp" >= "approval_tiers"."min_amount_clp")
);
--> statement-breakpoint
CREATE TABLE "worksite_fuel_settings" (
	"worksite_id" text PRIMARY KEY NOT NULL,
	"cycle_normal_pct" numeric(5, 2),
	"cycle_warning_pct" numeric(5, 2),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "worksite_fuel_settings_cycle_normal_range" CHECK ("worksite_fuel_settings"."cycle_normal_pct" IS NULL OR "worksite_fuel_settings"."cycle_normal_pct" >= 0),
	CONSTRAINT "worksite_fuel_settings_cycle_warning_range" CHECK ("worksite_fuel_settings"."cycle_warning_pct" IS NULL OR "worksite_fuel_settings"."cycle_warning_pct" >= 0)
);
--> statement-breakpoint
ALTER TABLE "setting_rate_versions" ADD CONSTRAINT "setting_rate_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worksite_fuel_settings" ADD CONSTRAINT "worksite_fuel_settings_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worksite_fuel_settings" ADD CONSTRAINT "worksite_fuel_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approval_tiers_request_type_active_idx" ON "approval_tiers" USING btree ("request_type","active","min_amount_clp");--> statement-breakpoint
-- Semilla de vigencias iniciales. Idempotente: si la fila ya existe, no toca
-- nada. Las claves viejas de `system_settings` se conservan como fallback.
INSERT INTO "setting_rate_versions" ("key", "effective_from", "value", "note")
VALUES ('tax.iva', DATE '2020-01-01', 0.1900, 'Tasa base inicial')
ON CONFLICT ("key", "effective_from") DO NOTHING;--> statement-breakpoint
INSERT INTO "setting_rate_versions" ("key", "effective_from", "value", "note")
SELECT
  'fuel.iec_fixed',
  DATE '2020-01-01',
  COALESCE(
    (SELECT NULLIF(REPLACE(TRIM("value"), ',', '.'), '')::numeric FROM "system_settings" WHERE "key" = 'fuel:iec_fixed_rate'),
    104.6700
  ),
  'Migrado desde system_settings'
WHERE NOT EXISTS (
  SELECT 1 FROM "setting_rate_versions"
  WHERE "key" = 'fuel.iec_fixed' AND "effective_from" = DATE '2020-01-01'
);--> statement-breakpoint
INSERT INTO "setting_rate_versions" ("key", "effective_from", "value", "note")
SELECT
  'fuel.iec_variable',
  DATE '2020-01-01',
  COALESCE(
    (SELECT NULLIF(REPLACE(TRIM("value"), ',', '.'), '')::numeric FROM "system_settings" WHERE "key" = 'fuel:iec_variable_rate'),
    82.0700
  ),
  'Migrado desde system_settings'
WHERE NOT EXISTS (
  SELECT 1 FROM "setting_rate_versions"
  WHERE "key" = 'fuel.iec_variable' AND "effective_from" = DATE '2020-01-01'
);