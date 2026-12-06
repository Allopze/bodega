# Datos de la auditoría UI/UX 2026-12-03

Respaldo de la evidencia que cita `AUDITORIA_UI_UX_2026-12-03.md` (en la raíz del repo).

- `crawl.ndjson`: un registro JSON por rol × viewport × ruta (estado, URL final, métricas de página, axe, consola, peticiones fallidas). Un mismo combo puede aparecer varias veces (intentos fallidos); la cobertura usa el último registro válido. Un correo real de la copia de producción fue sustituido por `<correo-redactado>`.
- `aggregate.json`, `strips.json`, `routes.tsv`, `resolved-routes.json`: agregados, medición de pestañas, mapa de rutas y rutas dinámicas resueltas.
- `scn/`, `grf/`: listas y cálculos que cita el informe (`table-nomobile.txt`, `handcards-ast.txt`, `cvd.mjs`, `debt.mjs`…).
- `scripts/`: rastreador, sondas, agregador y generador del informe. Usan rutas absolutas del scratchpad de la sesión (`SP = /tmp/claude-1000/s/959155867736/scratchpad`) y un servidor en `127.0.0.1:3180`: hay que ajustarlas para volver a correrlos.
- `agentes/`: hallazgos de cada agente de lectura (`<ÁREA>.md`, `*-cobertura.tsv`), `merge-map.json` (cómo se agruparon), `uid-map.json` (ID del agente → UIUX-NN) y `plan.md`.
- `../shots/` y los `.png` de esta carpeta: capturas.

Fuera de este respaldo, a propósito: `login-roles.mjs`, `run-dev.sh` y los `auth-*.json` (credenciales y entorno), y los volcados completos de código de `scn/`.

Contiene datos de una copia de producción (nombres, folios, patentes). Está bajo `/qa/**`, que `.gitignore` ignora: no la confirmes con `git add -f` sin revisarla.
