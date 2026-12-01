CREATE TABLE "mant_record_milestones" (
	"record_id" text PRIMARY KEY NOT NULL,
	"covered" integer,
	"due" integer,
	"basis" text NOT NULL,
	"review_code" text,
	"reason" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mant_record_milestones_basis_valid" CHECK ("mant_record_milestones"."basis" IN ('pendiente', 'salto', 'ancla', 'repetida', 'migrada', 'confirmada', 'por_confirmar')),
	CONSTRAINT "mant_record_milestones_shape_valid" CHECK (("mant_record_milestones"."basis" = 'por_confirmar') = ("mant_record_milestones"."covered" IS NULL)
    AND ("mant_record_milestones"."basis" = 'por_confirmar') = ("mant_record_milestones"."review_code" IS NOT NULL)
    AND ("mant_record_milestones"."covered" IS NULL OR "mant_record_milestones"."covered" > 0)
    AND ("mant_record_milestones"."due" IS NULL OR "mant_record_milestones"."due" > 0)
    AND ("mant_record_milestones"."basis" NOT IN ('pendiente', 'migrada', 'ancla') OR ("mant_record_milestones"."due" IS NOT NULL AND "mant_record_milestones"."covered" = "mant_record_milestones"."due"))
    AND ("mant_record_milestones"."basis" <> 'salto' OR ("mant_record_milestones"."due" IS NOT NULL AND "mant_record_milestones"."covered" > "mant_record_milestones"."due"))
    AND ("mant_record_milestones"."basis" <> 'repetida' OR ("mant_record_milestones"."due" IS NOT NULL AND "mant_record_milestones"."covered" < "mant_record_milestones"."due"))
    AND ("mant_record_milestones"."basis" NOT IN ('salto', 'confirmada') OR ("mant_record_milestones"."decided_by" IS NOT NULL AND "mant_record_milestones"."decided_at" IS NOT NULL AND char_length(btrim(coalesce("mant_record_milestones"."reason", ''))) >= 10)))
);
--> statement-breakpoint
ALTER TABLE "mant_equipment_profiles" ADD COLUMN "prior_preventive_milestone" integer;--> statement-breakpoint
ALTER TABLE "mant_record_milestones" ADD CONSTRAINT "mant_record_milestones_record_id_mant_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."mant_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mant_record_milestones" ADD CONSTRAINT "mant_record_milestones_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mant_record_milestones_review_idx" ON "mant_record_milestones" USING btree ("record_id") WHERE "mant_record_milestones"."basis" = 'por_confirmar';--> statement-breakpoint
ALTER TABLE "mant_equipment_profiles" ADD CONSTRAINT "mant_equipment_profiles_prior_milestone_valid" CHECK ("mant_equipment_profiles"."prior_preventive_milestone" IS NULL OR ("mant_equipment_profiles"."prior_preventive_milestone" > 0 AND "mant_equipment_profiles"."prior_preventive_date" IS NOT NULL));