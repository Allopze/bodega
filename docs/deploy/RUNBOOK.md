# Runbook de operación

Qué mirar cuando algo se cae, en qué orden, y qué NO hacer. Los respaldos y la
restauración viven en [RESPALDOS_Y_RESTAURACION.md](RESPALDOS_Y_RESTAURACION.md) y no se
repiten acá: este documento cubre detección, diagnóstico y recuperación de un incidente.

## Señales

| Señal | Dónde | Qué significa |
|---|---|---|
| `GET /api/health` | `app/api/health/route.ts` | 503 si Postgres no responde, el volumen no es escribible o el disco está bajo el umbral. Es la misma medición que muestra `/admin/modulos` (`lib/services/platform-health.ts`). **Desde la remediación de `SEC-001` el cuerpo público es sólo `{"status":"ok"|"error"}`**: el detalle (base, volumen, disco) exige sesión con `admin:module_management`, o se mira en `/admin/modulos` |
| `HEALTHCHECK` de Docker | `docker-compose.yml` | Pega a `/api/health` cada 30 s, 3 reintentos, 15 s de gracia al arranque. Un contenedor `unhealthy` ya falló tres veces seguidas |
| Sentry (`plataforma-chome-produccion`) | `sentry.server.config.ts`, `instrumentation.ts` (`onRequestError`), `lib/observability/sentry-client.ts` | Sólo errores: servidor (requests no capturados y todo `logger.error` que traiga un `Error`) y navegador (errores atrapados por los `error.tsx`). Servidor sin `SENTRY_DSN` (runtime) o navegador sin `NEXT_PUBLIC_SENTRY_DSN` (inlineado en el build: cambiarlo exige reconstruir la imagen) = no se reporta nada. El tag `digest` es el código que ve el usuario en la pantalla de error. Todo evento pasa por `lib/security/telemetry-scrub.ts`. Sin source maps: los stacks del navegador llegan minificados |
| Cobertura de snapshots operacionales | workflow `operational-snapshot-health` (diario, 04:35 UTC) | Los snapshots dejaron de generarse o quedaron incompletos |
| Verificación diaria de respaldo | ver RESPALDOS_Y_RESTAURACION.md § "Verificación diaria" | El snapshot del día no se produjo o no se pudo descifrar |

## Triage: de la alerta al servicio

Antes de tocar nada, ubicar la falla en una de tres capas. El orden importa: reiniciar la
app cuando el problema es la base sólo agrega un arranque fallido al historial.

1. **¿Responde la app?** `curl -sS -o /dev/null -w '%{http_code}' http://<host>/api/health`
   - Sin respuesta / conexión rechazada → el contenedor `app` no está arriba: `docker compose ps`, `docker compose logs --tail=200 app`.
   - `503` → la app está viva pero una dependencia no. El cuerpo de la respuesta dice cuál (base, volumen o disco). Seguir al punto correspondiente.
   - `200` → el problema no es de plataforma; es funcional. Ir a Sentry y al módulo afectado.
2. **¿Responde la base?** `docker compose exec db pg_isready`
   - Si la base está caída, la app queda en 503 por diseño y no hay que reiniciarla: se recupera sola cuando `db` vuelve.
3. **¿Hay disco?** `df -h` en el host, mirando el volumen de datos y el de respaldos.
   - El healthcheck avisa bajo 10% o bajo 1 GB libre. Un disco lleno también detiene los respaldos, así que se atienden los dos.

## Un deploy dejó la aplicación rota

El único camino de despliegue es `npm run deploy:prod` (`scripts/deploy-prod.sh`), que se
corre desde una copia limpia de `main`: chequeo de tipos → etiqueta `:prev` y `pg_dump` en
el servidor → build de la imagen acá → envío al servidor por capas → preflights →
`migrate` → pasos de datos → `sync-rbac` → recrear `app` y `cron` → smokes. El log marca
cada paso con `==>` y su duración; conviene identificar en cuál quedó. El workflow
`.github/workflows/deploy.yml` se borró el 2026-11-30: nunca completó un despliegue y
divergía de este script (otro directorio, sin pasos de datos ni migración).

- **Falló antes de `Recreating app container`**: producción sigue con la imagen anterior. Si falló `migrate`, el esquema quedó atrás y la imagen nueva no se usa; resolver la migración y repetir el deploy (`drizzle-kit migrate` es idempotente). El volcado previo queda en `backups/prod-<fecha>.dump` del servidor.
- **Falló `sync-rbac`**: el esquema está al día pero los permisos no. Síntoma típico: pantallas que responden 403 a quien debería entrar. Los permisos se derivan de los manifiestos de módulo, así que el paso se puede reejecutar solo (`docker compose run --rm sync-rbac`).
- **La imagen arrancó y falla**: el script revierte solo a `:prev` si falla una verificación posterior al reemplazo (salvo con el corte DTE `encrypted_only`). A mano: `docker tag <imagen>:prev <imagen>:latest` y recrear `app` y `cron`.
- **El envío por capas falló**: no es un fallo del deploy; el script lo avisa y reenvía la imagen entera con `docker save`. `SHIP_BY_LAYERS=0` lo salta de entrada.

> **Un rollback de imagen no revierte migraciones.** Si el deploy aplicó una migración
> destructiva, volver a la imagen anterior deja código viejo contra esquema nuevo. Ese
> caso se trata como restauración de base, no como rollback — ver
> [MIGRATION_BASELINE_CUTOVER.md](MIGRATION_BASELINE_CUTOVER.md) y el procedimiento de
> restauración.

## Servicios auxiliares

Corren bajo perfiles de compose y su caída **no** tumba la aplicación, pero sí degrada en
silencio; por eso conviene revisarlos cuando algo "dejó de actualizarse solo".

- `backup-scheduler` (perfil `backup`): respaldo diario a `BACKUP_HOUR` UTC, retención `RETENTION_DAYS` (30 por defecto), destino remoto opcional Cloudreve (se activa en Administración › Respaldos).
- `cron`: tareas programadas de la plataforma. Requiere `CRON_SECRET`. Los jobs GPS
  OnWay también requieren `FLEET_GPS_CRON_INTERNAL_SECRET`, y el de Copec
  `FUEL_CRON_INTERNAL_SECRET`; ambos distintos de `CRON_SECRET` y configurados en `app`
  y `cron`. Así se autentican las llamadas internas que no pasan por un proxy con IP
  confiable: sin ellos esos jobs responden 401 cada día. Es el **único
  scheduler** de los endpoints `/api/cron/*`: la lista de trabajos vive en
  `scripts/cron-runner.mjs` y el crontab se escribe desde `docker-compose.yml` (la paridad la
  verifica `lib/__tests__/deploy-workflow.test.ts`). No agendar el mismo endpoint en GitHub
  Actions: el workflow `prevention-inspection-programs.yml` se retiró el 2026-09-26 porque
  duplicaba la corrida del contenedor. `pdtp-evidence-gc` (diario, 04:30) corre **en modo de
  prueba** salvo `PDTP_EVIDENCE_GC_DELETE=true` en `app`: no borra nada y deja cada corrida
  con huérfanos en `audit_log` (`storage_orphan_sweep`). Sólo considera huérfano un archivo
  sin referencia y con **más de 24 horas** (mínimo fijo desde la revisión final del
  2026-09-27: en terreno se sube y se envía horas después; `olderThanMs` menor responde 400).
  Las respuestas del cron y de `POST /api/prevencion/pdtp/evidence/gc` traen conteos y una
  muestra de 20 nombres; la lista completa está en la fila de auditoría. Si un envío llega
  después de que el barrido borró su upload, falla con "ya no está en el almacenamiento" y
  hay que volver a subir el archivo. Cómo revisarlo y cuándo encender el
  borrado: `docs/deploy/DESPLIEGUE_PREVENCION_2026-09.md`, sección 8.
  `pdtp-evidence-integrity` (diario, 05:15) sólo observa: busca evidencia PDTP referenciada
  que falte en disco o cuyo sha256 ya no coincida. Responde `success` aunque encuentre
  pérdidas; la alerta es la línea `[pdtp/evidence-integrity]` con nivel `error` en el log de
  `app`, con conteos y hasta 20 rutas con su dueño. Lo perdido se recupera del
  `storage.tar.gz.gpg` nocturno mientras siga dentro de la retención.
  `prevention-incident-reminders` (cada hora) encadena, bajo el mismo candado, el barrido
  de reparación RE-20 (`reconcileIncidentRe20Obligations`, tanda T3/D4): crea las
  obligaciones 66-78 que falten de incidentes creados desde la activación del programa y
  reporta los hitos ya registrados con su fecha real, sólo si la obligación no tiene
  ejecución y el mes está abierto. Su resumen va en `re20Obligations` de la respuesta; una
  falla suya queda como `{ failed: true }` y en el log, sin tumbar los recordatorios.
- `migrate`, `sync-rbac`, `normalize-epp-skus`: `restart: "no"`, son de un solo tiro. Que estén detenidos es lo normal.
- `revert-pdtp-revoked-approvals` (tanda T3, PREV-B01-BACKFILL): de un solo tiro y **no** está
  en el deploy. Por defecto sólo imprime el reporte JSON de las aprobaciones que la revocación
  anterior al fix de B01 dejó vivas. Aplicar, tras revisar el reporte con Prevención y con
  respaldo previo: `docker compose run --rm revert-pdtp-revoked-approvals node
  scripts/revert-pdtp-revoked-approvals.mjs --apply --actor <userId>`. Omite y lista meses y
  programas cerrados, y declara el período ciego anterior al 03-09-2026.

> **Rollback de código tras las migraciones 0330–0333 de Prevención.** Volver a una imagen
> anterior a `prevencion/integracion-final` con el esquema ya migrado no es transparente: el
> borrado de programas y actividades falla por `RESTRICT` (0333), los "No aplica" en revisión
> quedan invisibles y los nuevos nacen sin revisión (0331), un año cerrado vuelve a aceptar
> registros (0330). Preferir corregir hacia adelante; si no se puede, ventana de congelamiento
> del PDTP según `DESPLIEGUE_PREVENCION_2026-09.md`, sección 4.

## Objetivos de servicio

**Pendiente de definición del dueño del servicio.** No hay SLO, RPO ni RTO comprometidos
en el repositorio, y ponerle cifras acá sin esa decisión sería inventarlas. Lo que sí está
determinado hoy por la configuración:

- La periodicidad del respaldo es diaria, así que la pérdida máxima de datos que la
  configuración actual admite es de **hasta 24 horas** (el intervalo entre snapshots). Es
  una consecuencia de `backup-scheduler`, no un compromiso acordado.
- El healthcheck detecta una caída dura en **hasta ~105 s** (15 s de gracia + 3 × 30 s).

Al fijar los objetivos, anotarlos acá junto con quién los aprobó y contra qué se miden.

## Gate E2E

La suite Playwright es el gate de release. **Pasa sólo con los 4 shards en verde**
(`.github/workflows/ci.yml`, job `e2e`, `strategy.matrix.shard: [1, 2, 3, 4]` y
`npx playwright test --shard=${{ matrix.shard }}/4`). Tres verdes y uno rojo no es "casi
verde": cada shard corre contra su PROPIO Postgres y su propio sembrado, así que el rojo
no se puede atribuir a contaminación del vecino — es el único que ejecutó ese recorrido.
`fail-fast: false` está puesto a propósito para ver los cuatro resultados, no para
tolerar uno.

Cómo reparte Playwright (`fullyParallel: false`, así que el grano es el archivo):

| Shard | Archivos | Escenarios | Qué concentra |
|---|---|---|---|
| 1/4 | 3 | 173 | `accessibility.spec.ts` y compañía: un archivo, muchos escenarios parametrizados por ruta |
| 2/4 | 30 | 184 | Adquisiciones, bodega, facturación, flota |
| 3/4 | 31 | 163 | **Los 15 specs del PDTP, completos** |
| 4/4 | 47 | 161 | El resto de Prevención (inspecciones, CPHS, MIPER, capacitación) |

Que la familia `pdtp-*` caiga entera en el shard 3 no es casualidad afortunada que
convenga romper: `pdtp-desvios`, `pdtp-cierre-mes` y `pdtp-asignacion-nominal` siembran
hojas y actividades propias y las borran en su `afterAll`, y sus cantidades están
calibradas para que `pdtp-reporte-gestion` siga viendo cero filas "En desviación" y
`pdtp-templates-exports` siga viendo una sola fila en `pdtp-sheet-e2e`. Con todos en el
mismo shard corren en serie contra la misma base y en orden alfabético, que es el orden
bajo el que se calibraron. **Si se agrega un spec `pdtp-*`, verificar que el reparto los
mantenga juntos** (`npx playwright test --shard=N/4 --list`).

Localmente el gate se corre completo y **dos veces seguidas**: una corrida verde aislada
no distingue un gate de una casualidad. No correr nada pesado en paralelo —Vitest, otra
build— porque la contención produce fallos que no son de la aplicación
(`VERIFICACION_AUDITORIA_2026-09-12.md` § "No hace falta optimizar la duración").

```bash
export TMPDIR=<un directorio con espacio>   # /tmp se llena con los artefactos de Chromium
npm run test:e2e        # levanta Postgres en Docker, siembra y compila
npm run test:e2e        # otra vez: el criterio son DOS corridas consecutivas sin fallos
```

## Qué no hacer

- No editar la base a mano para "destrabar" un deploy: el esquema lo gobiernan las migraciones y un cambio manual rompe `db:verify-migrations` en el deploy siguiente.
- No borrar el volumen de respaldos para liberar disco. Primero ampliar o mover el montaje (ver RESPALDOS § "Dónde quedan los archivos en el host").
- No desactivar el healthcheck para que un contenedor "se vea sano". Marca `unhealthy` porque una dependencia real no responde.
