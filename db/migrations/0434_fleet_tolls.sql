CREATE TABLE "fleet_toll_catalogs" (
	"id" text PRIMARY KEY NOT NULL,
	"author" text NOT NULL,
	"catalog" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fleet_toll_charges" (
	"revision" text NOT NULL,
	"key" text NOT NULL,
	"account" text NOT NULL,
	"plate" text NOT NULL,
	"day" text NOT NULL,
	"local" text NOT NULL,
	"point" text NOT NULL,
	"direction" text,
	"amount" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fleet_toll_imports" (
	"revision" text PRIMARY KEY NOT NULL,
	"previous" text,
	"digest" text NOT NULL,
	"month" text NOT NULL,
	"official" boolean NOT NULL,
	"author" text NOT NULL,
	"coverage" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fleet_toll_passages" (
	"id" text PRIMARY KEY NOT NULL,
	"vehicle_id" text NOT NULL,
	"day" text NOT NULL,
	"instant" timestamp with time zone NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"provider" text NOT NULL,
	"point" text NOT NULL,
	"direction" text NOT NULL,
	"confidence" text NOT NULL,
	"catalog" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fleet_vehicle_toll_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"vehicle_id" text NOT NULL,
	"since" text NOT NULL,
	"category" text NOT NULL,
	"payment" text NOT NULL,
	"author" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fleet_toll_charges" ADD CONSTRAINT "fleet_toll_charges_revision_fleet_toll_imports_revision_fk" FOREIGN KEY ("revision") REFERENCES "public"."fleet_toll_imports"("revision") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fleet_toll_passages" ADD CONSTRAINT "fleet_toll_passages_vehicle_id_fuel_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."fuel_vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fleet_vehicle_toll_profiles" ADD CONSTRAINT "fleet_vehicle_toll_profiles_vehicle_id_fuel_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."fuel_vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "toll_charge_once" ON "fleet_toll_charges" USING btree ("revision","key");--> statement-breakpoint
CREATE INDEX "toll_charge_day" ON "fleet_toll_charges" USING btree ("day","plate");--> statement-breakpoint
CREATE INDEX "toll_passages_day" ON "fleet_toll_passages" USING btree ("day","vehicle_id");--> statement-breakpoint
CREATE INDEX "toll_passages_time" ON "fleet_toll_passages" USING btree ("instant");--> statement-breakpoint
CREATE INDEX "toll_profiles_by_vehicle" ON "fleet_vehicle_toll_profiles" USING btree ("vehicle_id","since");