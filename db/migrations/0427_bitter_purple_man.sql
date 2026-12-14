CREATE TABLE "mant_mechanic_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"requested_by_user_id" text NOT NULL,
	"worksite_id" text NOT NULL,
	"vehicle_id" text,
	"work_order_id" text,
	"target_type" text,
	"target_id" text,
	"text" text NOT NULL,
	"device_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mant_mechanic_requests_kind_valid" CHECK ("mant_mechanic_requests"."kind" IN ('work_order', 'correction')),
	CONSTRAINT "mant_mechanic_requests_shape_valid" CHECK (
    ("mant_mechanic_requests"."kind" = 'work_order' AND "mant_mechanic_requests"."work_order_id" IS NOT NULL AND "mant_mechanic_requests"."vehicle_id" IS NOT NULL
      AND "mant_mechanic_requests"."target_type" IS NULL AND "mant_mechanic_requests"."target_id" IS NULL)
    OR ("mant_mechanic_requests"."kind" = 'correction' AND "mant_mechanic_requests"."target_type" IN ('record', 'entry', 'note') AND "mant_mechanic_requests"."target_id" IS NOT NULL
      AND ("mant_mechanic_requests"."target_type" <> 'entry' OR "mant_mechanic_requests"."work_order_id" IS NOT NULL))
  ),
	CONSTRAINT "mant_mechanic_requests_text_valid" CHECK (char_length(trim("mant_mechanic_requests"."text")) >= 5)
);
--> statement-breakpoint
ALTER TABLE "mant_mechanic_requests" ADD CONSTRAINT "mant_mechanic_requests_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_mechanic_requests" ADD CONSTRAINT "mant_mechanic_requests_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_mechanic_requests" ADD CONSTRAINT "mant_mechanic_requests_vehicle_id_fuel_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."fuel_vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_mechanic_requests" ADD CONSTRAINT "mant_mechanic_requests_work_order_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."mant_work_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mant_mechanic_requests_user_idx" ON "mant_mechanic_requests" USING btree ("requested_by_user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "mant_mechanic_requests_worksite_idx" ON "mant_mechanic_requests" USING btree ("worksite_id","kind");--> statement-breakpoint
CREATE INDEX "mant_mechanic_requests_vehicle_idx" ON "mant_mechanic_requests" USING btree ("vehicle_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mant_mechanic_requests_work_order_unique" ON "mant_mechanic_requests" USING btree ("work_order_id") WHERE "mant_mechanic_requests"."kind" = 'work_order';--> statement-breakpoint
CREATE INDEX "mant_mechanic_requests_target_idx" ON "mant_mechanic_requests" USING btree ("target_type","target_id") WHERE "mant_mechanic_requests"."kind" = 'correction';