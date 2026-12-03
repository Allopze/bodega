# VisionLink: fallas y estado del equipo — verificación 2026-12-03

Rama `feat/visionlink-fallas`. Plan: `docs/superpowers/plans/2026-12-03-visionlink-fallas-estado.md`.

## Contra la API real de Cat

- `bodega_dev` migrada a 414 (0413 incluida). Primera corrida de `syncVisionLinkHealth`: falló con 400 en **todas** las ventanas. Causa probada con dos llamadas idénticas salvo el formato: `endTime=…T12:00:00Z` → 200, `…T12:00:00.000Z` → 400 «Invalid endTime value». Corregido en el cliente (`toCatTime`, 68cb6b4db) con test de regresión; los tests anteriores fijaban el formato con milisegundos.
- Tras la corrección: 6 equipos de Asset Summary y **2.959 fallas** desde 2024-12-04, 0 ventanas fallidas, 11 s.
- Segunda corrida: pidió sólo desde 2026-12-01, 0 insertadas, 0 actualizadas; 2.959 filas = 2.959 `fault_key` distintos (sin duplicados).

## Navegador

`next dev` propio en :3033 sobre una base E2E desechable (`bodega_e2e_visionlink`, fixture + series reales M5K05234, W8K01206 y FDT00314 asignadas a tres equipos de prueba, telemetría cargada con los syncs reales). El login QA contra `bodega_dev` lo bloqueó el clasificador; se usó el usuario del fixture.

| Pantalla | Resultado |
|---|---|
| Ficha del equipo con M5K05234 | Tarjeta «Telemetría Cat»: «Sin reportar desde 30-11-2026» (última señal hace más de 3 días), horómetro 30.052,3 h, estanque 78 %, 310.357,2 L, ubicación Cholguán (26-11), 6 grupos de falla con «Low Intake Manifold Pressure» (426 registros, última 14-11). No sale «Se repite»: en los últimos 7 días no llega a 20. |
| Ficha con W8K01206 | «Sin reportar desde 27-08-2026», «Sin fallas en los últimos 90 días». |
| Ficha con FDT00314 | Tarjeta con suscripción ConnectPro. |
| Ficha sin serie | Sin tarjeta. |
| Panel › Hoy | Celda «Equipos Cat · 2 sin reportar», enlaza a `/mantencion/equipos`. |
| Combustibles › Fuentes | Telemetría: «Equipos sin reportar · 2», bajo «Sincronización diaria». |
| Consola | Sin errores. |

Defecto visto y corregido: la fecha de la última falla se partía entre renglones («18-» / «11-2026»); 802101d1a.

Capturas en `qa/reports/2026-12-03-visionlink-fallas-estado/`.

## Checks

- `npm run typecheck`: OK. `eslint` sobre los archivos cambiados: OK.
- Suites tocadas: 47 archivos / 574 tests (rápidos) y 7 archivos / 85 tests (PGlite), en verde tras ajustar 2 expectativas al formato a segundos.
- No se corrió la suite completa ni E2E (verificación proporcional).

## Notas para el deploy

- Migración 0413 (dos tablas nuevas). Sin `db:sync-rbac`, sin backfill aparte: la primera corrida horaria de `fuel-visionlink-hourly` baja 24 meses de fallas (~9 llamadas, segundos).
- Timeout del runner para `fuel-visionlink-hourly` subió a 5 min.

## Revisión final (Opus) y correcciones

Sin hallazgos altos. Corregidos (commits 286736ee6…238089970):

- **M1** Huecos de fallas: el rango se mide desde la última falla nueva vista (`max(first_seen_at)`), así un corte de N días se recupera solo; una ventana rechazada deja el paso de salud en `partial` (salvo la más antigua con 400, tope de 24 meses). Script manual `npm run db:backfill-visionlink-faults -- --from=YYYY-MM-DD`.
- **M2** Una foto de VisionLink de más de 6 h no afirma «sin reportar» (ficha, Panel, Fuentes); la tarjeta dice «Datos de VisionLink sin actualizar desde …».
- **B1** Llave por instante normalizado; `occurrences` y `received_at` nunca retroceden (`greatest`). La composición de la llave se mantuvo: contra la API real, 801 fallas crudas = 801 llaves nuestras; la llave sugerida por Cat (serie + recepción + ocurrencia) habría fundido 28.
- **B2** Checksum de 0413 registrado.
- **B3/A1** La celda «Equipos Cat» lleva a `/mantencion/equipos?telemetria=alerta` (filtro nuevo, chip removible «Telemetría Cat: con alerta»; el Excel lo respeta).
- **B4** El paso de salud corre aunque los tramos estén tomados o fallen.
- **B5** La tarjeta deduplica grupos por su llave cruda.
- Catálogo de integraciones vigila `fuel-visionlink-health` (3 h).

Reverificación: `visionlink_faults` vaciada y recargada en `bodega_dev` y en la base E2E (2.961 / 2.960 fallas, 0 ventanas fallidas; segunda corrida 0 insertadas, sin duplicados). Navegador: la celda del Panel lleva a la lista filtrada con exactamente los 2 equipos que cuenta (CR-35 y KA-81) y el chip a la vista (`equipos-filtrados.png`); sin errores de consola. Typecheck OK; suites tocadas en verde (3652 rápidos, 120 PGlite).

## Riesgos y límites conocidos

- Con la sincronización encendida pero sin fallas nuevas en toda la flota durante N días, cada corrida horaria pide N+2 días (tope 729, ≤ 9 ventanas): idempotente y barato, pero crece con la quietud.
- La celda «Equipos Cat» puede llevar la franja del Panel a 5 celdas (A1 habla de 4 tiles); sólo aparece cuando hay algo que atender, es texto y lleva a su subconjunto.
- Una serie que sale de la suscripción conserva su última foto; tras 6 h sin actualizarse deja de contarse como «sin reportar».
- Descripciones de fallas en inglés (la API no acepta `language=es`).
