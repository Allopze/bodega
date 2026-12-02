ALTER TABLE "mant_equipment_profiles" ADD COLUMN "features" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "mant_schedule_brand_rules" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "mant_schedule_items" ADD COLUMN "detail" text;--> statement-breakpoint
ALTER TABLE "mant_schedule_items" ADD COLUMN "requires" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "mant_record_items" ADD COLUMN "item_detail" text;--> statement-breakpoint
ALTER TABLE "mant_records" ADD COLUMN "checklist_features" text[];--> statement-breakpoint
ALTER TABLE "mant_records" ADD COLUMN "features_alert" text;--> statement-breakpoint
ALTER TABLE "mant_equipment_profiles" ADD CONSTRAINT "mant_equipment_profiles_features_valid" CHECK ("mant_equipment_profiles"."features" <@ ARRAY['ampliroll', 'pluma', 'aljibe', 'recolector', 'tracto', 'gas', 'diesel', 'orugas', 'ruedas', 'remolque_batea', 'remolque_carro', 'semirremolque', 'acoplado', 'volteo', 'contenedor', 'forestal']::text[]);--> statement-breakpoint
ALTER TABLE "mant_schedule_items" ADD CONSTRAINT "mant_schedule_items_requires_valid" CHECK ("mant_schedule_items"."requires" <@ ARRAY['ampliroll', 'pluma', 'aljibe', 'recolector', 'tracto', 'gas', 'diesel', 'orugas', 'ruedas', 'remolque_batea', 'remolque_carro', 'semirremolque', 'acoplado', 'volteo', 'contenedor', 'forestal']::text[]);--> statement-breakpoint
ALTER TABLE "mant_records" ADD CONSTRAINT "mant_records_checklist_features_valid" CHECK ("mant_records"."checklist_features" <@ ARRAY['ampliroll', 'pluma', 'aljibe', 'recolector', 'tracto', 'gas', 'diesel', 'orugas', 'ruedas', 'remolque_batea', 'remolque_carro', 'semirremolque', 'acoplado', 'volteo', 'contenedor', 'forestal']::text[]);--> statement-breakpoint
ALTER TABLE "mant_records" ADD CONSTRAINT "mant_records_features_alert_valid" CHECK ("mant_records"."features_alert" IS NULL OR "mant_records"."features_alert" IN ('features_outdated', 'features_missing'));