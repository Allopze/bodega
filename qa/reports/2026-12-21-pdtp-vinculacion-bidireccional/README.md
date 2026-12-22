# Vinculación bidireccional del PDTP — informe de implementación y verificación

**Fecha:** 2026-12-21 · **Rama:** `feat/pdtp-vinculacion-bidireccional` (worktree `bodega-wt/pdtp-vinculacion`, base `main` ad163c3d8) · **Migración:** `0434_pdtp_vinculacion_bidireccional`

Este informe distingue lo **implementado**, lo que **ya funcionaba** y lo **pendiente de verificación**. Los resultados de pruebas están en `verificacion.md`; la matriz completa de submódulos en `matriz-submodulos.md`; la conservación de funciones en `conservacion-funciones.md`.

El formulario para crear actividades se rediseñó después para que la jefa de prevención pueda usarlo sola. Eso está en `creacion-actividades.md`, y reemplaza lo que aquí se dice sobre el aspecto del creador («¿Cómo se acredita?», «Vincular ahora», «¿Cómo se mide?»). Las opciones y lo que se guarda son los mismos.

## 1. Qué puede hacer ahora Prevención

1. **Planificar antes de tener el instrumento.** En el creador del PDTP, «¿Cómo se acredita?» ofrece *Vincular ahora*, *Vincular más adelante*, *Usar evento del sistema* y *Registrar constancia* según lo que admite el submódulo. «¿Cómo se mide?» ofrece cantidad planificada, cobertura de personas (población por dotación o por capacidades, meta %, una vez por persona) o casos cerrados a tiempo, con una vista previa en lenguaje natural. La actividad sin curso queda «Pendiente de vinculación» y **no bloquea** enviar a revisión ni activar (`link_required` no bloqueante).
2. **Vincular por cualquiera de los dos lados, con el mismo resultado persistido.** Desde el PDTP (creador, «Configurar», Centro de vinculaciones) o desde el submódulo (sección «Programa preventivo» en la ficha del curso, la plantilla, el plan de emergencia y el tipo documental). Ambos sentidos llaman al mismo servicio (`lib/services/pdtp/instrument-links.ts`) y escriben la misma fila (`pdtp_activity_instrument_links`).
3. **Entender cada cifra.** «Ver cálculo» muestra numerador, población, meta, umbral (entero superior de población × meta / 100), cobertura real frente a aporte formal, y cada registro como *cuenta / no cuenta / repetido / pendiente / anulado* con su motivo; los pendientes nominales sólo con permiso de ver personas.

## 2. Modelo (decisiones de compatibilidad)

| Concepto | Dónde vive | Firmado |
|---|---|---|
| Compatibilidad de catálogo (instrumento + evento → actividad de catálogo) | `pdtp_accreditation_bindings` + `application_scope` (`catalog` histórico = aplica en todo programa; `linked` = sólo vía vínculo) | No |
| Aplicación operativa (programa, actividad anual, faena o todas, vigencia `[validFrom, validUntil)`, requisito, origen) | `pdtp_activity_instrument_links` (nueva; nunca se borra, se cierra) | No |
| Intención de acreditación (`instrument` / `native_event` / `manual`) y evento propio | `pdtp_activity_execution_configs.accreditation_mode`, `completion_event_key` | Sí (huella esquema 21) |
| Conteo de una cobertura (`quantity` / `distinct_subjects`) | `pdtp_activities.coverage_counting` | Sí (esquema 21) |
| Sujeto de un hecho nominal | `pdtp_executions.subject_key`, `pdtp_fulfillment_events.subject_key` | — |
| Instrumentos del hecho (para reproceso) | `pdtp_fulfillment_events.instrument_binding_ids` | — |
| Curso dueño de una sesión; cursos creados en la plataforma | `prevention_course_sessions.training_catalog_item_id`; `prevention_training_catalog_items.origin`, `created_by_user_id` | — |

- **Huella firmada.** Los vínculos operativos no entran a la huella: vincular después de firmar deja `computePdtpProgramContentDigest` idéntico (prueba en `pdtp-activity-accreditation-config.test.ts`). Los programas firmados con el esquema 20 se reconstruyen igual.
- **Motor.** Una actividad `instrument` sólo acepta hechos de instrumentos con vínculo vigente para su programa, faena y fecha civil chilena del hecho; ignora la compatibilidad de catálogo. Una actividad histórica (modo nulo) conserva su resolución por catálogo y números heredados y **suma** sus vínculos. Un hecho con sujeto sólo acredita coberturas por personas distintas; uno sin sujeto nunca las acredita.
- **Números heredados.** Se usan sólo si la fuente+evento nunca tuvo un vínculo de catálogo. Al crear el primero se materializan como `catalog` (se conservan los destinos vigentes); desvincular el último no los revive.
- **Selectores de catálogo existentes** (plantillas, planes, taxonomía, campañas) siguen editando sólo la compatibilidad `catalog`; quitar una que tiene vínculos abiertos la baja a `linked` en vez de apagarla.
- **Concurrencia e idempotencia.** Bloqueo de la actividad, huella de los vínculos abiertos (`pdtpLinkSetFingerprint`) y conflicto explicado si cambió; repetir un vínculo idéntico devuelve «sin cambios». Lote atómico de dos fases.
- **Permisos.** Vincular exige `prevention:pdtp:program:manage` **y** el permiso de configuración del submódulo destino, más alcance de faena (un vínculo «todas las faenas» exige alcance global). Consultar exige `prevention:pdtp:view` y filtra por faenas. Sin permisos nuevos ni cambios de RBAC.
- **Vigencia.** Se cierra, no se borra; no cae en meses con cierre de período vigente.
- **Copia.** La revisión v+1 arrastra los vínculos abiertos; la copia anual los revalida; nunca se copian ejecuciones, firmas ni evidencias.

## 3. Reparto del trabajo y validación de la integración

| Frente | Responsable | Entregó |
|---|---|---|
| Inspección | 3 exploradores Sonnet (solo lectura) | Matriz de integraciones reales, inventario de funciones de la UI, análisis del motor de cálculo |
| Etapa 0 (contratos) | Coordinador | Esquema + migración 0434, huella v21, contrato `instrument-links-contract.ts`, `instrumentKinds` por conector, plan con dueño exclusivo por archivo |
| A1 Servicio de vínculos | Sonnet | `accreditation-bindings.ts`, `instrument-links.ts`, `instrument-catalog.ts`, `link-state.ts`, acciones |
| A2 Configuración de actividad | Sonnet | Validación, creación/edición sin valores fijos, compuerta `link_required`, copia/revisión/plantillas/importación |
| B1 Motor e integraciones | Sonnet | Motor con vínculos y sujetos, libro, llamadores, eventos propios, reconciliación |
| B2 Capacitación y cálculo | Sonnet | Cursos, sesiones con curso, asistencias, cobertura por personas, «Ver cálculo», proveedor de reconciliación |
| C1 Creador y editor | Sonnet | «¿Cómo se acredita?», «¿Cómo se mide?», vista previa, panel de vínculos |
| C2 Centro y componentes | Sonnet | Centro de vinculaciones, selectores, sección «Programa preventivo», «Ver cálculo» |
| C3 Superficies de origen | Sonnet | Capacitación (cursos), plantillas, planes, taxonomía |
| Revisión independiente | Opus (solo lectura) | 10 hallazgos (2 altos) → corregidos por sus dueños (ver `verificacion.md`) |
| Recorrido con perfiles | Sonnet distinto de los de UI | Ver `verificacion.md` |

La integración se validó con typecheck y lint del árbol completo, `test:fast` completo, la tanda PGlite de las suites nuevas y afectadas, E2E aislada (base `bodega_e2e_vinculacion`, puerto 3126) y la revisión de cada informe contra el diff.

Después vinieron la E2E completa del repositorio, una E2E dirigida a las pantallas tocadas y cinco pasadas del recorrido con perfiles. La E2E dirigida encontró un defecto real: la ficha de inspección consultaba «Se imputará a» con una acción de servidor al montarse, y esa consulta compartía la cola de Next con el autoguardado y el cierre sin conexión. Ahora la página la calcula en el servidor (`1f81d4877`). La última repetición, sobre `d0874e4d0`, quedó en verde: ver `verificacion.md`.

## 4. Pendientes y riesgos comprobados

**No se hizo en esta rama** (cada punto con su motivo):

- **Requisitos «todas» (`requirementKey`).**
  - Existen en el modelo y en el vínculo.
  - El motor los trata como alternativas: cada vínculo acredita por sí mismo.
  - La regla «deben cumplirse todos» de una actividad compuesta sigue en el mecanismo `compuesta` que ya existía. Generalizarla requiere definir cómo se empareja un mismo caso o período entre fuentes distintas.
- **Hechos sin instrumento seleccionable.**
  - Una actividad nueva por evento propio (`native_event`) se acredita en la reconciliación diaria de disparadores: hasta un día de latencia.
  - Un evento nuevo de un submódulo necesita su adaptador.
  - CAPA, permisos de trabajo, PPA, gestión del cambio, calor y sustancias no emiten hoy un hecho verificable. Se acreditan con constancia.
- **Avisos por actividad pendiente de vinculación.**
  - No se agregó una notificación nueva, para no duplicar avisos.
  - La actividad conserva su calendario y sus recordatorios existentes.
  - La deuda se muestra en el editor, en el Centro y en la tarjeta del programa.
- **Copia anual de cursos creados en la plataforma.**
  - Un curso pertenece a la versión de catálogo de su año.
  - Al copiar el programa al año siguiente, sus vínculos se revalidan y los que no aplican se informan en la copia.
  - No se crea el curso del año nuevo.
- **Importación por rol con discrepancias de calendario.** No se cambió. La importación no exige instrumentos.
- **Capturas «antes».** Los pasos de antes salen del inventario de código. Las capturas son del estado nuevo, más cuatro de la primera pasada que documentan defectos ya corregidos (05, 06, 37 y 42). Las PNG quedan en `capturas/` del worktree: el `.gitignore` del repositorio sólo versiona los `.md` de `qa/`.
- **S1, previo a esta rama.** «Firma guardada» sin nombre de quien firma no cuenta para el acta de una inspección y el bloque no lo dice. Se detectó en la quinta pasada; queda fuera de este alcance.

**Riesgos:**

- **Concurrencia.** Se probó con PGlite (una conexión) y `pg_locks`. Falta una prueba de carrera con dos conexiones reales de Postgres. Dos lotes que bloquean instrumentos en distinto orden pueden chocar en un deadlock: Postgres aborta uno y la persona reintenta.
- **Números heredados.** Un número heredado fuera del manifiesto de catálogo 2026 no se materializa al crear el primer vínculo de su fuente y dejaría de acreditar por número. No se encontró ningún caso en el código; no se verificó contra datos de producción.
- **Despliegue.**
  - Migración 0434 sin backfill: los valores por omisión conservan el comportamiento histórico.
  - No hay permisos nuevos (no hace falta `sync-rbac`).
  - **Choque de numeración con peajes.** El 22-12-2026 el checkout de `main` tenía, sin commitear y de otro trabajo, `0434_fleet_tolls` y `0435_fleet_toll_time_known`. Si peajes entra primero, hay que regenerar esta migración sobre `main`. No basta con renumerarla: su marca de tiempo es anterior a las de peajes y Drizzle la omitiría sin avisar en una base que ya las tenga.
- **Tipografía de las capacidades.** Los chips de capacidades usan la tipografía del primitivo compartido (monoespaciada). No se cambió el primitivo.
