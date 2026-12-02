ALTER TABLE "mant_parts_notes" ADD COLUMN "legacy_without_work_order" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- SQL custom (ADR 0001, D35, 2026-12-02): una nota de pedido nace de una OT. Las notas sin OT y sin folio de origen que ya
-- existían (pedidos de taller anteriores) se marcan como legado y se conservan tal cual: se leen y se siguen resolviendo. Desde
-- aquí, toda NP nueva tiene OT o folio de origen (las importadas del ERP traen `external_ref`). Idempotente: el UPDATE sólo toca
-- lo que aún no está marcado, y el CHECK se agrega sólo si no existe. Va después del UPDATE: el CHECK valida las filas existentes.
UPDATE "mant_parts_notes"
SET "legacy_without_work_order" = true
WHERE "work_order_id" IS NULL AND "external_ref" IS NULL AND "legacy_without_work_order" = false;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mant_parts_notes_work_order_required') THEN
    ALTER TABLE "mant_parts_notes" ADD CONSTRAINT "mant_parts_notes_work_order_required"
      CHECK ("work_order_id" IS NOT NULL OR "external_ref" IS NOT NULL OR "legacy_without_work_order");
  END IF;
END $$;
