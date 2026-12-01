# Hitos de la preventiva (UI-PAN-6): informe de implementación

Rama `feat/hitos-preventiva`, desde `main` 223aff564. Plan: `PLAN_HITOS_PREVENTIVA_2026-11-29.md` con las decisiones del usuario (1A, 2A, 3A, 4A, 5B, 6A y 7). ADR: `docs/mantencion/adr/0002-hitos-de-la-preventiva.md`.

Nada de esto se probó en un navegador ni contra una base real (ni `bodega_dev` ni producción), y las E2E se escribieron pero no se corrieron (las corre el CI). Detalle en «Qué quedó sin hacer o parcial».

## Commits

| Hash | Título |
| --- | --- |
| d135d9d98 | feat(mantencion): módulo puro de hitos de la preventiva y regla de ESLint |
| 845588b4a | feat(mantencion): migración 0407 con la tabla de hitos de la preventiva |
| f456a2fdd | feat(mantencion): el servidor decide el hito con la cadena del equipo |
| 2fc9c0598 | feat(mantencion): la app y el PC muestran la pendiente, no el redondeo de la lectura |
| 31cbd74a2 | feat(mantencion): Panel, Excel, impresos y hoja de vida dicen el hito, no el redondeo |
| 9ad93cfa9 | feat(mantencion): backfill de hitos, confirmación de jefatura y despliegue por el servicio migrate |
| b7879ae07 | fix(mantencion): confirmar un hito respeta el alcance del registro, no sólo el permiso |
| 68e62a148 | test(e2e): specs y siembras al día con los hitos de la preventiva |
| 409b7b989 | fix(mantencion): la carga de la planilla Trinorma sigue andando y analyzeLecture vive aparte |
| 6ccb1fdc4 | fix(mantencion): el ensayo del backfill de hitos corre en una transacción de sólo lectura |
| (este informe) | docs(mantencion): informe de la implementación de los hitos |

b7879ae07 es el arreglo de seguridad pedido por la revisión: `confirmRecordMilestone` sólo miraba el permiso y no la faena del registro (IDOR si `mant:schedules:manage` se delega a un rol acotado). Ahora aplica `canActOnRecord(recordVisibility(viewer))` como observar, revisar y anular, y devuelve «No encontramos ese registro.»; el botón del detalle sólo sale con `detail.canAct`. La bandeja (filtro `?alerta=hito`) ya filtraba por `recordVisibilitySql`; una prueba PGlite fija las dos cosas.

## Archivos clave

- Regla pura: `lib/mantencion/milestones.ts` (servicio de un hito, pendiente, `classifyRegistration`, candidatos, atraso), `milestones-resolve.ts` (cadena y resolvedor, compartidos por registro, backfill y confirmación), `milestone-text.ts`, `schedule.ts` (`suggestInterval` pasa a `legacyPointForReading`; nace `serviceOfPoint`), `status.ts` (`equipmentStatus` con `coveredMilestone` y `milestoneUnresolved`).
- Esquema: `db/schema/mantencion-records.ts` (`mant_record_milestones`), `db/schema/mantencion-catalogs.ts` (`prior_preventive_milestone`), migración `db/migrations/0407_large_trish_tilby.sql`.
- Servidor: `lib/services/mantencion/records-create-milestone.ts`, `records-create-validate.ts`, `records-create.ts`, `fleet.ts` y `fleet-milestones.ts`, `catalog.ts`, `sync-catalog-version.ts`, `milestones-chain.ts`, `milestones-backfill.ts`, `milestones-confirm.ts`, `equipment-resolve/prior-preventive.ts`.
- Clientes: `lib/mantencion/client/flow-lecture.ts`, `flow-validate.ts`, `flow-env.ts` (con `reconcileDraft`), `flow-record.ts`, `fleet-view.ts`, `milestone-view.ts`; `components/mantencion/app/pauta-box.tsx`, `components/mantencion/jefatura/ot/record/record-step-lectura.tsx`, `components/mantencion/jefatura/registros/confirm-milestone.tsx`.
- Panel y salidas: `looker/planning.ts`, `planning-tables.tsx`, `export-planning.ts`, `export-records.ts`, `export-equipment.ts`, `export-equipment-history.ts`, `equipment-life.ts`, `records-detail.ts`, `record-alerts.ts`, `record-document.tsx`.
- Despliegue: `scripts/backfill-mant-milestones.ts`, `Dockerfile`, `docker-compose.yml`, `package.json`.
- Pruebas nuevas: `lib/mantencion/__tests__/milestones.test.ts`, `milestone-text.test.ts`, PGlite `lib/__tests__/mantencion-hitos-{migracion,registro,vistas,backfill}-pglite.test.ts` (registradas en `tests/pglite-files.ts`), `e2e/mantencion-hitos.spec.ts`.

## Verificación ejecutada

Todo con resultado real; nada quedó rojo por esta rama salvo lo que se dice al final.

| Comando | Resultado |
| --- | --- |
| `npm run typecheck` | verde |
| `npm run lint` (completo) | verde |
| `npm run db:verify-migrations` | «verified 408 entries through 0407_large_trish_tilby … SQL checksums verified» |
| `npm run db:generate` | «No schema changes, nothing to migrate» |
| `npx vitest run lib/mantencion lib/services/mantencion components/mantencion "app/(app)/mantencion" "app/(app)/flota"` | 230 archivos, 2.763 pruebas verdes |
| `npx vitest run mantencion tests/ eslint` | 223 archivos, 2.760 pruebas verdes |
| PGlite: `npx vitest run mantencion padron-identidad operational-work-queue np-catalogo np-parts-notes apply-trinorma apply-mantencion --config vitest.pglite.config.ts` | 64 archivos; 2 fallaban, ver abajo |
| PGlite: `hitos mantencion-equipment mantencion-sync mantencion-records apply-trinorma schema-consistency` | 15 archivos, 292 pruebas verdes (después de los arreglos) |
| `esbuild scripts/backfill-mant-milestones.ts --bundle …` (como en el Dockerfile) | empaqueta (3,2 MB) |

Las dos fallas del PGlite amplio: (1) `apply-trinorma-lecturas-preventivas-pglite`, mía, porque la carga masiva declaraba sin hito; arreglada con `allowMissingMilestone` (409b7b989). (2) `mantencion-work-orders-pglite` «EQ-2…», **ya roja en main**: se comprobó en una exportación limpia de 223aff564 con el mismo resultado («Se esperaba un rechazo»); depende del reloj, no de esta rama. No se corrió `np-consumption-pglite` (ya estaba roja).

## Qué quedó sin hacer o parcial

1. **Browser (§6.4 del plan): no se hizo.** Pedía sembrar `bodega_dev` y recorrer `next dev`, y la instrucción fue no tocar ninguna base. Quedan por mirar a mano: PWA en móvil (atrasada, sin chips, sin salto), PC con y sin permiso, Panel › Planificación, Excel, ficha del equipo, filtro «Hito por confirmar» y «Confirmar hito», consola y red.
2. **E2E escritas, no corridas.** Hechas: `mantencion-1-app` (locator «Toca la de 40.000 km · a tiempo», sin «Elegir otro intervalo», test 7 de preventiva firmada sin señal), `mantencion-2-jefatura` (alerta «Salto de hito» y siembra de hitos), `mantencion-panel-looker-cobertura` (máquina atrasada que antes salía «antes» en verde y ahora «200 h tarde» en rojo), `mantencion-panel-looker-seed(-extra)` y `fixtures/mantencion-setup` (hitos de las declaradas y de la preventiva nativa), y `mantencion-hitos.spec.ts` nueva («Hito por confirmar» y «Confirmar hito» con y sin permiso). **Sin escribir:** «preventiva atrasada desde el PC» en `mantencion-5-ot` (una preventiva enlazada más cambiaría los conteos de esa serie; la UI del PC la cubre `ot-record-sheet.test.tsx` y el servidor `mantencion-hitos-registro-pglite`) y la declarada con hito en «Editar mantención» de `mantencion-3a-equipos` (la cubren `equipment-detail-view.test.tsx`, `prior-preventive.test.ts` y `mantencion-equipment-pglite`). Los locators y textos de las specs nuevas no se pudieron verificar contra la app corriendo.
3. **Dos desvíos del plan, a propósito:**
   - La restricción de `legacyPointForReading` es una regla `no-restricted-syntax` (selector sobre el import) y no `no-restricted-imports`: las reglas de imports de `eslint.config.mjs` se pisan entre sí por bloque, así que una nueva no valía. La acompaña la prueba arquitectónica de `schedule.test.ts`.
   - `CATALOG_FORMAT` sube de **9 a 10** (el plan decía 8 a 9; main ya estaba en 9).
4. **Pequeños añadidos que el plan no nombraba:** `ancla` entra al grupo del CHECK `covered = due`; los hitos de los Excel de registros y de la hoja de vida van como columnas al final (no insertadas, para no mover las existentes); el filtro de alerta `pauta` pasa a «Salto de hito o intervalo a mano» y nace `hito`; `allowMissingMilestone` (sólo scripts de carga, nunca el formulario).
5. **No se regenera el PDF archivado** de un registro al confirmar su hito (es el documento firmado); la hoja de vida y el detalle sí lo muestran.
6. **El backfill no se corrió contra ninguna base real.** Está probado con PGlite (primera calzada, tarde dentro de 2·base, salto sin decisión, servicio distinto, lectura lejana, pauta perdida, declarada que calza y que no, maquinaria en horas, anulada y otra unidad, idempotencia sobre las tres tablas, ensayo que no escribe y cuenta lo mismo que escribe, reanudación tras confirmar, registro simultáneo). Cuántos `por_confirmar` salen en producción lo dirá el ensayo.

## Pasos de despliegue que cambian

1. **Antes del deploy, el ensayo (lo corre el usuario).** `npm run db:backfill-mant-milestones:dry-run -- --report ./hitos.xlsx` con la URL de producción. Corre en transacciones `READ ONLY` (la base impide escribir), no toma candados y sólo imprime conteos; el libro trae el resumen, cada `por_confirmar` con su motivo, el antes y después de próxima, faltan y estado por equipo, y la distribución del atraso (para decidir el umbral `2·base`, hoy en `BACKFILL_MAX_DEVIATION_BASES`). Revisar con jefatura: las cifras de Indicadores, Panel y «Le toca mantención» se mueven el día del deploy, y hay equipos que quedan «vencida» en el acto.
2. **Respaldo de la base** como en los despliegues con datos.
3. **Servicio `migrate`** (ya cambiado en `docker-compose.yml`): `node scripts/migrate.mjs && node scripts/ensure-prevention-program-slots.mjs && node scripts/backfill-fuel-equipment-loads.mjs && node scripts/backfill-mant-milestones.mjs --apply`. Aplica la 0407 y fija los hitos antes de levantar `app`. El script está en el `esbuild` y en los `COPY` del `Dockerfile`; sin `--apply` sólo ensaya. En local, `db:migrate` lo corre al final.
4. **Sin** `db:sync-rbac` ni seed: no hay permisos nuevos ni cambios en `modules/*`.
5. **`CATALOG_FORMAT` 10**: los teléfonos bajan el catálogo nuevo solos (la huella cambia con el formato y con `mant_record_milestones`). `STEPS_VERSION` y el service worker no cambian.
6. **Verificación posterior con lecturas:** preventivas vigentes sin fila de hito = 0 (`sinFila` del log del backfill); conteos por `basis` y `review_code` iguales a los del ensayo; estados antes y después del libro; Panel y ficha de un equipo atrasado; en los logs, `MANT_MILESTONE_LEGACY_PAYLOAD` (teléfonos con la app anterior).
7. **Avisos:** a jefatura, qué cifras se movieron y la lista «Hito por confirmar» (Registros › alerta «Hito por confirmar»; «Confirmar hito» pide `mant:schedules:manage`); a los mecánicos, que ya no se elige otro intervalo.
8. **Una o dos semanas después:** con cero `MANT_MILESTONE_LEGACY_PAYLOAD` durante siete días, retirar el camino legado y el «sin dato» del cliente en un cambio aparte.
