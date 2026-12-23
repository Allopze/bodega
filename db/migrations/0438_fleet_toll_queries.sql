CREATE TABLE "fleet_toll_queries" (
	"id" text PRIMARY KEY NOT NULL,
	"account" text NOT NULL,
	"month" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"author" text,
	"started_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"coverage" text,
	"passes" integer,
	"error" text,
	"notices" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"repeated" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "toll_query_active" ON "fleet_toll_queries" USING btree ("account","month") WHERE "fleet_toll_queries"."status" in ('pending', 'running');--> statement-breakpoint
CREATE INDEX "toll_query_month" ON "fleet_toll_queries" USING btree ("month","account","created_at");