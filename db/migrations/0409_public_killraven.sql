ALTER TABLE "fuel_vehicle_operational_intervals" DROP CONSTRAINT IF EXISTS "fuel_vehicle_operational_intervals_status_valid";--> statement-breakpoint
ALTER TABLE "fuel_vehicle_operational_intervals" ADD CONSTRAINT "fuel_vehicle_operational_intervals_status_valid" CHECK ("fuel_vehicle_operational_intervals"."status" IN ('operativo', 'mantencion', 'reparacion', 'baja')) NOT VALID;--> statement-breakpoint
ALTER TABLE "fuel_vehicles" ADD CONSTRAINT "fuel_vehicles_operational_status_valid" CHECK ("fuel_vehicles"."operational_status" IN ('operativo', 'mantencion', 'reparacion', 'baja')) NOT VALID;--> statement-breakpoint
-- BACKFILL fuera_servicio (2026-12-02). Bloque SQL custom: se puede reescribir, pero debe quedar idempotente
-- y terminar validando los CHECK (la última sentencia). Los CHECK se agregan NOT VALID arriba para que el
-- valor retirado no haga fallar la migración antes de esta conversión.
--
-- Reglas:
--   · un intervalo abierto de «fuera_servicio» de un vehículo que sigue en «fuera_servicio» pasa a «baja»; su
--     inicio es la fecha de baja y el motivo queda explícito (si tenía uno, se conserva al final). Si un intervalo
--     abierto de «fuera_servicio» pertenece a un vehículo que ya tiene otro estado, no se decide aquí: la validación
--     final falla y la revisión previa (scripts/fleet-revision-fuera-de-servicio.sql) lo muestra;
--   · un intervalo cerrado de «fuera_servicio» (historia) también pasa a «baja» (decisión del usuario 2026-12-02:
--     «Fuera de servicio» siempre fue baja; un tramo cerrado es una baja que después se revirtió) y no cuenta como
--     días detenidos;
--   · un vehículo en «fuera_servicio» sin intervalo abierto recibe uno de «baja» que empieza con la migración;
--   · el vehículo pasa a «baja» y deja de estar activo (is_active = false), igual que una baja hecha desde la app;
--   · no se toca ningún vehículo ni intervalo que ya tenga otro estado.
-- Idempotente: una segunda corrida no encuentra filas «fuera_servicio» y no cambia nada.
INSERT INTO "fuel_vehicle_operational_intervals" ("id", "vehicle_id", "status", "started_at", "ended_at", "reason", "changed_by", "created_at")
SELECT 'mig-fs-' || v."id", v."id", 'baja', now(), NULL, 'Migrado desde «Fuera de servicio» (2026-12-02)', NULL, now()
FROM "fuel_vehicles" v
WHERE v."operational_status" = 'fuera_servicio'
  AND NOT EXISTS (
    SELECT 1 FROM "fuel_vehicle_operational_intervals" i
    WHERE i."vehicle_id" = v."id" AND i."ended_at" IS NULL
  );--> statement-breakpoint
UPDATE "fuel_vehicle_operational_intervals" i
SET "status" = 'baja',
    "reason" = CASE
      WHEN i."reason" IS NULL OR btrim(i."reason") = '' THEN 'Migrado desde «Fuera de servicio» (2026-12-02)'
      ELSE 'Migrado desde «Fuera de servicio» (2026-12-02). Motivo original: ' || i."reason"
    END
WHERE i."status" = 'fuera_servicio' AND i."ended_at" IS NULL
  AND EXISTS (
    SELECT 1 FROM "fuel_vehicles" v
    WHERE v."id" = i."vehicle_id" AND v."operational_status" = 'fuera_servicio'
  );--> statement-breakpoint
UPDATE "fuel_vehicle_operational_intervals"
SET "status" = 'baja'
WHERE "status" = 'fuera_servicio' AND "ended_at" IS NOT NULL;--> statement-breakpoint
UPDATE "fuel_vehicles"
SET "operational_status" = 'baja',
    "is_active" = false,
    "updated_at" = now()
WHERE "operational_status" = 'fuera_servicio';--> statement-breakpoint
ALTER TABLE "fuel_vehicle_operational_intervals" VALIDATE CONSTRAINT "fuel_vehicle_operational_intervals_status_valid";--> statement-breakpoint
ALTER TABLE "fuel_vehicles" VALIDATE CONSTRAINT "fuel_vehicles_operational_status_valid";
