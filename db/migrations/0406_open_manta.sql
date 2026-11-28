-- ADR 0001 (NP-2): cantidades de stock en numeric(12,2) (antes real/float4).
--
-- 1) Comprobación previa: si alguna cantidad tiene un tercer decimal real (diferencia con su redondeo
--    de 0,0001 o más), la migración aborta: redondearla cambiaría el saldo y descuadraría el kardex.
--    El ruido de float4 (p. ej. 0,999997 en vez de 1, visto en producción el 2026-11-28) sí se redondea.
--    Se mide sobre el texto del float4 (su forma más corta), no sobre `::numeric`, que lo redondea a 6 cifras.
-- 2) Conversión con USING por texto, por la misma razón.
DO $$
DECLARE
  n bigint;
BEGIN
  SELECT count(*) INTO n FROM worksite_stock
   WHERE abs(quantity::text::numeric - round(quantity::text::numeric, 2)) >= 0.0001;
  IF n > 0 THEN
    RAISE EXCEPTION 'worksite_stock.quantity: % saldo(s) con más de dos decimales; revisarlos antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM inventory_movements
   WHERE abs(quantity::text::numeric - round(quantity::text::numeric, 2)) >= 0.0001
      OR abs(stock_before::text::numeric - round(stock_before::text::numeric, 2)) >= 0.0001
      OR abs(stock_after::text::numeric - round(stock_after::text::numeric, 2)) >= 0.0001;
  IF n > 0 THEN
    RAISE EXCEPTION 'inventory_movements: % fila(s) con más de dos decimales; revisarlas antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM stock_adjustments
   WHERE abs(quantity::text::numeric - round(quantity::text::numeric, 2)) >= 0.0001;
  IF n > 0 THEN
    RAISE EXCEPTION 'stock_adjustments.quantity: % fila(s) con más de dos decimales; revisarlas antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM stock_returns
   WHERE abs(quantity::text::numeric - round(quantity::text::numeric, 2)) >= 0.0001;
  IF n > 0 THEN
    RAISE EXCEPTION 'stock_returns.quantity: % fila(s) con más de dos decimales; revisarlas antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM physical_inventory_count_items
   WHERE abs(expected_quantity::text::numeric - round(expected_quantity::text::numeric, 2)) >= 0.0001
      OR abs(counted_quantity::text::numeric - round(counted_quantity::text::numeric, 2)) >= 0.0001
      OR abs(difference::text::numeric - round(difference::text::numeric, 2)) >= 0.0001;
  IF n > 0 THEN
    RAISE EXCEPTION 'physical_inventory_count_items: % fila(s) con más de dos decimales; revisarlas antes de migrar', n;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "inventory_movements" ALTER COLUMN "quantity" SET DATA TYPE numeric(12, 2) USING round("quantity"::text::numeric, 2);--> statement-breakpoint
ALTER TABLE "inventory_movements" ALTER COLUMN "stock_before" SET DATA TYPE numeric(12, 2) USING round("stock_before"::text::numeric, 2);--> statement-breakpoint
ALTER TABLE "inventory_movements" ALTER COLUMN "stock_after" SET DATA TYPE numeric(12, 2) USING round("stock_after"::text::numeric, 2);--> statement-breakpoint
ALTER TABLE "physical_inventory_count_items" ALTER COLUMN "expected_quantity" SET DATA TYPE numeric(12, 2) USING round("expected_quantity"::text::numeric, 2);--> statement-breakpoint
ALTER TABLE "physical_inventory_count_items" ALTER COLUMN "counted_quantity" SET DATA TYPE numeric(12, 2) USING round("counted_quantity"::text::numeric, 2);--> statement-breakpoint
ALTER TABLE "physical_inventory_count_items" ALTER COLUMN "difference" SET DATA TYPE numeric(12, 2) USING round("difference"::text::numeric, 2);--> statement-breakpoint
-- Un ajuste de producción (0,00000286) existió sólo para compensar el ruido de float4; redondeado queda en 0.
-- El check «distinto de cero» se recrea NOT VALID: sigue valiendo para todo ajuste nuevo y no toca ese histórico.
ALTER TABLE "stock_adjustments" DROP CONSTRAINT IF EXISTS "stock_adjustments_quantity_nonzero";--> statement-breakpoint
ALTER TABLE "stock_adjustments" ALTER COLUMN "quantity" SET DATA TYPE numeric(12, 2) USING round("quantity"::text::numeric, 2);--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_quantity_nonzero" CHECK ("stock_adjustments"."quantity" <> 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "stock_returns" ALTER COLUMN "quantity" SET DATA TYPE numeric(12, 2) USING round("quantity"::text::numeric, 2);--> statement-breakpoint
ALTER TABLE "worksite_stock" ALTER COLUMN "quantity" SET DATA TYPE numeric(12, 2) USING round("quantity"::text::numeric, 2);
