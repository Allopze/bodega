# VisionLink: fallas y estado de los equipos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Traer de la API VisionLink los códigos de falla (Faults History) y la foto actual de cada equipo (Asset Summary), guardarlos y mostrarlos en la hoja de vida del equipo, en el Panel de Mantención y en Combustibles › Fuentes.

**Architecture:** Dos funciones nuevas en el cliente existente (`lib/integrations/visionlink/visionlink-client.ts`), dos tablas nuevas indexadas por número de serie (el vehículo se resuelve al leer, cruzando con `fuel_vehicles.serial_number`, igual que el sync diario), un sync `syncVisionLinkHealth` que corre como paso aislado dentro del cron horario existente `fuel-visionlink-hourly` y se autocarga el histórico la primera vez. Lectura en un servicio de Mantención que alimenta una tarjeta en la ficha y un contador en el Panel.

**Tech Stack:** Next.js 16 (App Router, server components), Drizzle + Postgres, Vitest (rápidos y PGlite).

**Spec:** este documento. Evidencia: sondeo real del 2026-12-03 (script y respuesta en `/tmp/claude-1000/s/166952975720/scratchpad/vl-probe.mjs` y `vl-probe.json`, efímeros) y guía de Cat `docs/VisionLink/VisionLink_APIs_Developer_Guide.pdf` (gitignored).

## Contexto (lo que devolvió la API real)

- **Asset Summary** (`GET https://services.cat.com/catDigital/assetSummary/v1/assets`, sin filtros, clave `assetSummaries`): 6 equipos. Llegan `equipmentHeader`, `subscription` (`Performance`/`ConnectPro`), `assetStatus` (`Asset Off`, `No Status Reported`…), `deviceStatus` (`Reporting`/`Not Reporting`), `deviceInfo.deviceType`, `hourMeter{value,lastReportedTime}`, `odometerInKilometer{value,lastReportedTime}`, `lastKnownLocation{latitude,longitude,address,lastReportedTimeUtc}`, `lastKnownFuelLevelPercent{value,lastReportedTime}`, `lifetimeFuelLiters{value,lastReportedTime}`, `batteryVoltageVolts{value,…}`. Vienen vacíos: `defRemainingPercent`, `fuelTankCapacityLiters`, `geofences`.
- **Faults History** (`GET https://services.cat.com/catDigital/faultsHistory/v1/faults`, clave `faults`, `startTime`/`endTime` ISO con `Z`, máx. 3 meses por consulta, 24 meses hacia atrás): 801 fallas en 90 días. Cada una: `equipmentHeader`, `faultBlock{severity, faultType, faultDescription, sourceDescription, mid, cid, eid, fmi, spn, faultOccurredTime, faultReceivedTime, occurrences}`, `dataLinkType`, `hourMeter`, `odometerInKilometer`, `location{latitude,longitude,address}` (699/801). `language=es` → 400 «Language not supported»: **no enviar `language`**; las descripciones quedan en inglés.
- CR-53 (W8K01206) `Not Reporting` desde 2026-08-27. CR-52 con 431 «Low Intake Manifold Pressure». TO-37: horómetro 709 h con 323.000 L de vida (dato a mostrar tal cual, sin corregir).

## Global Constraints

- Sólo lectura contra VisionLink; nunca registrar token, credenciales ni cuerpos de respuesta en logs (patrón de `VisionLinkClientError`).
- Respuesta 401/403 limpia el token en caché; 429 → `VISIONLINK_RATE_LIMITED`; paginación con `responseMetadata.nextCursor`, tope `MAX_PAGES` (50) → `VISIONLINK_TRUNCATED`.
- Migración sólo con `npm run db:generate` (nunca editar journal ni `.sql` generado); luego `db:generate` debe decir «No schema changes».
- Fechas: «hoy» con `todayInChile()`; mostrar con `formatDate`/`formatDateTime` de `@/lib/utils`. Nunca `toLocaleDateString`.
- Etiquetas de gravedad: `High`→«Alta», `Medium`→«Media», `Low`→«Baja», otro→texto original. Tipo: `Event`→«Evento», `Diagnostic`→«Diagnóstico».
- Equipo «sin reportar»: `deviceStatus !== "Reporting"` **o** la última señal (máximo de `hourMeter.lastReportedTime` y `lastKnownLocation.lastReportedTimeUtc`) tiene más de **3 días** (`VISIONLINK_STALE_DAYS = 3`).
- Falla «que se repite»: un mismo código (`mid|cid|eid|fmi|spn` + descripción) con **≥ 20 filas en los últimos 7 días** (`VISIONLINK_REPEAT_THRESHOLD = 20`, `VISIONLINK_ALERT_WINDOW_DAYS = 7`).
- Sin permisos nuevos: la tarjeta la ve quien abre la pestaña Mantención de la ficha; el contador del Panel respeta `equipmentScope(viewer)`.
- Sin correos ni notificaciones push (ver volumen de correos): el aviso es visual.
- Fuera de alcance (YAGNI): Fence History (no hay geocercas), Asset Operation Feeds (redundante), AdBlue (no llega), km de Utilization, cruce de % de estanque con cargas, traducción de descripciones.

## Review Focus

1. **Falla repetida entre corridas:** la misma falla vuelve cada hora (ventana de 2 días) → no debe duplicarse; si cambia `occurrences` o `faultReceivedTime`, se actualiza la fila. Test en Task 3.
2. **Serie sin vehículo o vehículo vinculado después:** fallas de una serie sin `fuel_vehicles.serial_number` se guardan igual y aparecen en la ficha apenas se carga la serie (cruce al leer, mayúsculas/espacios normalizados). Test en Task 4.
3. **Primera corrida con tabla vacía:** carga 24 meses en ventanas de ≤ 89 días; un 400 en la ventana más antigua (fuera del tope de 24 meses) no debe tumbar las demás ni marcar la corrida como fallida. Test en Task 3.
4. **Campos ausentes en Asset Summary** (`lastKnownLocation` sin `address`, `hourMeter` null, objeto anidado sin `value`): se guarda `null`, nunca 0, y la tarjeta dice «Sin dato». Tests en Task 1 y Task 5.
5. **Falla del paso de salud no tumba los tramos por hora:** si Faults o Summary fallan, el cron horario conserva su resultado y reporta `partial`. Test en Task 3.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `lib/integrations/visionlink/visionlink-client.ts` (modificar) | `fetchVisionLinkFaults`, `fetchVisionLinkAssetSummaries` y sus tipos; extraer helper de paginación por cursor compartido con Utilization |
| `db/schema/visionlink.ts` (crear) + export en `db/schema/index.ts` | Tablas `visionlink_faults` y `visionlink_asset_status` |
| `db/migrations/0413_*.sql` (generada) | Migración |
| `lib/integrations/visionlink/visionlink-health.ts` (crear) | Normalización pura: respuesta → filas, llave de falla, etiquetas, «sin reportar» |
| `lib/integrations/visionlink/visionlink-health-sync.ts` (crear) | `syncVisionLinkHealth`: escribe ambas tablas, autocarga histórica |
| `app/api/cron/fuel-visionlink-hourly/route.ts` (modificar) | Paso aislado de salud tras los tramos |
| `lib/services/mantencion/equipment-telematics.ts` (crear) | Lectura para ficha y Panel |
| `components/mantencion/jefatura/equipos/equipment-telematics-card.tsx` (crear) | Tarjeta «Telemetría Cat» |
| `app/(app)/flota/[id]/mantencion/page.tsx`, `equipment-detail-types.ts`, `equipment-detail-view.tsx` (modificar) | Cablear la tarjeta |
| `components/mantencion/jefatura/panel/panel-today.tsx`, `app/(app)/mantencion/panel/hoy-tab.tsx` (modificar) | Celda «Equipos Cat con alerta» |
| `lib/combustibles/sources-status.ts` (modificar) | Línea «Equipos sin reportar» en la fuente Telemetría |
| `tests/pglite-files.ts` (modificar) | Registrar los tests PGlite nuevos |

---

### Task 1: Cliente — Faults y Asset Summary

**Files:**
- Modify: `lib/integrations/visionlink/visionlink-client.ts`
- Test: `lib/integrations/visionlink/visionlink-client.test.ts`

**Interfaces:**
- Produces:
  - `const FAULTS_URL = "https://services.cat.com/catDigital/faultsHistory/v1/faults"`, `const ASSET_SUMMARY_URL = "https://services.cat.com/catDigital/assetSummary/v1/assets"`
  - `interface VisionLinkTimedValue<T = number> { value?: T | null; lastReportedTime?: string | null; lastReportedTimeUtc?: string | null }`
  - `interface VisionLinkAssetSummary { equipmentHeader?: VisionLinkEquipmentHeader | null; subscription?: string | null; assetStatus?: string | null; deviceStatus?: string | null; deviceInfo?: { deviceType?: string | null } | null; hourMeter?: VisionLinkTimedValue | null; odometerInKilometer?: VisionLinkTimedValue | null; lastKnownLocation?: { latitude?: number | null; longitude?: number | null; address?: string | null; lastReportedTimeUtc?: string | null } | null; lastKnownFuelLevelPercent?: VisionLinkTimedValue | null; lifetimeFuelLiters?: VisionLinkTimedValue | null; batteryVoltageVolts?: VisionLinkTimedValue | null }`
  - `interface VisionLinkFault { equipmentHeader?: VisionLinkEquipmentHeader | null; faultBlock?: { severity?: string | null; faultType?: string | null; faultDescription?: string | null; sourceDescription?: string | null; mid?: number | null; cid?: number | null; eid?: number | null; fmi?: number | null; spn?: number | null; faultOccurredTime?: string | null; faultReceivedTime?: string | null; occurrences?: number | null } | null; hourMeter?: number | null; odometerInKilometer?: number | null; location?: { latitude?: number | null; longitude?: number | null; address?: string | null } | null }`
  - `fetchVisionLinkAssetSummaries(credentials: VisionLinkCredentials, options?: { fetchImpl?: FetchLike; now?: () => number }): Promise<VisionLinkAssetSummary[]>`
  - `fetchVisionLinkFaults(credentials: VisionLinkCredentials, range: { startTime: string; endTime: string }, options?: { fetchImpl?: FetchLike; now?: () => number }): Promise<VisionLinkFault[]>` — `startTime`/`endTime` ISO UTC con `Z`; no envía `language`.

- [ ] **Step 1: Tests que fallan** (mismo estilo de `fetchImpl` simulado del archivo):
  - `fetchVisionLinkAssetSummaries sigue nextCursor y junta las dos páginas` → 2 respuestas, devuelve 2 equipos, la 2.ª URL lleva `cursor=`.
  - `fetchVisionLinkAssetSummaries rechaza un cuerpo sin assetSummaries` → `VISIONLINK_BAD_RESPONSE`.
  - `fetchVisionLinkFaults manda startTime y endTime y no manda language` → `url.searchParams.get("language") === null`.
  - `fetchVisionLinkFaults: 401 limpia el token y lanza VISIONLINK_AUTH_FAILED` → la siguiente llamada vuelve a pedir token.
  - `fetchVisionLinkFaults: cursor que no termina lanza VISIONLINK_TRUNCATED` (51 páginas con cursor).
- [ ] **Step 2:** `npx vitest run lib/integrations/visionlink/visionlink-client.test.ts` → FAIL (funciones no exportadas).
- [ ] **Step 3:** Extraer `async function fetchCursorPages<T>(fetchImpl, token, url: URL, key: string): Promise<T[]>` con el manejo de estados existente; lanzar `VISIONLINK_TRUNCATED` si llega a `MAX_PAGES` con cursor pendiente (Utilization hoy corta en silencio: mantener su comportamiento actual no se toca, sólo las dos nuevas usan el helper). Implementar ambas funciones sobre él.
- [ ] **Step 4:** Mismo comando → PASS (incluidos los tests previos del archivo).
- [ ] **Step 5:** Commit `feat(visionlink): cliente de fallas y estado del equipo`.

### Task 2: Esquema y migración

**Files:**
- Create: `db/schema/visionlink.ts`; Modify: `db/schema/index.ts`
- Generate: `db/migrations/0413_*.sql` + journal (sólo `npm run db:generate`)

**Interfaces:**
- Produces:
  - `visionlinkFaults` = tabla `visionlink_faults`: `id text pk`, `fault_key text not null unique`, `serial_number text not null` (mayúsculas), `make text not null`, `equipment_name text`, `model text`, `occurred_at timestamptz not null`, `received_at timestamptz`, `severity text`, `fault_type text`, `description text not null default ''`, `source_description text`, `mid/cid/eid/fmi/spn integer`, `occurrences integer`, `hour_meter double precision`, `odometer_km double precision`, `latitude/longitude double precision`, `address text`, `first_seen_at timestamptz not null default now()`, `updated_at timestamptz not null default now()`. Índice `(serial_number, occurred_at desc)`.
  - `visionlinkAssetStatus` = tabla `visionlink_asset_status`: `serial_number text pk`, `make`, `equipment_name`, `model`, `subscription`, `asset_status`, `device_status`, `device_type`, `hour_meter double precision`, `hour_meter_at timestamptz`, `odometer_km double precision`, `odometer_at timestamptz`, `latitude`, `longitude`, `address`, `location_at timestamptz`, `fuel_level_pct double precision`, `fuel_level_at timestamptz`, `lifetime_fuel_liters double precision`, `battery_volts double precision`, `fetched_at timestamptz not null`.
  - Timestamps con `mode: "string"` como `fleet-shifts.ts`.

- [ ] **Step 1:** Escribir el esquema con un comentario de cabecera (por qué la llave es la serie y no el vehículo: el vínculo puede cargarse después).
- [ ] **Step 2:** `npm run db:generate` → crea `0413_*.sql`; revisar que sólo cree las dos tablas e índices.
- [ ] **Step 3:** `npm run db:generate` otra vez → «No schema changes». `npm run db:verify-migrations` → OK.
- [ ] **Step 4:** `npx vitest run --config vitest.pglite.config.ts db/schema-consistency.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(visionlink): tablas de fallas y estado del equipo (0413)`.

### Task 3: Sync de salud y paso en el cron horario

**Files:**
- Create: `lib/integrations/visionlink/visionlink-health.ts`, `lib/integrations/visionlink/visionlink-health-sync.ts`
- Modify: `app/api/cron/fuel-visionlink-hourly/route.ts`, `tests/pglite-files.ts`
- Test: `lib/integrations/visionlink/visionlink-health.test.ts`, `lib/integrations/visionlink/visionlink-health-sync-pglite.test.ts`, `app/api/cron/fuel-visionlink-hourly/route.test.ts` (crear, calcando `fuel-visionlink-sync/route.test.ts`)

**Interfaces:**
- Consumes: Task 1 (`fetchVisionLinkFaults`, `fetchVisionLinkAssetSummaries`), Task 2 (tablas), `splitRange` de `visionlink-sync.ts`.
- Produces (en `visionlink-health.ts`):
  - `VISIONLINK_STALE_DAYS = 3`, `VISIONLINK_REPEAT_THRESHOLD = 20`, `VISIONLINK_ALERT_WINDOW_DAYS = 7`, `FAULTS_LOOKBACK_DAYS = 2`, `FAULTS_HISTORY_DAYS = 729`
  - `faultKey(f: VisionLinkFault): string | null` → `` `${MAKE}|${SERIAL}|${faultOccurredTime}|${faultType}|${mid}|${cid}|${eid}|${fmi}|${spn}` ``; `null` sin serie u `occurredTime`.
  - `faultToRow(f: VisionLinkFault): typeof visionlinkFaults.$inferInsert | null`
  - `summaryToRow(s: VisionLinkAssetSummary, fetchedAt: string): typeof visionlinkAssetStatus.$inferInsert | null` — números no finitos o ausentes → `null`.
  - `severityLabel(s: string | null): string`, `faultTypeLabel(t: string | null): string`
  - `isNotReporting(status: { deviceStatus: string | null; hourMeterAt: string | null; locationAt: string | null }, now: Date): boolean`
- Produces (en `visionlink-health-sync.ts`):
  - `interface SyncVisionLinkHealthResult { summaries: number; faultsFrom: string; faultsTo: string; faultsInserted: number; faultsUpdated: number; failedWindows: Array<{ from: string; to: string; code: string }> }`
  - `syncVisionLinkHealth(credentials: VisionLinkCredentials, options?: { from?: string; to?: string; fetchImpl?: typeof fetch; now?: () => Date }): Promise<SyncVisionLinkHealthResult>`
  - Rango de fallas: `from` explícito; si no, tabla vacía → hoy − `FAULTS_HISTORY_DAYS`; si no, hoy − `FAULTS_LOOKBACK_DAYS`. `to` = ahora. Ventanas con `splitRange` (≤ 89 días), de la más nueva a la más antigua; una ventana que falla se anota en `failedWindows` y se sigue. Upsert por `fault_key` actualizando `received_at`, `occurrences`, `updated_at`. Summary: upsert por `serial_number`. Si Summary lanza, se propaga (corrida fallida); si fallan todas las ventanas de fallas, también.

- [ ] **Step 1: Tests puros que fallan** (`visionlink-health.test.ts`):
  - `faultKey es estable y distingue fmi` → dos fallas iguales salvo `fmi` dan llaves distintas; misma falla dos veces, misma llave.
  - `summaryToRow deja null lo ausente, nunca 0` → `hourMeter: null`, `lastKnownLocation: {}` → `hour_meter === null`, `address === null`.
  - `severityLabel` → `High`→`Alta`, `Medium`→`Media`, `Low`→`Baja`, `Crítica`→`Crítica`.
  - `isNotReporting` → `Not Reporting` → true; `Reporting` con señal de hace 4 días → true; con señal de hace 1 día → false.
- [ ] **Step 2:** `npx vitest run lib/integrations/visionlink/visionlink-health.test.ts` → FAIL.
- [ ] **Step 3:** Implementar `visionlink-health.ts`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Tests PGlite que fallan** (`visionlink-health-sync-pglite.test.ts`, registrar en `tests/pglite-files.ts`):
  - `la misma falla en dos corridas queda una sola fila y toma las occurrences nuevas`.
  - `tabla vacía pide 24 meses en ventanas de ≤ 89 días` → la primera `startTime` ≥ hoy − 729 días y todas las ventanas ≤ 89 días.
  - `una ventana con 400 no tumba las otras` → `failedWindows.length === 1`, las demás guardadas.
  - `con fallas guardadas pide sólo los últimos 2 días`.
  - `summary reescribe la fila del equipo por serie`.
- [ ] **Step 6:** `npx vitest run --config vitest.pglite.config.ts lib/integrations/visionlink/visionlink-health-sync-pglite.test.ts` → FAIL.
- [ ] **Step 7:** Implementar `visionlink-health-sync.ts`.
- [ ] **Step 8:** PASS.
- [ ] **Step 9: Cron.** En `fuel-visionlink-hourly/route.ts`, tras `syncVisionLinkHourly`, un `runHealthStep(config)` calcado de `runHourlyStep` del cron diario: `withCronLock("fuel-visionlink-health", …)`, errores → `{ errorCode }`. Conteo: una unidad más; si el paso falla, `failed + 1` (resultado `partial` con tramos sanos). Respuesta: `{ ...outcome, health }`. Subir `maxDuration` a 300 y el `timeoutMs` de `fuel-visionlink-hourly` en `scripts/cron-runner.mjs` a 5 min (la primera corrida baja 24 meses).
- [ ] **Step 10: Tests de ruta** (`route.test.ts` nuevo): `paso de salud que falla deja la respuesta en partial y conserva los tramos`; `sin credenciales responde disabled sin llamar al sync de salud`. Ajustar `scripts/__tests__/cron-runner.test.ts` si fija el timeout.
- [ ] **Step 11:** `npx vitest run app/api/cron/fuel-visionlink-hourly scripts/__tests__/cron-runner.test.ts` → PASS.
- [ ] **Step 12:** Commit `feat(visionlink): sincroniza fallas y estado del equipo cada hora`.

### Task 4: Lectura para ficha y Panel

**Files:**
- Create: `lib/services/mantencion/equipment-telematics.ts`
- Test: `lib/__tests__/equipment-telematics-pglite.test.ts` (registrar en `tests/pglite-files.ts`)

**Interfaces:**
- Consumes: Task 2 tablas; Task 3 `isNotReporting`, `severityLabel`, `faultTypeLabel`, constantes.
- Produces:
  - `interface EquipmentTelematics { serialNumber: string; subscription: string | null; notReporting: boolean; lastSignalAt: string | null; hourMeter: number | null; hourMeterAt: string | null; fuelLevelPct: number | null; fuelLevelAt: string | null; address: string | null; locationAt: string | null; lifetimeFuelLiters: number | null; faults: EquipmentFaultGroup[]; highCount7d: number; repeating: EquipmentFaultGroup[] }`
  - `interface EquipmentFaultGroup { code: string /* "MID 263 · EID 1045" o "SPN x · FMI y" */; description: string; severity: string /* ya en español */; type: string; rows: number; rows7d: number; lastAt: string }`
  - `loadEquipmentTelematics(vehicleId: string, now?: Date): Promise<EquipmentTelematics | null>` — `null` si el vehículo no tiene serie o no hay fila de estado ni fallas. Agrupa las fallas de los últimos **90 días** por código + descripción, ordenadas por `lastAt` desc, máximo 15 grupos.
  - `countTelematicsAlerts(scope: ReturnType<typeof equipmentScope>, now?: Date): Promise<{ notReporting: number; withAlerts: number }>` — `withAlerts` = equipos distintos con falla `High` en 7 días o un grupo con `rows7d ≥ VISIONLINK_REPEAT_THRESHOLD`. Equipos retirados fuera. Cruce: `upper(trim(fuel_vehicles.serial_number)) = visionlink_*.serial_number`.

- [ ] **Step 1: Tests que fallan:**
  - `cruza por serie con mayúsculas y espacios` → vehículo con serie `" m5k05234 "` encuentra las fallas de `M5K05234`.
  - `vehículo sin serie devuelve null`.
  - `agrupa por código y cuenta las de 7 días` → 25 filas del mismo código en 5 días → `repeating.length === 1`, `rows7d === 25`.
  - `countTelematicsAlerts respeta el alcance de faenas` → equipo de otra faena no cuenta.
  - `equipo Not Reporting cuenta en notReporting`.
- [ ] **Step 2:** `npx vitest run --config vitest.pglite.config.ts lib/__tests__/equipment-telematics-pglite.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. Antes de escribir el filtro de alcance, leer cómo lo aplica `loadFleet` (`lib/services/mantencion/fleet.ts`) y reutilizarlo; no inventar otro.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(mantencion): lectura de fallas y estado Cat por equipo`.

### Task 5: Tarjeta «Telemetría Cat» en la ficha

**Files:**
- Create: `components/mantencion/jefatura/equipos/equipment-telematics-card.tsx`
- Modify: `equipment-detail-types.ts` (campo `telematics?: EquipmentTelematics | null`), `equipment-detail-view.tsx` (dibujarla junto a `EquipmentStatusCard`), `app/(app)/flota/[id]/mantencion/page.tsx` (cargar con `loadEquipmentTelematics(id)` en el `Promise.all`, con `.catch(() => null)` y `logger.warn`: la ficha no cae si falla)
- Test: `components/mantencion/jefatura/equipos/equipment-telematics-card.test.tsx`

**Interfaces:**
- Consumes: `EquipmentTelematics` de Task 4.
- Produces: `EquipmentTelematicsCard({ data }: { data: EquipmentTelematics }): JSX.Element`.

Contenido (densidad de `app/(app)/AGENTS.md`; reutilizar `Card`/`Badge`/`Callout` de `components/ui`, revisar `components/AGENTS.md` antes):
- Encabezado «Telemetría Cat» + suscripción.
- Si `notReporting`: `Callout` de advertencia «Sin reportar desde {formatDate(lastSignalAt)}».
- Tira compacta: Horómetro Cat ({formatNumber} h · fecha), Estanque ({n} % · fecha), Última ubicación (dirección · fecha). Ausente → «Sin dato».
- Lista de grupos de falla: gravedad (badge), descripción (inglés, tal cual), código en texto secundario, «{rows} registros · última {formatDateTime(lastAt)}». Grupos de `repeating` marcados «Se repite». Sin fallas en 90 días: «Sin fallas en los últimos 90 días».

- [ ] **Step 1: Tests que fallan:**
  - `muestra el aviso de sin reportar con la fecha`.
  - `dato ausente se lee Sin dato, no 0` (`fuelLevelPct: null`).
  - `marca Se repite en el grupo repetido`.
  - `sin fallas muestra el texto vacío`.
- [ ] **Step 2:** `npx vitest run components/mantencion/jefatura/equipos/equipment-telematics-card.test.tsx` → FAIL.
- [ ] **Step 3:** Implementar la tarjeta y cablearla en tipos, vista y página. Vehículo sin telemetría (`null`): no se dibuja nada.
- [ ] **Step 4:** Mismo comando + `npx vitest run components/mantencion/jefatura/equipos/equipment-detail-view.test.tsx` → PASS.
- [ ] **Step 5:** Commit `feat(mantencion): tarjeta de telemetría Cat en la hoja de vida`.

### Task 6: Aviso en el Panel y en Fuentes

**Files:**
- Modify: `app/(app)/mantencion/panel/hoy-tab.tsx`, `components/mantencion/jefatura/panel/panel-today.tsx`, `lib/combustibles/sources-status.ts`
- Test: `app/(app)/mantencion/panel/page-hoy.test.tsx` (agregar casos), test existente de `sources-status` (`lib/__tests__/fuel-sources-status-pglite.test.ts`)

**Interfaces:**
- Consumes: `countTelematicsAlerts` (Task 4).
- Produces: prop nueva `catAlerts: { notReporting: number; withAlerts: number } | null` en `PanelToday`.

- [ ] **Step 1: Tests que fallan:**
  - Panel: `con 1 equipo con alerta y 1 sin reportar muestra la celda «Equipos Cat» con ambos números`; `con 0 y 0 no dibuja la celda`; `catAlerts null (falló la carga) no dibuja la celda`.
  - Fuentes: `la fuente Telemetría lista «Equipos sin reportar: 1» cuando hay uno`.
- [ ] **Step 2:** Correr ambos → FAIL.
- [ ] **Step 3:** En `hoy-tab.tsx` cargar `countTelematicsAlerts(equipmentScope(viewer))` con el `track(...)` existente (degrada sin tumbar). En `PanelToday` agregar la celda con la misma forma que las demás; enlaza a `/mantencion/equipos` (sin filtro nuevo: YAGNI). En `sources-status.ts`, junto a «Sincronización diaria», una fila `{ label: "Equipos sin reportar", value }` contando `visionlink_asset_status` con `isNotReporting` (sólo si hay alguno).
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(mantencion): aviso de equipos Cat con fallas o sin reportar`.

### Task 7: Verificación

- [ ] **Step 1:** `npm run typecheck` y `npm run lint` → sin errores.
- [ ] **Step 2:** Tests tocados (no la suite completa, ver verificación proporcional): los comandos de Tasks 1–6.
- [ ] **Step 3:** Contra `bodega_dev` en `next dev :3002` con las credenciales de `.env.local`: `npm run db:migrate`, disparar una vez `syncVisionLinkHealth` (script de una línea con `tsx`, no commitear) y confirmar en la base 6 filas en `visionlink_asset_status` y ~800+ en `visionlink_faults` (24 meses: más).
- [ ] **Step 4:** Navegador (Playwright): ficha Mantención de CR-52 muestra la tarjeta con «Low Intake Manifold Pressure» marcada «Se repite»; CR-53 muestra «Sin reportar desde 27-08-2026»; un vehículo sin serie no muestra tarjeta; Panel › Hoy muestra la celda; sin errores de consola. Capturas a `qa/reports/2026-12-03-visionlink-fallas-estado.md`.
- [ ] **Step 5:** Nota de deploy en el informe: migración 0413 (sin `db:sync-rbac`, sin backfill aparte: la primera corrida horaria baja los 24 meses).
