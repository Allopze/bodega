# Integración T1

## 1-B (terminada)
- Pedido: agregar lib/__tests__/prevention-courses-pglite.test.ts a tests/pglite-files.ts
- Opcional PER-17: filtro itemType en listTrainingOccurrencesPage (lib/services/prevention-training-occurrences.ts) → dejar para el informe o T2
- Opcional PER-19: prop unscheduledHref en components/prevention/program-compliance-section.tsx
- Para el informe: alerta 60 d es decisión de plataforma; curso previo sin validar fecha ≥ 01-02-2025; módulos Res. 1.117 «Verificar»; módulo reprobado no suma minutos (confirmar); firma de asistencia no hecha; kind epp_art13 sólo CAP-03.
- Verificar: config temporal de vitest en la raíz borrada.

## 1-E (terminada)
- Pedido: agregar lib/__tests__/prevention-riohs-filings-pglite.test.ts a tests/pglite-files.ts
- Tocó actions/index.ts (reexportes) fuera de lista: revisar.
- Tocó lib/__tests__/pdtp-document-accreditation.test.ts (ajeno, ajuste lote RIOHS) → OK, verificar.
- Opcional: master-list-seed.ts recorrer RE08_COMPLEMENT_DOCUMENTS (sino RIOHS no aparece sembrado) → hacer al integrar.
- Opcional: document-detail.helpers.ts tipo distribution + exemptionMedium/exemptionEvidencePath (hoy cast) → hacer.
- Opcional: expediente/route.ts columnas de medio y constancia → hacer si es simple.
- Nombre del firmante vacío para personas sin usuario en el diálogo (falta nombre del padrón en la pestaña) → mejorar si simple.
- Informe: permiso docs:publish para tramitar; RIOHS corporativo legible con cualquier alcance; constancia por persona (un archivo reutilizable); versión del RIOHS en RE-08 null; exenciones antiguas sin constancia ya no cierran la N°18 (cambio de comportamiento).

## 1-C (terminada)
- Pedido: agregar lib/__tests__/miper-coverage-pglite.test.ts a tests/pglite-files.ts
- Portada «Próxima revisión»: lib/prevention/miper/portfolio.ts (MiperPortfolioRow.reviewDueAt) + lib/services/miper/portfolio.ts llenarlo (review_due_at de la vigente, respaldo effective_from+365) → HACER.
- lib/prevention/miper/history-labels.ts: position_mapped: "Puesto asociado a un cargo de la nómina" → HACER.
- Tocó miper-workspace.test.tsx (fuera de lista, test vecino): OK.
- CORREGIR: incidentes por año de occurred_at en UTC → usar zona America/Santiago (lib/services/miper/coverage.ts).
- Montar InformAffectedPositions (1-A): decidir lugar.
- Informe: fila (c) heurística por nombre/palabras clave y sin «no aplica» declarable; calor/UV exigidos siempre; mapeo por nombre automático; «nueva versión» = editar vigente y reenviar.

## 1-A (terminada)
- Pedido: pdtp-worker-onboarding-accreditation.test.ts: delete preventionRiskInformationRecords antes de workers → HACER.
- tests/pglite-files.ts: + prevention-risk-information-pglite.test.ts
- Montar InformAffectedPositionsButton junto a la MIPER publicada → decidir (¿resumen-panel / encabezado de la MIPER vigente?).
- RUTA NUEVA /prevencion/informacion-riesgos: paridad registry/permissions/manifest/nav + module-toggles-routes → HACER.
- PER-22: cargoLabel en worker-evaluations.tsx y worker-evaluations-card.tsx → HACER si simple.
- Informe: plazo 3 días firma pendiente (diseño); inicio de labores Talana; acta v02 ya no acredita N°15 (lo hace el registro firmado).
## Hecho ya
- portfolio reviewDueAt + miper-home sin cast; history-labels position_mapped.

## 1-D (terminada)
- Firma legal en program-lifecycle-controls.tsx (pdtp-approval-buttons sólo aprueba ejecuciones).
- PRG-16: sin elección de faenas en el alta; muestra todas las del alcance. No tocó el año sugerido «2030».
- PRG-03: detección sólo por N° del catálogo 2026 (alcohol 87, vida saludable 85, conducción 56/88/89, EPP 63, curso art.16 15/51 «Verificar»). Motivos «No aplica» en pdtp_change_log (lifecycle:minimum_content).
- Producción: el PDTP 2026 (borrador) quedará frenado al enviarlo sin cobertura de MIPER → avisar a Prevención.
- Si la MIPER deja de estar cubierta entre la firma legal y la activación automática, la firma queda y la activación falla con el mensaje de la compuerta.
- Duda: ¿Legal y RRHH tiene poder de representante legal?

## Integración T1 (sesión principal)
- Typecheck: 26 errores corregidos (reexportes del barril de documentación, fechas nulas en la tarjeta de cursos, RUT nulos en el art. 15, tipos readonly, duplicado en el acta).
- Tests ajustados: evaluation-detail (PER-14: acta cerrada sin respuestas), cargos.test (etiqueta «Persona trabajadora»).
- informAffectedPositions usa workerPositionIdsForMatrix (mismo criterio que «Por puesto», con alias).
- RUT nulo de personas: se muestra vacío en el art. 15 (pendiente: «Sin RUT»).

## Tanda 2 · Paso 0 (60f9fc51d, 8a0babe32)
- **Migración 0418:**
  - casos reservados con plazos en claro;
  - difusión semestral de canales;
  - alcohol (método, consentimiento, valor y RIOHS);
  - CPHS (elección, entregas, sugerencias de reunión extraordinaria, curso de orientación, acta de asamblea del Delegado);
  - experto;
  - evaluación anual del PDTP y firma del informe mensual;
  - PTS ↔ riesgos;
  - EPP por cargo, carga inicial de entregas y fiscalización;
  - grupos sensibles de la MIPER;
  - INSERT idempotente del tipo POL-SST.
  - Siete FK quedaban con nombres de más de 63 caracteres y se nombraron a mano.
- **Perfil preventivo de la empresa:** organismo, cotización, representante legal y dotación van en claves propias de `system_settings` (`prevention_*`), no en `CompanyProfile`: el formulario de Configuración guarda ese perfil completo y los pisaría con vacío. En prod hay que cargarlos (pantalla «Departamento de Prevención»).
- **Ley Karin:**
  - `prevention:reserved_case:report` va a los 18 roles internos, incluido `conductor_lider`; se ajustó el test que fijaba su único permiso;
  - `view` e `investigate` siguen sin grant por defecto: **en prod hay que asignarlos a mano** a quien investigue (p. ej. Gerencia Legal y RRHH), o las denuncias quedan sin miembros.
- **«Casos reservados» como submódulo propio:** los permisos `reserved_case:*` y la API ahora dependen de su interruptor y no del de «Datos personales». Si alguien había apagado «Datos personales», los casos reservados quedan encendidos.
- **Firmas:** la imagen se abre con el permiso de ver ese documento firmado. Antes bastaba cualquier permiso de vista: alguien con `sst:view` habría visto un consentimiento de alcohol.

## Tanda 2 · Ola 2a (2-A, 2-B, 2-C, 2-D)
- **2-A, Ley Karin y alcohol:**
  - la derivación a la IT en 3 días va en días corridos y rotulada «Verificar»;
  - un control rechazado se guarda como `negativo` por el CHECK de la BD: la UI dice «Rechazó el control», pero la tendencia lo cuenta como negativo (decidir si se separa);
  - el procedimiento ante un positivo está marcado «Verificar», sin deduplicar al abrir una investigación desde el mismo control;
  - «Registrar inicio de la investigación interna» no guarda la fecha;
  - E2E `prevencion-casos-reservados.spec.ts` escrito, sin correr.
- **2-B, CPHS:**
  - GOB-09: falta «Entregar al CPHS» en Distribución de documentación (pasa a 2-E);
  - CTL-06: sin asistente completo de constitución;
  - CTL-09: el acta no es obligatoria para el cierre;
  - CTL-11: el incidente no registra el pronunciamiento del CPHS;
  - las 4 funciones del art. 47 quedan «Verificar»;
  - el curso de orientación se cuenta desde «electo el».
- **2-C, Departamento:**
  - falta la tabla «Informes del experto» (12 mensuales y 1 anual, GOB-04);
  - una cotización entre 0,85 % y 1,7 % se rotula «Verificar»;
  - la dotación es la declarada o, si no hay, la suma de las faenas activas: confirmarlo con Prevención;
  - la inscripción del experto es documento de empresa, validada en el servicio y sin `claim` por faena.
- **2-D, PDTP:**
  - PRG-22 no verificado en pantalla;
  - el informe mensual sólo se entrega al CPHS: una faena con Delegado no registra entrega;
  - los indicadores de eficacia los escribe el usuario;
  - el respaldo firmado de la evaluación va hoy en `indicatorsSnapshot.signedBackup`: columna propia en la migración de la T3.
- **Integración:**
  - el archivado automático del informe mensual lleva el nombre del experto, igual que la descarga;
  - RIE-23: el plan de emergencia resuelve el organismo administrador con el perfil de la empresa;
  - aplicabilidad del PDTP: el CPHS aplica con más de 25 (antes decía «25 o más»);
  - la siembra E2E trae la evaluación 2024 firmada, porque `pdtp-cierre-anual` cierra 2024 y ahora la exige;
  - `lib/validation/evidence-contract.ts` no conoce los dominios nuevos: no hace falta mientras ningún campo genérico acepte esas rutas.

## Tanda 2 · Ola 2b (2-E, 2-F, 2-G, 2-H, 2-I)
- **2-E, difusión y PTS:**
  - las 8 secciones mínimas del PTS avisan y no bloquean la N°43, porque la lista mezcla [LEY] y [BP];
  - quitar el último riesgo vinculado no revoca una N°43 ya acreditada;
  - un PTS corporativo nunca acredita la N°43, porque se mide por faena;
  - PRG-05 crea objetivos `MEJ-NN`, no actividades; PRG-17 sólo suma la línea contador;
  - no se hizo «Equipo o máquina» ligado a la flota (GOB-26), ni el PDF por puesto y la alerta en el Inicio (RIE-08);
  - la difusión de la MIPER se ata por una marca en `extraMetadata`, porque `sst_document_links` no tiene tipo de entidad MIPER.
- **2-F, personas del incidente:**
  - la compuerta de cierre sólo lanza errores, así que «Registrar sexo» queda como pendiente visible en la ficha y en la bandeja, no como aviso al cerrar;
  - no hay tasas por sexo: faltan la dotación y las horas por sexo;
  - el cargo no se congela (T3: `position_snapshot`) y la antigüedad no existe (`workers` no tiene fecha de ingreso);
  - la hoja del art. 73 en Excel no aplica el umbral de grupo pequeño, que sólo usa la pantalla (verificar art. 75);
  - corregir el sexo después de cerrar un período de indicadores no reabre el período.
- **2-G, EPP y ficha preventiva:**
  - la firma se exige sólo si la entrega lleva algún EPP: decidido al integrar por la preferencia de no sumar confirmaciones rutinarias;
  - siguen pendientes el acta y el texto de la N°63 / CAP-03 con el criterio de capacitación por persona, y un permiso propio para la carga inicial;
  - los exámenes y documentos de ingreso no tienen fuente de datos;
  - el plazo de 15 días al escalar es [BP].
- **2-H, carpeta, coordinación y requisitos legales:**
  - el acta de fiscalización no tiene adjunto, y la evidencia legal se guarda como `doc:<id>` en columnas de texto (T3: decidir);
  - el filtro «Sin clasificar» de Documentación se aplica en el cliente, sobre la página cargada;
  - las exigencias de Masisa, CMPC y Biodiversa salen «no verificadas»;
  - «mes anterior cerrado», 12 meses de simulacro y «próximo a vencer» a 7 días son criterio de la plataforma;
  - el ZIP con archivos reales no se probó en PGlite.
- **2-I, MIPER residual y género:**
  - RIE-24 sin archivo, porque no hay ruta de subida para la verificación de un control;
  - RIE-25 / FR-01 avisa lo que falta, pero no lo trae del membrete del RE-04;
  - la fila de cobertura de jerarquía y los indicadores de género en el Inicio no se hicieron (son de 1-C);
  - la detección de manejo manual por palabras clave hay que validarla con Prevención.
- **Integración:**
  - `miper/diffusion.ts` comparaba contra `sealed.versionId`, que no existe: la marca nunca coincidía y la entrega al CPHS no aparecía en la vista. Se corrigió y la prueba PGlite quedó en 7/7 (no se colgaba: fallaba);
  - la foto de la MIPER suma el residual, los grupos sensibles y la medida diferenciada al final de cada fila. El diff los normaliza, así que una versión sellada antes no aparece como modificada;
  - la cita de la Res. Ex. E668/2025 ISP va en el Excel (hoja Criterios), en la ficha (el paso de Evaluación ya la mostraba junto al selector P×C). El `authoritySource` de la metodología ya guardada se actualiza en la migración de la T3;
  - `loadLegalFolderCandidates` queda como fuente única de los candidatos de la carpeta;
  - la ficha del programa avisa «Se activaría sin difusión registrada» cuando está en revisión.

## Tanda 3 · Paso 0 (a46dcbe79)

**Migración 0419:**
- **Identificadores:** las FK y PK con nombres de más de 63 caracteres llevan nombre corto explícito, porque `verify-migration-chain` los rechaza. El único DROP, el del CHECK de dominios de evidencia, va con `IF EXISTS`.
- **SQL de datos:**
  - el respaldo firmado de la evaluación anual pasa de `indicators_snapshot.signedBackup.path` a `signed_backup_path`. El borrador tomaba el objeto entero en vez de la ruta; se corrigió antes de commitear;
  - la metodología RE-04 cita la Res. Ex. E668/2025;
  - se siembran los escenarios `calor_extremo`, `accidente_vehicular_ruta` y `emergencia_faena_mandante`.
- **Tipos de permiso de Chome:** no se siembran en SQL, porque `created_by` es NOT NULL. Los carga 3-B por servicio, de forma idempotente.

**Permisos y menú:**
- **Riesgo grave e inminente:** `prevention:imminent_risk:declare` va a los roles de terreno (supervisores, jefaturas, prevención, CPHS, Mantención y conductor líder). Ni secretaria ni TI lo reciben.
- **«Calor»:** es hijo de Higiene y lo gobierna el interruptor de Higiene, porque los hijos con ruta anidada no tienen interruptor propio.
- **Alias:** se agregó `/prevencion/riesgo-inminente`. Sin él, la página de una capa caía en Evaluaciones SST.

**Pendientes de la T2 resueltos en el Paso 0:**
- fecha de inicio de la investigación reservada;
- los controles de alcohol rechazados quedan fuera de la tendencia (el CHECK de `result` no cambia);
- el cargo queda congelado al registrar personas del incidente;
- el respaldo de la evaluación anual se lee y se escribe en su columna (el jsonb conserva `attachedAt`).

**Proceso:** la ola 3b (3-D, 3-E y 3-G) se lanzó junto con la 3a, porque no comparten archivos y la máquina estaba libre. La integración de ambas olas va junta.
