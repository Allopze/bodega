ALTER TABLE "mant_work_orders" DROP CONSTRAINT IF EXISTS "mant_work_orders_workshop_valid";--> statement-breakpoint
ALTER TABLE "mant_workshops" ADD COLUMN "kind" text DEFAULT 'externo' NOT NULL;--> statement-breakpoint
ALTER TABLE "mant_workshops" ADD COLUMN "worksite_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "mant_workshops_id_kind_unique" ON "mant_workshops" USING btree ("id","kind");--> statement-breakpoint
CREATE INDEX "mant_workshops_worksite_idx" ON "mant_workshops" USING btree ("worksite_id");--> statement-breakpoint
ALTER TABLE "mant_workshops" ADD CONSTRAINT "mant_workshops_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_records" ADD CONSTRAINT "mant_records_executor_workshop_kind_fk" FOREIGN KEY ("executor_workshop_id","executor_kind") REFERENCES "public"."mant_workshops"("id","kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD CONSTRAINT "mant_work_orders_workshop_kind_fk" FOREIGN KEY ("workshop_id","workshop_kind") REFERENCES "public"."mant_workshops"("id","kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_workshops" ADD CONSTRAINT "mant_workshops_kind_valid" CHECK ("mant_workshops"."kind" IN ('interno', 'externo'));--> statement-breakpoint
ALTER TABLE "mant_workshops" ADD CONSTRAINT "mant_workshops_worksite_only_own" CHECK ("mant_workshops"."kind" = 'interno' OR "mant_workshops"."worksite_id" IS NULL);--> statement-breakpoint
ALTER TABLE "mant_work_orders" ADD CONSTRAINT "mant_work_orders_workshop_valid" CHECK (
    "mant_work_orders"."workshop_kind" IS NULL
    OR "mant_work_orders"."workshop_kind" = 'interno'
    OR ("mant_work_orders"."workshop_kind" = 'externo' AND "mant_work_orders"."workshop_id" IS NOT NULL)
  );
