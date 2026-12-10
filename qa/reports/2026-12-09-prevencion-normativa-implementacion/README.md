# Prevención conforme a la normativa: informe de implementación (2026-12-09, cierre 2026-12-10)

Rama `feat/prevencion-normativa` (worktree `bodega-wt/prevencion-normativa`), sin fusionar a `main`. Parte de la auditoría UI/UX normativa del mismo día ([`../2026-12-09-prevencion-uiux-normativa/`](../2026-12-09-prevencion-uiux-normativa/)), que dejó a Prevención **NO APTO** con 165 hallazgos. Implementa su hoja de ruta (fases 0 a 3) según el plan aprobado: cuatro tandas, cada una con un paso 0 en la sesión principal (esquema, migración, permisos y contratos) y líneas en paralelo dueñas de sus archivos. El 2026-12-10 se hizo un cierre con el mismo método (paso 0 y seis líneas, A a F) para los 24 parciales, las fricciones FR-02, FR-05, FR-06, FR-10 y FR-25 y la deuda técnica. `HEAD` 506359868.

## 1. Resultado

| Estado | Tras las cuatro tandas (e85a52761) | Tras el cierre (506359868) |
|---|---|---|
| Resuelto | 136 | 159 |
| Parcial | 24 | 1 |
| Pendiente | 0 | 0 |
| No se implementa (decisión del plan) | 3 | 3 |
| Fuera del código | 2 | 2 |
| **Total** | **165** | **165** |

Queda parcial **RIE-25**: el membrete del RE-04 ya trae el representante legal y el administrador de contrato, pero el representante se lee en vivo y no se congela al sellar la MIPER. Las 5 fricciones sin línea (FR-02, FR-05, FR-06, FR-10, FR-25) y el folio EV (FR-30) quedan resueltas; FR-01 y FR-03 siguen parciales. De la deuda técnica, T1-9, el folio EV, T3-4 y `createPermitType` quedan resueltos. T3-10 queda **parcial**: la política `holdPolicy` existe, pero su uso en `paper-intake.ts` depende de fusionar con `feat/reporte-equipos-carga-lote`.

Los 11 críticos quedan resueltos en el código. Tres dependen además de un paso operativo (sección 6). El detalle por hallazgo, con su commit y archivo, está en [`estado-hallazgos.md`](estado-hallazgos.md).

«Resuelto» significa que el cambio está en el código y pasó la revisión. No significa que cada hallazgo se haya visto en pantalla: lo verificado en el navegador se detalla en la sección 4.

## 2. Qué cambió

| Tanda | Contenido | Commits |
|---|---|---|
| T0 · textos y reglas | Aviso inmediato ante accidente grave (tarjeta de emergencia, criterios de grave sin lesión, pantalla sin conexión), carriles de aviso con hora declarada, medio y receptor, suspensión con hora y responsable; DS 40, DS 54 y ODI reemplazados por el DS 44 con un test guardián; acuse del PTS; MIPER exige programa a Importantes e Intolerables; contenido mínimo del RIOHS (art. 58 N°2 i y j) y paridad del CPHS; etiquetas en español y glosario; «Pueden aprobar» en las colas | 62aae0e91 … f84c85d38 |
| T1 · lo más sancionado | Firma genérica (pantalla, papel escaneado o «No pudo firmar»); registro de información de riesgos del art. 15 por persona con contenido congelado de la MIPER y firma; curso de 8 h del art. 16 por persona; cobertura de la MIPER por puesto, factores del art. 7, actividades y accidentes; PDTP con compuerta de cobertura y firma de Legal y RRHH como representante legal; tramitación del RIOHS | 82602b077 … 77c0dec73 |
| T2 · estructura y registros | Casos reservados de Ley Karin con plazos y control de alcohol; CPHS completo (elección, curso de orientación, extraordinarias, acta imprimible, entregas) y Delegado; Departamento de Prevención, experto y perfil de empresa; informe mensual del experto y evaluación anual del PDTP; difusión del programa, MIPER y PTS; personas del incidente con sexo y registro del art. 73; EPP con firma y certificación y ficha preventiva; carpeta de fiscalización; riesgo residual y grupos sensibles en la MIPER | 60f9fc51d … ac0441bad |
| T3 · riesgos de Chome | Plan de izaje y accesorios; permisos con peligros de la MIPER, PTS, tipos de Chome e impreso; chequeo preuso con «No operar»; calor (art. 98 bis), nivel de acción, vigilancia de la salud y DIEP; sustancias, HDS y lodos; riesgo grave e inminente y plan de emergencia; mapa de riesgos con leyenda y versión | a46dcbe79 … 6ceb4b1cb |
| Revisión y correcciones | Cuatro revisiones Sonnet (una por tanda) y una de integridad con Opus (migraciones, RBAC y privacidad), en [`revisiones/`](revisiones/); correcciones C1 a C7, migración 0420 y ajustes de verificación | 11989c4e7 … (ver [`correcciones.md`](correcciones.md)) |

**Cierre (2026-12-10).** Paso 0 en la sesión principal (migración 0421, aditiva) y seis líneas en paralelo:

| Línea | Contenido | Commit |
|---|---|---|
| Paso 0 | `prevention_folio_counters` con backfill del EV; `incident_id` del pronunciamiento del CPHS; acta de reunión y datos de la elección; código ISP y tipo de riesgo; evidencia de la verificación del control; dotación y horas por sexo; antigüedad de la persona del incidente; equipo del PTS; registro de residuos | 2ca1e7f52 |
| A · deuda técnica | T1-9 (mensajes sólo con faenas visibles), folio EV sin huecos, `FOR UPDATE` al habilitar un izaje (T3-4), `createPermitType` auditado, política `holdPolicy` de la carga en lote (T3-10) | 79889e0c2 |
| B · incidentes e indicadores | Antigüedad y sexo obligatorio al cerrar (INC-05), dotación por sexo desde Talana y tasas por sexo (GOB-06), «Siguiente paso» (INC-18), evidencia del acta de coordinación (INC-20), casillas de medidas rápidas (FR-25), alerta de grupos sensibles (RIE-06) | 2775695bb |
| C · personas | Conector N°63 (PER-10/11), salud en la carpeta de habilitación y «Exámenes por vencer» (PER-12), filtro por tipo en Capacitación (PER-17) | 6d37b6b12 |
| D · MIPER | Reenvío directo a Legal (FR-02), archivo en el mismo formulario de «Se hizo» (FR-05), código ISP y tipo de riesgo (RIE-05), impreso por puesto y alerta de difusión (RIE-08), evidencia de la verificación (RIE-24), membrete del RE-04 (RIE-25) | 6fe462e05 |
| E · PDTP | Archivo y «declarativa» en «Registrar ejecución» (FR-06), carga de la planilla en un programa activo como revisión (FR-10), alta con faenas y año (PRG-16), contadores únicos (PRG-17), «Informes del experto» (GOB-04) | fb1e417bd |
| F · CPHS, documentos, permisos y sustancias | Asistente de elección (CTL-06), acta firmada al cerrar (CTL-09), pronunciamiento ligado al incidente (CTL-11), secciones del PTS y equipo de la flota (GOB-26), requisitos legales base (GOB-13), permisos en móvil y «Detener trabajo» (CTL-24), residuos, transporte y recordatorios de lodos (RIE-17) | 2ca4eef10 |
| Integración y FK | Integración de las líneas; FK del DS 298 de `cascade` a `restrict` | 64043951b, ae3599750 |
| Correcciones de las revisiones | Ver la sección «Revisiones del cierre» más abajo | 506359868 |

**Revisiones del cierre.** Una revisión Sonnet de las líneas A a F encontró 2 altas, 4 medias y 4 bajas; una de integridad con Opus, 1 alta, 2 medias y 3 de menor peso. Todas se corrigieron en 506359868 salvo RIE-25.

| Origen | Hallazgo | Corrección |
|---|---|---|
| Sonnet, alta | GOB-06 promediaba filas faena-mes | Corregido (ya no promedia filas faena-mes) |
| Sonnet, alta | FR-02 volvía a Legal sin comparar cambios | Compara la foto técnica aprobada con la matriz de hoy |
| Sonnet, media | Convocatoria del CPHS obligatoria en la UI | Corregido: opcional |
| Sonnet, media | FR-10 creaba la revisión antes de validar | Corregido: valida antes de crear la revisión |
| Sonnet, media | `verifyRiskControl` borraba la evidencia | Corregido: ya no borra la evidencia |
| Sonnet, media | PRG-16 dejaba el alta a medias | Corregido |
| Sonnet, baja | SIDREP sin «Verificar»; conteo de RIE-06 con `limit*10` y borradores; `listExpertReports` con cierre más antiguo y meses previos al programa | Corregidos |
| Sonnet, baja | RIE-25: representante leído en vivo | **No corregido** (sigue parcial) |
| Opus, alta (A1) | El contador EV sin piso se trababa si existía un EV mayor (ventana de deploy o rollback) | Piso en el mayor EV emitido |
| Opus, media (M1) | Un envío doble dejaba hueco | Rollback con centinela |
| Opus, media (M2) | La habilitación de salud tomaba el registro NULL-first | Toma el último por `created_at` |
| Opus (B1 a B3) | Alcance por faena del registro, auditoría «export» y vigilancia auditada; `/admin/folios` ofrecía EV; FK del DS 298 en `cascade` | Corregidos (la FK en ae3599750) |

Opus verificó sin hallazgos que la 0421 es aditiva, que el backfill es correcto, que los locks de T3-4 no forman ciclo y que las rutas nuevas tienen permiso, alcance y control de traversal.

Seis migraciones en total. Al fusionar con `main` (2026-12-10) quedaron detrás de la `0416_optimal_malice` (carga en lote) y de la `0417_strong_professor_monster` (ajustes configurables): hoy son `0418_prevencion_normativa_t0` a `0422_prevencion_normativa_correcciones` y la `0423_prevencion_normativa_cierre`. Más abajo, «0416…0421» de las tandas se lee como «0418…0423». Permisos: 318 en total, 130 de Prevención (el conteo es el de las cuatro tandas; el cierre no se recontó).

Notas de cada integración y pedidos cruzados entre líneas: [`notas-integracion.md`](notas-integracion.md).

## 3. Verificación automática

**Cierre (2026-12-10).**

| Puerta | Resultado |
|---|---|
| `npm run typecheck` (heap 8192 MB) y `npm run lint` | Verde |
| `npm run db:verify-migrations` | 422 entradas hasta la 0421, checksums OK; `drizzle-kit generate` sin diferencias. Tras fusionar con `main` y renumerar: 424 entradas hasta la 0423, sin diferencias |
| `npm run test:fast` | 26.994 pasan y 4 fallas, ya corregidas: `stableHeight` del asistente del CPHS, impreso por puesto en el inventario de capturas y PRG-16 (coincidió con una edición en curso; pasa). **No se volvió a correr completo.** |
| PGlite (`vitest.pglite.config.ts`) | 7.152 pasan y 19 archivos en rojo, ya corregidos y vueltos a correr en verde (276 tests). Causas: fixture NP sin el permiso de Casos reservados (de una tanda anterior, 60f9fc51d), fecha fija vencida (2026-12-09) en `prevention-risk-information`, limpieza de `trabajadores-scope`, ruta de evidencia de coordinación sin dueño de módulo y un test de GOB-06 corrido durante la edición. **No se volvió a correr completo.** |
| Suites Postgres (:55432, de a una) | `incidents-concurrency` 1/1, incidents 4/4, permits 22/22, cphs 20/20, indicators 4/4, risk-legal 10/10 (ver nota), privacy 6/6, code-sequences 2/2, `pdtp-revision-window-concurrency` 1/1 |
| E2E en worktree desechable (`cp -al`) | 9 specs (`pdtp-carga-programa-activo`, `prevencion-cphs-lifecycle`, `prevencion-cphs`, `prevencion-incidente-grave-avisos`, `prevencion-incidentes-re20`, `prevencion-indicadores-export`, `prevencion-miper-flujo`, `prevencion-miper-controles`, `prevencion-permiso-izaje`): **51 passed** en 13,9 min |

Notas del cierre:
- **risk-legal:** falló una vez en la primera corrida, bajo la carga de una build: el test de aplicabilidad concurrente con proceso nulo. Pasó al repetir, el índice único parcial existe y el cierre no tocó ese código. Se trata como intermitente, no como resuelto.
- **Concurrencia del folio EV:** la cubre sólo la suite Postgres de concurrencia de incidentes (`incidents-concurrency`). PGlite prueba el rollback, no la carrera real.
- **E2E:** el host Oracle no tiene `psql`, y `e2e/start-server.sh` lo usa para comprobar la conexión. Se corrió con un `psql` que delega en `docker exec` del contenedor.

**Cuatro tandas (e85a52761).**

| Puerta | Resultado |
|---|---|
| `npm run typecheck` (heap 8192 MB) | Verde |
| `npm run lint` | Verde |
| `npm run db:verify-migrations` | Verde (421 entradas) |
| `npm run test:fast` | Verde tras dos ajustes reales: descripción de «Cierres» de más de 90 caracteres y el contrato de firma en entregas de EPP (4dbe3e015) |
| PGlite (`vitest.pglite.config.ts`) | 195 archivos, 2622 tests en verde |
| Suites Postgres (:55432, de a una) | 16 de 16 en verde. La de incidentes se ajustó a la compuerta RIE-03 y a los carriles inmediatos (6581d4a8f) |
| E2E en worktree desechable | Corrida grande de 427 tests (specs nuevos, afectados, `densidad-kpi*` y `accessibility`): 350 passed, 37 failed, 40 did not run. Tras los arreglos, los 16 archivos con fallas o tests sin correr se volvieron a correr juntos: **100 passed, 0 failed** (7efa6daaf) |

**Qué había detrás de las 37 fallas E2E** (los 40 «did not run» quedaron detrás de ellas en archivos seriales). Casi todas eran specs desactualizados frente a la implementación:
- RIE-04 exige el riesgo residual a los Importantes. Se agregó el helper `registrarResidual` y la siembra correspondiente.
- La DIAT ahora muestra «Folio o referencia».
- Cambiaron los nombres reales de los formularios nuevos (casos reservados, art. 15, curso).
- Había locators ambiguos: «Faena» también calzaba con la casilla «Afectó a varias personas…», y el enlace oculto de la tarjeta móvil quedaba primero.
- Hubo clics que se perdían porque llegaban antes de la hidratación.

Ninguna aserción se debilitó. Un solo defecto era de la app: el `DatePicker` de «Fecha en que se realizó» en el curso no tenía nombre accesible (65f736a3d).

**Locks de Postgres.** El esquema de la rama necesita más entradas en la tabla de locks: `DROP SCHEMA public CASCADE` toma unos 13.760 locks (main 12.840) y la migración desde cero, unos 12.918. Con el valor por defecto (`max_locks_per_transaction = 64`) dos migraciones simultáneas no caben y fallan con «out of shared memory». El contenedor local quedó en 256 y el CI lo sube a 256 en los jobs db, build y e2e (6581d4a8f). Producción migra una sola vez y con una conexión, así que no debería afectarle. Igual conviene vigilarlo si el servidor de prod tiene un valor menor.

## 4. Verificación en navegador

**Cierre (2026-12-10).** Build standalone sobre `bodega_capture_e2e` migrada a la 0421 (el contador EV quedó en 11, el mayor EV emitido), a 1440 y 390 px, con el usuario `admin.audit`. Pantallas vistas:

| Pantalla | Qué se vio |
|---|---|
| Inicio | «Atención requerida» |
| Sustancias | Residuos con «Verificar» SIDREP; transporte con registrador |
| Departamento | «Informes del experto»; enero «No aplica» |
| Requisitos legales | Carga base: 15 borradores más 1 existente |
| Reportar incidente | 14 casillas, con las medidas rápidas |
| Indicadores | Bloque por sexo |
| Ficha del trabajador | Habilitación |
| Capacitación | Filtro por tipo |
| Permisos | `RowActions` «⋯» en móvil |
| Permiso activo | «Detener trabajo» |
| CPHS | Asistente de 4 pasos, convocatoria «Opcional», alto estable |

Resultado: 0 errores de consola, 0 respuestas 5xx y 0 desbordes horizontales. Capturas en `audit/screenshots/prevencion-2026-12-10-cierre/`. Se hizo con un solo usuario, no con cada rol.

**Cuatro tandas (e85a52761).**

Build de producción de la rama (standalone, puerto 3131) contra `bodega_capture_e2e` migrada a la 0420 y sembrada con los servicios nuevos.

- **Recorrido de las 111 rutas de Prevención a 1440 y 390 px**, más las pestañas de cada una: 288 capturas en total. Todas devuelven 200, ninguna desborda en horizontal a 390 px y la consola no registró errores, salvo un caso:
  - **«Departamento de Prevención» caía con «Algo salió mal»** en los dos anchos. La opción «Sin declarar» del organismo administrador iba con valor vacío, y el `Select` de Radix no lo admite. Se corrigió en 7025c5939 con un test que reproduce el error. Después se reconstruyó sobre 7efa6daaf y se volvió a verificar: la página carga a 1440 y 390 px, el selector ofrece «Sin declarar» y los cuatro organismos, y la consola queda sin errores. Las capturas `desktop-departamento.png` y `mobile-departamento.png` ya son de esa build.
  - En el servidor quedan dos avisos «Ruta fuera del espacio de documentos SST». Vienen de un archivo ficticio de la siembra de capturas que ya está en `main` (`scripts/capture-all-routes.ts`), no de la rama.

  Capturas en `audit/screenshots/prevencion-2026-12-09-implementacion/`, con su `index.json`.
- **Lista de casos reservados:** en la E2E, el clic en el folio parecía no navegar. Con un clic real sobre el enlace visible navega bien a 1440 y a 390 px. La falla era del locator del spec, que tomaba primero el enlace oculto de la tarjeta móvil.
- **Firma en pantalla con puntero táctil emulado** (390 px, `hasTouch`), en «Registrar información de riesgos» de `/prevencion/trabajador/qa-wk-007`: el trazo cambia el lienzo de «sin firmar» a «firmado», `touch-action: none` evita el desplazamiento y la firma se autoguarda («Firma guardada»). Sin errores de consola. Capturas `firma-tactil-antes.png` y `firma-tactil-despues.png`.

**Observaciones cosméticas de la pasada (corregidas el 2026-12-10 en 474fc0eff):**
- En el diálogo del art. 15, «La firma en pantalla deja constancia de que la persona estuvo presente…» salía arriba del formulario y otra vez bajo cada firma. Ahora acompaña sólo a la firma en pantalla, y los diálogos con dos firmas («Registrar información» y «Completar firma») lo muestran una vez.
- En la ficha del permiso de izaje, la fila «Peligro MIPER de origen» dejaba tres celdas vacías en gris en la grilla de datos. Ahora la última celda ocupa lo que falta de su fila.
- En «Casos reservados» a 390 px, el folio del caso se cortaba («RES-2026-Z3C…») cuando la etapa era larga («Derivada a la Inspección del Trabajo»). La etapa pasó a ser un campo de la tarjeta y el folio queda entero.

Verificado con la build de 474fc0eff sobre `bodega_capture_e2e`, a 1440 y 390 px y sin errores de consola:
- el aviso sale 1 vez en cada diálogo;
- la última fila de la grilla cubre todo el ancho (1128 de 1128 px y 358 de 358 px);
- ninguno de los 3 folios se recorta.

Tests: `signature-capture.test.tsx`, `risk-information-form.test.tsx` y el nuevo `permit-detail-grid.test.ts`, 15 de 15. Capturas en `audit/screenshots/prevencion-2026-12-10-cosmeticos/`.

## 5. Decisiones

**Del cierre (las cuatro las tomó el usuario):**
- **T3-10, carga en lote:** el paro y el aviso se abren sólo si el reporte es reciente (48 h desde la fecha de la inspección). Uno más antiguo deja el hallazgo, sin paro ni aviso.
- **FR-05 y FR-06, evidencia:** se sigue exigiendo archivo, pero se sube en el mismo formulario. Las actividades declarativas pueden usar `declaration_allowed`.
- **FR-10, planilla en un PDTP activo:** se permite, con control de cambios: crea una revisión v+1 con las filas nuevas pendientes de aprobación. Lo aprobado no se edita.
- **GOB-06, dotación por sexo:** sale de los contratos vigentes de Talana; las horas se prorratean desde las horas mensuales cargadas y ambas cifras se pueden editar.

**De las cuatro tandas:**

- **Representante legal (PRG-02):** se mantienen los pasos JDPR → Legal y RRHH. Quien firma por Legal y RRHH marca «Firmo como representante legal de … según poder vigente», y eso sale en la ficha, el RE-36 y el Excel. No hay paso ni permiso nuevo. La huella de los PDTP ya firmados se conserva pese al renombre del paso (0420).
- **Firma de la persona trabajadora:** en pantalla por defecto; impreso firmado y escaneado como respaldo con mayor valor probatorio; «No pudo firmar» con motivo queda pendiente a la vista. La firma en pantalla se rotula como constancia de presencia, no como firma electrónica avanzada.
- **Entregas de EPP:** cambia una decisión de agosto de 2026 (88923f24e, entregas sin firma). Ahora una entrega con EPP pide firma o «No pudo firmar», salvo la carga inicial (PER-09).
- **Compuertas nuevas** (RIE-03, PRG-01, RIOHS i y j, firmas al cerrar actas): se aplican a envíos y versiones posteriores al deploy y siempre dicen qué falta y cómo resolverlo. Lo vigente no se toca.
- **No se implementan:** GOB-17 (protección de datos, queda como pregunta para Legal), PER-25 y PER-26 (no son defectos).
- **Lo no respaldado por norma verificada** se rotula «Verificar» o «No verificado» en pantalla: temas de la Res. Ex. 1.117/2026, alcance del art. 29 y texto del art. 47, días de la Ley Karin, nivel de acción de PREXOR, símbolos de la Res. Ex. 129/2025 y dedicación del art. 55. La excepción es el feriado de los Pueblos Indígenas: su «Verificar» está sólo en el comentario del código (`lib/prevention/miper/business-days.ts`).

## 6. Pasos de deploy (los corre el usuario)

**Nuevos con el cierre:**
- **Migración 0423** (antes 0421; aditiva), con el servicio `migrate`. Su SQL final hace el backfill de `prevention_folio_counters` (EV por año = mayor emitido), y el contador toma piso en el mayor EV emitido en cada alta, así que la ventana del deploy no lo traba.
- **Cortes con fecha fija 2026-12-11:** `SEX_REQUIRED_EFFECTIVE_AT` (sexo obligatorio al cerrar un incidente), `CPHS_SIGNED_MINUTES_REQUIRED_FROM` (acta firmada del CPHS) y `PTS_SECTIONS_GATE_FROM` (secciones del PTS). Ajustarlos al día real del deploy si se despliega después, junto con `ACK_REQUIREMENT_EFFECTIVE_AT`.
- **Catálogo legal base (GOB-13):** no es paso de deploy. Se carga con «Cargar requisitos base» en `/prevencion/requisitos-legales` (idempotente; deja borradores para aprobar).
- **`max_locks_per_transaction`:** confirmarlo en prod. Con 0418 a 0423 el reset de esquema completo supera el valor por defecto; en una migración incremental no aplica, pero conviene confirmarlo.
- **Integración con `feat/reporte-equipos-carga-lote` (hecha 2026-12-10):** `main` ya traía su `0416_optimal_malice`; las seis migraciones de esta rama pasaron a 0418–0423 sin regenerarlas (llevan SQL de datos a mano), detrás también de la `0417_strong_professor_monster` de los ajustes configurables; los snapshots incorporan las tablas de la 0416 y la 0417, y la t0 recibió un `when` posterior al de la 0417 para que drizzle no la salte. `paper-intake.ts` pasa `holdPolicyForInspectionDate(final del día del papel)` a `completeInspectionRun`: un papel de más de 48 h deja el hallazgo sin paro ni aviso (test en `prevention-paper-intake-pglite.test.ts`).

**De las cuatro tandas** (los pasos 1 a 3 abarcan ahora la 0418 a la 0423):

1. **Choque de la 0416: resuelto** al fusionar (ver arriba).
2. **`ACK_REQUIREMENT_EFFECTIVE_AT`** (`lib/services/prevention-documents/integrity.ts:363`) dice hoy 2026-12-10. Hay que fijarla al día real en que se aplique la 0418. Es el corte desde el que el PTS exige acuse: una versión anterior sin distribución se marca como «alto», y no como crítico, en la integridad documental. Con una fecha más temprana que el deploy, los PTS ya publicados aparecerían como críticos.
3. **Migraciones 0418 a 0422** con el servicio `migrate` de docker-compose. El SQL de datos va dentro y es idempotente (textos DS 54, acuse del PTS, etiqueta del paso legal, factores del art. 7, escenarios y tipos de permiso).
4. **`db:sync-rbac`**, que el deploy ya corre. `prevention:reserved_case:view` e `investigate` no tienen grant por defecto: hay que asignarlos a mano (por ejemplo, a Legal y RRHH), o las denuncias de Ley Karin quedan sin quien las vea.
5. **Perfil preventivo** en «Departamento de Prevención»: organismo administrador, cotización, representante legal, dotación y teléfono de Prevención. Sin el teléfono, la tarjeta de emergencia no muestra «Llamar a Prevención».
6. **Plantillas de inspección:** importar y aprobar `chequeo_rapido_preuso` y las cuatro `preuso_*`. Para las plantillas ya aprobadas que citan el DS 40:
   `APPROVE_DRY_RUN=true APPROVE_ACTOR_USER_ID=<id> npx tsx --env-file=.env.local scripts/republish-normative-inspection-templates.ts`
   y, si la vista previa está bien, el mismo comando sin `APPROVE_DRY_RUN`.
7. **Tipos de permiso de Chome** («Cargar tipos de Chome») y distribución de los PTS vigentes a la dotación afectada.
8. **PDTP 2026 (FR-09):** en prod sigue en borrador. Prevención asigna ejecutores a las 53 actividades y lo activa **antes** del deploy, o la compuerta de cobertura (PRG-01) lo frenará.
9. `bodega_dev` y `plataforma-dev` se migran para probar.

## 7. Riesgos y deuda conocida

**Tras el cierre.** La deuda de T1-9, el folio EV, T3-4 y `createPermitType` quedó resuelta (los puntos de abajo son su estado antes del cierre). Riesgos y puntos por validar con Prevención:
- **T3-10 (parcial):** la política existe, pero hasta fusionar con `feat/reporte-equipos-carga-lote` y aplicarla en `paper-intake.ts`, una carga en lote de reportes antiguos abriría paros masivos.
- **RIE-25:** el representante legal del RE-04 se lee en vivo; si cambia, un impreso posterior muestra al nuevo.
- **FR-02:** no distingue campos técnicos de campos de Legal: cualquier cambio de la matriz tras una devolución de Legal reabre la ronda técnica.
- **Salud (PER-12):** un registro posterior sin vigencia reemplaza al anterior con fecha, y la persona sale de «Exámenes por vencer».
- **GOB-06:** el numerador por sexo cuenta personas y no aplica el filtro de días perdidos del indicador canónico: puede no cuadrar con la accidentabilidad total. Un mes en que una faena no tiene cifras por sexo queda subestimado sin aviso. El umbral de grupo pequeño (5) está rotulado «Verificar».
- **N°63 (PER-10/11):** el criterio «una vez por persona y año» está por confirmar con Prevención.
- **Defectos vecinos sin corregir:** `listExpertReports` sólo lee cierres del programa activo (un mes cerrado bajo v1 aparece pendiente bajo v2); «Intolerable/Importante sin medida» en Atención requerida incluye borradores de MIPER; el aviso «Equipo con falla grave» al derivar a CAPA no se suprime en lote.
- **Compuertas nuevas** (acta del CPHS, PTS, sexo al cerrar el incidente): sólo para registros posteriores al corte y siempre dicen qué falta.

**Antes del cierre:**

- **Carga en lote de reportes de turno (T3-10).** Al fusionar con `feat/reporte-equipos-carga-lote`, todo ítem `fatal` de una inspección con equipo abre un paro «No operar» y avisa. Una carga en lote de reportes antiguos puede abrir paros masivos. No está mitigado: hay que decidir si la carga en lote los omite.
- **T1-9:** los mensajes de error al enviar o activar el PDTP (`lib/services/pdtp/lifecycle.ts`, ~371 y ~515) pueden nombrar faenas ajenas al usuario.
- **Folio EV (INC-25):** sale de una secuencia; envíos simultáneos aún pueden quemar folios.
- **T3-4:** carrera de milisegundos al habilitar un permiso de izaje, sin test.
- **`createPermitType` manual** sin auditoría (código previo).
- **Locks de Postgres** (sección 3).

## 8. Vacíos de verificación

**Del cierre:**
- `test:fast` y `test:pglite` **no se volvieron a correr completos** después de las correcciones: sólo los archivos que fallaban (los 19 de PGlite, 276 tests) y los tests tocados.
- risk-legal falló una vez (aplicabilidad concurrente con proceso nulo) bajo la carga de una build y pasó al repetir. Es intermitente y no se investigó más.
- La concurrencia real del folio EV está cubierta sólo por la suite Postgres de concurrencia de incidentes.
- E2E: 9 specs (51 passed), no la suite completa.
- Navegador: un solo usuario (`admin.audit`), no cada rol. No se probó contra producción ni con datos reales.
- Lo que depende de otra rama (T3-10 en `paper-intake.ts`) no se probó de punta a punta.

**De las cuatro tandas:**

- E2E: no se corrió la suite completa, sólo los specs nuevos y los afectados; el resto lo corre el CI. Con la máquina cargada, varias interacciones de cliente pierden el clic o el texto si ocurren antes de hidratar (el expediente RE-20, los conmutadores por `pushState`, los textareas controlados). Los specs reintentan. No se trató como defecto, pero en un teléfono lento puede verse igual.
- En la siembra E2E, el investigador designado de Ley Karin es «Comprador E2E», no el administrador. El spec del propósito entra con ese usuario.
- El recorrido en navegador se hizo con un solo usuario (admin de QA), no con cada rol. La paridad de permisos la cubren `prevention-rbac` y los tests de navegación.
- No se probó contra producción ni con datos reales.
- La revisión del recorrido se basó en el `index.json` (estado HTTP, desborde horizontal, errores) y en capturas de las pantallas nuevas. No se miraron una por una las 288 capturas.
