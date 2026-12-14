CREATE TABLE "mant_sync_rejections" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"operation_id" text,
	"user_id" text NOT NULL,
	"device_id" text,
	"worksite_id" text,
	"vehicle_id" text,
	"work_order_id" text,
	"action" text,
	"http_status" integer NOT NULL,
	"code" text NOT NULL,
	"field" text,
	"message" text NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_rejected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by_user_id" text,
	CONSTRAINT "mant_sync_rejections_kind_valid" CHECK ("mant_sync_rejections"."kind" IN ('record', 'work_order', 'parts_note', 'request', 'workshop', 'observation', 'photo')),
	CONSTRAINT "mant_sync_rejections_status_valid" CHECK ("mant_sync_rejections"."http_status" IN (403, 409, 413, 422)),
	CONSTRAINT "mant_sync_rejections_message_valid" CHECK (char_length(trim("mant_sync_rejections"."message")) > 0),
	CONSTRAINT "mant_sync_rejections_attempts_valid" CHECK ("mant_sync_rejections"."attempts" >= 1)
);
--> statement-breakpoint
ALTER TABLE "mant_sync_rejections" ADD CONSTRAINT "mant_sync_rejections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_sync_rejections" ADD CONSTRAINT "mant_sync_rejections_worksite_id_worksites_id_fk" FOREIGN KEY ("worksite_id") REFERENCES "public"."worksites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_sync_rejections" ADD CONSTRAINT "mant_sync_rejections_vehicle_id_fuel_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."fuel_vehicles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_sync_rejections" ADD CONSTRAINT "mant_sync_rejections_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_sync_rejections" ADD CONSTRAINT "mant_sync_rejections_work_order_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."mant_work_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mant_sync_rejections_operation_unique" ON "mant_sync_rejections" USING btree ("user_id","kind","operation_id") WHERE "mant_sync_rejections"."operation_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "mant_sync_rejections_work_order_idx" ON "mant_sync_rejections" USING btree ("work_order_id","last_rejected_at" DESC NULLS LAST) WHERE "mant_sync_rejections"."work_order_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "mant_sync_rejections_open_idx" ON "mant_sync_rejections" USING btree ("worksite_id","last_rejected_at" DESC NULLS LAST) WHERE "mant_sync_rejections"."reviewed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "mant_sync_rejections_user_idx" ON "mant_sync_rejections" USING btree ("user_id","last_rejected_at" DESC NULLS LAST);