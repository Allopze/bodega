ALTER TABLE "fleet_gps_alerts" ADD COLUMN "content_hash" text;--> statement-breakpoint
CREATE UNIQUE INDEX "fleet_gps_alerts_content_unique" ON "fleet_gps_alerts" USING btree ("provider","external_device_id","content_hash");--> statement-breakpoint
WITH ranked AS (
  SELECT id,
    row_number() OVER (
      PARTITION BY provider, external_device_id, alert_type,
        date_trunc('second', occurred_at), title, latitude, longitude, speed_kph
      ORDER BY created_at, id
    ) AS rn,
    count(*) FILTER (WHERE processing_status <> 'new' OR linked_entity_id IS NOT NULL) OVER (
      PARTITION BY provider, external_device_id, alert_type,
        date_trunc('second', occurred_at), title, latitude, longitude, speed_kph
    ) AS protected_rows
  FROM fleet_gps_alerts
)
DELETE FROM fleet_gps_alerts a
USING ranked r
WHERE a.id = r.id AND r.rn > 1 AND r.protected_rows = 0;--> statement-breakpoint
WITH grouped AS (
  SELECT id,
    count(*) OVER (
      PARTITION BY provider, external_device_id, alert_type,
        date_trunc('second', occurred_at), title, latitude, longitude, speed_kph
    ) AS content_rows
  FROM fleet_gps_alerts
)
UPDATE fleet_gps_alerts a
SET content_hash = md5(concat_ws('|',
  a.alert_type,
  to_char(date_trunc('second', a.occurred_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  coalesce(a.latitude::text, ''),
  coalesce(a.longitude::text, ''),
  coalesce(a.speed_kph::text, ''),
  CASE WHEN g.content_rows > 1 THEN btrim(a.title) || '|' || a.id ELSE btrim(a.title) END
))
FROM grouped g
WHERE g.id = a.id AND a.content_hash IS NULL;