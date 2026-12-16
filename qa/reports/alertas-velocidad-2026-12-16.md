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

## Pendientes y límites

- El cambio se aplica al informe diario. La pantalla `/flota/indicadores` sigue contando alertas crudas (aunque ya clasifica las de zona con el patrón corregido); agrupar allí por episodio exige cambiar sus consultas agregadas y queda fuera de este cambio.
- Los duplicados exactos de OnWay siguen entrando a `fleet_gps_alerts`; agrupar por episodio evita que afecten el total de episodios, pero no se deduplican en la ingesta.
- El umbral de 5 minutos es una definición operativa documentada en el informe; si se quiere otro corte (1, 2, 10 min) basta cambiar `SPEEDING_EPISODE_GAP_MINUTES`.
- El promedio de 7 días previos no corrige los días sin sincronización; conviene revisar la cobertura antes de usarlo para tendencia.
