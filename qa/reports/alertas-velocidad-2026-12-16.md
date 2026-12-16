# Alertas de velocidad · revisión del corte del 15-12-2026

## Alcance

Revisión en modo lectura de la base de producción (`plataforma-db-1`, base `bodega`) para el día civil chileno 2026-12-15, más la revisión del cálculo del informe diario de flota y del clasificador de alertas OnWay. No se modificó la base.

## Hallazgos de datos (corte 2026-12-15)

- **4.560 alertas** en el día. Con `classifyGpsAlert`, 1.602 eran de velocidad tipo 111 («ha excedido la velocidad en segmento vial…»).
- **1.317 de esas 1.602 alertas (82%)** ocurrieron a 60 segundos o menos de la alerta anterior del mismo vehículo. Las 1.602 alertas provienen de 21 vehículos y se agrupan en **155 episodios** usando un hueco máximo de 5 minutos; con un hueco de 1 minuto serían 285.
- **96 alertas adicionales** (tipo 86, «excedió el límite de velocidad 30 km/h dentro de zona…») caían clasificadas como `other` porque el patrón de `classifyGpsAlert` no contemplaba esa redacción. Con la corrección el día suma **1.698 alertas de velocidad** y **161 episodios** (1.602 + 96). En el último mes había 1.765 alertas de este tipo.
- El límite de las alertas por zona venía como `límite de velocidad 30 km/h` (con la palabra «velocidad»), que tampoco extraía `SPEEDING_LIMIT_RE`. Corregido en el informe diario.
- **15 pares de alertas de velocidad duplicadas** exactamente en el día (mismo vehículo, instante, coordenadas, velocidad y título, con `external_event_key` distinto). 25 pares si se miran todas las alertas del día. La agrupación por episodio las absorbe, pero el total crudo de alertas las incluye.
- **12 alertas de velocidad** (10 de tipo 111 y 2 de tipo 86) traen `speed_kph` igual al límite del título (p. ej. 50 km/h y límite 50). OnWay las emite como excedidas, pero no hay diferencia medible; el informe no debe presentar un exceso positivo en esos casos.
- **Otras clases también llegan en ráfaga**: conducción brusca 549 alertas → 108 episodios de 5 min (351 dentro de 60 s); baches 529 → 221; motor en vacío 241 → 225; operación normal 1.217 → 528. La velocidad es la más afectada por la repetición.
- **Huecos de cobertura en los 7 días previos**: el 13-12 la sincronización OnWay tuvo 173 corridas fallidas de 195 y sólo 162 alertas; el 14-12 recién tomó datos desde las 19:45. Además, todas las corridas recientes quedan en `partial` (0 en `success`), por lo que el promedio de 7 días no es comparable. El informe sigue avisando «Datos incompletos» por el estado de la última corrida, pero no mide la cobertura de los días anteriores.
- **Reglas de automatización**: `fleet_gps_alert_rules` está vacía; las 1.602 alertas de velocidad quedan en `processing_status = new`. El informe ya no muestra ese estado como acreditación humana.

## Cambios realizados

- `lib/fleet/speeding-episodes.ts` (nuevo): agrupa alertas del mismo vehículo en episodios con hueco máximo de 5 minutos (`SPEEDING_EPISODE_GAP_MINUTES`), calculando inicio, fin, duración, velocidad máxima, alerta pico y cantidad de alertas.
- `lib/services/fleet-gps-alert-class.ts`: el patrón de velocidad reconoce también «excedió el límite de velocidad … dentro de zona …». Las alertas de llegada/salida a la zona «VELOCIDAD ACCESO…» siguen en `other`.
- `lib/services/fleet-daily-report.ts`: el informe diario agrupa las alertas del día en episodios; el total, el promedio de 7 días, los rankings por equipo/conductor y la lista de detalle usan episodios. Se conserva el conteo de alertas crudas para trazabilidad. El regex del límite acepta `límite de (velocidad )?N km/h`.
- `lib/services/fleet-daily-report-format.ts`: la sección «Excesos de velocidad» muestra episodios con **duración**, **velocidad máxima**, límite, exceso máximo, cantidad de alertas y enlace al mapa del punto de velocidad máxima. Conserva el orden y el nombre de la sección y explica el agrupamiento (hueco máximo de 5 min).
- Pruebas: nuevo `lib/fleet/speeding-episodes.test.ts`; ampliado `fleet-gps-alert-class.test.ts`; `fleet-daily-report-pglite.test.ts` cubre agrupación, alerta por zona y promedio por episodios; `fleet-daily-report-format.test.ts` cubre el nuevo modelo y renderizado.

## Verificación

- `npm run typecheck` — PASS.
- ESLint sobre los archivos modificados — PASS.
- `npx vitest run lib/fleet/speeding-episodes.test.ts lib/services/fleet-gps-alert-class.test.ts lib/services/fleet-daily-report-format.test.ts` — 44 pruebas PASS.
- `npx vitest run --config vitest.pglite.config.ts lib/services/fleet-daily-report-pglite.test.ts` — 6 pruebas PASS.
- El corte de producción se consultó sólo en lectura vía `docker compose exec -T db psql`; no se envió correo ni se modificó la base.

## Pendientes al primer corte (ver actualización al final)

- El cambio se aplica al informe diario. La pantalla `/flota/indicadores` sigue contando alertas crudas (aunque ya clasifica las de zona con el patrón corregido); agrupar allí por episodio exige cambiar sus consultas agregadas y queda fuera de este cambio.
- Los duplicados exactos de OnWay siguen entrando a `fleet_gps_alerts`; agrupar por episodio evita que afecten el total de episodios, pero no se deduplican en la ingesta.
- El umbral de 5 minutos es una definición operativa documentada en el informe; si se quiere otro corte (1, 2, 10 min) basta cambiar `SPEEDING_EPISODE_GAP_MINUTES`.
- El promedio de 7 días previos no corrige los días sin sincronización; conviene revisar la cobertura antes de usarlo para tendencia.

## Actualización 2026-12-16: cierre de pendientes

### Cambios integrados
- **Indicadores (`/flota/indicadores`)**: `getGpsDrivingIndicators` ahora agrupa las alertas de conducción por **episodios** (mismo equipo y clase, hueco máximo de 5 min, asignados al día chileno de su primera alerta) mediante una consulta SQL con CTE y funciones de ventana; `coverageDays` conserva su definición. La clasificación SQL replica `classifyGpsAlert`, incluida la alerta de velocidad por zona. La UI, tarjetas, gráfico, ranking, exportación y el E2E hablan de episodios.
- **Informe diario**: nuevo `lib/fleet/sync-coverage.ts` mide la cobertura de los 7 días previos con las corridas cron de OnWay (`*/5`, 288/día; día cubierto con >=144 corridas `success`/`partial`). El promedio excluye días sin cobertura y ahora es `null` sin base comparable; se informa cuántos días se usaron y cuáles se excluyeron. Los avisos `partial` pasan a «Avisos de sincronización» y ya no anteponen «Datos incompletos» por sí solos (sí lo hacen `failed`, VisionLink ausente o cobertura histórica insuficiente). `overLimitKph` queda nulo cuando la velocidad no supera estrictamente el límite y el exceso se muestra como `—`.
- **Deduplicación OnWay**: `parseOnwayAlertRows` deduplica por contenido normalizado (equipo, tipo, instante, coordenadas, velocidad y título) dentro de cada respuesta del portal, aunque lleguen `message_key` distintos. Verificación en producción (solo lectura): los 25 grupos duplicados del 15-12 fueron insertados con diferencia máxima de 0 s, es decir, en el mismo lote de sincronización.
- **Umbral**: sigue siendo la constante única `SPEEDING_EPISODE_GAP_MINUTES = 5`, ahora compartida por el informe diario, indicadores y plantilla; se muestra en el correo.

### Verificación ejecutada
- `npm run typecheck` — PASS.
- ESLint sobre todos los archivos modificados — PASS.
- Vitest unitario/UI — **98 pruebas PASS** en 7 archivos: `sync-coverage.test.ts` (4), `fleet-daily-report-format.test.ts` (19), `fleet-gps-indicators.test.ts` (28), `onway-telemetry-contract.test.ts` (14), `fleet-daily-report route.test.ts` (10), `gps-sections.test.tsx` (19), `gps-charts.test.tsx` (4).
- Vitest PGlite — **49 pruebas PASS** en 4 archivos: `fleet-daily-report-pglite.test.ts` (11), `fleet-gps-indicators-pglite.test.ts` (22, incluidos episodios por zona/ráfaga), `fleet-gps-indicators-personal-use-pglite.test.ts` (8), `onway-sync-pglite.test.ts` (8).
- **E2E dirigido `e2e/indicadores-gps.spec.ts` — 7/7 PASS** con Chrome del sistema sobre la build E2E del repo y base `bodega_e2e` desechable. El navegador gestionado por Playwright no estaba instalado y no se instaló; se usó una configuración temporal con Chrome local, eliminada al terminar.
- **Muestra real del correo del 15-12** generada con el código nuevo contra producción en solo lectura (túnel SSH, sin envío): **165 episodios desde 1.735 alertas OnWay**, promedio **121,6 episodios/día sobre 5 días con cobertura**, excluyendo 13-12 y 14-12. No aparecen `0 km/h`, excesos negativos ni `—`; las alertas por zona aparecen como episodios de velocidad con límite 30. La muestra se revisó a 1440 y 390 px: sin desbordamiento horizontal. Evidencia local en `qa/evidence/alertas-velocidad-2026-12-16/` (ignorada por Git: HTML, texto y capturas).
- **Latencia de la consulta de episodios para 6 meses en producción**: ~**3,2 s** con 106 mil alertas y 22 mil episodios (`EXPLAIN ANALYZE`, solo lectura). Las variantes con CTE materializada probadas resultaron más lentas (~3,7–4,4 s); no se agrega materialización ni migración.
- `git diff --check` — PASS. La muestra del correo y la medición de latencia se hicieron en solo lectura; la deduplicación histórica posterior sí se aplicó con respaldo y registro en `audit_log` (ver abajo).

### Límites residuales
- Los duplicados históricos de los últimos 2 meses fueron eliminados con respaldo y auditoría; la tabla no tiene alertas anteriores al 2026-10-29 y la consulta global quedó en 0 duplicados. La protección persistente (`content_hash` + índice único) está en la migración 0431, pendiente de aplicar en producción al desplegar.
- El umbral de 5 min no es configurable por el momento; cualquier ajuste requiere cambiar la constante y sus pruebas.
- El resumen operativo del correo mantiene los conteos crudos de alertas OnWay (con rótulo de alertas) para trazabilidad; la sección de excesos y los indicadores usan episodios.
- `partial` por avisos/unmatched queda como aviso informativo; la cobertura de sync se evalúa por corridas cron completadas, no por el estado aislado de la última corrida.
- La consulta de episodios de 6 meses tarda ~3,2 s en producción. Es aceptable para una consulta histórica, pero conviene vigilarla; si se vuelve crítica, la siguiente palanca es persistir `alert_class`/episodios agregados con migración, no materializar la CTE actual.
- La muestra real muestra `Duración: 0 min` en episodios de una sola alerta. Es correcto respecto al intervalo entre primera y última alerta; si se busca una lectura más amable, se puede cambiar a «1 alerta» o «<1 min» en la plantilla.

### Deduplicación histórica aplicada

- Ventana: `2026-10-16T03:00:00Z` a `2026-12-16T03:00:00Z` (últimos 2 meses).
- Se agruparon alertas por equipo, segundo, tipo, título, coordenadas y velocidad; se conservó la fila más antigua de cada grupo.
- **550 grupos duplicados / 561 filas extra eliminadas**. Antes: 106.424 alertas; después: 105.863. Grupos duplicados restantes: **0**.
- **0 filas protegidas**: todas las candidatas estaban en `processing_status='new'` y sin entidad vinculada; no se perdió gestión ni vínculo.
- Respaldo completo de las 561 filas: `qa/evidence/alertas-velocidad-2026-12-16/dedupe-2m-backup.csv` (562 líneas con cabecera). Script: `qa/evidence/alertas-velocidad-2026-12-16/dedupe-onway-alerts.sql`.
- Registro en `audit_log`: `audit-gps-dedupe-20261216`, acción `delete`, entidad `fleet_gps_alert`, con rango, filas, grupos y ruta del respaldo.
- La deduplicación en `parseOnwayAlertRows` sigue cubriendo duplicados dentro de una misma respuesta; para duplicados entre corridas distintas se añadió la protección persistente descrita abajo.

### Protección persistente de duplicados (migración 0431)

- `db/migrations/0431_onway_alert_content_hash.sql`: agrega `fleet_gps_alerts.content_hash` y el índice único `(provider, external_device_id, content_hash)`; deduplica el histórico (conserva filas `new`/sin vínculo; deja intactos grupos con estado gestionado o entidad vinculada) y rellena la huella semántica en SQL.
- `lib/integrations/onway/onway-telemetry-contract.ts`: nueva huella `onwayAlertContentHash` (tipo, instante al segundo en UTC, título, coordenadas y velocidad), independiente del `message_key`.
- `lib/integrations/onway/onway-sync.ts`: calcula `contentHash` al ingerir, deduplica el lote y omite alertas cuyo contenido ya existe bajo otro `external_event_key`; conserva el upsert por `external_event_key` y actualiza la huella.
- Prueba PGlite nueva: dos corridas con distinto `external_event_key` dejan una sola fila, y verifica que la huella JS coincida con la fórmula SQL de la migración.
- Verificación adicional: `verify-migration-chain --update-checksums` (432 entradas), `npm run db:verify-migrations` PASS, `npm run db:generate` → «No schema changes, nothing to migrate»; 65 pruebas unitarias + 50 PGlite relevantes PASS; typecheck y ESLint PASS.

### Seguimiento de producción (post-limpieza, solo lectura)

- Consulta repetida de duplicados (toda la tabla): **0 grupos duplicados, 0 filas extra, 0 grupos protegidos**; 105.905 alertas al momento de la medición, última inserción 2026-12-16 03:30Z.
- Latencia de la consulta de episodios de 6 meses: **~3,2–3,5 s** en producción. Sin materialización adicional; la migración 0431 aún no está aplicada en producción hasta el despliegue.
