# Plan · Hitos de la preventiva: la pendiente se hace siempre (UI-PAN-6)

Fecha: 2026-11-29. Estado: plan, nada implementado. Origen: hallazgo UI-PAN-6 de `AUDITORIA_UI_MANTENCION_2026-11-28.md` y la regla que decidió el usuario (la pendiente se hace siempre, hitos fijos, «Tocaba a los» = hito siguiente al que cubrió la anterior, sugerir siempre la pendiente marcada como atrasada, salto sólo por decisión de jefatura con motivo y `recordAudit`).

Términos que usa el plan (todos con la pauta cíclica 40.000 / 80.000 / 120.000 km, base 40.000, salvo que se diga otra):

- **Hito**: lectura nominal, múltiplo de la base de la pauta (40.000, 80.000, 120.000, 160.000…). Es un número guardado, no se deduce de la lectura.
- **Servicio de un hito**: el intervalo de la pauta que le corresponde. 160.000 → 40.000; 240.000 → 120.000. Ya existe sin código nuevo: `suggestInterval(intervalos, hito, cíclica).intervalValue`, siempre que se le pase un hito y no una lectura.
- **Cubierto**: hito que una preventiva dejó hecho. **Pendiente**: hito siguiente al mayor cubierto por las preventivas vigentes del equipo.
- **Salto**: jefatura hace el hito siguiente al pendiente para cubrir los dos (pendiente 80.000, hecha la de 120.000 a los 115.000).
- **Ancla**: la primera preventiva de un equipo sin anterior ni declarada; no hay pendiente contra qué compararla.
- **Por confirmar**: preventiva (o declarada) cuyo hito no se pudo fijar sin adivinar; la resuelve jefatura.

---

## 1. Diagnóstico con evidencia

Leído en el código de `main` (52442405c). No se consultó ninguna base de datos: cuántos registros de producción caen en cada caso de la tabla 1.3 es un dato que el plan mide con el dry-run del punto 3.6, no que supone.

### 1.1 Dónde se deduce el hito desde la lectura redondeada

| # | Dónde | Qué hace | Consecuencia |
|---|-------|----------|--------------|
| 1 | `lib/mantencion/schedule.ts:20-44`, línea 24 `const point = Math.max(base, Math.round(reading / base) * base)` | `suggestInterval` (regla 4). Redondea la lectura al múltiplo más cercano de la base y de ahí saca el intervalo (cíclico: líneas 25-35). | Origen del defecto. Más de medio intervalo tarde sube un hito; más de medio intervalo temprano baja uno. |
| 2 | `lib/mantencion/status.ts:55-57`, `:59`, `:65` | `equipmentStatus` (regla 6): `próxima = suggestInterval(intervalos, última.lectura, cíclica).point + base`; `nextIntervalValue` sale de esa próxima. Sólo mira `lastPreventive.reading`: ignora `lastPreventive.intervalValue`, también el `priorPreventiveInterval` declarado. | Aunque el mecánico haga la pendiente, la próxima salta si la lectura quedó pasada de medio intervalo. Estado, «Faltan», fecha estimada y `dueText` heredan el error. |
| 3 | `lib/mantencion/client/flow-validate.ts:106-108` (`analyzeLecture`, líneas 96-126), `flow-env.ts:29`, `flow-record.ts:65-73` | Sugerencia al registrar, en la PWA y en el PC (el PC importa el mismo `analyzeLecture`). `manual` = lo elegido ≠ lo sugerido. Se congela `suggestedIntervalValue` al salir de «Lectura» y viaja en el payload. Textos: `components/mantencion/app/pauta-box.tsx:37-42` y `components/mantencion/jefatura/ot/record/record-step-lectura.tsx:50-81` («Lectura X → toca la de Y»). | La app sugiere en silencio el hito siguiente (o el anterior) y no sabe qué cubrió la preventiva anterior. |
| 4 | `lib/services/mantencion/records-create-validate.ts:172-177`; guarda en `records-create.ts:304` | El servidor recalcula la sugerencia con la lectura (misma regla) y la guarda en `mant_records.suggested_interval_value`. `loadVehicleHistory` (`records-create-context.ts:119-144`) trae las preventivas firmadas (id, lectura, fecha, intervalo) pero no la declarada ni ningún hito. | El servidor no puede validar contra «lo que tocaba»: no tiene el dato. |
| 5 | `lib/mantencion/client/fleet-view.ts:94-102` | Con registros pendientes en la cola, el teléfono recalcula el estado con `equipmentStatus` (mismo redondeo). | El teléfono y el servidor coinciden en el error. |
| 6 | `lib/services/mantencion/fleet.ts:267-283` (estado) y `:295-303` (`gpsStatus`) | `loadFleet` es la fuente única del estado: toma `recentPreventives[0]` y la declarada (`newerPreventive`) y llama a `equipmentStatus`. | Un solo punto de entrada para el estado, bueno para corregir; hoy no lee hito alguno. |
| 7 | `lib/services/mantencion/catalog.ts:83-86` | El catálogo envía a los teléfonos `nextReading`, `remaining`, `nextIntervalValue`, `lastPreventive` ya calculados con el defecto (`CatalogEquipment`, `lib/mantencion/contracts.ts:494-516`). | El error llega calculado al teléfono; corregir el cliente no basta. |
| 8 | `lib/services/mantencion/looker/planning.ts:33` (`programmed`), `:36` (`frequency`), `:37` (`manual`), `:63` (`delta`); tonos en `planning-rules.ts:49-73` | Panel «¿Se hizo a tiempo?» y «Tocaba a los»: `programmed = suggestInterval(intervalos, última.lectura, cíclica).point`; `delta = programmed − real`. La nota de pantalla (`app/(app)/mantencion/panel/planificacion-tab.tsx:127`) y la del Excel (`export-planning.ts:86-87`) dicen «la próxima se calcula desde el punto que tocaba, aunque se haya hecho tarde»: describen la regla correcta, el código no la cumple. | El desvío nunca pasa de ±base/2 mientras el redondeo coincida con el hito; cuando no coincide, un atraso grande sale «antes» y en verde. |
| 9 | Excel e impresos: `looker/export-planning.ts:60-73` (Tocaba / Se hizo / ¿A tiempo? / Próxima), `export-equipment.ts:80-88`, `export-records.ts:158-161`, `export-equipment-history.ts:96`, `app/(print)/mantencion/registros/[id]/print/record-document.tsx:73-79`. Hoja de vida y registro: `equipment-life.ts:139`, `records-detail.ts:295-301`, `components/mantencion/jefatura/registros/record-sections.tsx:73,110`, `record-alerts.ts:82-88`, `records-query.ts:72,223`. | Muestran `status.*` calculado o el par guardado `intervalValue / suggestedIntervalValue`, y llaman «a mano» a todo lo que difiera. | Sólo cambian por fuente, no por lógica propia, salvo que se quiera mostrar el hito (punto 4). |
| 10 | Consumidores que heredan `status` sin calcular: `lib/services/operational-control.ts:784`, `vehicle-ficha-summary.ts:92`, `equipment-list.ts:157-168`, `app/(app)/flota/[id]/mantencion/page.tsx:166-169`, `indicators.ts:430`, `lib/mantencion/format.ts:114` (`dueText`), `components/mantencion/app/home-lists.tsx:16-21` | Leen `nextReading`, `nextIntervalValue`, `state`. | Se corrigen solos, y por eso **las cifras de Indicadores, Panel y «Le toca mantención» se mueven el día del deploy** (riesgo 7.4). |
| 11 | `scripts/apply-trinorma-lecturas-preventivas.ts:322`; `e2e/mantencion-panel-looker-seed-extra.ts:421` | El servicio de las filas «sin respuesta del Jefe» se fijó con `suggestInterval(lectura)`; el seed E2E calcula lo esperado con la misma función. | Declaradas ya cargadas con la regla vieja (entrada del backfill); el seed hay que cambiarlo junto con la regla. |

### 1.2 Por qué falla

- Se usa la **lectura** para decidir qué hito se hizo. El hito sólo puede salir de la cadena (qué cubrió la anterior). Mientras no se guarde, ningún cambio de fórmula lo arregla.
- El redondeo falla en las dos direcciones: adelantado más de medio intervalo (55.000 km) la regla sugiere el hito anterior (40.000) y deja «15.000 km tarde» en rojo una preventiva hecha con 25.000 km de adelanto.
- `equipmentStatus` ignora el servicio que se registró (punto 2): aunque la app sugiriera bien, la próxima volvería a salir de la lectura.
- La corrección que propone la auditoría (`suggestInterval(anterior.lectura).point + base`, con `recentPreventives[1]`) **no sirve**: aplica el mismo redondeo a la lectura anterior. Con una anterior hecha a los 101.000 daría 120.000 + 40.000 = 160.000 y el 120.000 pendiente seguiría desapareciendo. Hay que guardar el hito, no recalcularlo desde lecturas.

### 1.3 Tabla de casos: HOY contra la regla nueva

Pauta cíclica 40/80/120 mil km (base 40.000). «Delta» = tocaba − se hizo (negativo = tarde). Tonos de `timingTone`: a tiempo ≤ 1 % de la base (400 km); ámbar hasta 5 % (2.000 km) tarde; rojo más tarde. Los números se calcularon replicando `suggestInterval` y `equipmentStatus`.

| # | Caso | HOY | REGLA NUEVA |
|---|------|-----|-------------|
| 1 | A tiempo: pendiente 80.000, hecha a los 80.200 | Sugiere 80.000; tocaba 80.000; delta −200 «A tiempo»; próxima 120.000. | Igual. |
| 2 | Atraso menor que medio intervalo: 80.000 hecha a los 95.000 | Sugiere 80.000; delta −15.000 «15.000 km tarde» (rojo); próxima 120.000. | Igual. |
| 3 | **Atraso mayor que medio intervalo: 80.000 hecha a los 101.000** | Sugiere **120.000**; tocaba 120.000; «**19.000 km antes**» (verde); próxima 160.000 (servicio 40.000). El 80.000 desaparece. | Sugiere 80.000 marcada «Toca la de 80.000 · atrasada 21.000 km»; tocaba 80.000; «21.000 km tarde» (rojo); próxima 120.000 (falta 19.000, al día). |
| 4 | Atraso mayor que un intervalo: 80.000 hecha a los 125.000 | Sugiere 120.000; «5.000 km tarde»; próxima 160.000. | Sugiere 80.000 atrasada 45.000; próxima 120.000, falta −5.000: **vencida de inmediato** (consecuencia de la regla: se hacen las dos, una tras otra). |
| 5 | Adelanto menor que medio intervalo: 80.000 a los 70.000 | «10.000 km antes»; próxima 120.000. | Igual. |
| 6 | **Adelanto mayor que medio intervalo: 80.000 a los 55.000** | Sugiere **40.000** (redondea hacia abajo); «15.000 km **tarde**» (rojo); próxima 80.000: la que se acaba de hacer vuelve a tocar. | Sugiere 80.000 «adelantada 25.000 km»; «25.000 km antes»; próxima 120.000. |
| 7 | Cierre del ciclo: pendiente 120.000 | A 121.000: igual que la nueva (próxima 160.000, servicio 40.000). A 141.000: sugiere 40.000 (hito 160.000), «19.000 km antes», próxima 200.000 (el 120.000 nunca se hace). | Siempre 120.000: a 141.000, atrasada 21.000, próxima 160.000 (servicio 40.000: el ciclo cierra y vuelve al primero). |
| 8 | La pendiente (80.000) hecha a los 115.000 por el mecánico | La sugerida era 120.000; elegir 80.000 cuenta como «a mano» con motivo; tocaba 120.000 «5.000 km antes»; próxima 160.000: el 120.000 no toca nunca. | La sugerida ya es 80.000, no hay «a mano»; «35.000 km tarde»; próxima 120.000, falta 5.000 (próxima). |
| 9 | **Salto de jefatura**: 120.000 hecha a los 115.000 con 80.000 pendiente | Es la sugerida: nada marcado, sin quién, sin motivo, sin auditoría; «5.000 km antes»; próxima 160.000. | Sólo con permiso + motivo ≥ 10 caracteres + `recordAudit`. Fila: tocaba 80.000, cubrió 120.000, «35.000 km tarde» y marca «Salto». Próxima 160.000. |
| 10 | Mecánico elige «otro intervalo» (hoy con motivo ≥ 3, sin permiso) | Cualquier intervalo de la pauta, se guarda como «a mano». | No existe para quien no tenga `mant:schedules:manage` (el servidor rechaza 422). Rehacer una mal hecha = anular y registrar de nuevo (regla 13): la nueva toma el hito de la anulada, porque el máximo se calcula sobre vigentes. |
| 11 | Ajuste a mano que ya existe | `manual = intervalValue ≠ suggestedIntervalValue` (`planning.ts:37`); no mueve la próxima. | `manual` pasa a significar `basis = 'salto'` (decisión registrada); lo viejo queda como historia (los pares guardados no se tocan). |
| 12 | Declarada (`prior_preventive_*`) 414.394 km, servicio 40.000 | Tocaba 400.000, «14.394 km tarde», próxima 440.000. | Igual: el hito 400.000 calza (|414.394 − 400.000| ≤ 20.000) y el backfill lo fija solo. |
| 13 | Declarada 101.000 km, servicio 80.000 | Ignora el servicio declarado: tocaba 120.000 «19.000 km antes», próxima 160.000. | Formulario nuevo exige el hito: 80.000 → atrasada 21.000, próxima 120.000. Declaradas existentes: el 80.000 queda a 21.000 > base/2, no calza → **por confirmar**, nunca se adivina. |
| 14 | Sin preventiva anterior ni declarada, lectura 101.000 | `sin_preventiva`, sin próxima; al registrar la sugerencia es el redondeo (120.000). | Mismo estado. Al registrar es **ancla**: «Sin mantención anterior registrada: confirma cuál toca», con la sugerencia por lectura rotulada como tal (decisión 2). |
| 15 | Se anula la última preventiva | La próxima se recalcula desde la anterior (con redondeo). | El máximo cubierto vuelve al anterior; la pendiente pasa a ser el hito de la anulada. |
| 16 | Equipo cambia de pauta (base 10.000 → 40.000), último cubierto 70.000 | No aplica (no guarda hitos). | El hito es una lectura absoluta: siguiente = primer múltiplo de la base **vigente** sobre 70.000 = 80.000; su servicio sale del snapshot vigente. |

---

## 2. Modelo

### 2.1 Qué se guarda

El hito cubierto, el hito que tocaba al firmar y de dónde salió el dato. En pautas cíclicas el valor de la pauta no basta («80.000» es el hito 80.000 o el 200.000), de modo que el dato es el hito (lectura nominal), no el servicio.

**Tabla nueva `mant_record_milestones`** (una fila por preventiva firmada vigente; hija 1:1 de `mant_records`, el mismo patrón de `mant_record_correctives`). Va en `db/schema/mantencion-records.ts`.

| Columna | Tipo | Nulo | Significado |
|---------|------|------|-------------|
| `record_id` | `text` PK, FK `mant_records.id` ON DELETE CASCADE | no | La preventiva. |
| `covered` | `integer` | sí | Hito que cubrió. Nulo sólo con `basis = 'por_confirmar'`. |
| `due` | `integer` | sí | Hito que tocaba al firmar (la pendiente de ese momento). Nulo en `por_confirmar` sin cadena. |
| `basis` | `text` | no | `pendiente` (cubrió la que tocaba), `salto` (decisión de jefatura), `ancla` (primera sin anterior), `repetida` (hito ya cubierto, llegó con catálogo atrasado), `migrada` (calculada por el backfill, sin ambigüedad), `confirmada` (jefatura resolvió un `por_confirmar`), `por_confirmar`. |
| `review_code` | `text` | sí | Por qué quedó por confirmar (`servicio_no_calza`, `salto_sin_decision`, `servicio_distinto`, `lectura_lejos_del_hito`, `cadena_interrumpida`, `pauta_sin_version`, `payload_antiguo`). Obligatorio sí y sólo si `basis = 'por_confirmar'`. |
| `reason` | `text` | sí | Motivo humano. Obligatorio (≥ 10 caracteres) en `salto` y `confirmada`. |
| `decided_by` | `text`, FK `users.id` ON DELETE RESTRICT | sí | Quién decidió el salto o confirmó. |
| `decided_at` | `timestamptz` | sí | Cuándo. |
| `created_at`, `updated_at` | `timestamptz` default `now()` | no | Marcas (el catálogo las usa en su huella). |

Restricciones (nombres bajo los 63 bytes: `mant_record_milestones_record_id_mant_records_id_fk` 51, `..._decided_by_users_id_fk` 45):

- `mant_record_milestones_basis_valid`: `basis IN (…siete valores…)`.
- `mant_record_milestones_shape_valid`: `(basis = 'por_confirmar') = (covered IS NULL)`; `(basis = 'por_confirmar') = (review_code IS NOT NULL)`; `covered`/`due` positivos si existen; `basis IN ('pendiente','migrada')` ⇒ `due IS NOT NULL AND covered = due`; `basis = 'salto'` ⇒ `due IS NOT NULL AND covered > due`; `basis = 'repetida'` ⇒ `covered < due`; `basis IN ('salto','confirmada')` ⇒ `decided_by`, `decided_at` y `reason` de ≥ 10 caracteres (`char_length(btrim(coalesce(reason,'')))`).
- Índice parcial `mant_record_milestones_review_idx ON (record_id) WHERE basis = 'por_confirmar'`: la bandeja «Hitos por confirmar» y el conteo del catálogo; la PK cubre el resto. El estado agrega con `max(covered)` por equipo sobre `mant_records_vehicle_date_idx`; con ~1.000 registros no pide más.

**Columna nueva en `mant_equipment_profiles`**: `prior_preventive_milestone integer NULL`, con `mant_equipment_profiles_prior_milestone_valid`: nulo, o `> 0` y `prior_preventive_date IS NOT NULL`. No entra al CHECK de «las cuatro juntas» (`mant_equipment_profiles_prior_preventive_all`) porque las declaradas ya cargadas no lo tienen hasta que el backfill o jefatura lo fijen. Una declaración nueva o editada lo exige en el servidor (`resolvePriorPreventive`, `lib/services/mantencion/equipment-resolve.ts:411-470`): el hito debe ser múltiplo de la base vigente y su servicio debe ser el `priorPreventiveInterval` declarado.

### 2.2 Por qué tabla aparte y no columnas en `mant_records`

`db/schema/mantencion-records.ts:35` documenta que un registro firmado nunca se edita (sólo `status`, `review` y PDF). El backfill y la confirmación posterior escriben el hito después de la firma: en una tabla hija son un INSERT y un UPDATE de un dato derivado, el documento firmado y su PDF archivado (`pdf_generated_at`) quedan intactos, y la decisión de salto (quién, cuándo, por qué) vive junto al hito. La alternativa (3 columnas en `mant_records`) tendría que editar filas firmadas.

### 2.3 Cadena de hitos de un equipo

Se calcula siempre sobre registros vigentes **de la unidad efectiva actual** (`eq(mantRecords.unit, effectiveUnitSql)`, como `recentRecords`):

- `M` = el mayor `covered` entre las vigentes y `prior_preventive_milestone` (la declarada). Máximo y no «la última por fecha»: la cobertura es monótona (regla 2 impide lecturas decrecientes) y así una repetida o una fecha atrasada no hace retroceder la cadena.
- `pendiente = primer múltiplo de la base vigente estrictamente mayor que M`; sin `M`, la base (equipo nuevo, igual que hoy `status.ts:55-57`).
- **Cadena sin resolver**: si la preventiva más reciente (firmada o declarada, `newerPreventive`) no tiene hito, `M` es desconocida. Mientras eso dure, el estado usa la regla vieja con marca visible (decisión 4) y todo registro nuevo del equipo entra como `por_confirmar('cadena_interrumpida')`: nunca se resuelve una duda a favor de lo último que se firmó.
- Registro con fecha anterior a otros (llegó tarde de una cola): su `due` es el siguiente al máximo cubierto por los registros con `(work_date, lectura)` anteriores al suyo; los posteriores no se recalculan (su `due` fue la foto al firmar). Prueba determinista en 6.2.

### 2.4 Migración (`db/AGENTS.md`)

1. Editar `db/schema/mantencion-records.ts` y `db/schema/mantencion-catalogs.ts`; exportar la tabla en el índice del esquema.
2. `npm run db:generate` produce la migración `0407_*` y actualiza el journal; **no se edita el journal ni el `.sql`**. Después, `npm run db:generate` debe decir «No schema changes».
3. `node scripts/verify-migration-chain.mjs --update-checksums` (manifiesto `db/migrations/meta/_sql-checksums.json`) y `npm run db:verify-migrations`.
4. Sólo DDL aditiva: `CREATE TABLE`, `ADD COLUMN` nulo, dos `CHECK`, un índice parcial. Sin backfill en SQL: la cadena (servicio por hito, ciclo, base por versión de pauta) está en TypeScript y duplicarla en SQL abriría dos fuentes de la regla; además el dry-run es imposible en SQL.
5. Sin permisos nuevos ni seed: no hace falta `db:sync-rbac`.

Esquema ilustrativo (lo emite drizzle; no escribirlo a mano):

```sql
CREATE TABLE "mant_record_milestones" (
  "record_id" text PRIMARY KEY NOT NULL,
  "covered" integer, "due" integer,
  "basis" text NOT NULL, "review_code" text, "reason" text,
  "decided_by" text, "decided_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "mant_record_milestones_basis_valid" CHECK ("basis" IN ('pendiente','salto','ancla','repetida','migrada','confirmada','por_confirmar')),
  CONSTRAINT "mant_record_milestones_shape_valid" CHECK (/* cláusulas de arriba */)
);
CREATE INDEX "mant_record_milestones_review_idx" ON "mant_record_milestones" ("record_id") WHERE "basis" = 'por_confirmar';
ALTER TABLE "mant_equipment_profiles" ADD COLUMN "prior_preventive_milestone" integer;
```

### 2.5 Módulo puro `lib/mantencion/milestones.ts` y contrato

Un solo lugar con la regla, sin `@/db` (lo importan la PWA, el PC, el servidor y el backfill; mismo criterio de `schedule.ts`):

- `serviceOfMilestone(intervalos, cíclica, hito)`: envuelve `suggestInterval` pasándole un hito.
- `nextMilestone(base, cubierto)` = `(Math.floor(cubierto / base) + 1) * base`; `pendingMilestone({ intervalos, cubierto | null })` (sin cubierto, la base).
- `classifyRegistration({ pending, chosen, maxCovered, canJump, reason })` → `{ basis, covered, due } | { error }`: `chosen === pending` ⇒ `pendiente`; `chosen === nextMilestone(pending)` ⇒ `salto` si hay permiso y motivo, si no error; `chosen ≤ maxCovered` ⇒ `repetida`; mayor ⇒ error.
- `candidateMilestones(intervalos, cíclica, servicio, lectura)`: hitos con ese servicio ordenados por cercanía a la lectura (declarada nueva y bandeja de confirmación).
- `lateness(pending, lectura)` → atrasada / adelantada / a tiempo (1 % de la base, como `isOnTime`).

`suggestInterval` deja de ser API general: se renombra `legacyPointForReading` y sólo la usan el ancla (sugerencia al primer registro), el camino de payloads antiguos y el backfill. Regla `no-restricted-imports` con `importNames` en `eslint.config.mjs` que prohíbe importarla fuera de esos archivos: así nadie vuelve a pasarle una lectura al decidir un hito.

Contrato, todo opcional y aditivo (los teléfonos viejos ignoran lo que no conocen):

- `preventiveRecordSchema` (`lib/mantencion/contracts.ts:97-112`): `milestone` (cubierto) y `dueMilestone` (lo que el teléfono creía pendiente; el servidor lo recalcula y sólo lo registra en el log si difiere).
- `MantPreventiveSummary` y `MantEquipmentStatus` (`lib/mantencion/types.ts:74-98`): `milestone`, `milestoneUnresolved`; `StatusInput` (`status.ts:13-26`) recibe `coveredMilestone` y `milestoneUnresolved`.
- `CatalogEquipment` (`contracts.ts:494`): `milestone: { covered, unresolved }`; `recentPreventives[]` suma `milestone`; `MantCatalog.user` suma `canAdjustMilestone` (derivado de `mant:schedules:manage`).
- `QueueRecordItem.summary` (`lib/mantencion/client/types.ts:92-95`): `milestone?`; en teléfonos con cola vieja falta y `buildRow` aplica el mismo camino «sin dato» del punto 7.3.

---

## 3. Backfill

### 3.1 Qué calcula y con qué insumos

Una fila `mant_record_milestones` por cada preventiva **vigente** existente (las anuladas no cuentan en la cadena y no se muestran con hito) y `prior_preventive_milestone` por cada declarada. Insumos: `mant_records` (lectura, fecha, `interval_value`, `schedule_id`, `schedule_version`), `mant_schedule_versions.snapshot` de **la versión con que se firmó** (intervalos y `cyclic`; un snapshot anterior al 2026-11-26 no trae `cyclic` y se lee como no cíclico, igual que hoy), `mant_equipment_profiles` (declarada, unidad) y la pauta vigente para la declarada.

Principio: el backfill sólo escribe lo que los datos determinan sin aplicar una interpretación nueva. Lo demás queda `por_confirmar` con su `review_code`, y jamás se propaga una duda hacia los registros siguientes.

### 3.2 Algoritmo por equipo (una transacción por equipo)

0. `SELECT … FOR UPDATE` sobre `mant_equipment_profiles` (el mismo bloqueo de `lockAndLoadVehicle`, `records-create-context.ts:44`): serializa con registros que lleguen durante el deploy.
1. **Declarada** (fecha, lectura L, servicio S): candidatos = hitos `m` (múltiplos de la base vigente) con `serviceOfMilestone(m) = S`. Se asigna el más cercano a L sólo si `|L − m| ≤ base/2` y no hay empate. Eso es exactamente el hito que la regla vieja habría asignado (m = `round(L/base)·base`), por lo que no cambia ninguna cifra que hoy se muestre bien. Si no calza, `prior_preventive_milestone` queda nulo (por confirmar). Cada fijación deja una fila en `mant_equipment_history` (acción `update`, `userId` nulo, «Hito de la preventiva declarada fijado por la migración de hitos: 400.000 km»).
2. Estado inicial: `M` = hito de la declarada si existe; si hay declarada sin hito, cadena sin resolver; si no hay declarada, `M` desconocido y el primer registro será ancla.
3. Preventivas vigentes ordenadas por `(work_date, reading, received_at, id)`:
   - Ya tiene fila con `basis ≠ 'por_confirmar'`: se respeta, `M = max(M, covered)`, siguiente. Nunca se reescribe `salto`, `confirmada` ni `pendiente`.
   - Cadena sin resolver: `por_confirmar('cadena_interrumpida')`.
   - Sin snapshot de su versión: `por_confirmar('pauta_sin_version')`.
   - **Primera de la cadena** (sin `M` ni declarada): candidatos del servicio registrado; se asigna el más cercano si `|lectura − m| ≤ base/2` y sin empate (`migrada`, `due = covered`); si no, `por_confirmar('servicio_no_calza')`.
   - **Con `M`**: `P = nextMilestone(base de su versión, M)`.
     - `serviceOfMilestone(P) = interval_value` y `|lectura − P| ≤ 2·base` ⇒ `migrada` con `covered = due = P` (es la regla del usuario aplicada hacia atrás: lo que se hizo era la pendiente, tarde o temprano).
     - `serviceOfMilestone(P) = interval_value` pero `|lectura − P| > 2·base` ⇒ `por_confirmar('lectura_lejos_del_hito')` (un hueco así suele ser servicios sin registrar).
     - `interval_value = serviceOfMilestone(P + base)` y `|lectura − (P + base)| ≤ base/2` ⇒ `por_confirmar('salto_sin_decision')`: el checklist guardado dice que se hizo el servicio siguiente, pero nadie decidió saltar la pendiente. Es el defecto que este plan corrige actuando antes, y no se registra como decisión que nadie tomó.
     - Otro servicio ⇒ `por_confirmar('servicio_distinto')`.
   - Tras un `por_confirmar` la cadena queda sin resolver: los siguientes registros del equipo quedan sin fila (la reanudación los toma) o con `cadena_interrumpida`; no se avanza adivinando.

El umbral `2·base` es el valor por defecto del dry-run y está sujeto a la decisión 5.

### 3.3 Casos ambiguos y cómo se resuelven

- **Dónde se ven**: filtro «Hito por confirmar» en la bandeja de Registros (`records-query.ts`, `records-filters`), llamada en el detalle del registro (`record-sections.tsx` / `record-aside.tsx`) y en la tarjeta de estado del equipo (`equipment-read-sections.tsx:65-90`: «Falta confirmar el hito de la última preventiva»). Las declaradas ambiguas se resuelven en «Editar mantención» (`equipment-prior-preventive-fields.tsx`), que gana el campo «Hito» con los candidatos ordenados por cercanía.
- **Cómo se resuelven**: acción de servidor `confirmRecordMilestone(recordId, covered, motivo)` (junto a las acciones de `app/(app)/mantencion/registros`), con `mant:schedules:manage` verificado en el servidor, motivo ≥ 10 caracteres, y la condición de dominio de que `serviceOfMilestone(covered)` sea el `interval_value` del registro (el checklist guardado es el de ese servicio: el hito tiene que ser de ese servicio). Escribe `basis = 'confirmada'`, `decided_by/at`, `reason` y un `recordAudit` (`update`, entidad `mant_record_milestone`, `oldState` / `newState`, `reason`) **en la misma transacción**, y llama a `resolveVehicleChain(tx, vehicleId)`: la misma función que usa el backfill, que retoma los registros siguientes del equipo en orden y resuelve los que ahora están determinados.
- El PDF archivado del registro no se regenera (es el documento firmado); la hoja de vida y el detalle sí muestran el hito confirmado.

### 3.4 Idempotencia, reanudación y concurrencia

- `INSERT … ON CONFLICT (record_id) DO NOTHING` para filas nuevas; las `por_confirmar` se reevalúan en cada corrida y sólo cambian si ahora quedan determinadas. `confirmada`, `salto`, `pendiente`, `ancla`, `repetida` y `migrada` no se reescriben.
- Dos corridas seguidas dejan cero diferencias (6.2 lo prueba comparando el contenido completo de la tabla y de `mant_equipment_history`).
- Una transacción por equipo (como `scripts/backfill-fuel-equipment-loads.ts`): si falla uno, los anteriores quedan hechos y el reintento los salta. Con el candado del perfil no compite con `createRecord` durante el deploy.
- `MILESTONES_BACKFILL_DRY_RUN=true` es el modo por defecto del script (`--apply` escribe); el log trae sólo conteos por `basis` y `review_code`, nunca datos de equipos.

### 3.5 Cómo despliega en producción

Producción migra por el servicio `migrate` de `docker-compose.yml` (líneas 538-553), no por `npm run db:migrate`. El script es un one-shot barato (sin trabajo, termina sin escribir), igual que `backfill-fuel-equipment-loads`:

1. `scripts/backfill-mant-milestones.ts`, con la lógica en un módulo importable (`lib/services/mantencion/milestones-backfill.ts`) para probarlo con PGlite sin lanzar un proceso.
2. `Dockerfile`: sumar el script al `esbuild` del bloque de one-shots de combustible (líneas ~398-416, externalizando sólo `drizzle-orm` y `postgres`) y su `COPY` junto a los otros (~697-699).
3. `docker-compose.yml`: agregar `&& node scripts/backfill-mant-milestones.mjs` al `command` del servicio `migrate` (hoy `node scripts/migrate.mjs && node scripts/ensure-prevention-program-slots.mjs && node scripts/backfill-fuel-equipment-loads.mjs`), después de la migración.
4. `package.json`: `db:backfill-mant-milestones` (+ `:dry-run`) y sumarlo al final de `db:migrate` (línea 39) para el camino local.
5. **Antes del primer deploy**: dry-run de sólo lectura contra producción, que ejecuta el usuario con autorización explícita (ssh + bundle por stdin, en una transacción `READ ONLY`, como en las consultas anteriores), porque este plan no toca bases. El informe sale como libro `.xlsx` (regla de exportaciones del repo) y trae el contenido de 3.6.

### 3.6 Contenido del informe del dry-run

- Conteo de preventivas vigentes por resultado (`migrada`, `por_confirmar` por `review_code`) y de declaradas (fijadas / por confirmar).
- Lista de cada `por_confirmar`: equipo, folio, lectura, servicio registrado, hito propuesto (si existe), motivo.
- **Antes / después por equipo**: próxima, faltan y estado (`vencida` / `próxima` / `al día`) con la regla vieja y con la nueva. Es el insumo para avisar a jefatura qué cifras se mueven y para validar los casos 3, 4, 6 y 7 de la tabla 1.3 contra datos reales.
- Distribución del atraso (lectura − hito) de las `migrada`, para decidir el umbral `2·base` con datos.

---

## 4. Regla nueva en cada punto

### 4.1 Sugerencia al registrar (PWA y PC)

El cálculo vive en `analyzeLecture` (`flow-validate.ts:96-126`), común a la PWA y al PC. Cambia así:

- Con cadena resuelta: `suggestion` = pendiente; `intervalValue` = su servicio; sin chips para quien no tenga `canAdjustMilestone`. Texto: «Toca la de 80.000 km · atrasada 21.000 km» (rojo desde el 5 % de la base, como `timingTone`), «adelantada» o «a tiempo»; segunda línea con la anterior («La anterior fue la de 40.000 km, el 12-03-2026, P-0123»). Se retira el texto actual «Lectura X → toca la de Y»: la lectura ya no decide.
- Con permiso: enlace «Hacer la de 120.000 km en su lugar (cubre las dos)» que abre el motivo obligatorio (5.2). Es la única otra opción.
- Ancla (sin anterior): «Sin mantención anterior registrada: confirma cuál toca». Sugerencia por lectura (`legacyPointForReading`) rotulada como tal; los chips actuales se mantienen con motivo ≥ 3 (decisión 2).
- Cadena sin resolver: «Falta confirmar la mantención anterior; jefatura la está revisando» + sugerencia por lectura, y el registro entra `por_confirmar`.
- `leaveLectura` (`flow-env.ts:21-38`) congela además `milestone` (cubierto) y `dueMilestone`; `flow-record.ts:65-73` los envía y `:187-204` (`draftFromRejected`) los reconstruye.
- Archivos: `components/mantencion/app/pauta-box.tsx`, `step-revisar.tsx:45-52` («Intervalo … (elegido a mano)» pasa a «Cubre la de 80.000 y la de 120.000 · decisión de jefatura: motivo»), `components/mantencion/jefatura/ot/record/record-step-lectura.tsx:50-115` y `record-step-fotos-revisar.tsx:175`. Copy en `lib/mantencion/format.ts` (`dueText`: «atrasada» en lugar de «pasada por» dentro de la sugerencia; `remainingText` no se toca para no mover el resto de pantallas).
- El PC pasa `canAdjustMilestone` desde la sesión (`can(session, "mant:schedules:manage")`, patrón de `app/(app)/flota/[id]/mantencion/page.tsx:230`); la PWA lo lee de `catalog.user`.

### 4.2 Servidor al recibir un registro

`validatePreventive` (`records-create-validate.ts:155-241`) deja de recalcular desde la lectura. Con el candado del perfil ya tomado y dentro de la misma transacción:

1. Carga la cadena: `loadVehicleHistory` (`records-create-context.ts:119`) suma, por registro, el hito y la `basis`, y `lockAndLoadVehicle` suma la declarada (fecha, lectura, hito).
2. Calcula `P` con `pendingMilestone` sobre los registros anteriores al suyo (2.3).
3. Con `milestone` en el payload: `classifyRegistration`. `pendiente` y `ancla` pasan; `repetida` pasa con el aviso de duplicado existente; `salto` exige `mant:schedules:manage` en `author.viewer.permissions` (el viewer sale de la credencial de dispositivo, `sync-auth.ts`, o de la sesión del PC, `web-record.ts`; mismo camino para los dos) y motivo ≥ 10; otro caso, 422 con mensaje accionable («Tocaba la de 80.000. La de 120.000 la decide jefatura; pídele que lo registre desde el PC»).
4. Sin `milestone` (payload de una app vieja): deriva con el servicio recibido. Igual al servicio de `P` ⇒ `pendiente`. Distinto ⇒ **no se rechaza** (el trabajo ya se hizo) sino `por_confirmar('payload_antiguo' | 'salto_sin_decision' | 'servicio_distinto')`. Se registra un `logger.warn` con código `MANT_MILESTONE_LEGACY_PAYLOAD`, base del retiro de este camino (7.6).
5. `PreventivePlan` (`records-create-types.ts:45-56`) gana `milestone`; `createRecord` (`records-create.ts:310-380`) inserta la fila hija y escribe `suggested_interval_value = serviceOfMilestone(due)` e `interval_value = serviceOfMilestone(covered)`. El CHECK `mant_records_preventive_complete` sigue pidiendo motivo ≥ 3 cuando difieren; para un salto el motivo (≥ 10) se copia a `manual_schedule_reason`.

### 4.3 Próxima mantención y estado

- `equipmentStatus` (`status.ts:46-68`): con `coveredMilestone` conocido, `nextReading = nextMilestone(base, covered)` y `nextIntervalValue = serviceOfMilestone(nextReading)`. Sin preventiva: `base`, como hoy. `milestoneUnresolved`: regla vieja con la marca (decisión 4).
- `loadFleet` (`fleet.ts:164-199`): una consulta agregada nueva (`max(covered)` y `bool_or(basis = 'por_confirmar' o sin fila)` por equipo, sobre vigentes de la unidad efectiva, unida a la declarada) y `recentRecords` (`:345-370`) suma el `LEFT JOIN` a la tabla hija. Con eso el servidor, el catálogo (`catalog.ts:83-86`, formato 9), `gpsStatus` (`:295-303`) y las tres lecturas indirectas del punto 1.1 quedan en la regla nueva sin tocarlas.
- Cliente: `fleet-view.ts:94-102` aplica la misma función pura sobre la cola local; un registro encolado calcula su propio hito con el pendiente que el teléfono ve.
- Estado `vencida` inmediata cuando el siguiente hito ya pasó (caso 4): es consecuencia de la regla, no un error; se explica en la tarjeta («Después de ésta toca la de 120.000, que ya pasó»).

### 4.4 Panel

`toPlanningRow` (`planning.ts:29-76`): `programmed` = `due` de la preventiva firmada que manda (o el hito de la declarada, medida contra sí misma, como hoy); `real` = su lectura; `delta = programmed − real`; `next` = `status.nextReading`. Los tonos y textos de `planning-rules.ts:49-73` no cambian. `PlanningRow` (`looker/types.ts:178`) suma `covered`, `milestoneBasis` y `milestoneUnresolved`; `manual` pasa a ser `basis = 'salto'` y `manualReason` su motivo. Si el hito está por confirmar, «Tocaba a los» y «¿A tiempo?» muestran «Por confirmar» y **nunca** un número calculado con la regla vieja: en un informe de puntualidad un valor equivocado es peor que un hueco (el estado y la próxima sí siguen con la regla vieja marcada, para que el equipo no desaparezca de la lista). Se reescribe la nota de `planificacion-tab.tsx:127` y `planning-tables.tsx` agrega la marca «Salto» y el hito cubierto en el `title` de la celda.

### 4.5 Excel e impresos

- `looker/export-planning.ts`: columnas existentes con los valores nuevos; «Observación» suma «Salto decidido: <motivo>» y «Hito por confirmar»; notas de las líneas 86-87 reescritas (la próxima es el hito siguiente al cubierto).
- `export-equipment.ts`: columna «Hito por confirmar» (Sí/No) junto a «Intervalo que toca».
- `export-records.ts:158-161`: columnas «Hito que tocaba», «Hito que cubrió», «Base del hito»; «Elegida a mano» = salto.
- `export-equipment-history.ts` (hoja de vida): hito cubierto y, si hubo salto, quién / cuándo / motivo.
- Impreso del registro (`record-document.tsx:73-79`): línea «Hito: tocaba 80.000 km · cubrió 120.000 km (salto decidido por X el 03-12-2026: motivo)». Los PDF ya archivados no cambian.
- Hoja de vida (`equipment-life.ts` → `LifeRow`) y `records-detail.ts`: bloque `milestone`; `record-alerts.ts:82-88` reemplaza «Se hizo la mantención de X en vez de la sugerida» por la alerta de salto y la de «hito por confirmar».

### 4.6 Scripts y fixtures

`scripts/apply-trinorma-lecturas-preventivas.ts:322` queda como está (historia; sus declaradas pasan por el backfill) pero con `legacyPointForReading` y un comentario; `e2e/mantencion-panel-looker-seed-extra.ts:421` calcula lo esperado con `nextMilestone` y los INSERT SQL del seed fijan `prior_preventive_milestone` (y las filas hijas de los registros que siembra).

---

## 5. Ajuste a mano trazado

- **Quién**: el permiso que ya gobierna la pauta, `mant:schedules:manage` (`modules/mantencion-equipos/manifest.ts:23,54`), hoy en `jefe_mantencion` (`:196`) y en el rol administrador, que tiene todos los permisos. No se crea ninguno; `modules/*` no cambia y no hay ruta nueva: paridad de navegación y permisos intacta. La verificación es del servidor (4.2.3); el enlace oculto en la UI no es el control.
- **Qué se puede elegir**: sólo el pendiente (siempre) o el hito siguiente a él (salto). Nada más; en particular, un mecánico sin el permiso ya no puede «elegir otro intervalo» (decisión 7).
- **Motivo**: obligatorio, ≥ 10 caracteres (`MIN_REASON`, `flow-validate.ts`), en el cliente, en el servidor y en el CHECK de la tabla. Se copia a `manual_schedule_reason`.
- **Auditoría en la misma transacción** de `createRecord` (la que ya pasa `tx` a `recordAudit`, `records-create.ts:394-420`): una entrada aparte, `recordAudit({ action: "create", entityType: "mant_record_milestone", entityId: <record_id>, entityCode: <folio>, worksiteId, reason: <motivo>, newState: { due, covered, skipped: [due], decidedBy } }, tx)`. Si el registro no se inserta, la auditoría tampoco.
- **Hoja de vida y detalle**: la fila de la preventiva dice «Cubre la de 120.000 km y la de 80.000 km (que tocaba) · decidido por Ana Pérez el 03-12-2026 · Motivo: …» (`LifeRow.milestone` con `decidedByName`); lo mismo en `record-sections.tsx`, en el PDF y en las dos exportaciones. «Qué hito se saltó» es `due` cuando `covered > due`.
- **Confirmación de un `por_confirmar`** (3.3) deja el mismo rastro con `basis = 'confirmada'`: quién, cuándo, por qué.
- UI del PC: el motivo y la confirmación van con `Field` y un formulario `<form action>` + `useActionState` (el mecanismo de envío es un formulario); el diálogo de salto en el registro del PC (hoja de la OT) es un handler imperativo y usa `useOperation`. Fechas con `formatDate`.

---

## 6. Pruebas

### 6.1 Unitarias (`npm run test:fast`; `npx vitest run <ruta>`)

- Nuevo `lib/mantencion/__tests__/milestones.test.ts`: una prueba por fila de la tabla 1.3 (casos 1-9, 12-16) con los números de la tabla; además `nextMilestone` con cíclica y no cíclica, ciclo de un solo intervalo (todos los hitos con el mismo servicio), base distinta por versión (caso 16), `classifyRegistration` (pendiente, salto con y sin permiso, motivo corto, repetida, error), `candidateMilestones` y empates en la mitad exacta.
- `lib/mantencion/__tests__/status.test.ts`: las pruebas actuales «una preventiva hecha algo tarde se redondea a su punto» (línea 69) y «con preventiva: próxima = punto sugerido…» (63) **cambian de significado** y se reescriben con `coveredMilestone`; se agregan el caso 3 (próxima 120.000, no 160.000), el 4 (vencida de inmediato), el 6 (no vuelve el hito hecho) y `milestoneUnresolved`.
- `lib/mantencion/__tests__/schedule.test.ts`: el bloque de `suggestInterval` pasa a describir `legacyPointForReading` (sigue igual) y se agrega una prueba arquitectónica que falla si otro archivo lo importa (apoya la regla de ESLint).
- `lib/services/mantencion/looker/planning.test.ts`: A/B/delta con `due` guardado, `programmed = null` y «Por confirmar» sin cálculo viejo, `manual` desde el salto; nuevo fixture de `FleetRow` con `milestone`.
- `lib/mantencion/client/__tests__/flow.test.ts` y `flow-lote2.test.ts` (reductor y `analyzeLecture`), `fleet-home.test.ts` (`dueText` con atraso): sugerencia con atraso 21.000, sin chips sin permiso, salto con permiso, ancla, `leaveLectura` congelando hito.
- Componentes: `ot-record-sheet.test.tsx` y un test del `PautaPanel` del PC; `record-alerts.test.ts` (alerta de salto y de por confirmar).

### 6.2 PGlite (`npx vitest run <ruta> --config vitest.pglite.config.ts`; registrar cada archivo nuevo en `tests/pglite-files.ts`)

- `lib/__tests__/mantencion-hitos-migracion-pglite.test.ts`: el esquema (tabla, columnas, CHECK, índice) tras la cadena de migraciones; cada rama del CHECK rechaza lo que debe (`salto` sin motivo, `por_confirmar` con `covered`, `repetida` con `covered ≥ due`, `pendiente` con `covered ≠ due`); `ON DELETE CASCADE` desde `mant_records`; y que la migración 0407 no toca filas de `mant_records` (conteo y `updated_at` iguales).
- `lib/__tests__/mantencion-hitos-backfill-pglite.test.ts`: fixtures de cadena (primera calzada, tarde dentro de 2·base, salto sin decisión, servicio distinto, declarada que calza y que no, equipo con pauta de otra versión, anulada en el medio, dos equipos, unidad cambiada). **Idempotencia**: se corre dos veces y se comparan completas `mant_record_milestones`, `mant_equipment_profiles.prior_preventive_milestone` y `mant_equipment_history`: cero diferencias. **Reanudación**: tras `confirmRecordMilestone` el segundo paso resuelve los registros siguientes y deja intactas las `confirmada`. **Dry-run**: no escribe nada. **Concurrencia**: un `createRecord` durante la corrida (mismo candado) no genera filas duplicadas ni hitos fuera de orden.
- `lib/__tests__/mantencion-hitos-registro-pglite.test.ts` (sobre `mantencion-sync-pglite.test.ts` y `mantencion-sync-fixtures.ts`): registro con atraso 21.000 → `pendiente` con `due = 80.000`; la próxima del equipo es 120.000; mecánico (sin `mant:schedules:manage`) que manda el hito siguiente → 422 con el mensaje de jefatura; jefatura (`IDS.jefe`) con motivo → `salto` y una fila de auditoría con `reason`, creada en la misma transacción (si el insert del registro falla, no queda); payload sin `milestone` con servicio distinto → `por_confirmar` sin rechazo; registro con fecha anterior (fuera de orden); anulación de la última y corrección (regla 13) que toma el mismo hito; idempotencia por `id` (tres envíos, una fila hija); ancla.
- Existentes a extender: `mantencion-records-pglite.test.ts`, `mantencion-sync-catalog-pglite.test.ts` (formato 9, huella cambia con la tabla nueva, `user.canAdjustMilestone`), `mantencion-work-orders-web-record-pglite.test.ts:206` (preventiva desde el PC con salto), `mantencion-equipment-pglite.test.ts` (declarada exige hito), `mantencion-equipment-life-pglite.test.ts` y `mantencion-history-export-pglite.test.ts` (columna de hito y de salto), `looker-pglite.test.ts` / `looker-export-pglite.test.ts` (Planificación y Excel).
- `npm run db:verify-migrations` y que `npm run db:generate` diga «No schema changes».

### 6.3 E2E (Playwright; el CI bloquea el deploy; `E2E_MOBILE_BROWSERS=1` si se quiere mobile-chrome)

- `e2e/mantencion-1-app.spec.ts` (PWA, serial): el test 1 usa `/toca la de 40\.000 km/` en minúscula (línea 182) y la copia nueva empieza con «Toca»: actualizar el locator. **Test nuevo** «preventiva atrasada»: equipo sembrado con pendiente 80.000 y última lectura 101.000 → la app dice «Toca la de 80.000 km · atrasada 21.000 km», no ofrece otro intervalo, se firma y, ya sincronizado, la próxima del equipo es 120.000. Test nuevo «sin conexión»: registro atrasado encolado y enviado al volver la señal, sin duplicados.
- `e2e/mantencion-5-ot.spec.ts` (PC): hoy sólo registra correctivas desde la hoja de la OT (línea 129/377); se agrega **preventiva atrasada desde el PC** con usuario sin permiso (sin enlace de salto) y con jefatura (salto con motivo obligatorio, visible luego en la hoja de vida: quién, motivo, hito).
- `e2e/mantencion-panel-looker-cobertura.spec.ts` (líneas 218-232, 321-344), `mantencion-panel-looker-export.spec.ts:120-122`, `mantencion-panel-looker.spec.ts:68` y `e2e/mantencion-panel-looker-seed-extra.ts:421` (`machinePlanning`) / `-seed.ts`: encabezados y valores («Tocaba a los (h)», «¿A tiempo?», «20 h tarde», `title` «Tocaba a los 4.500 h…») se mantienen para el caso a tiempo y se agrega un equipo atrasado más de medio intervalo que **antes salía «antes» en verde** y ahora sale «tarde» en rojo.
- `e2e/mantencion-2-jefatura.spec.ts` (alertas del registro, líneas ~402-407): alerta de salto y de «hito por confirmar»; `e2e/mantencion-3a-equipos.spec.ts` (declarada con hito en «Editar mantención»).

### 6.4 Verificación en el navegador y alcance

AGENTS exige verla en la app: sembrar `bodega_dev` (clon de prod con datos mock, memoria «auditar con datos») con los casos 3, 4, 6, 9 y 13 y recorrer en `next dev` en :3002: PWA en viewport móvil (atrasada, sin chips, salto no disponible), PC (hoja de la OT, con y sin permiso), Panel › Planificación, Excel, ficha del equipo, bandeja «Hitos por confirmar», consola y red sin errores nuevos. Las E2E borran `.next`: correrlas en un worktree desechable. Se corren sólo las suites tocadas, no las completas (memoria «verificación proporcional»), más `npm run typecheck` y `npm run lint`.

---

## 7. Riesgos y orden de despliegue

### 7.1 Qué ve el mecánico durante la transición

1. Antes de actualizar el teléfono, nada cambia: sugiere con la regla vieja y el servidor acepta (camino legado de 4.2.4); si lo que hizo no es la pendiente, el registro queda «por confirmar» para jefatura y al mecánico le figura enviado normalmente.
2. Al abrir la app con señal llega el HTML/JS nuevo (`public/mant-sw.js` es network-first con 4,5 s de espera) y el catálogo nuevo: ve «Toca la de 80.000 km · atrasada 21.000 km» y ya no ve «Elegir otro intervalo».
3. Un equipo con hito por confirmar muestra el aviso de 4.1; no se bloquea el registro.
4. Un registro encolado con salto sin permiso (payload nuevo) o con hito mayor que el siguiente se rechaza con 422 y queda «Rechazado» con el motivo (la cola nunca lo descarta).

### 7.2 `STEPS_VERSION` y versión del catálogo

- **`STEPS_VERSION` (`lib/mantencion/client/flow-types.ts:22`) no sube.** La versión protege el orden de pasos (`step` y `ret` son índices de `stepsFor(kind)`): no se agrega ni reordena ningún paso de la preventiva (`equipo, lectura, pauta, fotos, revisar`). Lo que cambia es el contenido congelado al salir de «Lectura», y eso se resuelve con reconciliación (7.3), no con la versión.
- **`CATALOG_FORMAT` (`lib/services/mantencion/sync-catalog-version.ts:40`) sube de 8 a 9**, con su comentario de historia: cambia la forma (`milestone`, `canAdjustMilestone`) y, sobre todo, cambia el valor de `nextReading` / `nextIntervalValue` / `state` sin que ninguna fila de `mant_records` se toque, así que sin el bump la huella no cambiaría y los teléfonos seguirían con el catálogo viejo. Además la tabla nueva entra a `SOURCES` (`[mantRecordMilestones, [updatedAt, createdAt]]`) para que una confirmación de jefatura invalide la caché.
- Sin cambios: `VERSION = "v2"` de `public/mant-sw.js` (cachea el shell y estáticos con hash), el esquema de IndexedDB (campos opcionales en JSON) y `MANT_WEB_APP_VERSION`.

### 7.3 Borradores y cola offline de teléfonos con la versión vieja

- **Borradores**: `normalizeDraft` (`flow-types.ts:217-242`) completa los campos nuevos con valores por defecto y no depende de la fila. Un borrador de preventiva con `intervalValue` congelado y `milestone` nulo, más allá de «Lectura», se **reconcilia al abrirlo** (donde ya se dispone de la fila del equipo): si su servicio congelado es el del pendiente, se completan los campos de hito y no se toca nada más; si no, vuelve al paso «Lectura» con «Revisa la pauta: tocaba la de X» y conserva las marcas de los ítems que siguen en el checklist (`leaveLectura` ya las filtra). `intervalIndex` / `intervalReason` de un borrador viejo se descartan salvo en ancla.
- **Cola**: los payloads firmados con la app vieja no traen `milestone`; viajan por el camino legado. Los de otra persona o de otra unidad no cambian. `summary.milestone` ausente en un item viejo cae en «sin dato»: el estado local usa la regla vieja con la marca hasta que el catálogo nuevo llegue.
- **Caso límite**: de dos registros encolados del mismo equipo, si el primero se rechaza por otra causa, el segundo (cuyo `dueMilestone` suponía el primero) puede llegar como salto sin permiso y rechazarse. El 422 dice qué hacer (4.2.3) y jefatura puede registrarlo desde el PC.

### 7.4 Riesgos

| Riesgo | Mitigación |
|--------|-----------|
| Cifras de Indicadores, Panel, «Le toca mantención» y estados de equipos cambian el día del deploy, y hay equipos que quedan «vencida» en el acto (caso 4). | El informe antes / después del dry-run (3.6), aviso a jefatura antes del deploy, nota en la tarjeta de estado que explica el porqué. |
| Muchos `por_confirmar` en producción (dato desconocido hasta el dry-run). | Umbral parametrizado y decidido con la distribución real (decisión 5); bandeja y acción de confirmar construidas dentro de este plan; mientras tanto el estado sigue con la regla vieja marcada (no empeora). |
| El backfill adivina. | Sólo escribe lo que reproduce exactamente el hito de la regla vieja o la cadena consistente; todo lo demás `por_confirmar`; probado con idempotencia y reanudación. |
| Registros llegan durante el deploy sin fila hija (los acepta el contenedor viejo). | El servicio `migrate` corre antes de levantar `app`; lo que quede entre el backfill y el cambio de contenedor lo toma la reanudación; verificación post-deploy «preventivas vigentes sin fila = 0». |
| Fecha fuera de orden / cola atrasada. | `due` sobre los anteriores (2.3), prueba determinista. |
| Pauta editada después de guardar hitos (base nueva, intervalo quitado). | El hito es una lectura absoluta; la próxima usa la base vigente (caso 16); el servicio del registro se lee de su snapshot por versión. |
| El mecánico pierde «elegir otro intervalo». | Decisión 7 explícita; rehacer = anular y registrar (regla 13). |
| Volver a pasarle una lectura a la función. | `legacyPointForReading` + `no-restricted-imports` + prueba arquitectónica. |
| Documentación vieja. | Actualizar `docs/mantencion/ESPECIFICACION.md` reglas 4 y 6 (líneas 65 y 67) y escribir `docs/mantencion/adr/0002-hitos-de-la-preventiva.md` al implementar. |

### 7.5 Orden de implementación

1. Módulo puro `milestones.ts`, regla de ESLint y sus pruebas (6.1).
2. Esquema y migración 0407 con su prueba (2.4, 6.2 primer archivo).
3. Servidor: cadena en `fleet.ts`, `validatePreventive`, `createRecord`, `catalog.ts`, contratos, `CATALOG_FORMAT` 9 y la huella (4.2, 4.3, 7.2).
4. Clientes: PWA, PC, borradores y cola (4.1, 7.3).
5. Panel, Excel, impresos, hoja de vida y alertas (4.4, 4.5), más formulario de la declarada.
6. Backfill, `resolveVehicleChain`, acción y bandeja de confirmación, Dockerfile, compose, `package.json` (3).
7. E2E y verificación en el navegador (6.3, 6.4).

### 7.6 Orden del deploy

1. Decisiones abiertas respondidas; commits en `main` local; CI verde (typecheck, lint, test:fast, PGlite de lo tocado, `db:verify-migrations`, E2E de lo tocado).
2. Dry-run de sólo lectura en producción (lo corre el usuario, con autorización explícita) y revisión del informe con jefatura: lista por confirmar, antes / después de estados.
3. Respaldo de la base antes del deploy, como en los despliegues con datos.
4. Deploy (lo corre el usuario con `deploy-prod.sh`): imagen nueva → servicio `migrate` aplica 0407, corre `ensure-prevention-program-slots`, `backfill-fuel-equipment-loads` y `backfill-mant-milestones` → `app` arriba. Sin `sync-rbac` (no hay permisos nuevos) ni seed.
5. Verificación posterior con lecturas: preventivas vigentes sin fila hija = 0; conteos por `basis` y `review_code` iguales a los del dry-run; log del backfill; estados antes / después del informe; Panel y ficha de un equipo atrasado.
6. Aviso a jefatura (cifras que se movieron) y a los mecánicos (ya no se elige otro intervalo).
7. Una o dos semanas después: contar `MANT_MILESTONE_LEGACY_PAYLOAD`; con cero durante siete días, retirar el camino legado y el fallback «sin dato» en un cambio aparte.

---

## Decisiones abiertas

1. En un salto decidido por jefatura (80.000 pendiente, hecha la de 120.000 a los 115.000), ¿«Tocaba a los» muestra 80.000 y marca «Salto» (A, lo que supone este plan: el desvío se mide contra lo que tocaba) o muestra 120.000, el hito elegido (B)?
2. Equipo sin ninguna mantención anterior (ni firmada ni declarada): ¿el mecánico puede elegir el hito de arranque con motivo (A, lo que supone este plan) o sólo jefatura lo declara antes en «Editar mantención» (B)?
3. ¿Decide el salto sólo quien ya tiene `mant:schedules:manage` (hoy `jefe_mantencion` y el administrador) (A) o también `supervisor_mantencion`, lo que pide otorgarle ese permiso por RBAC, no crear uno (B)?
4. Mientras un equipo tenga el hito por confirmar, ¿su próxima y estado siguen con la regla vieja, marcados «por confirmar» (A, lo que supone este plan) o el equipo queda sin próxima («Hito por confirmar») hasta que jefatura lo resuelva (B)?
5. En el historial, un servicio con más de 2 intervalos base de atraso (o adelanto) respecto del hito pendiente, ¿se asigna solo siguiendo la regla (A) o va a revisión de jefatura (B, lo que supone este plan; el dry-run muestra cuántos son antes de decidir)?
6. «Ajustables a mano»: ¿significa sólo el salto de este plan (A) o también mover el valor de un hito sin registrar nada (el 80.000 pasa a 85.000)? Eso no existe hoy y pide una columna aparte, fuera de este plan (B).
7. ¿Confirmas que el mecánico deja de poder «Elegir otro intervalo» (hoy puede, con motivo de 3 caracteres) y que repetir o rehacer un servicio se hace anulando el registro y volviendo a registrar (regla 13)?

## Decisiones del usuario (2026-11-30)

Respondidas por el usuario: se implementa exactamente lo que el plan supone. **1A** («Tocaba a los» muestra el pendiente con marca «Salto»), **2A** (sin anterior, el mecánico elige el hito de arranque con motivo), **3A** (el salto sólo con `mant:schedules:manage`), **4A** (hito por confirmar: regla vieja marcada «por confirmar»), **5B** (más de 2 intervalos base de desvío va a revisión de jefatura), **6A** («ajustable» = sólo el salto) y **7 confirmada** (el mecánico deja de poder «Elegir otro intervalo»; rehacer = anular y registrar).
