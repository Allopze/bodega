ALTER TABLE "mant_parts_notes" ADD COLUMN "destination" text DEFAULT 'faena' NOT NULL;--> statement-breakpoint
ALTER TABLE "mant_parts_notes" ADD CONSTRAINT "mant_parts_notes_destination_valid" CHECK ("mant_parts_notes"."destination" IN ('faena', 'taller'));--> statement-breakpoint
-- SQL custom (2026-12-11, reunión con el jefe de taller): una nota con destino `taller` (insumos o stock del taller) puede
-- no tener OT. Las notas existentes quedan en `faena` por el DEFAULT y siguen cumpliendo el CHECK de antes. Idempotente.
ALTER TABLE "mant_parts_notes" DROP CONSTRAINT IF EXISTS "mant_parts_notes_work_order_required";
--> statement-breakpoint
ALTER TABLE "mant_parts_notes" ADD CONSTRAINT "mant_parts_notes_work_order_required"
  CHECK ("work_order_id" IS NOT NULL OR "external_ref" IS NOT NULL OR "legacy_without_work_order" OR "destination" = 'taller');
