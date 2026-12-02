-- Revisión previa a la migración 0409 (BACKFILL fuera_servicio, 2026-12-02). SOLO LECTURA.
--
-- Lista los equipos que hoy están en «fuera_servicio»: patente, código, faena, desde cuándo, si tienen OT abierta
-- y qué dice su intervalo abierto. La transacción es de solo lectura y termina en ROLLBACK: no cambia nada.
-- Uso (sesión de solo lectura, la base que corresponda):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/fleet-revision-fuera-de-servicio.sql
-- Antes del deploy, quien revisa devuelve a «operativo» con la app actual los que no son baja. Lo que quede en
-- «fuera_servicio» al correr la migración pasa a «baja» (is_active = false) con el motivo «Migrado desde «Fuera de servicio»».

BEGIN READ ONLY;

SELECT
  v.plate                       AS patente,
  v.code                        AS codigo,
  ws.name                       AS faena,
  v.is_active                   AS activo,
  oi.started_at                 AS desde,
  oi.status                     AS estado_intervalo_abierto,
  oi.reason                     AS motivo_intervalo,
  (
    SELECT count(*)
    FROM mant_work_orders o
    WHERE o.vehicle_id = v.id
      AND o.status IN ('solicitada', 'asignada', 'en_ejecucion', 'trabajo_terminado', 'recepcionada')
  )                             AS ots_abiertas,
  (
    SELECT string_agg(o.folio, ', ' ORDER BY o.folio)
    FROM mant_work_orders o
    WHERE o.vehicle_id = v.id
      AND o.status IN ('solicitada', 'asignada', 'en_ejecucion', 'trabajo_terminado', 'recepcionada')
  )                             AS folios_abiertos
FROM fuel_vehicles v
JOIN worksites ws ON ws.id = v.worksite_id
LEFT JOIN fuel_vehicle_operational_intervals oi
  ON oi.vehicle_id = v.id AND oi.ended_at IS NULL
WHERE v.operational_status = 'fuera_servicio'
ORDER BY ws.name, v.code NULLS LAST, v.plate;

ROLLBACK;
