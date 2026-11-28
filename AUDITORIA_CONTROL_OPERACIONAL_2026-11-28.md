# Auditoría integral — Control operacional

- **Commit y rama:** `7ca313355c4f5c46ab39d7e898f52531cf318616` · `main` (igual a `origin/main`).
- **Fecha:** 2026-11-28.
- **Verificación ejecutada:** `npm run typecheck`: pasa · `npm run lint`: pasa · `npm run check:secrets`: pasa · `npm run check:security-audit`: pasa · `vitest` no-PGlite filtrado al área (mantencion, mant-, fleet, flota, fuel, combust, operational, tae, repuesto, stock-reserv, navigation, permission, work-order, parts-note): 477 archivos y 5.143 tests pasan; falla 1 archivo, `referencia-resolver-onway/tests/flota-consolidar.test.ts`, de un directorio local no versionado y fuera de alcance (ver TRV-15) · `vitest` PGlite filtrado al área: pasa (144 archivos, 2.006 tests) · `npm run test` y `npm run test:pglite` completos: no ejecutados, por la regla de verificación proporcional del repo; el CI (`.github/workflows/ci.yml`) los corre en cada push y `main` ya está en `origin` · `npm run test:e2e` y pasada en navegador: no ejecutados, por la misma regla, porque la E2E borra `.next` y la base E2E se comparte entre sesiones; todos los hallazgos están leídos en código, y los marcados *reproducido* se verificaron con un script aislado.

## Hallazgos

### High

#### OT-1 · High · Quien ejecuta una OT puede recepcionarla él mismo

- **Archivo y líneas:** `lib/services/mantencion/work-orders/transitions.ts:380-399` (`receiveWorkOrder`), `:422-444` (`rejectWorkOrder`), `:451-481` (`conformWorkOrder`); `lib/services/mantencion/work-orders/access.ts:140-172` (`canActOnWorkOrder`: con `manage` se salta la regla del asignado); `modules/mantencion-equipos/manifest.ts:216-223`.
- **Evidencia (leído en código):** `receiveWorkOrder` sólo llama `assertAct(canActOnWorkOrder(actor, …, "receive"))` y nunca compara `actor.userId` con `startedByUserId`, `finishedByUserId` ni `assignedToUserId`. El manifest da a `jefe_mantencion` `mant:ot:manage`, `mant:ot:execute` y `mant:ot:receive`, con este comentario: «No da la conformidad: sería aprobar su propio trabajo». La segregación se apoya sólo en que el rol no tenga `conform`; nada impide `receive`.
- **Impacto:** una jefatura de mantención inicia, termina y recepciona su propia OT sin que intervenga nadie más. Si a un rol se le da `execute` y `conform` juntos desde `/admin/roles`, se autoconforma, la OT se cierra y libera reservas.
- **Corrección:** en `receiveWorkOrder`, `rejectWorkOrder` y `conformWorkOrder`, rechazar (`forbidden`) cuando el actor figura en `startedByUserId`, `finishedByUserId` o en un evento `started`/`finished` de la OT. Test PGlite: jefe que terminó la OT intenta recepcionarla y recibe forbidden; otro usuario con `receive` sí puede. Pregunta cerrada: ¿se le quita `mant:ot:receive` a `jefe_mantencion` (y queda en `admin_contrato`) o el jefe puede recepcionar las OT que no ejecutó?

#### REG-1 · High · El teléfono declara la hora de firma sin cota y, con `offlineSince`, apaga la alerta de desfase

- **Archivo y líneas:** `lib/mantencion/contracts.ts:80-82` (`signedAt: isoDateTime`, `offlineSince: isoDateTime.nullable()`); `lib/services/mantencion/records-create.ts:263-264` (se guardan tal cual); `lib/services/mantencion/records-detail.ts:244-251` (brecha); `lib/mantencion/contracts.ts:44-55` (`stampedAt` de la foto, también declarado). Contraste: `records-create-validate.ts:33` sí acota `workDate`, y `workshop-updates.ts:54` acota `createdAt`.
- **Evidencia (leído en código):** `const stampGap = !record.offlineSince && worstGap.hours > STAMP_GAP_LIMIT_HOURS ? … : null`. No hay ninguna comparación `signedAt ≤ receivedAt + tolerancia` ni `offlineSince ≤ signedAt`.
- **Impacto:** cualquier cuenta con `mant:app:use` firma un registro preventivo con una fecha cualquiera (pasada o futura). Si además envía `offlineSince`, la jefatura no ve la alerta «firma/foto con más de 72 h de diferencia», que es la única señal contra un registro antedatado. La hora de firma sale en el PDF y en el Excel (`export-records.ts:146`).
- **Corrección:** en `createRecord` responder 422 cuando `signedAt > now() + 5 min` o `offlineSince > signedAt`, y calcular la brecha contra `receivedAt` aunque haya `offlineSince`, mostrando «sin señal desde X» como dato y no como supresión. Tests en `lib/__tests__/mantencion-sync-http-pglite.test.ts` con `signedAt` futuro, `offlineSince` posterior a la firma y brecha de 5 días con `offlineSince`. Pregunta cerrada: ¿la brecha firma↔recepción debe mostrarse siempre, aunque el teléfono declare que estaba sin señal?

#### EQ-1 · High · El importador del consolidado lee «150.000» como 150 y «8.100» como 8,1

- **Archivo y líneas:** `lib/services/mantencion/consolidated-workbook.ts:221-225` (`toNumber`), `:228-238` (`storableNumber`), `:239-241` (`count`); usos en `:461-462` (HORAS_TRABAJADAS, DIAS_DETENIDO), `:499` (KM_INSPECCION), `:547` (%_CUMPLIMIENTO) y `:559` (ODOMETRO_HOROMETRO). La escritura está en `lib/services/mantencion/consolidated-import.ts`.
- **Evidencia (reproducido con la misma expresión):** la regex `/^-?\d+(?:[.,]\d+)?$/` acepta el punto de miles, y luego `Number(value.trim().replace(",", "."))` da `"150.000" → 150`, `"8.100" → 8.1` y `"1.234.567" → null`, que se descarta como «no numérico». El parser correcto ya existe en `lib/mantencion/normalize.ts:118-123` (`parseLocaleNumber`). `lib/__tests__/trinorma-consolidado-pglite.test.ts` no tiene casos con punto de miles.
- **Impacto:** cuando la celda llega como texto, las horas hombre, los días detenidos y las lecturas de inspección y pauta del historial quedan mil veces más bajos. Alimentan «Horas hombre» del Panel, el Historial, el Excel y la hoja de vida del equipo.
- **Corrección:** reemplazar `toNumber` por `parseLocaleNumber` y avisar lo ambiguo. Test con «150.000», «8.100», «8,1», «8.5», «5400,5» y «1.234.567». Revisar en producción si alguna carga ya tomó valores con punto de miles.

#### EQ-2 (previo OTN-6, parte servidor) · High · El servidor no impide que la lectura de ingreso a taller retroceda

- **Archivo y líneas:** `lib/services/mantencion/work-orders/transitions.ts:120-131` (`resolveEntry`: sólo exige que exista la lectura y que la fecha no sea futura); `components/mantencion/jefatura/ot/ot-entry-reading.ts:10-11, 54-60` (la regla sólo está en el cliente, y su comentario lo dice: «el servidor sólo exige que haya un valor dentro del rango»).
- **Evidencia (leído en código):** `work-orders/*.ts` no usa ninguna de `checkReading`, `loadVehicleHistory` ni `readingBounds`.
- **Impacto:** se guarda en `mant_work_orders.entry_odometer/entry_hourmeter` un ingreso con lectura menor que la última vigente, o con un salto sin confirmar. Puede venir de la app con una lectura vieja encolada sin señal o de un payload manipulado. Ese valor alimenta las lecturas del Panel Looker (`looker/corrective-union.ts:112`).
- **Corrección:** en `resolveEntry`, cargar la historia vigente con `loadVehicleHistory(tx, …)` y aplicar `checkReading`: rechazar el retroceso y exigir confirmación explícita del salto, igual que en registros. Tests PGlite en la suite de work-orders para retroceso, salto sin confirmar y salto confirmado.

#### OT-2 (previo OT-2 del 16-11) · High · Horas en taller, días detenidos y MTTR se inflan tras un rechazo o una reapertura

- **Archivo y líneas:** `lib/services/mantencion/work-orders/transitions.ts:402-406` (`CLEARED` limpia la salida y deja el ingreso); `lib/services/mantencion/work-orders/metrics.ts:154-156` (`repairClosedHours` = salida − ingreso); `lib/services/mantencion/work-orders/query.ts:125-128` (`daysStopped`).
- **Evidencia (leído en código):** después de rechazar o reabrir, el ingreso original se conserva y la nueva salida se resta de él, así que el tramo entre la primera salida y el rechazo, con el equipo ya operando, cuenta como tiempo en taller.
- **Impacto:** una OT rechazada una semana después de su primera salida suma esa semana al MTTR, a «horas en taller» y a «días detenidos» del Panel y del Excel de OT.
- **Corrección:** calcular la permanencia como suma de tramos, con un par ingreso/salida por ciclo, a partir de los eventos `started`, `finished`, `rejected` y `reopened`, o guardar los tramos en una tabla propia. Test: ciclo ingreso → salida → rechazo → salida, donde sólo cuentan los dos tramos reales.

#### PAN-1 · High · Los límites de período usan medianoche UTC: lo que se registra entre las 20:00 y las 24:00 del último día del mes cae en el mes siguiente

- **Archivo y líneas:** `lib/services/operational-period-bounds.ts:26-28` (`isoStartOfMonth` = `Date.UTC(year, month, 1)`), `:54-60`; `lib/services/operational-period-metrics.ts:85-86, 105-107, 113-115, 117-119`; `lib/services/operational-trend-history.ts:48-67, 106-107, 133-134, 144-145`. Las columnas son timestamptz: `db/schema/requests.ts:48`, `db/schema/receiving.ts:16, :113`. `lib/services/operational-period-metrics.test.ts:6-10` sólo prueba fechas a mitad de mes.
- **Evidencia (leído en código):** `gte(purchaseRequests.createdAt, bounds.currentStart)` y `lt(…, bounds.currentEnd)` comparan contra `2026-12-01T00:00:00Z`, que en Chile son las 21:00 del 30-11. El helper correcto existe (`chileDayStartInstant`, `lib/utils.ts:480`) y `operational-control.ts:552-553` ya lo usa bien.
- **Impacto:** una solicitud, recepción o entrega hecha el 30-11 a las 22:00 se cuenta en diciembre, y la del 31-10 a las 22:00 en noviembre. Quedan mal los conteos del período, la comparación con el mes anterior y la última barra de tendencia del Panel. Con período trimestral o anual, lo mismo pasa en cada corte.
- **Corrección:** en `getOperationalCalendarBounds`, calcular los límites como fecha civil chilena y convertirlos con `chileDayStartInstant`. Antes de cambiarlo, revisar los otros consumidores (`lib/services/billing/queries.ts`, `app/(app)/reportes/reportes-period.ts`). Test con `now = 2026-11-30T23:30-03:00` y registros a las 22:00 y 23:59 de ambos meses.

#### CMB-1 · High · El importador de cargas facturadas escribe montos sin auditoría y deduplica sin candado ni índice único

- **Archivo y líneas:** `app/api/combustibles/import/route.ts:105-282` (transacción), `:161-184` (lee cargas existentes sin bloqueo), `:257-262` (deduplica en memoria con `seenLoads`), `:277-279` (insert). El archivo no tiene ningún `recordAudit`. `db/schema/fuel-invoices.ts:16-82` (`fuel_loads` no tiene índice único sobre la clave natural). Lo llama `app/(app)/combustibles/import-fuel-modal.tsx:134`.
- **Evidencia (leído en código):** la deduplicación se arma con un SELECT previo sin `FOR UPDATE` ni advisory lock. Dos envíos simultáneos del mismo archivo, o un reintento tras un timeout del navegador, ven «sin duplicados» y los dos insertan.
- **Impacto:** cargas con costo (`baseAmount`, `ivaAmount`, `totalAmount`) duplicadas en la cuenta corriente del proveedor, sin registro de quién importó ni cuándo.
- **Corrección:** tomar `pg_advisory_xact_lock` por proveedor y mes, o crear un índice único parcial sobre (proveedor, factura, vehículo, fecha, litros) e insertar con `ON CONFLICT DO NOTHING`, contando la colisión como duplicado. Agregar `recordAudit` con `tx` y el resumen del archivo (filas, total). Test: dos POST concurrentes con el mismo payload insertan una sola vez y dejan una sola auditoría.

#### CMB-2 (previos CO-025 y CO-049) · High · Revertir un lote de operaciones borra cargas, con la auditoría fuera de la transacción, sin motivo y sin guarda contra la doble reversa

- **Archivo y líneas:** `app/(app)/combustibles/actions-operaciones-batch.ts:23-25` (lee `estado` fuera de la transacción), `:27-58` (transacción: proyecciones, `delete` de `fuelOperationRecords`, descarte de casos, estado), `:60-68` (`recordAudit` con el cliente global, después del commit y sin `reason`). Contraste: `revertBatchAction` en `actions-consumos.ts:448-460` audita con `tx`.
- **Evidencia (leído en código):** `await db.transaction(async (tx) => { … })` seguido de `await recordAudit({ … action: "delete", … })` fuera del bloque. El `UPDATE` de estado no filtra `estado <> 'revertido'`.
- **Impacto:** si la auditoría falla, la reversa borra cargas y recalcula rendimientos sin dejar registro. Dos reversas simultáneas pasan el chequeo de estado y dejan dos auditorías. El informe del 2026-11-06 daba CO-049 por corregido, pero en esta acción no lo está.
- **Corrección:** mover `recordAudit` dentro de la transacción con `tx`, exigir un motivo y guardar `deletedRows.length`. Condicionar el `UPDATE` de estado a `estado <> 'revertido'` con `RETURNING` y abortar si no devuelve fila. Test PGlite: un fallo forzado en la auditoría deshace el borrado, y dos reversas concurrentes dejan una auditoría y un «ya revertido».

### Medium

#### OT-3 (previo PER-2 del 16-11) · Medium · `mant:ot:manage` no aplica el alcance por faena: latente con los roles actuales

- **Archivo y líneas:** `lib/services/mantencion/work-orders/access.ts:147-170` (`creator_or_manage` y `assignee_or_manage` devuelven `allow` con `manage` sin mirar la faena; sólo `receive` y `conform` pasan por `WORKSITE_SCOPED`), `:204-213` (`canEditRequest`), `:220-226` (`canReclassifyWorkOrder`); `lib/services/mantencion/work-orders/core.ts:131-140` (`runLocked` no verifica la visibilidad).
- **Evidencia (leído en código):** `if (!manage && !assignee) return forbidden(…); return allow`. Hoy sólo `jefe_mantencion` tiene `manage`, y es un rol global (`lib/auth/system-rbac.ts:34`).
- **Impacto:** si se delega `manage` a un rol con alcance de faena, ese usuario asigna, anula, reabre, reclasifica o edita cualquier OT por id, aunque el detalle le devuelva 404. `records-create.ts:217-218` arrastra la misma excepción a la firma de registros.
- **Corrección:** exigir `inWorksiteScope(viewer, currentWorksiteOf(ot))` también con `manage`, de una vez en `runLocked`. Test PGlite: un usuario no global con `manage` sobre una OT de otra faena recibe forbidden en assign, void, reopen y reclassify.

#### FLO-1 · Medium · Incorporar un equipo a Mantención lo traslada de faena sin exigir `flota:transfer`: latente con los roles actuales

- **Archivo y líneas:** `app/(app)/mantencion/equipos/actions.ts:86, :243` (sólo `guardPermission("mant:equipment:manage")`); `lib/services/mantencion/equipment.ts:142-164` (si la faena difiere, llama a `transferVehiclesTx` y sólo revisa `options.transfersEnabled`).
- **Evidencia (leído en código):** `if (row && row.worksiteId !== resolved.worksite.id) { if (!options.transfersEnabled) throw …; … await transferVehiclesTx(tx, …) }`. En `app/(app)/mantencion` y `lib/services/mantencion` no aparece `flota:transfer`. El camino sí pasa por `transferVehiclesTx`, que deja folio y auditoría.
- **Impacto:** un usuario con `mant:equipment:manage` y sin `flota:transfer` mueve un equipo entre faenas de su alcance. Hoy no ocurre porque `jefe_mantencion` tiene los dos permisos (`modules/flota/manifest.ts:127-129`), pero el permiso de traslado queda declarado y sin exigir en este camino.
- **Corrección:** cuando la incorporación cambia la faena, exigir `flota:transfer` y rechazar con «Para cambiar de faena usa «Trasladar equipos»» si falta. Test: un usuario sin `flota:transfer` que incorpora un equipo de otra faena recibe rechazo y no se crea ninguna fila en `fleet_transfers`.

#### APP-1 (previo APP4-1) · Medium · En un teléfono compartido, volver a entrar con la propia contraseña abre la app como la última cuenta usada

- **Archivo y líneas:** `lib/mantencion/client/bootstrap.ts:63` (`newLogin = input.fresh && lastSessionUserId !== input.sessionUser.id`), `:95-98` (si `newLogin` es falso, se mantiene la cuenta activa guardada).
- **Evidencia (leído en código):** A entra con su contraseña, cambia a B por PIN y trabaja como B. Cuando la sesión de A vence y A vuelve a entrar, `lastSessionUserId === A`, así que `newLogin` es falso y `target` sigue siendo B.
- **Impacto:** A firma registros y marca OT con la credencial de B. La evidencia de mantención queda atribuida a otra persona.
- **Corrección:** un inicio de sesión explícito (`input.fresh`) siempre deja activa la cuenta de la sesión. Test en `lib/mantencion/client/__tests__` con dos cuentas.

#### EQ-3 · Medium · Guardar la ficha de un equipo y cambiar su unidad no bloquean la fila: dos ediciones simultáneas pierden cambios

- **Archivo y líneas:** `lib/services/mantencion/equipment.ts:379-397` (`updateEquipmentPlanTx` compara `expectedUpdatedAt` sin bloqueo); `lib/services/mantencion/equipment-resolve.ts:209-215, 309-311` (`loadEquipmentCurrent(s)` sin `.for("update")`); `lib/services/mantencion/equipment-unit-change.ts:64-66, 109-122`. Contraste: `records-create-context.ts:44-50` sí bloquea el perfil.
- **Evidencia (leído en código):** `const current = await loadEquipmentCurrent(tx, vehicleId)` seguido de `if (input.expectedUpdatedAt && input.expectedUpdatedAt !== current.profileUpdatedAt)`. Dos transacciones leen el mismo `updated_at`, ambas pasan la comparación y la segunda pisa a la primera.
- **Impacto:** se pierden sin aviso cambios de pauta, lectura inicial, baja o preventiva declarada cuando la jefatura y la carga de la planilla, o dos personas, editan el mismo equipo a la vez.
- **Corrección:** `.for("update")` sobre el perfil dentro de la transacción antes de comparar, tanto en `updateEquipmentPlanTx` como en `changeEquipmentUnit`. Test con dos conexiones en la suite Postgres (PGlite usa una sola conexión).

#### NP-1 · Medium · Las cantidades de repuestos se leen con «8.100» = 8,1 en la app y en la nota de pedido del PC

- **Archivo y líneas:** `lib/mantencion/client/flow-validate.ts:147-151` (`Number(text.trim().replace(",", "."))`); `components/mantencion/jefatura/notas-pedido/new-note-draft.ts:164-170` (la regex `/^\d+(\.\d+)?$/` acepta «8.100» como 8,1). Se usan en `flow-record.ts:95`, `trabajo-jobs.tsx:95` y `ot-model.ts:293, 313`.
- **Evidencia (leído en código):** `parseQuantity("8.100")` devuelve 8,1. `new-note-draft.test.ts:60-66` no cubre el punto de miles. `parseLocaleNumber` (`lib/mantencion/normalize.ts:118-127`) sólo lo usa la importación de equipos.
- **Impacto:** en repuestos con unidad fraccionaria (litro, kg, metro), un registro descuenta 8,1 en vez de 8.100 (`egreso_mantencion`, `records-create-parts.ts:121`) y la nota pide y reserva 8,1, sin ningún aviso. En unidades enteras el servidor rechaza con 422 (`consumption.ts:47-49`).
- **Corrección:** usar un único parser es-CL en las dos vías, con la misma regla que `parseReadingInput`: un punto seguido de 3 dígitos es separador de miles. Tests: «8.100» → 8100, «1,5» → 1,5, «1.5» → 1,5.

#### NP-2 · Medium · El stock en `real` (float4) impide despachar o anular el saldo exacto de un repuesto fraccionario

- **Archivo y líneas:** `db/schema/stock.ts:14` (`quantity real`); `lib/services/stock-movement.ts:523-540, 556-558` (`quantity + delta >= 0`); `lib/services/dispatch-guides.ts:934-936` (`available < need`); `lib/services/receiving-void.ts:243` (`onHand < revertQuantity`).
- **Evidencia (leído en código, aritmética verificada):** `Math.fround(0.7)` = 0,699999988, así que despachar 0,7 contra un saldo de 0,7 cae en «Stock insuficiente». El consumo de mantención se salva con `exactStockTx` (`consumption.ts:71, 99-106`); el test sólo cubre ese camino (`mantencion-parts-allocations-pglite.test.ts:213-216`).
- **Impacto:** despachar, anular la guía o cerrar la faena con el saldo completo de un repuesto en litros falla siempre. No corrompe el stock, pero bloquea la operación.
- **Corrección:** comparar en centésimas con redondeo (`round(quantity::numeric, 2)`) en el motor de stock, o migrar `worksite_stock.quantity` a `numeric(12,2)`. Test PGlite: despacho completo de 0,7.

#### NP-3 · Medium · El orden de bloqueo de las filas de stock difiere entre JS y Postgres, contra la regla del ADR

- **Archivo y líneas:** `lib/services/mantencion/parts/allocations.ts:85` (`.sort()` de JS) frente a `:97` (`orderBy(asc(worksiteStock.productId))`); `lib/services/mantencion/records-create-parts.ts:110` (`localeCompare`); `lib/services/physical-inventory.ts:66, 152-163`.
- **Evidencia (leído en código):** los ids son nanoid, con mayúsculas, minúsculas, `-` y `_` (`lib/id.ts:2-3`). Con la collation `en_US.utf8` del contenedor (`docker-compose.yml:1443`), el `ORDER BY` no coincide con `.sort()` ni con `localeCompare`. El ADR 0001 fija «filas de stock por product_id» como orden único.
- **Impacto:** un registro con dos o más repuestos y un conteo físico, una recepción o un despacho que tocan el mismo par de productos pueden bloquearse en cruz. Postgres aborta una de las transacciones con 40P01 y el usuario ve un error.
- **Corrección:** un solo comparador para todos los caminos: ordenar en SQL con `COLLATE "C"` y en JS por unidades de código (`a < b ? -1 : 1`). Agregar un test que fije el orden.

#### NP-4 · Medium · Cerrar o anular una OT libera reservas sin el bloqueo de stock, y el ajuste puede rebajar una reserva ya liberada

- **Archivo y líneas:** `lib/services/mantencion/work-orders/transitions.ts:478, 517` (`releaseWorkOrderAllocationsTx` sin `lockForStockTx`); `lib/services/mantencion/parts/release.ts:31-44`; `lib/services/stock-reservations.ts:145-195` (`guardSparePartEgressTx` lee las reservas sin bloqueo en `:158` y hace `UPDATE` por id sin filtrar `status` en `:179-181`).
- **Evidencia (leído en código):** el ajuste toma la faena y el stock, pero no la OT. Puede leer «activa» una reserva que el cierre ya liberó y escribir `quantity - cut` y una fila `ajuste` sobre ella. La cabecera de `allocations.ts:13-16` da por hecho que la liberación «ya corre con la OT bloqueada».
- **Impacto:** una reserva liberada queda con una cantidad que no cuadra con `released_quantity`, y la fila `ajuste` hace que la conciliación devuelva la línea de la nota a pendiente con la OT cerrada. Sólo ocurre en la carrera.
- **Corrección:** en `guardSparePartEgressTx`, leer las reservas con `FOR UPDATE` y agregar `AND status = 'activa'` al `UPDATE`. Corregir la cabecera de `allocations.ts`. Test de concurrencia con dos conexiones.

#### CMB-3 · Medium · El chequeo de retroceso del medidor en alta, edición y corrección de cargas corre fuera del bloqueo (TOCTOU)

- **Archivo y líneas:** `app/(app)/combustibles/actions-module/loads.ts:193-195` y `218-241` (alta), `:379-386` y `419-451` (edición), `:618-625` y `628-655` (corrección de medidor); `lib/combustibles/meter-readings.ts:242-284` (`lastKnownMeterReading`, sin bloqueo).
- **Evidencia (leído en código):** ninguna de las tres rutas toma `lockVehicleSeries` (`lib/combustibles/control/projection-series.ts:31-33`) antes de validar.
- **Impacto:** dos cargas simultáneas del mismo equipo pasan las dos el chequeo y dejan una serie de medidor que retrocede sin que nada lo marque, lo que distorsiona el rendimiento y las anomalías.
- **Corrección:** dentro de la transacción, `lockVehicleSeries(tx, vehicleId)` y repetir la validación bajo el candado. Test PGlite con dos altas concurrentes.

#### CMB-4 · Medium · Registrar una carga con el equipo de otra faena devuelve su última lectura, su patente y su faena antes del chequeo de alcance

- **Archivo y líneas:** `app/(app)/combustibles/actions-module/loads.ts:193` (valida el medidor antes del `canAccessWorksite` de `:202`), `:207-216` (el mensaje incluye `vehicle.plate` y `vehicle.worksite.name`); `lib/combustibles/meter-readings.ts:294-302, 312-331` (el mensaje trae la última lectura y su fecha).
- **Evidencia (leído en código):** con un `vehicleId` de la faena B, un usuario con `combustibles:create` en la faena A recibe «la última lectura fue X el día Y» o la patente y la faena del equipo. No se escribe nada en la otra faena.
- **Impacto:** se filtran lecturas, patente y faena de equipos fuera del alcance del usuario.
- **Corrección:** llamar a `canAccessWorksite` antes de cualquier consulta del vehículo y responder con un mensaje genérico («El equipo no pertenece a esta faena»). Test en `lib/__tests__/combustibles-scope-postgres.test.ts`.

#### CMB-5 · Medium · El TAE público fecha una carga hasta 30 días atrás con `offline` + `capturedAt`, sin motivo y sin los chequeos de serie y duplicado

- **Archivo y líneas:** `lib/combustibles/field-load-rules.ts:163-172` (la rama offline devuelve `source: "device_offline"`, no `"backdated"`); `lib/services/fuel-tae/submit.ts:202-210` (`assertMeterBelowNext` y `findPossibleDuplicate` sólo corren `if (backdated)`). La vía interna exige motivo y permiso (`app/api/combustibles/cargas/route.ts:60-71`).
- **Evidencia (leído en código):** con `offline: true` y `capturedAt` de hace 20 días, la carga entra en la serie y sólo se compara con la carga anterior (`assertMeterNotRegressing`), no con la siguiente, y no se buscan duplicados.
- **Impacto:** la serie del equipo puede quedar con una lectura mayor que la de una carga posterior, y una carga duplicada entra sin aviso desde el enlace público.
- **Corrección:** tratar `device_offline` con fecha anterior a la última carga como `backdated` en los dos chequeos. Test PGlite: carga offline anterior a una lectura mayor. Pregunta cerrada: ¿la cola sin conexión del enlace público puede fechar cargas sin motivo?

#### CMB-6 · Medium · Reenviar un `clientSubmissionId` ajeno al TAE devuelve el `publicResultToken` de otra faena

- **Archivo y líneas:** `lib/services/fuel-tae/submit.ts:196-199` (si el id existe, devuelve id y token sin comparar faena, punto ni equipo), `:267-276`, `:402-412`; `db/schema/fuel-tae.ts:73` (unique global); `lib/validation/fuel-tae.ts:26` (lo genera el cliente).
- **Evidencia (leído en código):** `where(eq(fuelTaeSubmissions.clientSubmissionId, input.clientSubmissionId))` y luego `return { ...already, duplicate: true }`.
- **Impacto:** quien conozca o adivine un `clientSubmissionId` de otra faena obtiene el token de la página `/tae/resultado/[token]`, que muestra faena, punto, litros, estado y nota del revisor. Requiere conocer el id.
- **Corrección:** si la fila existente no coincide en (worksiteId, loadingPointId, vehicleId), responder 409 sin token, y cambiar el unique a `(worksite_id, client_submission_id)`. Test: reenvío con el id de otra faena.

#### CMB-7 · Medium · Revertir un lote de tarjeta deja abiertos los casos de anomalía de los registros borrados

- **Archivo y líneas:** `app/(app)/combustibles/actions-consumos.ts:435-465` (`revertBatchAction` borra `fuel_consumption_records` y no toca `fuel_anomaly_cases`); origen de los casos en `lib/combustibles/anomaly-detector.ts:508-529`. Contraste: `actions-operaciones-batch.ts:44-57` sí los descarta.
- **Evidencia (leído en código):** la transacción no actualiza `fuelAnomalyCases`.
- **Impacto:** la bandeja muestra casos «Por revisar» sin registro de origen, que no se pueden resolver, e inflan el contador del menú.
- **Corrección:** en la misma transacción, marcar `dismissed` los casos abiertos con `referenceEntityType = 'fuel_consumption_record'` y los ids borrados. Test de reversa con un caso abierto.

#### CMB-8 · Medium · El cron de VisionLink reporta «healthy» aunque falle el paso horario

- **Archivo y líneas:** `app/api/cron/fuel-visionlink-sync/route.ts:63-66` (el contrato se calcula sólo con el resumen diario), `:76-93` (`runHourlyStep` devuelve `errorCode` o `failedVehicles`, que no entran al contrato).
- **Evidencia (leído en código):** el comentario dice que el horario «se informa aparte», pero el scheduler sólo ve el contrato.
- **Impacto:** las horas de VisionLink pueden fallar para todos los equipos sin ninguna señal de falla.
- **Corrección:** pasar `hourly.errorCode` y `failedVehicles.length` a `fuelCronContractFor` (`degraded` o `failed`). Test en `route.test.ts` con el paso horario fallando.

#### CMB-9 · Medium · El cron de avisos de estados de cuenta se traga los errores y siempre responde «success»

- **Archivo y líneas:** `lib/combustibles/notifications.ts:35` (`Promise<void>`), `:125-127` (el catch sólo deja un log); `app/api/cron/fuel-statement-notifications/route.ts:43-49` (siempre `respond success`); `lib/services/cron-lock.ts:63, 75-80` (la alerta de falla existe sólo para los jobs de Prevención).
- **Evidencia (leído en código):** no hay camino que devuelva `failed`.
- **Impacto:** si la base o el correo fallan, no salen los avisos de vencimiento de estados de cuenta y nadie se entera.
- **Corrección:** que `checkFuelStatementNotifications` devuelva el resultado o lance, y que la ruta responda `degraded`/`failed` (503). Test con la base fallando.

#### CMB-10 · Medium · Corregir una lectura TAE acepta un `meterType` distinto del del equipo

- **Archivo y líneas:** `app/(app)/combustibles/tae/actions.ts:146-154, 171`; `lib/validation/fuel-tae.ts:109-117`. Contraste: el alta toma el tipo del equipo (`lib/services/fuel-tae/submit.ts:150-152`).
- **Evidencia (leído en código):** el `meterType` de la corrección se guarda tal como llega.
- **Impacto:** un revisor puede pasar una carga de odómetro a horómetro y mezclar unidades en la serie, lo que deja mal el rendimiento. Queda auditado.
- **Corrección:** no aceptar `meterType` en la corrección, o validarlo contra `fuel_vehicles.meterType`. Test de rechazo.

#### TRV-1 · Medium · Crear y revocar el enlace público TAE no es atómico con su auditoría, y la revocación no lleva motivo

- **Archivo y líneas:** `lib/services/fuel-tae/access.ts:142-150` (`db.insert` + `recordAudit` sin transacción), `:154-160` (`db.update` + `recordAudit` sin transacción ni motivo). Lo llama `app/(app)/combustibles/tae/actions.ts:44-69`, con `combustibles:tae_manage_config`.
- **Evidencia (leído en código):** `await db.update(fuelTaePublicLinks).set({ revokedAt: … })` seguido de `await recordAudit({ … })`, ambos sobre el cliente global.
- **Impacto:** se crea o revoca un enlace que da acceso sin sesión a `/tae` sin garantía de que quede la auditoría, y la revocación no registra por qué.
- **Corrección:** envolver la escritura y la auditoría en `db.transaction` usando `tx`, y exigir motivo al revocar. Test PGlite con fallo forzado en la auditoría.

#### TRV-2 (previo CO-049) · Medium · Vincular una patente a un vehículo y fijar su faena audita fuera de la transacción

- **Archivo y líneas:** `app/(app)/combustibles/actions-operaciones-batch.ts:95-105` (transacción) y `:107-114` (`recordAudit` con `db`); `:135-145` y `:147-154`.
- **Evidencia (leído en código):** mismo patrón que CMB-2. El informe del 2026-11-06 (§10) lo dio por corregido.
- **Impacto:** cambios de vínculo que alteran a qué equipo y faena se imputan las cargas quedan sin auditoría si falla el insert.
- **Corrección:** `recordAudit` con `tx` dentro de cada transacción, y actualizar el informe previo. Test con fallo de auditoría.

#### TRV-3 · Medium · Cerrar un período Copec con incidencias escribe la cobertura y la auditoría fuera de una transacción

- **Archivo y líneas:** `lib/combustibles/copec-coverage-store.ts:114` (`db.insert` sin transacción), `:209-260`, `:249` (`recordAudit` con `db`). Lo llaman `lib/combustibles/copec-sync.ts:53` y `app/(app)/combustibles/fuentes/copec-review-actions.ts:62`.
- **Evidencia (leído en código):** no hay `db.transaction` que cubra ambas escrituras.
- **Impacto:** un período puede quedar cerrado con observaciones sin auditoría garantizada.
- **Corrección:** una transacción que cubra la cobertura y la auditoría con `tx`. Test PGlite con fallo de auditoría.

#### TRV-4 · Medium · Crear, editar y activar o desactivar proveedores de combustible audita fuera de la transacción y sin motivo

- **Archivo y líneas:** `app/(app)/combustibles/actions-module/suppliers.ts:119-123` y `:137`; `:177-179` y `:192`; `:220-221` (toggle sin transacción ni motivo).
- **Evidencia (leído en código):** `recordAudit` corre después del bloque `db.transaction`.
- **Impacto:** cambios de proveedor, que determinan contra qué cuenta corriente se cargan los litros, pueden quedar sin rastro.
- **Corrección:** `recordAudit` con `tx` dentro de cada transacción, y motivo al desactivar.

#### TRV-5 · Medium · El mapeo de vehículos y operadores TAE escribe sin transacción

- **Archivo y líneas:** `app/(app)/combustibles/tae/importar/actions.ts:332` (`db.insert` de `fuelTaeVehicleMappings`), `:335` (`recordAudit` con `db`), `:350` (mapeo de operadores sin auditoría a la vista).
- **Evidencia (leído en código):** dos escrituras sueltas.
- **Impacto:** un mapeo que decide a qué equipo se imputa una carga TAE puede quedar sin auditoría.
- **Corrección:** una transacción con `tx` que incluya la auditoría del mapeo de operadores.

#### TRV-6 · Medium · Los ajustes de catálogos de flota se guardan en dos escrituras sueltas

- **Archivo y líneas:** `app/(app)/admin/flota-catalogos/actions.ts:35-57` (lee `before`, dos `updateSystemSettingNumber` sin transacción, luego `recordAudit`).
- **Evidencia (leído en código):** no hay transacción.
- **Impacto:** un fallo entre las dos escrituras deja los umbrales a medias, y con concurrencia el `before` auditado puede no ser el real.
- **Corrección:** una transacción para las dos claves y la auditoría.

#### PAN-2 · Medium · En un equipo trasladado, el Panel divide el costo y el avance GPS de todo el período por los litros de una sola faena

- **Archivo y líneas:** `lib/combustibles/control/queries/asset-fuel-summary.ts:95` (costo por faena actual), `:175` (litros por faena del registro), `:197-199`; `lib/services/operational-control.ts:633` (avance GPS sin faena), `:656-661` (rendimiento y costo por unidad); `lib/services/fleet-transfers.ts:167-168`.
- **Evidencia (leído en código):** el costo «sigue al equipo» y los litros siguen a la faena del registro.
- **Impacto:** un usuario con alcance sólo sobre la faena de destino de un traslado hecho a mitad del período ve un km/L inflado y menos litros de los reales en «Litros operacionales», «Rendimiento GPS» y «Costo por km/h». A los usuarios con alcance global no les afecta.
- **Corrección:** acotar costo y avance a la estadía con `stayWorksiteOnDaySql`. Test PGlite con traslado a mitad de período y alcance parcial. Pregunta cerrada: en un equipo trasladado, ¿el período se atribuye a la faena actual o a la del registro?

#### PAN-3 (previo CO-029) · Medium · El cron de salud de snapshots responde 200 aunque la salud sea «critical», y el workflow sólo mira el HTTP

- **Archivo y líneas:** `app/api/cron/operational-snapshot-health/route.ts:52-80, 91` (`NextResponse.json({ ok: true, status, … })`); `.github/workflows/operational-snapshot-health.yml:28-38`; `lib/integrations/health-catalog.ts` (sin entradas para los dos jobs de snapshots).
- **Evidencia (leído en código):** con `status === "critical"` el código HTTP sigue siendo 200.
- **Impacto:** si la captura de snapshots se detiene, el job queda verde a diario y las series del Panel y de Analítica se acortan sin alerta.
- **Corrección:** responder 503 cuando `status !== "healthy"`, o evaluar el cuerpo en el workflow (`jq -e '.status=="healthy"'`), y agregar los dos jobs a `health-catalog`. Test de la ruta en estado crítico.

#### PAN-4 · Medium · El badge «Pendientes» marca 0 en silencio cuando falla la consulta y queda en caché 30 s

- **Archivo y líneas:** `lib/services/operational-work-queue.ts:1937-1956` (el catch final, en `:1951-1953`, devuelve `{ total: 0, ot: 0, notas: 0 }` sin log); `app/(app)/layout.tsx:121-130, 176-178, 190`.
- **Evidencia (leído en código):** el catch no registra nada y devuelve ceros, y `unstable_cache` guarda ese resultado.
- **Impacto:** si falla la base, el menú dice «nada pendiente» en Pendientes y en Mantención, sin rastro en el log.
- **Corrección:** `logger.error` en el catch y devolver `null`, para que el layout no pinte el badge. Test con la unión y la sonda fallando.

#### PAN-5 · Medium · El escaneo incremental de integridad no revisa una OC cuando cambian el precio del proveedor o la tolerancia

- **Archivo y líneas:** `lib/services/operational-integrity/ledger.ts:156-172` (ventana sólo por `purchaseOrders.updatedAt` y por facturas); `lib/services/purchasing-module/invoice-reconciliation-service.ts:68, 74-78, 132`.
- **Evidencia (leído en código):** el comentario `:156-161` asume que «una OC intacta no puede haber cambiado su evidencia», pero la conciliación lee el precio vigente de `product_suppliers` y la tolerancia global.
- **Impacto:** `INVOICE_RECONCILIATION_STALE` e `INVOICE_ALLOCATION_INVALID` no se detectan hasta un escaneo completo manual: el detector da falsos negativos.
- **Corrección:** incluir en la ventana las OC cuyos productos cambiaron de precio o, cuando cambia la tolerancia, escanear completo. Test PGlite: cambio de precio sin tocar la OC.

#### APP-2 · Medium · La fecha EXIF y el sello de las fotos los declara el cliente y se guardan sin verificar

- **Archivo y líneas:** `lib/services/mantencion/photos.ts:81-99` (verifica magic bytes, sha256 y dimensiones), `:124-126` (`takenAtExif: meta.takenAtExif`, `exif`, `stampedAt` tal como llegan); `lib/mantencion/contracts.ts:44-53`.
- **Evidencia (leído en código):** sharp no lee ningún dato EXIF del archivo.
- **Impacto:** la fecha «tomada» de la foto de filtros o del sticker, evidencia de la preventiva, puede venir inventada. Junto con REG-1, toda la cronología de la evidencia depende del teléfono.
- **Corrección:** leer el EXIF del archivo con `sharp(buffer).metadata()` y guardar esa fecha, o rotular el campo como «declarada». Test con una foto cuyo EXIF no coincide con lo declarado.

#### APP-3 · Medium · Reenviar sin cambios la fecha estimada de una OT no deja evento, así que un reintento tardío pisa el cambio de la jefatura

- **Archivo y líneas:** `lib/services/mantencion/work-orders/transitions.ts:224` (`if (current === input.estimatedDeliveryDate) return { row: ctx.ot }`); `lib/services/mantencion/work-orders/core.ts:142-163` (la idempotencia sólo busca un evento con `clientOpId`). Contraste: `markWorkOrderItems` deja un evento vacío (`transitions.ts:293-297`).
- **Evidencia (leído en código):** si no hay cambio, no queda registro del `clientOpId`.
- **Impacto:** si se pierde la respuesta y la jefatura cambia la fecha después, el reenvío del teléfono restaura la fecha vieja.
- **Corrección:** registrar un evento sin cambios con el `clientOpId`, como en los ítems. Test: estimate igual, cambio de jefatura y reenvío que no revierte.

#### APP-4 · Medium · Las marcas SÍ/NO encoladas en el teléfono pisan la marca posterior de la jefatura

- **Archivo y líneas:** `lib/services/mantencion/work-orders/transitions.ts:246-290`; `lib/services/mantencion/work-orders/sync-ops.ts:95` (no envía `expectedVersion`); `lib/services/mantencion/work-orders/core.ts:165`; `app/(app)/mantencion/ot/[id]/actions.ts:94`.
- **Evidencia (leído en código):** sin `expectedVersion`, `runLocked` no compara versión, y `done`, `note` y `markedByUserId` se reemplazan por ítem.
- **Impacto:** una marca hecha sin señal sobrescribe la corrección que la jefatura hizo después, mientras la OT está en ejecución.
- **Corrección:** por ítem, omitir la marca del teléfono si `item.markedAt > op.createdAt`. Test. Pregunta cerrada: ¿prevalece la marca más reciente?

#### APP-5 (previo APP-17) · Medium · El cuerpo JSON del sync se lee sin tope de tamaño

- **Archivo y líneas:** `lib/services/mantencion/sync-http.ts:31-35` (`await request.json()`); `lib/services/mantencion/sync-auth.ts:63-75` (tres consultas antes del rate limit); `app/api/mantencion/sync/{registros,taller,ot,observaciones,notas-pedido}/route.ts`.
- **Evidencia (leído en código):** `return { ok: true, body: await request.json() }`.
- **Impacto:** una credencial válida puede mandar cuerpos de tamaño arbitrario, y 600 peticiones por minuto no acotan los bytes. Es presión de memoria sobre el proceso de Next.
- **Corrección:** lectura acotada como `readBoundedText` (`app/api/pwa/aviso/route.ts:40-58`), con 256 KB por ruta y 1 MB para OT, respondiendo 413. Test.

#### OT-4 (previo OT-6 del 16-11) · Medium · «Corregir ingreso» exige que el taller y el conductor sigan activos aunque no cambien

- **Archivo y líneas:** `lib/services/mantencion/work-orders/transitions.ts:200` (`resolveEntry` se llama siempre), `:133-143` (taller activo), `:149-155` (conductor activo).
- **Evidencia (leído en código):** corregir sólo la lectura vuelve a validar el taller y el conductor.
- **Impacto:** si el taller o el conductor se desactivaron después, la OT no se puede corregir sin cambiarlos.
- **Corrección:** validar el taller y el conductor sólo si difieren de lo guardado. Test: corregir la lectura con un taller inactivo ya guardado.

#### OT-5 (previo OT-7 del 16-11) · Medium · Un reloj del teléfono adelantado más de 5 minutos rechaza en forma definitiva el ingreso o la salida

- **Archivo y líneas:** `lib/services/mantencion/work-orders/core.ts:43-47` (`assertNotFuture`, 5 min); `transitions.ts:128, 347`; `sync-ops.ts:143` (422); `lib/mantencion/contracts.ts:274` (422 = definitivo).
- **Evidencia (leído en código):** el teléfono no reintenta un 422.
- **Impacto:** el trabajo del mecánico queda fuera de la OT y hay que cargarlo de nuevo desde el PC.
- **Corrección:** si la hora llega adelantada, recortarla a `now()` del servidor y dejar constancia en el evento. Test: `entryAt` + 10 min da 200 con la hora del servidor.

#### OT-6 (previos OT-3 del 16-11 y OT4-1) · Medium · El motivo de una reapertura no llega al teléfono

- **Archivo y líneas:** `lib/services/mantencion/work-orders/catalog-items.ts:45-46, 90` (`lastRejection` sólo considera `rejected`).
- **Evidencia (leído en código):** tras un `reopened`, `lastRejection` queda en null.
- **Impacto:** el mecánico ve la OT de vuelta en ejecución sin saber qué tiene que rehacer.
- **Corrección:** considerar también `reopened` y su motivo. Test en el catálogo del sync.

#### OT-7 (previo OTN-2) · Medium · Las horas hombre no se pueden enviar desde el teléfono

- **Archivo y líneas:** `lib/mantencion/contracts.ts:260` (`finish` sin `laborHours`); `lib/services/mantencion/work-orders/sync-ops.ts:96-97`.
- **Evidencia (leído en código):** el contrato no tiene el campo.
- **Impacto:** las OT cerradas desde la app cuentan como «sin horas» en el Panel y en el Excel.
- **Corrección:** horas opcionales en `finish`, validadas con el mismo esquema del PC. Pregunta cerrada: ¿las registra el mecánico o sólo la jefatura?

#### REG-2 (previos REG4-2 y PAN4-4) · Medium · El importador del historial por pantalla no guarda horas, tipo de acción ni la marca de prueba

- **Archivo y líneas:** `lib/services/mantencion/historical-import.ts:164-170` (el insert no incluye `laborHours`, `actionType`, `isTest`, `specialties`, `contractText` ni `downtimeDays`); `lib/services/mantencion/looker/corrective.ts:108`.
- **Evidencia (leído en código):** la lista de columnas del insert no los trae.
- **Impacto:** las respuestas de prueba entran a las cifras; las filas sin `action_type` cuentan como correctivas en «Hoy», y las horas quedan «sin dato».
- **Corrección:** parsear como el consolidado, ya corregido según EQ-1, y poblar esos campos. Test PGlite de importación por pantalla con horas, prueba y tipo.

#### FLO-2 · Medium · La última posición OnWay, con sus coordenadas, nunca se purga, aunque la política declarada sea de 30 días

- **Archivo y líneas:** `lib/integrations/onway/onway-retention.ts:18-46` (purga historial, alertas y viajes; no toca `fleetGpsLatestPositions`); `lib/integrations/onway/onway-sync.ts:279-282`; `app/(app)/flota/monitoreo/actions.ts:530-560`. Contraste: `lib/integrations/wialon/wialon-sync.ts:404-411` sí borra.
- **Evidencia (leído en código):** no hay `delete` sobre `fleetGpsLatestPositions` para OnWay.
- **Impacto:** los equipos retirados de OnWay, los excluidos y las unidades de prueba conservan indefinidamente su última latitud y longitud, contra la retención declarada.
- **Corrección:** en `purgeOnwayRetention`, borrar o anular las coordenadas de las filas con `gps_reported_at` de más de 30 días o con el dispositivo excluido. Test PGlite.

#### FLO-3 · Medium · El Excel de «Ver datos» se arma con las filas que envía el navegador

- **Archivo y líneas:** `app/(app)/chart-data-export-action.ts:64-68` (el permiso se deriva de `parsed.data`), `:80-91` (la auditoría no registra origen ni hash).
- **Evidencia (leído en código):** `buildBoardDataWorkbookBase64(session, parsed.data)`.
- **Impacto:** quien tenga cualquier `*:export` descarga un .xlsx con formato de Chome y cifras arbitrarias de «Indicadores GPS» u otro tablero, y la auditoría no lo distingue de una exportación real. Afecta también a otras áreas.
- **Corrección:** generar el libro con datos del servidor, por el mismo camino de la pantalla, o auditar un hash del contenido y rotular el archivo como «copia de pantalla». Pregunta cerrada: ¿«Ver datos» debe ser fuente de verdad?

### Low

#### EQ-4 · Low · Asignar una pauta a equipos no aplica el alcance por faena: latente

- **Archivo y líneas:** `app/(app)/mantencion/pautas/[id]/actions.ts:23` (el actor se arma sin `scope`), `:103-111`; `lib/services/mantencion/access.ts:158-160` (sin scope devuelve «all»); `lib/services/mantencion/schedule-assign.ts:85-92` (los ids que no son candidatos se ignoran sin aviso).
- **Evidencia (leído en código):** hoy sólo `jefe_mantencion`, que es global, tiene `mant:schedules:manage`.
- **Impacto:** un rol con alcance de faena al que se le delegue el permiso asignaría pautas a equipos de otra faena.
- **Corrección:** pasar `scope: equipmentScope(viewerFromSession(session))` y rechazar los ids que no son candidatos. Test con un actor no global.

#### EQ-5 (previo APP-21) · Low · La entrada de lecturas corta a 9 dígitos sin avisar y lee mal «1,234.5» y «1234.50»

- **Archivo y líneas:** `lib/mantencion/format.ts:46-70` (`parseReadingInput`: rama de la coma en `:55-57`, `.slice(0, 9)` en `:65`).
- **Evidencia (reproducido por la línea 5):** «1234567890» → 123456789, «1,234.5» → 1,2 y «1234.50» → 123450. Una cifra con dos decimales no entra en la rama decimal.
- **Impacto:** el usuario ve un número distinto del que tecleó. El servidor rechaza valores sobre 99.999.999 (`contracts.ts:78`), pero «1234.50» → 123450 sí pasa y entra como salto de lectura.
- **Corrección:** marcar como inválido lo que supere 9 dígitos y los separadores mal ubicados en vez de corregirlos en silencio. Tests con esos casos.

#### EQ-6 · Low · Un script de una vez escribe `fuel_vehicles.worksite_id` directo

- **Archivo y líneas:** `scripts/apply-vencimientos-planilla-2026-11.ts:806-808`.
- **Evidencia (leído en código):** `UPDATE` directo de la faena. Hoy el trigger diferido `fuel_vehicles_stays_consistency` (`db/migrations/0391_round_big_bertha.sql:161-163`) lo haría fallar.
- **Impacto:** contradice la regla de «faena sólo por traslado» y quien lo vuelva a correr recibirá un error de invariante.
- **Corrección:** quitar esa escritura, o reemplazarla por `transferVehiclesTx`, o marcar el script como obsoleto.

#### EQ-7 · Low · La reasignación de pautas, de un solo uso, no es atómica

- **Archivo y líneas:** `lib/services/mantencion/pautas-preventivas/reassign.ts:82-104` (varias transacciones separadas); `scripts/apply-reasignacion-pautas-preventivas.ts:30`.
- **Evidencia (leído en código):** `assignEquipment` y `deleteSchedule` abren cada uno su propia transacción.
- **Impacto:** si falla a mitad, el plan queda aplicado a medias.
- **Corrección:** una sola transacción, o documentar que el script es reanudable.

#### EQ-8 (previos EQ-2, EQ4-1 y REG4-6 del 26-11) · Low · Varias lecturas de referencia ignoran la unidad del equipo

- **Archivo y líneas:** `lib/services/mantencion/equipment-resolve.ts:645-647` (al cambiar a un tipo que mide en horas sin registros se conserva la lectura inicial en km), `:249-258, 280, 449-456` (conteos, primer registro y preventiva declarada sin filtro de unidad); `lib/services/mantencion/records-detail.ts:210-221` (la «lectura anterior» no filtra por unidad ni por hora de firma dentro del mismo día; previo REG-2).
- **Evidencia (leído en código):** contraste con `records-create-context.ts:136`, que sí filtra por unidad.
- **Impacto:** en equipos que cambiaron de km a h, la ficha y el detalle muestran una «lectura anterior» o una lectura inicial en la otra unidad.
- **Corrección:** filtrar por `unit` en esas consultas, pedir una nueva lectura inicial al cambiar de unidad y ordenar por `signedAt` dentro del día. Tests PGlite.

#### OT-8 · Low · Las horas hombre del PC leen «1.250» como 1,25

- **Archivo y líneas:** `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:457, 623` (`replace(",", ".")` y `Number`).
- **Evidencia (leído en código):** sin manejo del punto de miles.
- **Impacto:** horas hombre mil veces menores, sin aviso.
- **Corrección:** el mismo parser es-CL de NP-1. Test.

#### OT-9 · Low · Zod acepta más decimales de los que la base guarda, y la base redondea en silencio

- **Archivo y líneas:** `lib/mantencion/contracts.ts` (odómetro y horómetro de ingreso con `z.number().finite()`); `lib/mantencion/work-order-schemas.ts:39-41`; `db/schema/mantencion-work-orders.ts:65-66` (numeric 14,1), `:104` (numeric 8,2); `transitions.ts:211, 369` (el evento guarda el valor sin redondear).
- **Evidencia (leído en código):** la fila queda redondeada y el evento no.
- **Impacto:** el evento y la fila de la OT difieren.
- **Corrección:** limitar los decimales en Zod (`multipleOf`).

#### OT-10 · Low · En el sync, un asignado sin `mant:ot:execute` sigue firmando registros en la OT

- **Archivo y líneas:** `lib/services/mantencion/records-create.ts:217-219` (`mayWork = manages || assigned`); `sync-auth.ts:71`; contraste con `work-orders/access.ts:198`, que exige `execute`.
- **Evidencia (leído en código):** el permiso de ejecución no se revisa.
- **Impacto:** el PC y la app se comportan distinto para un usuario al que se le quitó la ejecución.
- **Corrección:** exigir `execute` o `manage` en `checkWorkOrderLink`. Test.

#### OT-11 (previo OT-20 del 16-11) · Low · El límite de ítems por tipo vive sólo en el servicio, y la fecha de solicitud no tiene tope futuro

- **Archivo y líneas:** `db/schema/mantencion-work-orders.ts:191-213` (sin CHECK); `transitions.ts:264-267`; `create.ts:58`; `lib/mantencion/work-order-schemas.ts:47`.
- **Evidencia (leído en código):** no hay restricción en la base ni `max` de fecha.
- **Impacto:** un camino nuevo que no use el servicio puede saltarse el límite, y una solicitud puede quedar fechada en el futuro.
- **Corrección:** un trigger de conteo y un tope de fecha en Zod.

#### OT-12 (previo PER-3 del 16-11) · Low · El Excel de OT no exige `mant:export`

- **Archivo y líneas:** `app/(app)/mantencion/ot/actions.ts:78`; `lib/services/mantencion/work-orders/export.ts:44-57` (el alcance está bien aplicado).
- **Evidencia (leído en código):** el guard no incluye `mant:export`.
- **Impacto:** quien sólo ve OT las exporta. El permiso de exportar queda declarado y sin exigir en esta ruta.
- **Corrección:** agregar `mant:export` al guard. Pregunta cerrada: ¿el mecánico puede exportar sus OT?

#### OT-13 · Low · La CAPA y su hallazgo se bloquean en órdenes opuestos según el camino

- **Archivo y líneas:** `lib/services/mantencion/work-orders/capa-link.ts:44-50, 65-71` (hallazgo → CAPA), `:284-312` (CAPA → hallazgo); `lib/services/prevention-capa.ts:638-660`.
- **Evidencia (leído en código):** el comentario de `:284-285` dice seguir a Prevención, pero el orden no coincide.
- **Impacto:** puede haber un interbloqueo (40P01) entre la conformidad o la reapertura y la anulación.
- **Corrección:** un único orden (CAPA → hallazgo) y corregir el comentario.

#### OT-14 · Low · La ficha del equipo lista las OT por faena de imputación y la lista general por la faena actual

- **Archivo y líneas:** `lib/services/mantencion/equipment-life.ts:245-249, 293-300`; `work-orders/access.ts:25-28`.
- **Evidencia (leído en código):** las reglas de visibilidad no coinciden.
- **Impacto:** tras un traslado, la ficha y la lista muestran conjuntos de OT distintos.
- **Corrección:** usar en la ficha la misma regla que en la lista.

#### OT-15 (previos OT4-2/APP4-10 y OT4-3) · Low · La OT usa la unidad sellada al crearla, y el diálogo promete «se puede cambiar después» cuando el servidor lo rechaza

- **Archivo y líneas:** `transitions.ts:122` y `catalog-items.ts:55` (`equipmentSnapshot.unit`); `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:261` frente a `transitions.ts:197-199`.
- **Evidencia (leído en código):** después de un cambio de unidad, la OT abierta sigue pidiendo la unidad vieja, y el texto de la UI contradice al servidor.
- **Impacto:** se piden lecturas en la unidad equivocada y la UI promete algo que el servidor rechaza.
- **Corrección:** leer la unidad vigente del perfil y corregir el texto.

#### REG-3 (previo REG-1 del 26-11) · Low · Se pueden responder observaciones de registros anulados, y el teléfono recibe observaciones ya respondidas

- **Archivo y líneas:** `lib/services/mantencion/record-lifecycle.ts:324-366` (`replyObservation` no mira `record.status`); `lib/services/mantencion/catalog.ts:33, 129-158` (sin filtro por `response IS NULL` ni por estado vigente, con tope de 50).
- **Evidencia (leído en código):** ninguna comparación con «anulado».
- **Impacto:** la cola del mecánico se llena de observaciones cerradas y oculta las pendientes pasadas las 50.
- **Corrección:** rechazar las respuestas a registros anulados y filtrar la consulta. Test en `mantencion-sync-pglite`.

#### REG-4 (previo REGN-4) · Low · «Marcar revisado» cierra un registro con una observación sin responder, sin avisar

- **Archivo y líneas:** `lib/services/mantencion/record-lifecycle.ts:210-235` y `:261-317` (lote).
- **Evidencia (leído en código):** no consulta `mant_record_observations`.
- **Impacto:** la observación queda sin respuesta y sin rastro de su cierre.
- **Corrección:** pregunta cerrada: ¿bloquear la revisión mientras haya una observación pendiente, o pedir confirmación?

#### REG-5 · Low · El recolector de fotos huérfanas puede borrar el archivo de una foto que se volvió a subir en ese mismo instante

- **Archivo y líneas:** `lib/services/mantencion/photo-gc.ts:138-163` (borra la fila y después el archivo); `lib/services/mantencion/photos.ts:106-111` (ruta = id + sha), `:113-135`, `:132-135`.
- **Evidencia (leído en código):** la misma foto genera la misma ruta. Si se vuelve a subir entre el borrado de la fila y el del archivo, queda una fila nueva sin archivo.
- **Impacto:** un registro con la foto rota. La ventana es de milisegundos.
- **Corrección:** antes de borrar el archivo, comprobar que ninguna fila nueva apunta a esa ruta. Test determinista.

#### REG-6 · Low · Anular un registro y generar su PDF a la vez puede dejar un registro anulado con el PDF sin la marca «ANULADO»

- **Archivo y líneas:** `lib/services/mantencion/record-lifecycle.ts:142-157` (borra los archivos dentro de la transacción, antes del commit); `lib/services/mantencion/record-pdf.ts:95-145`, `:137-139` (escribe `pdfStorageKey` sin revisar el estado).
- **Evidencia (leído en código):** el `update` no tiene guarda de estado.
- **Impacto:** el PDF entregado en ese instante no dice «ANULADO».
- **Corrección:** condicionar el `update` al estado leído y borrar los archivos después del commit.

#### REG-7 (previo REG4-9) · Low · Una fila sin correo o sin fecha, o duplicada, aborta toda la importación del historial

- **Archivo y líneas:** `lib/services/mantencion/historical-workbook.ts:109-110, 117`.
- **Evidencia (leído en código):** se lanza un error en vez de omitir la fila con aviso.
- **Impacto:** un archivo de cientos de filas no se puede cargar por una sola fila defectuosa.
- **Corrección:** omitir la fila con aviso.

#### NP-5 · Low · Lo «usado» de una línea de NP se calcula por (OT, producto) y no por reserva

- **Archivo y líneas:** `lib/services/mantencion/parts-notes/lines.ts:97-115`; `parts-notes/line-release.ts:146-160`.
- **Evidencia (leído en código):** no filtra por `allocation_id` ni por faena; el ADR define el consumido por reserva.
- **Impacto:** al liberar, lo atribuido a cada línea puede no coincidir con su parte real. No afecta el stock.
- **Corrección:** usar la subconsulta `consumedSql` agrupada por línea.

#### NP-6 · Low · Quien sólo tiene `mant:np:view_own` ve el stock libre de otra faena en la ficha de su nota

- **Archivo y líneas:** `lib/services/mantencion/parts-notes/query.ts:166-168, 198` (sin gate); el gate de `:248` cubre sólo `stockOptions`.
- **Evidencia (leído en código):** `freeInWorksite` se calcula siempre.
- **Impacto:** se filtran existencias de otra faena.
- **Corrección:** devolver `null` si no se cumple `canManage && inScope`.

#### NP-7 (previo NP4-12) · Low · Un fallo de la base en el consumo queda como «pendiente de conciliar» con el texto crudo de la consulta

- **Archivo y líneas:** `lib/services/mantencion/parts/consumption.ts:87-90`; `records-create-parts.ts:136`. Contraste: `record-lifecycle.ts:117-119`.
- **Evidencia (leído en código):** `message.slice(0, 300)` incluye el texto «Failed query: … params».
- **Impacto:** el mecánico y la jefatura ven SQL y parámetros, y un deadlock queda tratado como pendiente en vez de reintentarse.
- **Corrección:** separar los errores de negocio de los de base, con mensaje genérico, log y reintento ante 40P01.

#### NP-8 · Low · Al liberar, la línea pendiente hereda el repuesto elegido por la jefatura y no el que pidió el mecánico

- **Archivo y líneas:** `lib/services/mantencion/parts-notes/line-release.ts:278`; `parts-notes/resolve.ts:117, 122`.
- **Evidencia (leído en código):** al reservar, la línea se divide antes de sobrescribir el producto; al liberar, después.
- **Impacto:** inconsistente con la decisión D16 del ADR.
- **Corrección:** pregunta cerrada: ¿la línea nacida de una liberación lleva el repuesto pedido o el elegido?

#### NP-9 · Low · Rechazar una línea valida el alcance antes del bloqueo y no lo repite

- **Archivo y líneas:** `lib/services/mantencion/parts-notes/resolve.ts:151-159`. Contraste: `:82-89`.
- **Evidencia (leído en código):** `assertCanManage` corre fuera de la transacción.
- **Impacto:** un traslado concurrente permite rechazar una línea de otra faena.
- **Corrección:** repetir `assertCanManage` con la fila bloqueada.

#### NP-10 · Low · Rechazar o reabrir la nota entera no deja rastro por línea

- **Archivo y líneas:** `lib/services/mantencion/parts-notes/transitions.ts:186-192, 203-207`.
- **Evidencia (leído en código):** hacen un `UPDATE` directo sin `rejectLineTx` ni `writeTrail` por línea.
- **Impacto:** hay menos auditoría por línea que en el resto de los caminos.
- **Corrección:** pasar por `rejectLineTx` o escribir un evento por línea.

#### NP-11 · Low · Recepción y conteo físico toman el año del código con `getFullYear()` del servidor

- **Archivo y líneas:** `lib/services/receiving.ts:170`; `lib/services/physical-inventory.ts:135`.
- **Evidencia (leído en código):** `const year = new Date().getFullYear()` y `nextCodeTx(tx, "CON", new Date().getFullYear())`.
- **Impacto:** con el servidor en UTC, entre las 21:00 y las 24:00 del 31-12 en Chile, el código sale con el año siguiente.
- **Corrección:** usar `codeYear()`. Revisar por qué la regla `no-restricted-syntax` no lo detecta.

#### NP-12 · Low · Si falla el descarte del borrador tras un envío a compras fallido, la línea queda «en compra» apuntando a un borrador

- **Archivo y líneas:** `lib/services/mantencion/parts-notes/send-to-purchase.ts:107-113, 176-181`.
- **Evidencia (leído en código):** `discardDraft` sólo registra el error.
- **Impacto:** la línea queda «en compra» sin ninguna solicitud visible.
- **Corrección:** desvincular en la misma transacción, o devolver la línea a pendiente.

#### NP-13 (previos NP4-9 y NP4-10) · Low · La conciliación dice «No alcanza para lo declarado», y el Excel de repuestos de la OT parte una línea en dos filas

- **Archivo y líneas:** `components/mantencion/jefatura/notas-pedido/conciliation-list.tsx:46`; `lib/services/mantencion/work-orders/export-parts.ts:113-114, 126`.
- **Evidencia (leído en código):** sigue el mismo texto, y la clave de agrupación cambia entre la línea sin producto y su reserva.
- **Impacto:** un mensaje que confunde y un Excel con filas duplicadas.
- **Corrección:** las indicadas en el informe del 26-11.

#### APP-6 · Low · El catálogo «todos» entrega la flota completa a un usuario sin faenas

- **Archivo y líneas:** `lib/services/mantencion/catalog.ts:58-59, 243-247`.
- **Evidencia (leído en código):** `otherIds = places.all` sin filtrar.
- **Impacto:** exposición acotada de la flota a una cuenta sin faenas asignadas.
- **Corrección:** devolver `equipment: []` cuando la cuenta no es global y no tiene faenas. Test.

#### APP-7 · Low · La emisión de credenciales de dispositivo no tiene límite

- **Archivo y líneas:** `app/api/mantencion/dispositivo/route.ts:29-47`; `lib/services/mantencion/device-credentials.ts:111-189`.
- **Evidencia (leído en código):** cada `deviceId` nuevo crea una credencial de 30 días. Revocar invalida todas las anteriores (`sync-auth.ts:70`).
- **Impacto:** acumulación de credenciales vivas.
- **Corrección:** `consumeFixedWindowLimit` por usuario.

#### APP-8 · Low · Un login correcto borra el contador de intentos de toda la IP

- **Archivo y líneas:** `lib/auth/auth.ts:123-124`.
- **Evidencia (leído en código):** `persistentRecordSuccess(clientIp)`.
- **Impacto:** en una faena detrás de NAT, cualquier login válido reinicia el límite por IP. El límite por correo sigue activo.
- **Corrección:** no limpiar el contador de la IP cuando el login es correcto.

#### APP-9 (previo APP-22) · Low · La miniatura de cada foto se regenera en cada GET

- **Archivo y líneas:** `lib/services/mantencion/photos.ts:229-241`; `app/api/mantencion/sync/fotos/[id]/route.ts:100-115`.
- **Evidencia (leído en código):** `sharp().resize().jpeg()` corre en cada petición.
- **Impacto:** consumo de CPU por petición.
- **Corrección:** generar la miniatura al guardar la foto, o cachearla.

#### APP-10 · Low · El motor de sync se traga los errores de la pasada

- **Archivo y líneas:** `lib/mantencion/client/sync-engine.ts:55`.
- **Evidencia (leído en código):** `.catch((): SyncReport => ({ ...EMPTY }))`.
- **Impacto:** una pasada fallida no queda registrada ni reprogramada.
- **Corrección:** reportar el error y fijar `nextAttemptAt`. Test.

#### APP-11 (previos APP-4, APP-6, APP-12, APP-20, APPN-7, APPN-8, APP4-3, APP4-6, APP4-7, UI4-1) · Low · Defectos del cliente PWA que siguen abiertos

- **Archivo y líneas:** `lib/mantencion/client/sync-engine.ts:88-93, 101-102, 119-124`; `lib/mantencion/client/api.ts:97-101, 261-268`; `lib/mantencion/client/accounts.ts:87-91`; `lib/mantencion/client/queue.ts:98-101`; `lib/services/mantencion/device-credentials.ts:335-338`; `components/mantencion/app/step-lectura.tsx:85`; `lib/services/mantencion/work-orders/catalog-items.ts:58` frente a `sync-ops.ts:106-119`; `lib/services/module-toggles-routes.ts:83`.
- **Evidencia (leído en código):** sin cambios desde el informe del 26-11. Un 403 pide volver a entrar; cualquier 2xx se da por enviado; revocar dice «sesión venció»; un 401 de una credencial reemplazada marca vencida la nueva; `postSimple` descarta el mensaje del servidor; los intentos de red cuentan como fallos; la faena de imputación y la actual no coinciden; el prefijo `/api/mantencion/sync` apaga NP y taller junto con Registros.
- **Impacto:** mensajes engañosos y reintentos mal contados en la app del mecánico.
- **Corrección:** las indicadas en el informe del 26-11 para cada ID.

#### CMB-11 · Low · La revisión TAE toma el candado del equipo después de actualizar la carga

- **Archivo y líneas:** `lib/services/fuel-tae/review.ts:56-61` (`UPDATE`) antes de `:104` (`lockVehicleSeries`); `submit.ts:194, 332-337`.
- **Evidencia (leído en código):** el orden es el inverso del del alta, y el propio comentario de `:99-103` lo advierte.
- **Impacto:** puede haber un interbloqueo (40P01) con un envío simultáneo.
- **Corrección:** mover `lockVehicleSeries` antes del `UPDATE`.

#### CMB-12 · Low · Las reversas TAE y de operaciones borran en cascada las decisiones de revisión, sin registrar cuáles, y dejan las evidencias en disco

- **Archivo y líneas:** `db/schema/fuel-control.ts:75` y `db/schema/fuel-tae.ts:208` (ON DELETE CASCADE); `app/(app)/combustibles/tae/importar/actions.ts:236-270`; `lib/combustibles/control/projection.ts:54-68`.
- **Evidencia (leído en código):** la auditoría sólo guarda conteos.
- **Impacto:** se pierde sin rastro qué cargas aprobadas o rechazadas se borraron. La reversa de operaciones no toca estados de cuenta, porque `fuel_loads` no tiene lote.
- **Corrección:** auditar los ids y su `reviewStatus` antes de borrar, y eliminar las evidencias después del commit.

#### CMB-13 · Low · La importación de operaciones crea y edita vehículos sin auditoría

- **Archivo y líneas:** `app/(app)/combustibles/actions-operaciones.ts:233-270`.
- **Evidencia (leído en código):** no hay `recordAudit` en el alta ni en la edición.
- **Impacto:** cambios de código, marca y modelo sin rastro.
- **Corrección:** `recordAudit` con `tx` por cada vehículo creado o modificado.

#### CMB-14 · Low · El endpoint público `/api/tae/identity` responde 500 ante un JSON mal formado

- **Archivo y líneas:** `app/api/tae/identity/route.ts:25` (`request.json()` fuera de try).
- **Evidencia (leído en código):** las demás rutas públicas sí lo protegen.
- **Impacto:** un 500 en una ruta pública y ruido en los logs.
- **Corrección:** envolverlo en try y responder 400. Test.

#### CMB-15 · Low · La página pública de resultado TAE muestra la nota interna del revisor

- **Archivo y líneas:** `app/(public)/tae/resultado/[token]/page.tsx:11-13, 21`; `lib/services/fuel-tae/review.ts:53-54`.
- **Evidencia (leído en código):** `reviewNote` se interpola en el mensaje.
- **Impacto:** el operador, o cualquiera con el token, lee la nota interna.
- **Corrección:** mostrar un texto fijo por estado. Pregunta cerrada: ¿la nota del revisor es para el operador?

#### CMB-16 (previo COM-001, parte 2, de `auditoria/03-combustibles`) · Low · Un movimiento de estanque no valida el saldo disponible ni la capacidad

- **Archivo y líneas:** `lib/combustibles/fuel-cycle.ts:63-150` (`createFuelCycleMovement`).
- **Evidencia (leído en código):** no compara contra el saldo ni contra la capacidad. La parte 1 de COM-001 (el saldo calculado como flujo) está resuelta (`:316-320`).
- **Impacto:** el estanque puede quedar con un saldo negativo o sobre su capacidad.
- **Corrección:** validar el saldo y la capacidad bajo bloqueo. Test.

#### PAN-6 · Low · En el Excel filtrado por contrato, la hoja «Indicadores» suma todas las faenas

- **Archivo y líneas:** `app/(app)/control-operacional/actions.ts:61, 107-124, 173`.
- **Evidencia (leído en código):** `sumIfPresent` recorre `operationalAssets`, no `exportedAssets`.
- **Impacto:** el mismo archivo trae dos totales distintos.
- **Corrección:** sumar sobre `exportedAssets`, o rotular «sin filtro de contrato». Test.

#### PAN-7 (relacionado con CO-062) · Low · El período del Panel y de su Excel no tiene tope de rango

- **Archivo y líneas:** `lib/services/operational-control.ts:238-243`; `app/(app)/control-operacional/page.tsx:77-87`. Contraste: `lib/indicators/period.ts:52-56, 164` (tope de 5 años).
- **Evidencia (leído en código):** sólo se valida `from ≤ to`.
- **Impacto:** `?desde=0001-01-01&hasta=9999-12-31` recorre todas las tablas en cada carga y en cada export.
- **Corrección:** tope de 5 años con el aviso `invalidRange`. Test.

#### PAN-8 · Low · El dashboard incluye el día 1 del mes siguiente en la ventana de combustible

- **Archivo y líneas:** `app/(app)/dashboard/sections/fleet-section.tsx:52, 86-87` (`toDate: bounds.currentEnd.slice(0,10)`); `lib/combustibles/fuel-control-overview.ts:53, 185` (`lte`).
- **Evidencia (leído en código):** se compara con `lte` contra el inicio del mes siguiente.
- **Impacto:** la «Brecha tarjeta TAE vs. facturado» incluye un día de más.
- **Corrección:** `addDaysToPlainDate(bounds.currentEnd, -1)`. Test.

#### PAN-9 · Low · «Por revisar» de combustible cuenta cargas que la sesión no puede decidir

- **Archivo y líneas:** `lib/combustibles/inbox/queries.ts:788-798, 1079-1082`; `app/(app)/layout.tsx:99`; `app/(app)/control-operacional/attention-tiles.ts:166-196`.
- **Evidencia (leído en código):** los contadores no filtran por `approve_flagged` ni por `review_anomalies`, y un tipo que falla suma 0.
- **Impacto:** un usuario de sólo lectura ve «N por decidir» que no puede resolver, el mismo patrón de PEND-001.
- **Corrección:** filtrar por la capacidad de decidir cada tipo. Pregunta cerrada: ¿el usuario de sólo lectura debe ver el conteo?

#### PAN-10 · Low · El Panel muestra y exporta los días de uso personal sin exigir permiso de Flota

- **Archivo y líneas:** `lib/services/operational-control.ts:744, 814`; `lib/operational-control/export-columns.ts:46, 143`.
- **Evidencia (leído en código):** la columna es incondicional.
- **Impacto:** quien entra al Panel sólo con Prevención o Combustible ve qué equipos tuvieron uso personal.
- **Corrección:** pregunta cerrada: ¿se exige `flota:view`? Si es así, devolver null y omitir la columna.

#### PAN-11 · Low · «Costo por km u hora» atribuye a falta de GPS lo que es una falla de compras o combustible

- **Archivo y líneas:** `app/(app)/control-operacional/gps-cross-checks.tsx:43-44, 77-89`; `lib/services/operational-control.ts:873-876`.
- **Evidencia (leído en código):** sólo considera degradados los «medidores GPS».
- **Impacto:** el texto da una causa falsa.
- **Corrección:** usar las fuentes degradadas reales. Test de render.

#### PAN-12 · Low · El Panel se traga tres errores sin dejar log

- **Archivo y líneas:** `app/(app)/control-operacional/page.tsx:104-106, 108-110, 111-115`.
- **Evidencia (leído en código):** `.catch(() => null)` sin `logger`.
- **Impacto:** el usuario ve «Sin dato» y no queda nada para diagnosticar.
- **Corrección:** `logger.error` en cada catch.

#### PAN-13 · Low · Un caso de integridad verificado no se reabre si reaparece la misma evidencia

- **Archivo y líneas:** `lib/services/operational-integrity/ledger.ts:208-217, 274-278`.
- **Evidencia (leído en código):** `onConflictDoNothing` por (caseId, fingerprint), de forma permanente.
- **Impacto:** un cierre falso si el mismo descuadre vuelve con evidencia idéntica.
- **Corrección:** pregunta cerrada: ¿reabrir el caso cuando reaparece?

#### PAN-14 · Low · «Mandato vence pronto» usa el `NOW()` de la sesión de Postgres y no el día chileno

- **Archivo y líneas:** `lib/services/operational-work-queue.ts:1375`. Contraste: `:1351-1367, 984, 988`.
- **Evidencia (leído en código):** `TO_CHAR((NOW() + INTERVAL '60 days'), …)`.
- **Impacto:** entre las 20:00 y las 24:00 de Chile, el umbral se corre un día.
- **Corrección:** `((now() AT TIME ZONE 'America/Santiago')::date + 60)`.

#### FLO-4 · Low · `driverMappingId` llega al cliente aunque el usuario no tenga `flota:view_gps_driver`

- **Archivo y líneas:** `lib/services/fleet-gps.ts:211-222`; `lib/integrations/fleet-gps/merge-latest.ts:213`; `app/(app)/flota/monitoreo/page.tsx:25`.
- **Evidencia (leído en código):** el spread incluye la clave, y sólo se oculta `driverName`.
- **Impacto:** un id seudónimo y estable del conductor llega a quien no debe ver al conductor.
- **Corrección:** omitirlo salvo con `canViewDriver`. Test.

#### FLO-5 · Low · Editar vencimientos o propietario y anular documentos no revalida la faena ni el estado bajo bloqueo

- **Archivo y líneas:** `app/(app)/flota/actions.ts:293-340`; `lib/services/fleet-owners.ts:189-196`; `lib/services/fleet.ts:904-930` (el `voided` no tiene guarda `status <> 'voided'`).
- **Evidencia (leído en código):** los `update` filtran sólo por `id`.
- **Impacto:** anular dos veces el mismo documento deja dos auditorías, y un traslado concurrente permite editar un equipo de otra faena.
- **Corrección:** `FOR UPDATE`, revalidar la faena y agregar la guarda de estado con `returning`.

#### FLO-6 · Low · `fleet-onway-retention` no captura errores ni deja una señal de falla

- **Archivo y líneas:** `app/api/cron/fleet-onway-retention/route.ts:10-35`.
- **Evidencia (leído en código):** no tiene `try`, `logger` ni el contrato `respond`.
- **Impacto:** una purga fallida da un 500 genérico sin log.
- **Corrección:** `try`, `logger.error` y el contrato `failed`. Test.

#### TRV-7 · Low · La importación de equipos de combustible audita fuera de la transacción

- **Archivo y líneas:** `app/(app)/combustibles/actions-module/vehicles.ts:529-614` (transacción), `:620` (`recordAudit`).
- **Evidencia (leído en código):** la auditoría corre después del bloque.
- **Impacto:** una importación puede quedar sin rastro.
- **Corrección:** `recordAudit` con `tx`.

#### TRV-8 · Low · Con sólo `flota:view` se disparan consultas en vivo a OnWay y Wialon

- **Archivo y líneas:** `app/api/flota/monitoreo/refresco/route.ts:49-53, 65-70`; `modules/flota/manifest.ts:22`.
- **Evidencia (leído en código):** `requirePermission("flota:view")`. El comentario de `:37-48` declara que es intencional.
- **Impacto:** cualquier lector puede gastar la cuota de los proveedores externos.
- **Corrección:** pregunta cerrada: ¿el refresco exige `flota:manage_gps`? Si no, documentarlo en el manifest.

#### TRV-9 · Low · Hay `catch` vacíos en escrituras o limpiezas

- **Archivo y líneas:** `lib/combustibles/copec-sync.ts:407`; `lib/services/cron-lock.ts:221`; `components/mantencion/app/flow-screen.tsx:79`.
- **Evidencia (leído en código):** `.catch(() => {})`.
- **Impacto:** evidencias huérfanas, locks sin liberar y borradores que quedan sin ninguna señal.
- **Corrección:** `logger` en cada uno.

#### TRV-10 · Low · 35 archivos del alcance superan las 500 líneas (sin contar tests)

- **Archivo y líneas:** `lib/services/operational-work-queue.ts` 2006 · `lib/combustibles/copec-sync.ts` 1648 · `lib/combustibles/inbox/queries.ts` 1298 · `lib/combustibles/anomaly-detector.ts` 1002 · `lib/services/fleet.ts` 967 · `lib/services/operational-control.ts` 934 · `lib/services/mantencion/maintenance-work.ts` 904 · `lib/services/fleet-gps-indicators.ts` 778 · `lib/services/mantencion/consolidated-import.ts` 747 · `lib/services/mantencion/equipment-resolve.ts` 744 · `lib/services/fleet-transfers.ts` 729 · `components/mantencion/jefatura/ot/ot-action-dialogs.tsx` 709 · `lib/combustibles/fuel-log.ts` 708 · `lib/combustibles/fuel-log-detail.ts` 688 · `lib/services/mantencion/work-orders/transitions.ts` 682 · `lib/services/mantencion/equipment.ts` 681 · `lib/combustibles/sources-status.ts` 666 · `app/(app)/combustibles/actions-module/loads.ts` 664 · `lib/services/mantencion/consolidated-workbook.ts` 663 · `lib/combustibles/fuel-provider-ledger.ts` 656 · `lib/services/fleet-shifts-views.ts` 642 · `lib/combustibles/anomaly-cases.ts` 640 · `lib/services/mantencion/equipment-import.ts` 637 · `lib/mantencion/contracts.ts` 636 · `app/(app)/combustibles/actions-module/vehicles.ts` 636 · `app/(app)/combustibles/actions-consumos.ts` 604 · `app/(app)/flota/monitoreo/actions.ts` 603 · `app/(app)/combustibles/vehiculos/vehicle-form.tsx` 573 · `lib/services/mantencion/indicators.ts` 557 · `lib/combustibles/consumption-dashboard.ts` 556 · `lib/combustibles/equipment/get-equipment-file.ts` 552 · `app/(app)/mantencion/panel/indicators-sections.tsx` 546 · `app/(app)/flota/actions.ts` 525 · `lib/combustibles/copec-ws.ts` 515 · `lib/combustibles/control/imports/service.ts` 505.
- **Evidencia (leído en código):** `wc -l`. EQ-1, EQ-3, CMB-1, CMB-3, OT-2 y OT-4 están en archivos de esta lista, pero ninguno de esos defectos se debe al tamaño.
- **Impacto:** dificultan la revisión y concentran defectos en los mismos archivos.
- **Corrección:** partir primero `operational-work-queue.ts` y `copec-sync.ts`, por fuente y por fase.

### Informational

#### FLO-7 · Informational · Apagar Monitoreo GPS también detiene la purga de retención

- **Archivo y líneas:** `app/api/cron/fleet-onway-retention/route.ts:27-30`.
- **Evidencia (leído en código):** responde `disabled` cuando `/flota/monitoreo` está apagado. Es intencional, y `auditoria/03-flota-gps` lo dejó como observación de diseño.
- **Impacto:** con el módulo apagado, los datos de ubicación dejan de borrarse.
- **Corrección:** pregunta cerrada: ¿la purga corre aunque el módulo esté apagado?

#### FLO-8 · Informational · El origen del cron se toma del primer valor de `x-forwarded-for`

- **Archivo y líneas:** `lib/security/cron-auth.ts:20-23`; `app/api/cron/fleet-onway-sync/route.ts:21`; `fleet-wialon-sync/route.ts:22`.
- **Evidencia (leído en código):** el secreto sigue siendo obligatorio; sólo el rate limit por origen se puede eludir.
- **Impacto:** ninguno sin el secreto.
- **Corrección:** usar sólo la IP que agrega el proxy de confianza.

#### EQ-9 · Informational · El ciclo de una pauta cíclica sale de los intervalos activos

- **Archivo y líneas:** `lib/mantencion/schedule.ts:25-27`; `lib/services/mantencion/schedule-versions.ts:31`.
- **Evidencia (leído en código):** desactivar el intervalo mayor cambia el ciclo de todos los equipos con esa pauta. Los bordes probados (hito exacto, salto de dos hitos, retroceso, cambio de unidad, sin lecturas) dan resultados correctos.
- **Impacto:** la próxima mantención se mueve sin que cambien los registros.
- **Corrección:** advertirlo al publicar la versión de la pauta.

#### EQ-10 (previos EQ-3, EQ-4 y EQN-10 del 26-11) · Informational · Decisiones de producto pendientes en las fichas de equipo

- **Archivo y líneas:** `lib/services/mantencion/equipment.ts:19-31, 49-50` (Mantención reescribe tipo, marca, modelo y año de la flota), `:338` (la baja apaga `fuel_vehicles.isActive` en toda la plataforma); `lib/services/mantencion/records-create-validate.ts` (la preventiva declarada no sirve de piso).
- **Evidencia (leído en código):** el comportamiento no cambió desde el informe del 26-11.
- **Impacto:** depende de la decisión.
- **Corrección:** preguntas cerradas: ¿Mantención puede pisar los datos de Flota? ¿La baja en Mantención da de baja el vehículo en toda la plataforma? ¿La preventiva declarada es el piso de la lectura?

#### OT-16 · Informational · Las líneas de NP que el sistema rechaza automáticamente quedan a nombre de quien cerró la OT

- **Archivo y líneas:** `lib/services/mantencion/parts-notes/line-rejection.ts:65-66, 124-127`.
- **Evidencia (leído en código):** `resolvedByUserId` es el actor humano también cuando el rechazo es `automatic`.
- **Impacto:** la auditoría atribuye a una persona un rechazo que hizo el sistema.
- **Corrección:** `resolvedByUserId = null` cuando el rechazo es automático.

#### REG-8 · Informational · El alcance cruzado del sync es una decisión documentada que hay que confirmar

- **Archivo y líneas:** `lib/services/mantencion/records-create-validate.ts:55-62` (fuera de faena es sólo un aviso); `lib/services/mantencion/parts/consumption.ts:52`; `lib/services/mantencion/app-history.ts:26-28, 186-197`; `lib/services/mantencion/photos.ts:200-219`; `docs/mantencion/ESPECIFICACION.md:57`.
- **Evidencia (leído en código):** cualquier cuenta con `mant:app:use` firma y descuenta repuestos en equipos de otra faena, y lee el historial y las fotos de todas.
- **Impacto:** es intencional según la especificación.
- **Corrección:** preguntas cerradas: ¿un mecánico firma en equipos de otra faena? ¿Lee el historial y las fotos de todas las faenas?

#### REG-9 · Informational · `legacy-import` prepara borradores sin la regla de fotos

- **Archivo y líneas:** `lib/services/mantencion/legacy-import.ts:138-205`.
- **Evidencia (leído en código):** no tiene ruta, UI ni insertor.
- **Impacto:** ninguno hoy.
- **Corrección:** si se conecta, pasar por `records-create-validate.ts:98-111`.

#### APP-12 · Informational · La credencial de dispositivo se guarda en claro en IndexedDB, y el bloqueo del PIN depende del reloj del teléfono

- **Archivo y líneas:** `lib/mantencion/client/accounts.ts:70-77, 131-145`; `lib/mantencion/client/pin.ts:4-6`; `lib/mantencion/client/types.ts:19-20`.
- **Evidencia (leído en código):** corresponde a la decisión D7. El PIN sólo protege el cambio de cuenta.
- **Impacto:** con un teléfono robado, la única salida es que la jefatura revoque la credencial.
- **Corrección:** pregunta cerrada: ¿se acepta así, o se usa una `CryptoKey` no exportable o se acorta la vida de la credencial?

#### APP-13 · Informational · El HTML del shell cacheado guarda el nombre y el correo de la última sesión

- **Archivo y líneas:** `app/(mecanico)/m/mantencion/page.tsx:24-36`; `public/mant-sw.js:43-53`.
- **Evidencia (leído en código):** el service worker cachea el HTML con la identidad.
- **Impacto:** en una tablet compartida sin señal se ve quién usó la app por última vez.
- **Corrección:** inyectar la identidad desde IndexedDB y no desde el HTML.

#### NP-14 · Informational · Quien pide una NP puede aceptarla y aprobar su compra

- **Archivo y líneas:** `lib/services/mantencion/parts-notes/transitions.ts:118-159`; `send-to-purchase.ts:122-126, 186-193`; `modules/mantencion-equipos/manifest.ts:35-42`.
- **Evidencia (leído en código):** ningún camino compara `requestedByUserId` con el actor, y el ADR no lo exige.
- **Impacto:** depende de la decisión.
- **Corrección:** pregunta cerrada: ¿se bloquea que quien pide acepte o apruebe su propia NP?

#### NP-15 · Informational · El módulo `repuestos` no apaga las NP ni sus reservas

- **Archivo y líneas:** `lib/services/module-toggles-routes.ts:83, 92, 115, 238`; `lib/services/module-toggles.ts:40-43`.
- **Evidencia (leído en código):** los permisos `mant:np:*` pertenecen a `mantencion_equipos`.
- **Impacto:** con `repuestos` apagado, la bandeja de NP, las reservas y el ajuste siguen activos.
- **Corrección:** pregunta cerrada: ¿«repuestos» debe apagar también las NP y las reservas?

#### CMB-17 · Informational · Deuda técnica y documentación de Combustible

- **Archivo y líneas:** `app/(app)/combustibles/tae/importar/actions.ts:212-230` (cuatro bloques `if (… && false)`); `app/api/cron/fuel-aramco-sync/` (directorio vacío; Aramco está retirado); `auditoria/03-combustibles/hallazgos.md` (todavía menciona los crons de Aramco); `app/(app)/combustibles/actions-module/loads.ts:125-133` y `export.ts:21-25` (`Number()`, mitigado por `type=number`); `lib/combustibles/copec-ws.ts` (usuario y clave en la query string por diseño del proveedor; los errores se redactan); `lib/combustibles/load-status.ts:90, 107` (CO-015: una carga sin estado de cuenta sigue editable).
- **Evidencia (leído en código):** sin defecto actual.
- **Impacto:** ninguno directo.
- **Corrección:** borrar el código muerto y el directorio vacío, y actualizar la documentación. Pregunta cerrada sobre CO-015: ¿una carga ya registrada sigue editable mientras no esté en un estado de cuenta?

#### PAN-15 · Informational · Riesgos latentes en la cola de trabajo y el escaneo de integridad

- **Archivo y líneas:** `lib/services/operational-work-queue.ts:355-380` (`getOperationalDetailWorkItem` no exige `purchasing:view`; hoy sólo lo usan los tests), `:919-955` (el join de pago por folio + RUT puede duplicar filas y romper el cursor), `:1609-1610` (búsqueda sin escapar `%` ni `_`); `lib/services/operational-integrity/ledger.ts:106-112, 175-189` (recepciones sin ventana incremental, N+1 por OC).
- **Evidencia (leído en código):** sin defecto observable hoy.
- **Impacto:** un costo que crece con el histórico, y una posible fuga si se conecta la función a una ruta.
- **Corrección:** exigir `purchasing:view` antes de exponerla y desduplicar el join.

#### TRV-11 · Informational · Los crons de snapshots corren sólo en GitHub Actions y el comentario del horario está mal

- **Archivo y líneas:** `.github/workflows/operational-metric-snapshots.yml:4-7`; `operational-snapshot-health.yml:4-8`.
- **Evidencia (leído en código):** no están en `docker-compose.yml` ni en `scripts/cron-runner.mjs`, ni escriben en `cron_runs`. El comentario «01:15 America/Santiago» corresponde a 04:15 UTC, que son las 00:15 en horario estándar chileno (UTC-4). Los otros 10 crons del alcance están programados en `docker-compose.yml:430-476`, con cadencias que coinciden con sus contratos; `fuel-aramco-sync` no existe.
- **Impacto:** las corridas de snapshots no aparecen en el libro de crons de la plataforma.
- **Corrección:** registrarlas en `cron_runs` y corregir el comentario.

#### TRV-12 · Informational · Desviaciones de estilo frente a los patrones obligatorios

- **Archivo y líneas:** `<label>` sin `Field` en `app/(app)/combustibles/fuentes/copec-sync-status.tsx:371, 378, 414`, `app/(app)/combustibles/vehiculos/vehicle-form.tsx:491`, `app/(app)/combustibles/fuentes/agregar/sellos/tae-import-report-form.tsx:106, 146`, `components/fleet/transfer/transfer-equipment-list.tsx:58, 70` y `components/mantencion/app/`; descarga manual del Excel de errores en `lib/combustibles/wizard-helpers.tsx:22-29` (Blob y ancla, `writeBuffer().then` sin catch).
- **Evidencia (leído en código):** son accesibles y no hay CSV en el alcance.
- **Impacto:** sólo de estilo.
- **Corrección:** migrar a `Field` y `ExportButton` cuando se toquen.

#### TRV-13 · Informational · Hay literales de prueba con forma de secreto en archivos versionados de E2E

- **Archivo y líneas:** `e2e/helpers.ts:17` (constante de firma de sesión E2E, usada en `:21, :33`); `e2e/combustibles-rediseno.spec.ts:38` (token de prueba). No se citan sus valores.
- **Evidencia (leído en código):** ningún código de producción los referencia. `git ls-files` sólo versiona `.env.example`, con las claves vacías; `.env`, `.env.local` y `.env.dev.local` están ignorados (`.gitignore:52-53, 104-109`; `.dockerignore:13`).
- **Impacto:** ninguno en producción.
- **Corrección:** moverlos a variables de entorno de E2E.

#### TRV-14 · Informational · Dos layouts consultan si el registro existe antes del guard de la página

- **Archivo y líneas:** `app/(app)/flota/[id]/layout.tsx:9-20`; `app/(app)/combustibles/cargas/[origen]/[id]/layout.tsx:12-17`.
- **Evidencia (leído en código):** `requireRecord` corre antes del permiso.
- **Impacto:** cualquier sesión puede distinguir por 404 o 200 si un id existe.
- **Corrección:** validar el permiso en el layout antes de `requireRecord`.

#### TRV-15 · Informational · `vitest.non-pglite.config.ts` no excluye `referencia-resolver-onway/**`, a diferencia de `vitest.config.ts`

- **Archivo y líneas:** `vitest.non-pglite.config.ts` (`exclude`); `vitest.config.ts:24`.
- **Evidencia (reproducido):** `npm run test:fast` local toma `referencia-resolver-onway/tests/flota-consolidar.test.ts`, un directorio local no versionado (`.git/info/exclude:35`), y falla con «Cannot find package 'yaml'».
- **Impacto:** el CI no tiene ese directorio, pero en local `test:fast` falla aunque el código versionado esté bien.
- **Corrección:** agregar `"referencia-resolver-onway/**"` al `exclude` de `vitest.non-pglite.config.ts`.
