# Verificación

Entorno: Mac del desarrollador, Node 22.13.1, Postgres.app 18 en una instancia desechable (`.pg-e2e`, :55432). Las pruebas E2E corren en un worktree aparte (`bodega-wt/e2e-vinc`), con base propia `bodega_e2e_vinculacion` y el puerto 3126, para no tocar el `next dev` del usuario ni las corridas de otras sesiones. Todo pasó por `scripts/run-resource-guard.sh`. No se tocaron producción ni datos reales, y no se enviaron avisos.

## Puertas

| Puerta | Resultado | Nota |
|---|---|---|
| `npm run typecheck` | En verde | Árbol completo integrado. |
| Tipos con los validadores de rutas de Next (`tsconfig.json` + `.next/types`) | En verde tras corregir 1 error | La compilación E2E encontró un error de tipos en `programa-preventivo-section.tsx` (campo `instrument` agregado durante la integración). `npm run typecheck` no lo ve porque excluye `.next/**` a propósito. |
| `npm run lint` | En verde | |
| `npm run test:fast` (completo) | 30.601 pasan, 2 fallan → corregidas | Las 2 fallas venían de ajustes de integración (mock de `describePdtpInstrument`; fixture de conector sin eventos que acrediten). Se volvieron a correr los archivos afectados: 13 archivos, 221 pruebas en verde. |
| PGlite enfocada (30 archivos: suites nuevas y afectadas) | 572 pasan | Antes de las correcciones de la revisión. Ver «Correcciones de la revisión». |
| `npm run db:verify-migrations` | 435 entradas verificadas | Checksum de la 0434 registrado. Una segunda `db:generate` reporta «No schema changes». |
| Dorado de cumplimiento 2025 | Regenerado | Sólo cambiaron 14 huellas sha256 de la planilla (la fila de actividad trae `coverage_counting`). Todas las cifras son idénticas; se comprobó quitando los hashes. |
| `test:pglite` completo, `npm run build` y `test:e2e` completos | No corridos | Se corrieron los subconjuntos afectados (abajo). El resto lo cubre el CI antes del despliegue. |

## E2E (Playwright, base y puerto aislados)

Primera corrida (commit `92484c0c7` + arreglo de tipos), 14 specs:
- **91 pasan, 2 omitidas (por diseño del spec), 2 fallan.** Las 2 fallas eran del spec nuevo: el editor no ofrecía «Crear nueva» (sólo Administración lo hacía) y el fixture no trae catálogo de responsables. Se corrigió el producto (ver abajo) y el spec.
- Pasan sin cambios los specs existentes de las pantallas tocadas: `pdtp-habilitacion` (actualizado a «Centro de vinculaciones»), `prevencion-inspecciones-catalogo` (actualizado al panel «Programa preventivo»), `capacitacion-paginada`, `pdtp-flow`, `pdtp-annual-adjustments`, `pdtp-objetivos`, `pdtp-planificacion-presets`, `prevencion-curso-art16`, `prevencion-odi-capacitacion`, `prevencion-emergencias-simulacros`, `densidad-kpi-filtros`, `densidad-kpi` y `matriz-estados`.

Corrida final: ver «Resultado final».

## Correcciones de la revisión independiente (Opus, solo lectura)

| # | Gravedad | Hallazgo | Corrección | Prueba |
|---|---|---|---|---|
| 1 | Alto | Vincular un curso con números heredados hacía que sus sesiones acreditaran actividades históricas (doble conteo en la N°63) | Los hechos de sesión se rutean sólo por vínculos operativos | `pdtp-training-coverage` |
| 2 | Alto | Anular una asistencia o sesión EPP no revocaba la N°63 por persona | Se revoca si la persona no tiene otra evidencia del año (otra sesión o el acta de ingreso) | `pdtp-training-coverage` |
| 3 | Medio | Emisión y revocación de sesiones después del commit, sin rescate | Pendientes en el libro dentro de la transacción de la sesión; el reconciliador reintenta | `pdtp-training-coverage` |
| 4 | Medio | Planes de emergencia sin filtro de alcance; vínculo a otra faena | Filtro por alcance (lo ajeno se redacta) y el vínculo queda fijado a la faena del plan | `pdtp-instrument-links` |
| 5 | Medio | Carrera entre el selector de catálogo y vincular | Mismo advisory lock por instrumento | `pdtp-instrument-links` (`pg_locks`) |
| 6 | Medio | La reconciliación mezclaba versiones del programa | Clasifica contra la versión dueña del período (`other_version`) | `pdtp-link-reconciliation` |
| 7 | Bajo | La revisión de una inspección reescribía la fila del libro de su ejecución | Hechos nativos con su propia fecha, sin reescribir la fila compartida | `pdtp-link-reconciliation` |
| 8 | Bajo | `validFrom` fuera del período o sobre meses cerrados | Dentro del período del programa y sin meses cerrados entre esa fecha y hoy | `pdtp-instrument-links` |
| 9 | Bajo | Actividades manuales o por evento aceptaban vínculos | El servicio rechaza y el motor ignora con diagnóstico | `pdtp-instrument-links`, `pdtp-instrument-link-accreditation` |
| 10 | Bajo | Desvincular en programa archivado o cerrado | Rechazado; cerrar con `validUntil = hoy` queda documentado | `pdtp-instrument-links` |

## Casos de aceptación del encargo

| Caso | Dónde se demuestra |
|---|---|
| 1. Actividad primero, tramitar y activar pendiente, vincular después sin alterar la huella | PGlite `pdtp-activity-accreditation-config` (envío, activación, huella idéntica) + E2E `pdtp-vinculacion-bidireccional` (actividad primero) |
| 2. Instrumento primero, ida y vuelta con recarga | E2E `pdtp-vinculacion-bidireccional` (instrumento primero) |
| 3. Evento y constancia | PGlite `pdtp-instrument-link-accreditation` (obligación por incidente cerrada por el mismo caso, otro incidente no) · constancia: `pdtp-constancias` |
| 4. Aislamiento | PGlite `pdtp-instrument-link-accreditation` (instrumento parecido, otra faena, otro año, vigencia, modo instrumento) + `pdtp-instrument-links` (faena A configurada y B pendiente) |
| 5. Múltiples asociaciones | PGlite `pdtp-instrument-links` (B conserva A, quitar B conserva A, el último no revive heredados, idempotencia, huella vieja) |
| 6. Población 12 + 8 − 2 = 18 de 20, 90 %; 17 → 85 % | PGlite `pdtp-training-coverage` (con paridad entre «Ver cálculo» y el indicador) |
| 7. Reversión | PGlite `pdtp-training-coverage` (repetida conserva, única descuenta, sesión anulada) + `pdtp-indicators-reopen-revocation` (existente) |
| 8. Frecuencia y plazos | Motor existente sin cambios (`compliance.ts`, ramas `closed_on_time` y resto intactas): `pdtp-compliance-*`, `pdtp-coverage-*` |
| 9. Semántica de módulos | Conectores existentes intactos y sus suites en verde. Los hechos nuevos (sesión y asistencia) tienen pruebas de contrato |
| 10. Ciclo de vida | PGlite `pdtp-instrument-links` (borrador, retirado, sustituido) + `pdtp-activity-accreditation-config` (revisión, copia anual sin ejecuciones) + `pdtp-period-closures` |
| 11. Seguridad y lote | PGlite `pdtp-instrument-links` (prohibido, vista previa sin revelar, conflicto previo a escribir, atómico) + unit de acciones |
| 12. Importación y recuperación | Importación sin instrumentos (A2) + reconciliación (`pdtp-link-reconciliation`, `pdtp-training-coverage`) |
| 13 y 14. Conservación y claridad | `conservacion-funciones.md` + recorrido con perfiles (abajo) |

## Resultado final

| Puerta | Resultado | Commit |
|---|---|---|
| `npm run typecheck` | En verde | final |
| `npm run lint` | En verde (0 errores) | `e2704481e` |
| `npm run test:fast` completo | **2.083 archivos, 30.686 pruebas en verde, 0 fallas** (308 omitidas por diseño del repo) | `e2704481e` |
| PGlite enfocada: 32 archivos (vínculos, motor, reconciliación, cobertura por personas, configuración y huella, copia, cálculo, Capacitación, EPP, acta de ingreso, taxonomía, golden) | **657 pruebas en verde** | final (`pdtp-training-coverage` 48/48 tras ajustar 2 textos) |
| E2E: 14 specs de las pantallas tocadas, incluidos los dos órdenes de vinculación | **93 en verde, 2 omitidas por diseño, 0 fallas** | `e2704481e` |
| `npm run db:verify-migrations` | 435 entradas, checksums en verde | `ddceca6fa` (la 0434 no cambió después) |

El último commit sólo cambia textos y la evaluación de la meta de «Ver cálculo» en programas no activos. Lo cubren sus pruebas PGlite y unitarias (21/21 de la hoja y su acción), así que la E2E no se repitió.

Defectos que encontró la propia E2E y se corrigieron antes del cierre:
1. El selector «Usar existente / Crear nueva» vivía dentro del bloque de Administración: el editor nunca ofrecía escribir la actividad libre. Se corrigió y tiene prueba unitaria.
2. Los vínculos y el buscador nombraban la actividad por su texto largo, mientras el editor usa el título de catálogo. Ahora los tres usan el título.

## Recorrido con perfiles

Ver `recorrido-perfiles.md`.

## E2E completa (todos los specs del repositorio, commit `2788435b6`)

Se corrió en un worktree desechable, con base propia (`bodega_e2e_full_vinc`), puerto 3127 y la compilación de producción.

| Corrida | Resultado |
|---|---|
| Completa, 4 workers | **1.304 en verde**, 15 fallas, 4 omitidas por diseño, 57 sin correr (describes en serie cortados por una falla) — 22,8 min |
| Los 15 archivos con falla, 1 worker, misma base | 363 en verde, 8 fallas: pasaron Combustible, el panel de Mantención, el historial, el reporte de gestión del PDTP, la ejecución de inspecciones y el flujo de MIPER |
| Los 6 archivos que seguían fallando (accesibilidad de MIPER, app del mecánico, equipos, pautas, escenario e interacciones de MIPER), 1 worker, **base recién reiniciada** | **322 de 322 en verde** |

Conclusión: las fallas de la corrida completa venían del cruce de datos entre workers sobre una base compartida y del estado que dejó la primera pasada; ninguna se reproduce sin concurrencia. Todos los archivos fallidos se corrieron completos en las repeticiones, incluidas las 57 pruebas que no corrieron.

## E2E dirigida sobre `089260fed` (tras la tercera pasada)

Se corrieron los 29 specs de las pantallas tocadas: PDTP, Centro, Capacitación, inspecciones completas, emergencias, densidad y accesibilidad. Misma compilación de producción, base recién reiniciada y 3 workers.

**431 en verde, 2 omitidas por diseño, 2 fallas.** Las dos fallas eran de inspecciones y se investigaron con la traza de Playwright:

| Prueba | Qué pasó | Causa | Corrección |
|---|---|---|---|
| `prevencion-inspecciones-offline-sync.spec.ts:84` (reenvío idempotente de un cierre) | Sola, falla 3 de 3: cuenta **3** envíos en vez de 2. Bajo carga, el reenvío salía solo antes de que «Enviar ahora» se habilitara. | La línea «Se imputará a / Se imputó a» de la ficha se consultaba con una **acción de servidor** al montar y al cambiar de estado. La prueba cuenta toda acción de servidor de la ficha como un envío, y con razón: Next despacha esas acciones de a una, así que la consulta compartía cola con el autoguardado y el cierre en la pantalla de terreno sin conexión. | Defecto real del producto. La página calcula ahora la imputación en el servidor y la pasa como dato (`run-imputation-data.ts`), y la ficha no consulta nada al montarse. La regla de quién la ve queda en un solo lugar, `pdtpFactImputationPermissions`, compartida con la acción, que sigue sirviendo a los formularios. Commit `1f81d4877`. |
| `prevencion-inspecciones-ejecucion.spec.ts:340` (subir la planilla física) | Sola, pasa 3 de 3. Falla sólo con carga. | Carrera del helper `crearInspeccion`: miraba la URL una sola vez, justo al cerrarse el diálogo, y buscaba la fila de la bandeja mientras el `router.push` al detalle seguía en curso. La captura muestra el detalle ya abierto. | El helper espera a lo primero que ocurra: el detalle o la fila. Commit `1f81d4877`. |

## Repetición sobre `d0874e4d0` (tras corregir la imputación y N1–N3)

| Verificación | Resultado |
|---|---|
| `npm run typecheck`, `npm run lint` (también en el hook de pre-commit) | En verde |
| Unitarias de `components/prevention`, `prevencion/pdtp`, `prevencion/inspecciones`, `prevencion/capacitacion` y `lib/services/pdtp` | **141 archivos, 1.674 pruebas en verde** (incluye `run-imputation-data.test.ts`, nueva, y las de N1 y N2) |
| `next build` de producción, con los validadores de tipos de rutas | En verde |
| E2E dirigida: los mismos 29 specs, base reiniciada, 3 workers | **433 en verde, 2 omitidas por diseño, 0 fallas** (13,5 min). Pasan `offline-sync:84`, `ejecucion:340` y los dos órdenes de vinculación. |
| Quinta pasada del recorrido con perfiles | Los 5 puntos en verde: N1, N2, N3, la imputación en la ficha y el cierre sin conexión. Ver `recorrido-perfiles.md`. Con red vuelta sale **1** envío del cierre; al abrir la ficha salen **0** acciones de servidor. |

El recorrido encontró además **S1** (bajo): «Firma guardada» sin el nombre de quien firma no cuenta para el acta, y el bloque de firma no dice por qué. **Es previo a esta rama**: ni `components/prevention/signature-capture.tsx` ni `validateClosingAct` (`lib/prevention/inspections.ts`) cambian en ella. Queda fuera de este alcance y no se corrigió aquí.

## Fusión con `main` (22-12-2026)

Se fusionó sobre `1e9be07e9`, que traía `0434_fleet_tolls` y `0435_fleet_toll_time_known`. La migración de esta rama nunca se había subido: se retiró y Drizzle la generó de nuevo como `0436_pdtp_vinculacion_bidireccional`. El SQL es idéntico al anterior; cambian el número, la marca de tiempo y la foto del esquema. Las dos de peajes quedaron sin tocar. Las filas de arriba que nombran la 0434 son de antes.

| Verificación | Resultado |
|---|---|
| Segunda `db:generate` y `db:verify-migrations` | «No schema changes»; 437 entradas. El manifiesto suma también las 0433, 0434 y 0435, que `main` no había registrado |
| Actualización sobre una copia aislada con datos, primero con las migraciones de `main` y después con la 0436 | La 0436 se aplica (436 → 437). Actividades, ejecuciones, vínculos, cursos y sesiones quedan iguales. Una segunda vuelta no hace nada |
| Base desde cero | 437 aplicadas (E2E y PGlite) |
| Tipos y compilación de producción | En verde |
| Unitarias y PGlite de PDTP, prevención, flota, peajes, navegación y las que recorren todo el código | En verde, salvo las 6 que ya fallan en `main` |
| E2E de PDTP, flota y menú de Control operacional | 68 de 70. Una falla ya está en `main`. La otra era de la prueba y se corrigió: repetida con las que corrían a la vez, 23 de 23 |

**Lo que ya fallaba en `main`** (CI del commit de peajes, `1e9be07e9`). Se corrigió justo después de fusionar; el detalle está en `../2026-12-21-correcciones-peajes.md`:

- `summary-tactil.test.ts`: 3 desplegables de Peajes sin alto táctil.
- `architecture-doc-rbac.test.ts`: `ARCHITECTURE.md` no cuenta los 2 permisos nuevos (2 pruebas).
- `backup-env-whitelist.test.ts`: falta `PEAJES_TOKEN` en la lista del respaldo.
- `control-operacional-navegacion.spec.ts:225`: espera 25 enlaces y ahora hay 26.

**La falla de la prueba.** `pdtp-vinculacion-bidireccional.spec.ts` elegía el primer responsable de la lista. Ese era uno temporal de `pdtp-registro-propio.spec.ts`, que lo borró antes de guardar, y el servidor rechazó la actividad, como corresponde. Ahora elige el suyo por nombre.
