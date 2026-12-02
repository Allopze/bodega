ALTER TABLE "mant_work_orders" ADD COLUMN "diagnosis" text;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD COLUMN "schedule_id" text;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD COLUMN "schedule_interval" integer;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD COLUMN "suggested_schedule_id" text;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD COLUMN "suggested_interval" integer;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD COLUMN "deviation_reason" text;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD COLUMN "closure_rules_version" integer;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD CONSTRAINT "mant_work_orders_schedule_id_mant_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."mant_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD CONSTRAINT "mant_work_orders_suggested_schedule_id_mant_schedules_id_fk" FOREIGN KEY ("suggested_schedule_id") REFERENCES "public"."mant_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mant_work_orders_schedule_idx" ON "mant_work_orders" USING btree ("schedule_id");--> statement-breakpoint
CREATE INDEX "mant_work_orders_suggested_schedule_idx" ON "mant_work_orders" USING btree ("suggested_schedule_id");--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD CONSTRAINT "mant_work_orders_closure_rules_valid" CHECK ("mant_work_orders"."closure_rules_version" IS NULL OR "mant_work_orders"."closure_rules_version" >= 1);--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD CONSTRAINT "mant_work_orders_schedule_valid" CHECK (
    ("mant_work_orders"."schedule_id" IS NULL) = ("mant_work_orders"."schedule_interval" IS NULL)
    AND ("mant_work_orders"."schedule_interval" IS NULL OR "mant_work_orders"."schedule_interval" > 0)
    AND ("mant_work_orders"."suggested_interval" IS NULL OR "mant_work_orders"."suggested_interval" > 0)
  );--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD CONSTRAINT "mant_work_orders_deviation_valid" CHECK (
    "mant_work_orders"."schedule_interval" IS NULL
    OR ("mant_work_orders"."schedule_id" IS NOT DISTINCT FROM "mant_work_orders"."suggested_schedule_id" AND "mant_work_orders"."schedule_interval" IS NOT DISTINCT FROM "mant_work_orders"."suggested_interval")
    OR char_length(trim(coalesce("mant_work_orders"."deviation_reason", ''))) >= 3
  );