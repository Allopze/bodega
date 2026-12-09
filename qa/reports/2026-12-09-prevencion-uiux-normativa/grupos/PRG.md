> Anexo del informe [Prevención: lo que hay hoy y lo que debería haber](../README.md). Las capturas citadas por nombre están en `audit/screenshots/prevencion-2026-12-09/` (no versionado; ver §14 del informe) y las principales se copiaron a [evidencia/](../evidencia/).

# PRG — Programa de trabajo preventivo y su acreditación

Nota de método: capturas de altura completa. Seis quedan truncadas por el tope o por tablas con scroll propio (pdtp-cobertura, pdtp-aplicabilidad, pdtp-detalle-v2-mininco, pdtp-reporte-v2-mininco, pdtp-actividades, pdtp-aprobaciones); lo que queda fuera de ellas, y los formularios internos, se evaluó por código. Datos sembrados: no se concluye nada sobre el nivel de cumplimiento de Chome.

## Pantallas revisadas
| Pantalla (ruta) | Capturas vistas | Qué es hoy (1 línea) |
|---|---|---|
| `/prevencion/pdtp` (panel «Panel de cumplimiento SG-SST») | desktop-prevencion-pdtp, mobile-prevencion-pdtp | KPIs de ejecutadas/pendientes/atrasadas y gráficos por mes, faena y eje; sin datos de aprobación ni de la MIPER |
| `/prevencion/pdtp/pdtp-2026-v2?faena=…` (detalle v2 Cabrero y Mininco) | desktop/mobile-prevencion-pdtp-detalle-v2-cabrero y -mininco, modal «Cerrar mes» | Ficha del programa activo: estado, firmas JDPR y «Legal y RRHH», huella SHA-256, listas para ejecutar, registros sin acreditar, índice de gestión, planilla semanal |
| `/prevencion/pdtp/prog-audit-1` (programa cerrado) | desktop/mobile-prevencion-pdtp-detalle, ejecución (`exec-audit-1`) | Mismo detalle sobre el programa ya cerrado; detalle de una ejecución que «se ejecuta en Inspecciones» |
| `/prevencion/pdtp/programas`, `/nuevo`, `/plantillas` | desktop/mobile de cada una | Tarjetas por versión (v1 cerrado, v2 activo); alta copiando el año anterior; plantillas vacías |
| `/prevencion/pdtp/prog-audit-2/editar` (+ pestañas 2 y 3, modales de fecha) | desktop/mobile-prevencion-pdtp-editar, tab-2, tab-3, modal-auto-… | Editor de un 2027 en borrador: actividad, responsable, frecuencia, destino, evidencia; ajustes por faena; revisión previa al envío |
| `/prevencion/pdtp/actividades`, `/…/[programId]/reporte` (v2 Mininco) | desktop/mobile-prevencion-pdtp-actividades, reporte, reporte-v2-mininco | Planilla anual/semanal por actividad (N°, estado, plan/ejecutado) y reporte de gestión con desvíos y responsables; descarga Excel |
| `/prevencion/pdtp/pdtp-2026-v2/habilitacion` | desktop/mobile-prevencion-pdtp-habilitacion-v2 y sin sufijo | «Habilitar actividades»: qué le falta a cada actividad para ejecutarse y acreditarse |
| `/prevencion/pdtp/cobertura` | desktop/mobile-prevencion-pdtp-cobertura, modal «vincular fuente» | Vínculo actividad ↔ fuente (control MIPER, requisito legal, CAPA…) y «relojes de actualización» de 30 días |
| `/prevencion/pdtp/aplicabilidad` | desktop/mobile-prevencion-pdtp-aplicabilidad | Exclusiones por faena (CPHS con menos de 25 personas) y parámetros por actividad |
| `/prevencion/pdtp/aprobaciones` | desktop/mobile-prevencion-pdtp-aprobaciones | Cola de ejecuciones semanales por aprobar y de «no aplica» por revisar (no es la aprobación del programa) |
| `/prevencion/pdtp/obligaciones`, `/acciones`, `/cierres` y `/pdtp/pdtp-2026-v2/cierres` | desktop/mobile de cada una, cierres-v2, cierres-programa | Actividades a demanda/por evento; «Medidas» (acciones correctivas, vacía); calendario y lista de cierres mensuales (RE-36 congelado) |
| `/prevencion/constancias` | desktop/mobile-prevencion-constancias, modales (sólo el lanzador de apps) | Deudas de «constancia» por actividad y faena, con Registrar / Declarar desvío |
| `/prevencion/alcotest` | desktop/mobile-prevencion-alcotest, modales | Controles de alcohol (DO-48), gráfico mensual, envíos al «organismo administrador» y cierre de casillas del programa |

Todas las capturas existen y cargan (sin errores de cliente en `index.json`). Los «modal-auto-trigger-0/2» de constancias, alcotest y otras son el lanzador de aplicaciones del encabezado, no formularios del módulo; los formularios reales (registrar control, ejecución, desvío) se evaluaron por código.

## Matriz normativa: hoy vs debería
Checklist 7.4 (programa), 7.21 (conducción, alcohol y drogas), 6.2 (plazos) y sección 8 (cadena del DS 44).

| Requisito | Fuente [etiqueta] | Hoy en la app (pantalla/evidencia) | Estado | Debería haber |
|---|---|---|---|---|
| 7.4-1 Programa elaborado/actualizado a partir de la MIPER dentro de 30 días corridos | Art. 8 inc. 1; FUF 8 [LEY] | Se abre un reloj de 30 días al sellar la MIPER (`lib/services/miper/workflow.ts:~305`) que sólo se ve en «Cobertura MIPER y legal» (captura cobertura: «Vence 08-01-2027»). No aparece en la ficha del programa ni en el panel. Un solo vínculo a un control de esa matriz basta para cerrarlo (`lib/services/prevention-risk-legal.ts:1003-1025`) | Parcial | Fecha de la MIPER base y plazo (MIPER + 30 d) en la ficha del programa; reloj cerrado sólo con cobertura de todos los riesgos Importante/Intolerable (PRG-01, PRG-07) |
| 7.4-2 Por escrito y aprobado por el representante legal, con fecha de aprobación y de cada modificación | Art. 8 inc. 3; FUF 9 y 10 g) [LEY] | Flujo por defecto: «Revisión técnica JDPR» + «Aprobación Legal y RRHH» (`lib/services/pdtp/approval-flow.ts:27-38`); la ficha muestra esos dos pasos (captura detalle-v2) y el RE-36 firma elaboró/JDPR/Legal (`re36-document.ts:817-860`). No existe el rol «representante legal» | Parcial | Paso final «Aprobación del representante legal» con nombre, cargo, RUT del cargo y fecha; control de cambios con fecha de cada modificación (PRG-02) |
| 7.4-3 Por cada medida de la MIPER: medida, plazo y responsable | Art. 8 inc. 1; FUF 10 a-c [LEY] | El PDTP son 87 actividades genéricas con responsable por cargo; las medidas por riesgo viven en otro módulo («Plan de medidas», `miper/[id]/miper-workspace.tsx:185`). Cobertura: «0/87 actividades con fuente», programa Activo (captura cobertura) | Parcial | Una vista única riesgo → medida → plazo → responsable → estado dentro del programa (PRG-01, PRG-08) |
| 7.4-4 Promoción de prevención de alcohol y drogas | Art. 8 inc. 2; FUF 10 d [LEY] | Catálogo trae N°87 «Prevenir alcohol y drogas al volante» y N°30-32 de alcotest (`catalog-activities-2026.ts:99`, `:42-44`); nada exige ni rotula que el programa los incluya | Parcial | Verificación de contenido mínimo del art. 8 antes de enviar a revisión (PRG-03) |
| 7.4-5 Estilo de vida y alimentación saludables | Art. 8 inc. 2; FUF 10 e [LEY] | N°85 «Promover vida y alimentación saludable» y N°86 estrés en el catálogo; sin verificación | Parcial | Ídem (PRG-03) |
| 7.4-6 Prevención en conducción de vehículos motorizados | Art. 8 inc. 2; FUF 10 f [LEY] | N°56 manejo defensivo, N°88 seguridad vial, N°89 puntos ciegos; sin verificación ni control de jornada de choferes | Parcial | Ídem; en Chome siempre aplica (PRG-03) |
| 7.4-7 Difundido antes de implementarse y ejemplar remitido al CPHS (registro) | Art. 8 inc. 3; FUF 11 [LEY] | «Toma de conocimiento» = abrir la página en la plataforma; padrón de 4 grupos de roles internos (`program-acknowledgments.ts:56-60`); en la captura «0 de 4 padrones» con el programa ya Activo. No hay registro de remisión al CPHS | Parcial | Registro de difusión a personas trabajadoras y remisión al CPHS/Delegado, exigido antes de activar (PRG-04) |
| 7.4-8 Acciones de control y vigilancia con periodicidad | Art. 8 inc. final [LEY] | Actividades con frecuencia, inspecciones, constancias y cierres mensuales | Cubre | Mantener |
| 7.4-9 Define oportunidad/periodicidad del curso de 8 h (≤ 2 años) | Art. 16 [LEY] | Actividades de capacitación N°15, 51, etc.; no hay actividad rotulada «curso de 8 h» ni periodicidad ≤ 2 años | No verificable | Confirmar con el prevencionista si N°15/51 lo cubren; etiquetar (PRG-03) |
| 7.4-10 Capacitación en EPP (1 h, anual) | Art. 13 [LEY] | N°63 «Capacitar sobre uso, reposición y eliminación de EPP» | Parcial | Duración mínima y anualidad visibles en la actividad |
| 7.4-11 Evaluación anual de cumplimiento y eficacia, con medidas de mejora | Art. 14; FUF 20 [LEY] | «Cierre anual» sólo exige tener todos los meses cerrados (`lib/services/pdtp/year-close.ts:1-30`); «Verificar eficacia» existe por acción correctiva (`execution-action-plan-panel.tsx:257-416`), no para el programa | No cubre | Formulario de evaluación anual de eficacia con conclusiones y medidas de mejora (PRG-05) |
| 7.4-12 Informe mensual escrito del experto y anual de resultados; acceso de trabajadores y CPHS | Art. 52 N°15 [LEY] | Cierre mensual congela RE-36 y notifica a roles internos (`period-closure-distribution.ts:44-51`), «Aviso: Sin enviar» en la captura de cierres; el CPHS no está entre los destinatarios | Parcial | Cierre rotulado «Informe mensual del experto (art. 52 N°15)» con acuse y acceso del CPHS; informe anual (PRG-06) |
| 7.4-13 Simulacro anual, vigilancia, calor, psicosocial cuando apliquen | Arts. 19 y 67 DS 44; DS 594 [LEY] | N°44-50 (mutual, PREXOR, TMERT, psicosocial, UV), N°83-84 (planes y simulacros); no hay plan de calor (98 bis) rotulado | Parcial | Revisar con RIE; no verificado dentro del PDTP |
| 7.4-14 [MANDANTE] programa aprobado por el representante legal, revisión máxima anual, entregado en la habilitación | Reglamento Especial Arauco v03, Anexo 3 [MANDANTE] | RE-36 por faena exportable (menú «…» → «Exportar RE-36») | Parcial | Misma firma del representante legal (PRG-02) |
| 6.2 Revisión de la MIPER ≥ anual y programa a 30 días | Arts. 7 y 8 [LEY] | Reloj en Cobertura; revisión anual de MIPER crea disparador (`workflow.ts:~296`) | Parcial | Ver PRG-07 |
| 8 Cada riesgo Importante/Intolerable con medida, responsable y plazo en el programa | Sección 8 skill; art. 8 [LEY] | No hay control cruzado en el PDTP; sólo bloqueo del lado MIPER para Intolerables sin actividad (FR-04) | No cubre | Compuerta en la activación (PRG-01) |
| 7.21 Alcohol y drogas: control regulado en el reglamento, procedimiento y consentimiento, impersonal, reserva | Ord. DT 3032/047 (2010); art. 154 inc. final y 154 bis CT; Dictamen SUSESO 92064-2025 [LEY] | Formulario de alcotest: faena, turno, persona o tercero, equipo, resultado, fecha (`alcotest-workbench.tsx:297-410`; `lib/validation/prevention-module/alcotest.ts`); sin consentimiento, método de selección, tipo de droga ni enlace al RIOHS | No cubre | Ver PRG-09 |
| 7.21 Licencia de conducir y control de jornada de choferes | Ley de Tránsito; art. 25 bis CT [LEY] | Fuera de las pantallas de este grupo | No verificable | Se evalúa en PER/GOB |

## Hallazgos (ordenados por severidad)

### PRG-01 · Crítico · El programa se activa sin vínculo entre riesgos de la MIPER y medidas
- **Pantalla:** `/prevencion/pdtp/cobertura` · captura(s): desktop-prevencion-pdtp-cobertura.png, mobile-prevencion-pdtp-cobertura.png; ficha desktop-prevencion-pdtp-detalle-v2-cabrero.png
- **Requisito:** cada medida de la MIPER con medida, plazo y responsable en el programa; cada riesgo Importante o Intolerable cubierto (sección 8) — **Fuente:** art. 8 inc. 1; FUF 10 a-c [LEY]
- **Hoy:** Cobertura muestra «Actividades con fuente 0/87» y «Sin origen 87» y dice «No se imputan automáticamente a MIPER… deben conciliarse una a una». Aun así el programa figura «Activo». La compuerta de activación sólo revisa ejecutores y carpeta legal, no cobertura de la MIPER (`lib/services/pdtp/lifecycle.ts:430-460`). Las medidas por riesgo viven en el «Plan de medidas» del módulo MIPER (`miper/[id]/miper-workspace.tsx:185`), no en el PDTP. En la siembra no se vinculó nada, pero el código tampoco lo exige.
- **Debería:** (1) En la ficha del programa, un bloque «Cobertura de la MIPER vigente» con «N de M riesgos Importante/Intolerable con medida, responsable y plazo». (2) Compuerta en «Enviar a revisión» y «Activar» que lista los riesgos sin medida (misma lista del botón «Resolver lo que falta», componente `fulfillment-backlog-panel`). (3) «Vincular fuente» por riesgo y masivo, no sólo por actividad. (4) El reloj de 30 días sólo se cierra con todos los riesgos Importante/Intolerable cubiertos, no con un vínculo (`prevention-risk-legal.ts:1003-1025`).
- **Cruce:** ver FR-04; auditoría funcional: no coincide con un ID específico (verificar en la sección PDTP del informe previo)

### PRG-02 · Crítico · La aprobación del programa no la da el representante legal
- **Pantalla:** `/prevencion/pdtp/[programId]` · captura(s): desktop-prevencion-pdtp-detalle-v2-cabrero.png, mobile-prevencion-pdtp-detalle-v2-cabrero.png
- **Requisito:** programa por escrito y aprobado por el representante legal, con fecha — **Fuente:** art. 8 inc. 3; FUF 9 y 10 g) [LEY]; [MANDANTE] Arauco v03 Anexo 3
- **Hoy:** la ficha muestra «Elaboración», «Revisión técnica JDPR» y «Aprobación Legal y RRHH: Aprobada» y el texto «La versión aprobada está vigente». Los pasos por defecto son JDPR + Legal y RRHH (`approval-flow.ts:27-38`); el permiso se describe «Firmar… como Gerencia Legal y Recursos Humanos» (`modules/prevention/manifest.ts:138`). El RE-36 repite ese esquema (`re36-document.ts:817-860`). Ninguna pantalla nombra ni exige al representante legal de la entidad.
- **Debería:** paso final «Aprobación del representante legal» (nombre, cargo, fecha, huella del contenido aprobado) o, si Legal y RRHH ejerce esa representación, una declaración explícita y verificable («Firma como representante legal de Servicios Industriales Chome, según poder vigente»). Mostrarlo en la ficha, en el RE-36 y en «Expediente auditor». Al ser configurable (`replacePdtpApprovalSteps`) basta agregar el paso, pero hoy esa función no tiene pantalla (sólo la usan servicios; no hay llamada desde `app/`).
- **Cruce:** — (**No verificado:** quién es el representante legal de Chome; confirmar con Legal)

### PRG-03 · Mayor · Nada garantiza que el programa incluya alcohol y drogas, vida saludable y conducción
- **Pantalla:** `/prevencion/pdtp/[programId]/editar` (pestaña 3 «Revisión») · captura(s): desktop-prevencion-pdtp-editar-tab-3-revision.png
- **Requisito:** actividades de alcohol y drogas, estilo de vida y alimentación saludables y conducción de vehículos motorizados — **Fuente:** art. 8 inc. 2; FUF 10 d, e, f [LEY]
- **Hoy:** el catálogo 2026 trae N°85, N°86, N°87, N°56, N°88 y N°89 (`lib/services/pdtp-adapters/catalog-activities-2026.ts:92-99`), pero la revisión previa al envío sólo comprueba datos básicos, actividades, clasificación temporal, programación y evidencia mínima (captura tab-3). Ni el código ni las pantallas del grupo citan el art. 8 ni el art. 14 (búsqueda sin resultados en `lib/services/pdtp`, `app/(app)/prevencion/pdtp`). Un programa puede retirar esas actividades y activarse.
- **Debería:** etiqueta «Requisito art. 8» en esas actividades y una fila «Contenido mínimo del art. 8» en «Revisión antes de enviar», con los tres temas en verde/rojo y bloqueo al enviar si falta alguno. Mostrar también el art. 16 (curso 8 h, ≤ 2 años) y el art. 13 (EPP, 1 h) como filas de la misma lista. Reutiliza el patrón de `pdtpSubmitReviewBlockers` (`lifecycle.ts:~134`).
- **Cruce:** —

### PRG-04 · Mayor · Difusión previa y remisión al CPHS no son verificables
- **Pantalla:** `/prevencion/pdtp/[programId]` · captura(s): desktop-prevencion-pdtp-detalle-v2-cabrero.png («Toma de conocimiento del programa — 0 de 4 padrones completos»)
- **Requisito:** programa difundido antes de implementarse y ejemplar remitido al CPHS, con registro — **Fuente:** art. 8 inc. 3; FUF 11 [LEY]
- **Hoy:** la «toma de conocimiento» se registra cuando una persona abre la página del programa en la plataforma (`program-acknowledgments.ts:1-20`) y el padrón es de roles internos (`:56-60`); las personas trabajadoras de terreno sin cuenta y los miembros del CPHS que no tengan cuenta no cuentan. La captura muestra el programa Activo con 0 de 4 padrones completos: la difusión no bloquea la activación. No hay campo «ejemplar remitido al CPHS» (ni fecha ni acuse) en la ficha, el RE-36 ni el cierre mensual (`PDTP_CLOSURE_DISTRIBUTION_ROLES`, `period-closure-distribution.ts:44-51`, no incluye CPHS).
- **Debería:** dos registros explícitos en la ficha: «Difusión» (medio, fecha, quién, anexo: aviso fotografiado o correo, antes de la fecha de activación) y «Remitido al CPHS/Delegado» (fecha, acta de recepción vinculada a la sesión del CPHS). Exigir ambos antes de «Activar» o mostrar la alerta «Activado sin difusión registrada». Reutilizar `ProgramDiffusionCard` y el módulo `cphs/programa`.
- **Cruce:** —

### PRG-05 · Mayor · No existe la evaluación anual de eficacia del programa
- **Pantalla:** `/prevencion/pdtp/[programId]` (Cierre anual) y panel · captura(s): desktop-prevencion-pdtp.png, desktop-prevencion-pdtp-detalle-v2-cabrero.png
- **Requisito:** evaluación al menos anual del cumplimiento y la eficacia, con medidas de mejora — **Fuente:** art. 14; FUF 20 [LEY]
- **Hoy:** el cierre del año exige sólo que cada mes esté cerrado y un motivo (`lib/services/pdtp/year-close.ts:1-30`); el panel entrega porcentajes de ejecución («Índice de gestión preventiva 0%», «Meta anual 90%»). La eficacia sólo se verifica acción por acción (`execution-action-plan-panel.tsx:405-416`). Cumplimiento ≠ eficacia: nada mide si bajaron los riesgos o los accidentes.
- **Debería:** paso «Evaluación anual» al cerrar el año: cumplimiento por objetivo, eficacia (indicadores de accidentabilidad/riesgos Intolerables cerrados, hallazgos repetidos), conclusiones y medidas de mejora para el programa siguiente, con firma y fecha; que «Nuevo programa» parta con esas medidas. Exportar en el expediente auditor.
- **Cruce:** —

### PRG-06 · Mayor · El informe mensual del experto (art. 52 N°15) no se reconoce ni llega al CPHS
- **Pantalla:** `/prevencion/pdtp/[programId]/cierres` · captura(s): desktop-prevencion-pdtp-cierres-v2.png, mobile-prevencion-pdtp-cierres-v2.png
- **Requisito:** el experto informa por escrito cada mes el avance del programa y entrega un informe anual; trabajadores y CPHS tienen acceso — **Fuente:** art. 52 N°15 DS 44 [LEY] (supone Departamento de Prevención por > 100 personas: supuesto del encargo)
- **Hoy:** el cierre mensual guarda una copia congelada (RE-36, indicadores, desvíos) y notifica por correo a jefatura, prevención, subgerencia, gerencia y administración del contrato (`period-closure-distribution.ts:44-51`). La columna «Aviso» dice «Sin enviar» en los tres cierres; las filas dicen «Cerrado por Prevencionista Faena»; en ninguna parte aparece la palabra «informe», el art. 52 ni el nombre del experto inscrito. Los cierres 4 de 4 vencidos en Mininco se ven (calendario con X).
- **Debería:** que el cierre mensual se presente como «Informe mensual de avance del programa (art. 52 N°15)» con el experto firmante, acuse de entrega a la empresa y acceso de lectura para el CPHS/Delegado; un informe anual equivalente, ligado a PRG-05. Estado de «Aviso» con texto claro («No se notificó a nadie») y botón «Reenviar» destacado cuando está «Sin enviar».
- **Cruce:** ver FR-15 (indicadores) como patrón; GOB cubre art. 52 N°15 en el área de registros.

### PRG-07 · Mayor · El plazo de 30 días vive escondido y se cierra con un solo vínculo
- **Pantalla:** `/prevencion/pdtp/cobertura` · captura(s): desktop-prevencion-pdtp-cobertura.png
- **Requisito:** programa elaborado o actualizado dentro de 30 días corridos desde la confección o actualización de la MIPER — **Fuente:** art. 8 inc. 1; FUF 8 [LEY]
- **Hoy:** el reloj nace al sellar la MIPER y vence `hoy + 30` (`lib/services/miper/workflow.ts:~305`: `dueAt: addDaysToPlainDate(todayInChile(), 30)`), no desde la confección del borrador. Sólo se ve en «Relojes de actualización» dentro de Cobertura (captura: «MIPER 2026 v1 · 4712d91f1db2… Vence 08-01-2027»); no aparece en el panel, en la ficha del programa ni en el listado de programas. El identificador mostrado es un hash SHA-256 largo, ilegible. «Declarar incorporada» se acepta con un solo vínculo a un control de esa matriz (`prevention-risk-legal.ts:1010-1025`).
- **Debería:** alerta en el panel y en la ficha: «MIPER 2026 v1 aprobada el DD-MM-AAAA: plazo para actualizar el programa DD-MM-AAAA (faltan N días)»; mostrar fecha de confección y fecha de sellado; sustituir el hash por «MIPER 2026 v1 · Faena X». Cerrar el reloj sólo con cobertura completa (PRG-01).
- **Cruce:** ver FR-01/FR-04 para el lado MIPER.

### PRG-08 · Mayor · Hay dos «programas» y el menú los confunde
- **Pantalla:** menú «Programa de trabajo» y `/prevencion/pdtp/acciones` · captura(s): desktop-prevencion-pdtp-acciones.png, desktop-prevencion-pdtp.png
- **Requisito:** un programa por escrito que un fiscalizador reconozca con medida, plazo y responsable por riesgo — **Fuente:** art. 8 [LEY]
- **Hoy:** el PDTP (planilla RE-36 de 87 actividades) y el «Plan de medidas RE-04.1» de cada MIPER son documentos distintos y ninguna pantalla los une. El ítem de menú «Medidas» y su página «Medidas del programa» son en realidad acciones correctivas de hallazgos (columnas Hallazgo, Medidas correctivas, Prioridad; captura vacía «Sin acciones»), no las medidas del art. 8.
- **Debería:** un solo documento imprimible/exportable «Programa de trabajo preventivo 2026» con tres capítulos: (1) medidas por riesgo de la MIPER (plazo, responsable, estado), (2) actividades del art. 8 (alcohol y drogas, vida saludable, conducción) y (3) actividades de gestión del RE-36. Renombrar «Medidas» a «Acciones correctivas» y llevar las medidas de la MIPER a «Cobertura».
- **Cruce:** coordinar con RIE (MIPER, plan de medidas).

### PRG-09 · Mayor · El control de alcohol no registra consentimiento, método ni reglamento
- **Pantalla:** `/prevencion/alcotest` · captura(s): desktop-prevencion-alcotest.png, mobile-prevencion-alcotest.png
- **Requisito:** control regulado en el reglamento interno, con procedimiento específico y qué drogas; medida general e impersonal (sorteo); autorización o consentimiento; reserva de los resultados — **Fuente:** Ord. DT 3032/047 (2010); art. 154 inc. final y 154 bis CT; Dictamen SUSESO 92064-2025 [LEY] (skill 7.1 punto 10 y 7.21)
- **Hoy:** el formulario pide faena, turno, persona o tercero, alcotómetro, resultado y fecha (`alcotest-workbench.tsx:297-410`; esquema `alcotest.ts:3-30`). No hay consentimiento, forma de selección (aleatoria o por sospecha), sustancia (alcohol únicamente), ni enlace al artículo del RIOHS que lo autoriza. «Positivo» sólo cambia una insignia: no abre medida, aviso a la jefatura ni derivación. La lista de controles recientes muestra nombre y resultado de personas a cualquier usuario con acceso (captura: control a una trabajadora con «Negativo»). No hay límite de resultado (sólo negativo/positivo, sin valor). El texto habla del «envío mensual de sus registros al organismo administrador» pero el envío de la captura dice «a Administrador de contrato — Mandante» (destinatario libre, `alcoholTestDispatchSchema`).
- **Debería:** campos «Selección: sorteo / sospecha fundada», «Consentimiento: sí/no (firma o foto)» y «Resultado numérico»; enlace obligatorio al RIOHS vigente («Regulado en art. XX del RIOHS rev. N»); al registrar «Positivo», flujo reservado (acta, retiro de la tarea, aviso sólo a la jefatura que define el RIOHS); en la lista, mostrar iniciales o ID y el resultado sólo a quien lo necesite. Aclarar el destinatario del envío.
- **Cruce:** —

### PRG-10 · Mayor · «Constancias» mide «meses atrasados» contando semanas
- **Pantalla:** `/prevencion/constancias` · captura(s): desktop-prevencion-constancias.png, mobile-prevencion-constancias.png
- **Requisito:** trazabilidad confiable de lo que se hizo y lo que no (art. 72 DS 44 / FUF 60 como registro fidedigno) — **Fuente:** art. 72 DS 44 [LEY]
- **Hoy:** la actividad N°6 aparece «Jun · atrasada 23 meses» (en un programa anual de 12 meses). Causa en el código: `plannedMonths` contiene un mes por celda semanal y `overdueMonths` cuenta esos duplicados (`lib/services/pdtp/constancias.ts:117-152`). Además el mes «Jun» no lleva año. Es un defecto real, no efecto de la siembra.
- **Debería:** contar meses distintos (`new Set`), mostrar «Jun 2026 · atrasada 6 meses» y orden por antigüedad.
- **Cruce:** —

### PRG-11 · Mayor · El programa activo muestra «hechos sin acreditar» y no dice cómo corregirlos
- **Pantalla:** `/prevencion/pdtp/[programId]` y `/habilitacion` · captura(s): desktop-prevencion-pdtp-detalle-v2-cabrero.png, desktop-prevencion-pdtp-habilitacion-v2.png, mobile-prevencion-pdtp-habilitacion-v2.png
- **Requisito:** registro fidedigno a disposición del fiscalizador; evidencia que acredita el cumplimiento — **Fuente:** art. 72 DS 44; FUF 60 [LEY]
- **Hoy:** «68 hechos sin acreditar por decisión del motor» con filas del tipo «Entrega de EPP en Faena Cabrero, 29-10-2026 — La faena no está en la membresía vigente del programa (o salió de ella al cerrarse): el hecho quedó registrado, pero no acredita». En Habilitar actividades, 14 actividades «sin quién la ejecute» muestran en todas las filas «Pídeselo a quien administra el programa», aunque la captura es de un administrador. Con el programa activo la corrección exige «Crear revisión v+1», y la pantalla no lo dice. Ver FR-09.
- **Debería:** cambiar «por decisión del motor» por «el sistema no los contó en el programa» y poner una acción por fila («Agregar Cabrero al programa — requiere revisión v+1»). En Habilitar, mostrar el botón «Crear revisión v+1 y asignar ejecutor» cuando la persona puede, o «Pídeselo a [rol]» sólo si no puede.
- **Cruce:** FR-09, FR-10.

### PRG-12 · Mayor · La difusión y el cumplimiento del programa por faena se miden sobre «aprobadas» sin avisar quién aprueba
- **Pantalla:** `/prevencion/pdtp/aprobaciones` · captura(s): desktop-prevencion-pdtp-aprobaciones.png
- **Requisito:** registro fidedigno y trazable (quién, cuándo) — **Fuente:** art. 72 DS 44 [LEY]
- **Hoy:** «El cumplimiento formal considera únicamente ejecuciones aprobadas» (ficha): con 2 ejecutadas el indicador marca 0% hasta que una segunda persona apruebe (`lib/services/pdtp/executions.ts:574-580`: nadie aprueba lo propio). La cola «Aprobaciones PDTP» no dice quién puede aprobar cada fila, y confunde con la aprobación del programa (art. 8): ese menú no aprueba el programa.
- **Debería:** renombrar a «Aprobar ejecuciones»; mostrar «Aprueba: [rol]» por fila y, si el usuario no puede, enlazar a quién sí. Mantener «Aprobación del programa» como paso aparte en la ficha.
- **Cruce:** FR-08.

### PRG-13 · Menor · Cierre mensual con bloqueos que se descubren al pulsar
- **Pantalla:** modal «Cerrar mes» y `/cierres` · captura(s): desktop-prevencion-pdtp-detalle-modal-auto-cerrar-mes.png, desktop-prevencion-pdtp-cierres-v2.png
- **Requisito:** informe mensual (art. 52 N°15) entregado a tiempo — **Fuente:** art. 52 N°15 [LEY]
- **Hoy:** el cierre falla si hay envíos o «no aplica» por aprobar en ese mes y faena, o si el mes es previo a la activación (`period-closures.ts:360-368`, `:405-422`); el modal sólo pide el mes y el fundamento (placeholder «Evidencias revisadas con la jefatura de faena…») y la casilla de correo viene marcada. Cuatro cierres vencidos de Mininco quedan sin cerrar.
- **Debería:** en el modal, listar antes de enviar «Bloquea el cierre: 3 envíos sin aprobar (ver)» y ofrecer «Ir a aprobar». Reemplazar el placeholder por texto de ayuda para que nadie lo guarde sin editar.
- **Cruce:** FR-07.

### PRG-14 · Menor · «Aprobaciones» desde la ficha del programa abre la cola de ejecuciones
- **Pantalla:** ficha del programa, botón «Aprobaciones» · captura(s): desktop-prevencion-pdtp-detalle-v2-cabrero.png
- **Requisito:** aprobación del programa por el representante legal visible — **Fuente:** art. 8 inc. 3 [LEY]
- **Hoy:** el botón enlaza a `/prevencion/pdtp/aprobaciones?programId=…` (`[programId]/page.tsx:250`), cola de ejecuciones semanales. La aprobación del programa se muestra como texto («Aprobación Legal y RRHH: Aprobada») y los controles aparecen sólo mientras el programa está en revisión (`program-lifecycle-controls.tsx`).
- **Debería:** separar «Aprobación del programa» (con historial de versiones, firmantes y fechas) del botón «Aprobar ejecuciones».
- **Cruce:** —

### PRG-15 · Menor · Export de RE-36 y expediente auditor poco descubribles
- **Pantalla:** ficha del programa, menú «…» · captura(s): desktop-prevencion-pdtp-detalle-v2-cabrero.png
- **Requisito:** documentación a disposición del fiscalizador y del mandante — **Fuente:** art. 72 DS 44; FUF 60 [LEY]; [MANDANTE] Anexo 3 Arauco
- **Hoy:** «Exportar RE-36», «Exportar planilla plana» y «Expediente auditor» están dentro del menú «…» y el expediente sólo aparece con una faena elegida (`[programId]/page.tsx:280-310`). «RE-36» no se explica.
- **Debería:** un botón visible «Descargar para fiscalización (Excel)» que arme programa firmado, MIPER base, difusión, remisión al CPHS, cierres mensuales y evaluación anual. Rotular «RE-36 (formato de programa de trabajo preventivo)».
- **Cruce:** coordinar con GOB (carpeta de fiscalización).

### PRG-16 · Menor · Alta de programa sin referencia a la MIPER ni a la fecha
- **Pantalla:** `/prevencion/pdtp/nuevo` · captura(s): desktop-prevencion-pdtp-nuevo.png
- **Requisito:** programa elaborado a partir de la MIPER vigente — **Fuente:** art. 8 inc. 1 [LEY]
- **Hoy:** «Año del programa» sugerido 2030 y una única opción «Copiar el programa 2026 (v2)»; no muestra la MIPER de base ni su fecha.
- **Debería:** mostrar «MIPER vigente: período, versión, fecha de aprobación; plazo para actualizar: …» y elegir el año válido siguiente, no el 2030 (el sugerido salta años porque ya hay un 2027).
- **Cruce:** —

### PRG-17 · Menor · Cifras que no cuadran entre pantallas del mismo programa
- **Pantalla:** ficha, Actividades y Cobertura · captura(s): desktop-prevencion-pdtp-detalle-v2-cabrero.png («60 de 82», «plan 82»), desktop-prevencion-pdtp-actividades.png («Todas 87», filas N°5, 12, 13, 14, 21), desktop-prevencion-pdtp-cobertura.png («0/87»)
- **Requisito:** registro fidedigno — **Fuente:** art. 72 DS 44 [LEY]
- **Hoy:** la diferencia 82 vs 87 son cinco actividades retiradas (N°5, 12, 13, 14, 21; `catalog-activities-2026.ts` RETIRED_NUMBERS) que Actividades y Cobertura siguen listando y contando sin marca de «retirada»; N°5 y N°13 incluso aparecen «Atrasado · 6 meses» con plan 30 y 33. Nada lo explica.
- **Debería:** excluir las retiradas del conteo y de «Atrasadas» o rotularlas «Retirada»; una línea «87 actividades: 82 vigentes, 5 retiradas» en cada contador.
- **Cruce:** —

### PRG-18 · Observación · Documento de «programa» con firmas sin fecha de cada modificación a la vista
- **Pantalla:** ficha del programa · captura(s): desktop-prevencion-pdtp-detalle-v2-cabrero.png
- **Requisito:** fecha de aprobación y de cada modificación — **Fuente:** art. 8 inc. 3; FUF 10 g) [LEY]
- **Hoy:** la ficha muestra «Aprobada» sin fecha ni nombre y «Versión congelada: Registrada»; la fecha existe en BD (`approvedByLegalAt`) y en el RE-36, y el historial de versiones está en «Crear revisión v+1» y en el control de cambios del RE-36.
- **Debería:** «Aprobada por [nombre], [cargo], el DD-MM-AAAA» y enlace «Ver historial de versiones y cambios».
- **Cruce:** —

## Usabilidad y móvil (sin efecto normativo directo)
- PRG-19 · Menor · ficha del programa / Habilitar · «hechos sin acreditar por decisión del motor», «no tienen cómo acreditarse», «Registros sin acreditar», «membresía vigente del programa», «Frenan la firma», «Las acredita un tercero»: jerga de arquitectura. Un prevencionista lee «acreditar» como «validar ante la DT». → «Sin respaldo en el programa», «Falta asignar ejecutor», «Quedan fuera del cálculo»; no usar «motor» ni «membresía».
- PRG-20 · Menor · todo el módulo · «N°16», «N°24», «Actividad N°56», «Verificación N°63» sin explicar que son números del RE-36 de la planilla, no artículos ni procedimientos (el encabezado de la página de ejecución usa «Verificación N°63» como título). → «Actividad 63 del programa» con tooltip, o código `PDT-063` visible, y título legible primero.
- PRG-21 · Menor · menú y Alcotest · «Constancias», «Alcotest (DO-48)», «RE-36», «JDPR», «PRF», «enganche» (`pdtp-execution-form.tsx:249`), «habilitación»: DO-48 y RE-36 son códigos internos sin nombre completo; «Constancias» choca con la constancia de entrega del RIOHS/EPP. → «Registros de actividades sin formulario propio» o «Actividades con visto bueno», y expandir los códigos en la primera aparición.
- PRG-22 · Menor · ficha móvil · en mobile-prevencion-pdtp-detalle-v2-cabrero.png la tarjeta «Estado del programa» queda cortada tras «Aprobación Legal y RRHH» con un espacio blanco antes de la siguiente tarjeta; el menú «…» y tres botones se apilan antes del contenido. → colapsar los pasos de firma en una sola línea y llevar las acciones a un menú.
- PRG-23 · Menor · móvil · Reporte de gestión y Actividades usan tabla ancha con scroll horizontal («Desliza horizontalmente…»); en 390 px sólo caben N° y Actividad y las columnas de estado y responsables quedan fuera de pantalla. → vista de tarjeta por actividad con estado, avance y responsable.
- PRG-24 · Observación · Plantillas · estado vacío «Aún no hay plantillas publicadas» con salida «Abrir programas»: guía razonable, pero la página no explica cuándo conviene usar una plantilla en vez de copiar el año anterior.
- PRG-26 · Menor · ficha del programa · el «Control de cambios» (292 entradas, 15 páginas) está saturado de eventos operativos repetidos («Obligación preventiva generada desde una necesidad o evento real», «Trabajo reportado…») y no separa las modificaciones del programa (art. 8, fecha de cada modificación). → pestaña «Modificaciones del programa» (versiones, firmas) aparte del registro de actividad.
- PRG-27 · Observación · menú lateral · aparece «Matriz IPER» junto a «MIPER» en el resto del módulo; unificar el nombre.
- PRG-25 · Observación · Aplicabilidad · «Faena Cabrero (CAB-002) · 0 trabajad.»: la regla de CPHS por dotación depende de que la dotación esté cargada; con 0 trabajadores todo se excluye en silencio. → advertencia «Sin dotación cargada: confirma antes de excluir».

## Lo que está bien resuelto (breve)
- Estado vacío de Medidas y Plantillas con salida clara; confirmaciones y filtros por faena coherentes.
- «Resolver lo que falta» con grupos y texto ya depurado (`habilitacion/readiness-copy.ts`), y «Registros sin acreditar» que explican la causa por fila.
- Huella SHA-256 y bloqueo del contenido aprobado; control de cambios y historial en el RE-36; cierre mensual con copia inmutable y reapertura con motivo.
- Segregación de funciones (nadie aprueba lo propio) y exportación a Excel con expediente auditor.
- El flujo de aprobación ya es configurable por servicio (`replacePdtpApprovalSteps`), por lo que agregar el paso del representante legal es un cambio pequeño.
- La acreditación automática desde Inspecciones, Capacitación, EPP y Emergencias evita doble digitación.


## No verificado / dudas para el prevencionista
- ¿Quién es el representante legal de Chome y firma el programa? ¿Lo es la Gerencia Legal y RRHH? (PRG-02)
- ¿Chome tiene Departamento de Prevención con experto inscrito para todas las faenas? El art. 52 N°15 depende de ello (supuesto del encargo, más de 100 personas).
- ¿El plazo de 30 días debe contarse desde la confección o desde la aprobación de la MIPER? La app usa la fecha de sellado.
- ¿DO-48 es un formato del mandante o de la mutualidad? No consta en la skill; el destinatario real del envío mensual debe confirmarse.
- Mutualidad y cotización adicional: no confirmadas (Verificar con el organismo administrador).
- Las cifras de cumplimiento (0%, 68 hechos sin acreditar, 45 atrasadas) vienen de una siembra con fechas retroactivas; no se interpretan.
- Seis capturas truncadas (cobertura, aplicabilidad, detalle y reporte v2 Mininco, actividades, aprobaciones) y los formularios internos (ejecución, desvío, registrar control) se evaluaron por código en lo que no se ve.
- Plan de calor (art. 98 bis DS 594) y control de jornada de choferes (art. 25 bis CT) no aparecen como actividades del programa dentro de las pantallas de este grupo: verificar con RIE y PER.
