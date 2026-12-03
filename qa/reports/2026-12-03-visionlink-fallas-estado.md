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

## Riesgos y límites conocidos

- Si en la primera corrida falla una ventana intermedia por timeout o 5xx, ese tramo no se rellena solo (desde la 2.ª corrida se piden 2 días). Queda en `failedWindows` y en el log; se rellena con `syncVisionLinkHealth(creds, { from })`.
- Con la sincronización encendida pero el paso de salud fallando de forma sostenida, la foto envejece y Fuentes/Panel mostrarían todos los equipos «sin reportar».
- La celda «Equipos Cat» puede llevar la franja del Panel a 5 celdas (A1 habla de 4 tiles); sólo aparece cuando hay algo que atender y es texto, no un tile numérico.
- Descripciones de fallas en inglés (la API no acepta `language=es`).
