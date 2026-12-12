# Auditoría funcional de Prevención de Riesgos — 2026-11-30

2026-11-30 · `main` @ `52442405c` (árbol con 4 archivos sin seguimiento ajenos a Prevención; sin cambios al código) · `npm run typecheck`: pasa · `npm run lint`: pasa · `npm run test:fast`: falla con 2 pruebas fuera del alcance de Prevención (`lib/__tests__/auth-config.test.ts:202` y `lib/__tests__/postgres-suites-gating.test.ts:58`, que reclama que `co-l6-concurrencia-postgres.test.ts` no está en `ci.yml`); 23.629 pasan, 278 omitidas · `npm run test:pglite`: falla con 4 pruebas fuera del alcance de Prevención, todas en `lib/__tests__/np-consumption-pglite.test.ts` (notas de pedido de Mantención); 6.366 pasan, ninguna suite de Prevención falla · `npm run db:verify-migrations`: pasa (407 entradas hasta `0406_open_manta`, checksums verificados) · `npm run test:e2e`: no ejecutado (borra `.next` del checkout y tarda 30–60 min con 1 worker; el CI lo corre antes de cada deploy). El resto es lectura estática del código, complementada con consultas de solo lectura a la base de producción (`BEGIN READ ONLY … ROLLBACK`, autorizadas por el usuario el 2026-11-30) para resolver lo que el código no podía responder; cada hallazgo indica «Producción:» cuando se verificó ahí.

---

## Critical

### [CRITICAL] PDTP-00 — El programa PDTP 2026 nunca se activó en producción: ninguna actividad del año está acreditada
- **Submódulo:** Programa de Trabajo Preventivo (PDTP)
- **Criterio:** C1, C8 · todas las actividades del catálogo 2026
- **Archivo(s) y línea(s):** `lib/services/pdtp/fulfillment.ts:L87`, `L591`, `L634`, `L745-L760`; `lib/services/pdtp/accreditation.ts:L380-L395`; `lib/services/pdtp/compliance.ts:L310-L315`, `L820-L832`; `lib/services/pdtp/constancias.ts:L100-L101`
- **Evidencia:** Producción: `pdtp_programs` tiene una sola fila, `pdtp-2026-v1`, en `draft` desde el 2026-07-30, sin `review_started_at` ni decisiones de aprobación. Por eso no hay ejecuciones, obligaciones, desvíos ni cierres de período. Los 277 hechos que los módulos enviaron al motor (234 entregas de EPP, 14 inspecciones, 11 capacitaciones, 9 alcotest, 5 actas SST, 2 CGRD y 2 CPHS) están en `error` con la marca `[no-active-program]` o rechazados. El reconciliador diario los reintenta (`status IN ('pending','error')`) y los acreditaría al activar. Pero el indicador sólo cuenta desde la activación (`filterPdtpRowsFromActivation(rows, activationCutoff)`): activar en diciembre deja fuera de la medición a todo enero–noviembre. Los crons del PDTP corren a diario sin error (`cron_runs`), así que nada avisa del bloqueo.
- **Impacto:** el cumplimiento del PDTP 2026 frente a la meta anual de 90 % no existe en la plataforma. Ninguna celda está acreditada y toda la cadena descrita en este informe (conectores, constancias, aprobaciones, cierres) no ha operado nunca en producción. Afecta a jefa_chome, prevencionista, Legal/RRHH y a la fiscalización del DS 44.
- **Corrección:** decisión de Prevención antes de fin de año: elaborar, enviar a revisión, aprobar (JDPR), firmar (Legal/RRHH) y activar el programa 2026 en `/prevencion/pdtp`. Decidir también si la activación tardía debe medir desde enero (corte de exigibilidad configurable con motivo) para no perder lo ya registrado. Agregar una alerta de `prevention-cron-staleness` o del Inicio cuando no haya programa activo para el año en curso y existan eventos `[no-active-program]`.

### [CRITICAL] ALC-01 — Un control de alcotest cumple casillas futuras y se auto-aprueba en el PDTP
- **Submódulo:** Alcotest
- **Criterio:** C8 · PDTP N°30, N°31, N°32
- **Archivo(s) y línea(s):** `lib/services/prevention-alcotest-slots.ts:L280-L357`; `lib/services/prevention-alcotest.ts:L172-L186`, `L198-L224`, `L353-L383`; `lib/validation/prevention-module/alcotest.ts:L6`; `app/(app)/prevencion/alcotest/alcotest-workbench.tsx:L306`, `L410-L412`, `L465`; `lib/services/pdtp/accreditation.ts:L294-L330`, `L619-L622`; `lib/services/pdtp/executions.ts:L587`
- **Evidencia:** `fulfillAlcotestSlotTx` valida faena, estado, tipo y que haya evidencia activa, pero no compara la fecha con el mes/semana de la casilla. `performedAt` es `z.string().min(1)`, así que acepta fechas futuras o de otro año. El selector ofrece toda casilla con `status !== "completed"`, futuras incluidas. `recordAlcoholTest` llama a `recordPdtpFulfillmentEvent` con `plannedPeriod` de la casilla y `autoApproveByUserId: performedByUserId`; con archivo real la ejecución queda `approved` al instante. La guarda de semana futura (`assertPdtpCellNotInFuture`) sólo corre en la aprobación manual (`executions.ts:L587`) y en desvíos; el motor de acreditación no la aplica. El envío mensual rechaza el mes en curso (`prevention-alcotest.ts:L320-L322`), pero un envío también puede cumplir una casilla futura.
- **Impacto:** un PRF, supervisor o jefe de terreno deja aprobada hoy la celda de diciembre. Infla el cumplimiento del PDTP sin que nadie lo revise. El mismo motor permite el adelanto en simulacros y actas CGRD (EME-06).
- **Corrección:** en `fulfillAlcotestSlotTx`, rechazar si `isPdtpCellInFuture({ year, month: scheduledMonth, week: scheduledWeek })` y validar `performedAt` como fecha válida no futura; en el selector, ofrecer sólo casillas vencidas o en curso. Además, en `accreditPdtpFromEvent` (`accreditation.ts`), no auto-aprobar un `plannedPeriod` futuro (dejarlo `submitted`). Prueba PGlite de casilla futura.

### [CRITICAL] EME-01 — Quien gestiona un plan de emergencia puede cablear el simulacro a cualquier actividad del PDTP, que se auto-aprueba
- **Submódulo:** Plan de emergencia y simulacros
- **Criterio:** C5, C8 · PDTP N°83, N°84
- **Archivo(s) y línea(s):** `lib/services/prevention-emergency.ts:L481-L526`, `L988-L1007`; `lib/services/pdtp/accreditation-bindings.ts:L58-L77`; `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L425`; `lib/services/pdtp/accreditation.ts:L541-L547`, `L618-L622`; `app/(app)/prevencion/emergencias/[planId]/page.tsx:L57`; `app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:L620-L650`; `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L280-L285`
- **Evidencia:** `setEmergencyPlanPdtpActivities` sólo exige `prevention:emergency:manage` y pasa `catalogActivityIds` a `replacePdtpAccreditationBindings`, que sólo valida que la actividad exista y no esté retirada. El selector lista el catálogo completo (`listCatalogActivities()` sin filtro). Al completar un simulacro con un archivo, la fuente `emergencia` se auto-aprueba (`autoApproveByUserId: input.completedByUserId`). Además, `withdrawDeviationForAccreditedCell` retira los «No se hizo» o «No aplica» de la celda acreditada. La N°83 está declarada segregada en el contrato, y `approveEmergencyPlan` impide aprobar el plan propio, pero por esta vía la N°83 (o la N°7, N°30, etc.) se acredita sin aprobación.
- **Impacto:** PRF, admin_contrato, prevencionista y administrador pueden inflar el % del PDTP de su faena en actividades ajenas y borrar desvíos ya declarados. Queda historial `pdtp_activities_set`, pero ningún control lo impide.
- **Corrección:** en `setEmergencyPlanPdtpActivities` y en `replacePdtpAccreditationBindings`, limitar los destinos a las actividades cuyo conector declarado sea el de la fuente (`lib/services/pdtp/connectors.ts`): hoy sólo N°84 para `emergencia`. Filtrar el selector igual. Exigir `prevention:pdtp:program:manage` para cambiar el cableado. Prueba: un binding a N°7 o N°83 se rechaza.

### [CRITICAL] INS-01 — Roles de faena re-cablean las actividades PDTP y la gravedad de plantillas que rigen en todas las faenas
- **Submódulo:** Inspecciones (plantillas y catálogo de desviaciones)
- **Criterio:** C3, C5, C8
- **Archivo(s) y línea(s):** `lib/services/prevention-inspections/templates.ts:L406-L417`, `L458-L470`; `app/(app)/prevencion/inspecciones/actions.ts:L154-L158`, `L443-L447`; `lib/services/prevention-deviations.ts:L220-L221`; `lib/services/pdtp/accreditation-bindings.ts:L58-L77`; `lib/auth/scope.ts:L9-L18`; `modules/prevention/manifest.ts:L1133-L1134`
- **Evidencia:** `setInspectionTemplatePdtpActivities` y `setTemplateDeviation` exigen sólo `prevention:inspections:manage`, sin faena, sin `approve` y sin motivo. Las plantillas y el catálogo de desviaciones no tienen faena. `prevencionista_faena` y `admin_contrato` tienen `manage` y no están en `GLOBAL_ROLES` (producción: `is_global = false`; 5 + 4 usuarios activos). Con eso pueden vaciar las actividades PDTP de una plantilla aprobada, o apuntarlas a cualquier actividad del catálogo (`replacePdtpAccreditationBindings` sólo valida existencia). La fuente `inspeccion` se auto-aprueba sin condición (PDTP-A-11). También pueden cambiar `danoPotencialOverride`, que decide criticidad, plazo de CAPA y si la CAPA es obligatoria. El historial guarda sólo el texto automático «Acredita al ejecutar…».
- **Impacto:** el % de cumplimiento PDTP y los plazos de CAPA de todas las faenas quedan en manos de un rol de una sola faena, sin aprobación ni motivo.
- **Corrección:** en ambas funciones, exigir `prevention:inspections:approve` y alcance global (`scope.mode === "all"`). Restringir los destinos a actividades con mecanismo de inspección. Pedir `reason` (≥10) si la plantilla está `approved`. Prueba en `lib/__tests__/prevention-inspections-postgres.test.ts` con un actor de alcance `some`.

### [CRITICAL] DOC-01 — Reclasificar un documento a un tipo «sin aprobación» permite reemplazar la versión vigente sin revisión ni aprobación
- **Submódulo:** Registro documental
- **Criterio:** C5, C3
- **Archivo(s) y línea(s):** `app/(app)/prevencion/documentacion/actions/typed-upload.ts:L216-L235`; `lib/services/prevention-documents/crud.ts:L158-L178`, `L238-L342` (`resolveDirectPublication` en `L298`, `approvalMode: "not_required"` en `L322`), `L345-L362`; `lib/services/prevention-documents/taxonomy.ts:L160-L197`; `lib/services/prevention-documents/integrity.ts:L360-L362`; `lib/services/prevention-documents/publication.ts:L92-L100`; `modules/prevention/manifest.ts:L803-L807`, `L963-L972`
- **Evidencia:** `updateDocumentMetadata` permite cambiar `typeId` en cualquier estado. La única barrera es clasificar *hacia* RIOHS con el documento vigente. Con sólo `docs:manage` (prevencionista_faena, admin_contrato) se puede: (1) reclasificar un PTS o RIOHS vigente a RIOHS-SEREMI, RIOHS-DT, IRL-REG o EPP-REG (`requiresApproval: false`); (2) subir una versión, que `resolveDirectPublication` deja `vigente` de inmediato con `approvalMode: "not_required"`; (3) volver al tipo original. Reclasificar *desde* RIOHS salta `assertRiohsContentComplete`. La integridad acepta `not_required` como legítimo. Ninguna prueba cubre este camino.
- **Impacto:** se eluden la revisión, la aprobación y la publicación segregadas de documentos con valor legal (PTS, RIOHS), que además acreditan N°43 y N°19.
- **Corrección:** en `updateDocumentMetadata`, prohibir el cambio de `typeId` entre tipos con distinto `requiresApproval` cuando el documento tiene versiones fuera de borrador, o exigir `docs:publish`. Registrar `from`/`to` del tipo en la bitácora. Prueba PGlite del abuso.

### [CRITICAL] INC-01 — El cierre del incidente compara contra el revisor de calidad, no contra quien investigó
- **Submódulo:** Incidentes y accidentes (RE-20)
- **Criterio:** C5, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L1352-L1369`, `L1376-L1392`, `L2320-L2354`, `L2430-L2442`; `modules/prevention/manifest.ts:L1281`; `lib/services/prevention-incidents.test.ts:L92-L125`
- **Evidencia:** la compuerta de cierre llama a `resolveOwnWorkSigning({ signedByUserId: investigationCompletedByUserId, … })`. En el flujo RE-20, la investigación sólo se completa al aprobar la revisión de calidad: `completeIncidentInvestigationFromRe20` recibe `userId: args.access.ctx.userId` (el revisor) y lo graba en `completedByUserId` (`L2438`). El equipo investigador (`workspace.data.team`) y `workspace.updatedByUserId` no se comparan al cerrar. La revisión de calidad sí los excluye (`L2328-L2331`). Las pruebas de segregación cubren la función pura y el camino heredado `savePreventionIncidentInvestigation`, que no tiene UI. Producción: 1 incidente registrado; `sign_own_work` lo tienen `prevencionista` y `administrador`.
- **Impacto:** quien investigó puede cerrar su propio caso sin usar la excepción `prevention:sign_own_work`, y el expediente registra `ownWorkExceptionUsed: false`. El rastro dice que firmaron dos personas cuando firmó una.
- **Corrección:** en `transitionPreventionIncident`, pasar a `assertIncidentTransition` el conjunto investigador (team + `updatedByUserId` + autor de la investigación) y exigir actor distinto, o registrar la excepción. Prueba PGlite del cierre por la vía RE-20.

### [HIGH] HIG-02 — `hygiene:view` entrega la nómina de vigilancia de salud y los motivos de ausencia a roles que sólo deben ver datos anonimizados
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C3
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L1194-L1197`, `L1203`, `L1217-L1218`; `app/(app)/prevencion/higiene/programas/[programId]/page.tsx:L15-L19`, `L41-L56`; `app/(app)/prevencion/higiene/programas/[programId]/program-detail.tsx:L117`, `L123-L124`; `app/(app)/prevencion/higiene/grupos/[groupId]/page.tsx:L15-L35`, `L56-L72`; `lib/services/prevention-hygiene.ts:L926-L929`, `L982-L1010`, `L1056-L1083`
- **Evidencia:** `listProgramEnrollments` y `listGroupMeasurements` devuelven apellido, nombre, cargo, estado (asistió, ausente, exento) y `absenceReason` con sólo `prevention:hygiene:view`. Ese permiso lo tienen `cphs`, `jefe_terreno` y `admin_contrato`. El manifiesto (`L1194-L1197`) y el docstring de `getAnonymizedExposureSummary` dicen que esos roles ven la vista agregada y anonimizada. Las vistas nominativas no exigen permiso adicional.
- **Impacto:** el comité paritario, la jefatura de terreno y el administrador de contrato verían quién está en vigilancia médica por ruido o sílice y por qué faltó o fue eximido. Es dato de salud (Ley 21.719). Producción: los grants vivos confirman `hygiene:view` para `cphs`, `jefe_terreno` y `admin_contrato`, pero hay 0 agentes, 0 GES y 0 matrículas: la exposición se activa con el primer uso del módulo.
- **Corrección:** limitar las vistas nominativas a `hygiene:assess` o `hygiene:measure`, o crear `prevention:hygiene:view_personal`. Dejar `view` sólo con el panel anonimizado. Prueba de permisos para `cphs` y `jefe_terreno`.

---

## High

### [HIGH] PDTP-A-01 — Supervisor y jefe de terreno, responsables de las N°38 y N°53, no pueden registrar la capacitación que las acredita
- **Submódulo:** PDTP × Capacitación
- **Criterio:** C4 · PDTP N°38, N°53
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L1035-L1054`; `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L75-L79`, `L172-L173`; `lib/services/prevention-training-occurrences.ts:L838`; `app/(app)/prevencion/capacitacion/page.tsx:L178`; `db/seed/pdtp-catalog-2026.json:L3140-L3146`, `L4414-L4420`
- **Evidencia:** el catálogo asigna N°38 y N°53 a `sup` y `jt`, y el contrato exige `prevention:training:record`. `jefe_terreno` y `supervisor_terreno` sólo tienen `prevention:training:view` (producción: confirmado en `role_permissions`). El comentario de `L1043-L1047` dice que la línea de mando dicta esas charlas «y sin `deliver` no podían registrar la sesión», pero el grant que lo reemplazaba no existe.
- **Impacto:** 96 celdas al año por faena quedan sin responsable con permiso. Sup y JT ven la tarea en /pendientes y llegan a una pantalla de sólo lectura. La única salida es la carga manual en la planilla o que el PRF registre por ellos.
- **Corrección:** agregar `prevention:training:record` a `jefe_terreno` y `supervisor_terreno` en `defaultGrants`, y correr `db:sync-rbac` (un grant por defecto no llega a roles existentes, `manifest.ts:L863-L867`). Caso en `responsible-execution.test.ts` con veredicto `ok` para 38 y 53.

### [HIGH] PDTP-A-02 — N°16 y N°54 se miden por cobertura de personas, pero su única fuente acredita cantidad 1 por faena
- **Submódulo:** PDTP × Capacitación y campañas × Evaluaciones SST (incluye la pista CAP-15 / N°16)
- **Criterio:** C8 · PDTP N°16, N°54
- **Archivo(s) y línea(s):** `scripts/apply-pdtp-2026-catalog-decisions.ts:L111`, `L129`, `L141`, `L155-L171`, `L244-L252`; `lib/services/pdtp/compliance.ts:L1150-L1179`; `lib/services/prevention-training-occurrences.ts:L754`; `db/schema/prevention/training-occurrences.ts:L6-L10`, `L35-L58`; `lib/services/pdtp/subject-registry.ts:L305-L316`; `lib/prevention/training-occurrences-catalog.ts:L84-L93`, `L331-L358`; `lib/services/pdtp-adapters/worker-lifecycle-connector.ts:L31-L44`; `lib/services/pdtp-adapters/occurrence-gap-connector.ts:L265-L286`
- **Evidencia:** N°16 («todo trabajador nuevo debe realizar la evaluación») y N°54 quedan en modo `coverage`. N°54 usa como padrón la `dotacion` con meta 90 %; N°16, los `trabajadores_nuevos` del mes. Su única fuente es una ocurrencia de capacitación (CAP-02, y CAP-15 anual por faena), que acredita `executedQuantity: 1` y no registra asistentes. En `compliance.ts` el numerador sólo cuenta si `rawExecuted >= ceil(target × %)`, inalcanzable con padrón mayor a 1. Ningún conector abre una obligación N°16 por trabajador (el de ingreso abre sólo `[15, 52]`). La obligación N°16 se cierra con un texto, no con el archivo (`occurrence-gap-connector.ts:L281`).
- **Impacto:** N°54 suma la dotación al denominador y 0 al numerador. N°16 sólo cuenta en un mes con exactamente un ingreso. El % de cada faena baja sin que nadie pueda corregirlo, y DS 44 art. 15 queda sin prueba nominal.
- **Corrección:** N°54: acreditar con cantidad = asistentes (campo y evidencia nominal) o medirla `planned_vs_completed`. N°16: un registro por persona (ítem del acta `trabajador_nuevo` mapeado a N°16 u obligación por ingreso). Prueba en `compliance-cells.test.ts` con padrón > 1. Producción: el programa 2026 tiene N°16 `coverage`/`trabajadores_nuevos` y N°54 `coverage`/`dotacion`.

### [HIGH] PDTP-A-07 — N°35 (y N°43) planifican 12 celdas mensuales, pero MIPER sólo acredita al sellar una versión
- **Submódulo:** Matriz IPER (MIPER) y Registro documental × PDTP
- **Criterio:** C8 · PDTP N°35, N°36, N°43
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L495-L524`; `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L206-L221`; `lib/services/pdtp/connectors.ts:L162-L169`; `lib/services/miper/workflow.ts:L209-L305`; `lib/services/miper/program-execution.ts`; `lib/services/prevention-documents/taxonomy.ts:L220-L236`; `lib/services/prevention-documents/publication.ts:L219-L232`; `lib/services/prevention-documents/master-list-seed.ts:L10-L16`
- **Evidencia:** el único productor de N°35 es `onRiskMatrixPublished`, una vez por versión sellada (elaboración, revisión y firma Legal/RRHH: una o dos veces al año). La ejecución mensual del Programa de Trabajo MIPER (`program-execution.ts`) no llama al PDTP. Ninguna página MIPER monta el panel de pendientes. El destino de N°35 exige `risk:approve_legal`, que el PRF responsable no tiene. N°43 sólo acredita al publicar un PTS con faena; el inventario RE-08 es corporativo y no acredita.
- **Impacto:** 10 u 11 de 12 celdas de N°35 y de N°43 quedan en 0 salvo carga manual autodeclarada. Afecta al PRF y al admin_contrato.
- **Corrección:** acreditar N°35 con la ejecución mensual del Programa de Trabajo MIPER (productor en `program-execution.ts` con `risk:program:execute`) o replanificar a la cadencia real. N°43: decisión de catálogo (documentos por faena). Montar `PdtpScheduledActivityPanelServer` en MIPER.

### [HIGH] TRANS-01 — Un incidente reportado (interno o del buzón público) no avisa a nadie ni entra a ninguna cola, pero acredita N°66/67 como «informado»
- **Submódulo:** Incidentes y accidentes / Mis pendientes / Inicio
- **Criterio:** C1, C9, C8 · PDTP N°66, N°67
- **Archivo(s) y línea(s):** `lib/services/prevention-incident-reports.ts:L31`, `L71-L110`; `lib/services/prevention-incidents.ts:L593`, `L1899`, `L1912`; `lib/services/prevention-incident-reminders.ts:L30-L110`; `lib/work-queue.types.ts:L6-L20`; `lib/services/operational-work-queue.ts:L2011`; `lib/services/prevention-attention.ts:L29`; `lib/services/pdtp-adapters/incident-accreditation-connector.ts:L477-L478`
- **Evidencia:** ningún camino de reporte emite notificación. El único aviso es el cron horario de carriles legales (DIAT, DIEP, fatal). `operational-work-queue.ts` no tiene fuente de incidentes y `prevention-attention.ts` tampoco. El comentario del buzón lo admite: «no hay SLA ni recordatorio propio». El conector acredita N°66/67 («informar a la administración / a la jefatura de Prevención») al crear el incidente, con evidencia «Aviso de incidente registrado», aunque no se avisó a nadie.
- **Impacto:** un reporte de un trabajador espera hasta que alguien abra `/prevencion/incidentes`, mientras corren las 24 h de la DIAT (el reloj parte en `knownAt = createdAt`, `prevention-incident-reports.ts:L201`). Clasificar, investigar y cerrar no tienen fila ni recordatorio. El PDTP dice «informado» sin que nadie lo haya sido.
- **Corrección:** notificar al reportar a quienes tengan `incidents:triage` en la faena (`notifyAfterCommit`). Agregar ramas «por clasificar / investigar / cerrar / reporte público por convertir» a `operationalSourceBranches` y un kind en `prevention-attention.ts`. Acreditar N°66/67 con el aviso efectivamente emitido. Pruebas en `work-queue-eligibility.test.ts` y PGlite.

### [HIGH] INC-02 — La clasificación de un incidente (gravedad, fatal/grave, suspensión) no se puede corregir después del triage
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C1, C2
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L555-L578`, `L1206`, `L1696`, `L874`, `L1214`, `L1394`, `L1545`, `L1616`, `L1658`, `L1736`, `L1788`, `L2250`; `app/(app)/prevencion/incidentes/[id]/incident-workflow-panel.tsx:L145`
- **Evidencia:** sólo `triagePreventionIncident` escribe `actualSeverity`, `isFatalOrSerious`, `operationsSuspended` y `evacuated`, y sólo con estado `reported`. Los carriles `fatal_dt`, `fatal_seremi` y `restart_authorization` se abren sólo al reportar o al clasificar. El reinicio exige `isFatalOrSerious && operationsSuspended`, así que un incidente no fatal con operaciones suspendidas no puede levantar la suspensión.
- **Impacto:** un accidente que se agrava o termina en muerte nunca abre los avisos inmediatos a la Dirección del Trabajo y a la Seremi ni el carril de reinicio (Ley 16.744). Afecta a prevencionista, prevencionista_faena y jefa_chome.
- **Corrección:** acción «reclasificar» con motivo e historial que vuelva a ejecutar `createNotificationLanes` y `reconcileIncidentObligationsAfterTriage`; permitir levantar `operationsSuspended` en incidentes no fatales. Prueba PGlite.

### [HIGH] INC-03 — Las etapas RE-20 con datos reservados están asignadas a roles sin `view_sensitive`; la N°69 queda sin responsable con permiso
- **Submódulo:** Incidentes y accidentes (RE-20)
- **Criterio:** C4 · PDTP N°69, N°72
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L961`, `L977-L981`; `lib/prevention/incidents.ts:L290-L294`; `app/(app)/prevencion/incidentes/[id]/re20/stages/declaraciones.tsx:L30`; `app/(app)/prevencion/incidentes/[id]/re20/stages/diat.tsx:L151`; `app/(app)/prevencion/incidentes/[id]/re20/sensitive-veil.tsx:L38-L41`; `lib/services/prevention-incidents.ts:L2132-L2135`, `L2144`, `L2652`; `lib/services/prevention-incident-re20-attachments.ts:L116-L118`; `app/(app)/prevencion/incidentes/[id]/re20/use-re20-workspace.ts:L642-L644`
- **Evidencia:** guardar declaraciones, entrevista o DIAT, o adjuntar archivos, exige `prevention:incidents:view_sensitive`, cuyo único grant por defecto es `prevencionista` (en producción también `administrador`: 2 + 4 usuarios activos, ninguno de faena). Las tareas están asignadas a «Investigador», «CPHS / Ejecutivo» y «Administrador de contrato»; el manifiesto dice que el jefe de terreno hace la N°69. Ni `jefe_terreno`, `supervisor_terreno`, `cphs`, `prevencionista_faena` ni `admin_contrato` lo tienen. La N°69 sólo se acredita si hay declaraciones sensibles (`L2132`).
- **Impacto:** en faena nadie salvo el prevencionista central puede registrar la declaración dentro de 24 h, la entrevista ni adjuntar fotos.
- **Corrección:** separar un permiso de escritura de lo reservado (distinto de la lectura nominativa) y concederlo a los roles de faena; sincronizar la tarea `diat` cuando el carril se registra desde el panel genérico (`incident-workflow-panel.tsx:L254`).

### [HIGH] CAPA-01 — La compuerta de evidencia CAPA acepta rutas a archivos inexistentes y URLs arbitrarias
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/services/prevention-capa.ts:L834-L857`, `L1330-L1348`; `lib/validation/evidence-contract.ts:L48-L63`, `L110-L141`; `lib/services/pdtp/evidence-references.ts:L290`, `L308`; `lib/services/prevention-evidence-upload.ts:L100-L110`, `L123-L148`; `lib/services/pdtp/followups.ts:L63-L94`
- **Evidencia:** `checkEvidence` acepta `document`/`photo` con cualquier ruta bajo cualquier prefijo de almacenamiento de Prevención más 64 caracteres hex. `assertCapaEvidenceFileAuthentic` hace `return` si la ruta no empieza por `storage/capa-evidence/` (`L1347-L1348`), y entonces no verifica archivo ni checksum. `kind: "url"` acepta cualquier http(s). CAPA nunca llama a `claimPreventionEvidenceUpload`, aunque el dominio `capa` existe. El comentario de `L1338` dice que no hay registro de dueño de la subida; `storePreventionEvidence` sí lo inserta.
- **Impacto:** quien tiene `capa:complete` o `pdtp:action:manage` pasa la compuerta de verificar y cerrar con una prueba inexistente. Eso alimenta el cierre de incidentes y el eje «cierre» del PDTP.
- **Corrección:** en `addCapaEvidenceWithClient`, exigir `claimPreventionEvidenceUpload(client, { domain: "capa", … })` para document/photo, verificar existencia y sha256 en todos los prefijos y no contar `url` como evidencia calificante. Prueba PGlite con ruta inventada por prefijo.

### [HIGH] CAPA-03 — Una CAPA cancelada bloquea para siempre el cierre del incidente
- **Submódulo:** Acciones correctivas (CAPA) / Incidentes
- **Criterio:** C1, C2
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L1298-L1305`, `L1338-L1340`, `L1344`, `L1699`; `lib/services/prevention-capa.ts:L268-L272`, `L746-L770`; `lib/services/worksite-lifecycle.ts:L216-L229`; `lib/services/prevention-external-engagements.ts:L197-L199`
- **Evidencia:** `getClosureFacts` trae todas las CAPA `source_type = 'incident'`, canceladas incluidas. Pasar a `pending_verification` exige `verified|closed` en todas, cerrar exige `closed` y autorizar reinicio exige `verified|closed`. `TRANSITIONS.cancelled = []`, sin desvinculación. El cierre de faena cancela en masa las CAPA abiertas. Coordinación trata `cancelled` como resuelta: dos reglas distintas para el mismo estado.
- **Impacto:** cancelar una CAPA duplicada deja el incidente sin poder avanzar ni cerrarse. Afecta a prevencionista y jefa_chome.
- **Corrección:** excluir `cancelled` de los gates (exigiendo al menos una CAPA viva) o permitir `cancelled → reopened` con motivo. Prueba PGlite incidente + CAPA cancelada.

### [HIGH] CAPA-05 — Una CAPA se puede asignar a quien no puede verla ni ejecutarla
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C1, C3, C4
- **Archivo(s) y línea(s):** `lib/services/prevention-capa.ts:L363-L368`, `L1089-L1102`; `lib/services/prevention-capa-reminders.ts:L77-L89`; `app/(app)/prevencion/capa/[id]/page.tsx:L28`; `modules/prevention/manifest.ts:L918-L942`; `lib/services/operational-work-queue.ts:L1224-L1236`; `lib/services/work-queue-eligibility.ts:L60-L61`
- **Evidencia:** `assertActiveResponsible` sólo valida `isActive`; el selector incluye a cualquier usuario de la faena. `jefe_terreno` y `supervisor_terreno` no tienen ningún `prevention:capa:*`. La ficha exige `capa:view` y la rama de cola exige manage, complete, verify o close. El cron «CAPA asignada» les envía un enlace a una ficha que los redirige a /forbidden. Sólo el origen PDTP se salva por la rama `pdtp_capa`.
- **Impacto:** acciones de inspección, incidente, CPHS o MIPER asignadas a terreno quedan sin ejecutor visible, vencen y escalan.
- **Corrección:** al asignar, validar que el responsable tenga `capa:complete` con alcance sobre la faena, o agregar ficha y fila de cola limitadas a `responsible_user_id = me`.

### [HIGH] LEG-01 — Un requisito legal vigente sin pronunciamiento no aparece como pendiente ni cuenta en el % de cumplimiento legal
- **Submódulo:** Requisitos legales
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/prevention-risk-legal.ts:L1128-L1141`; `app/(app)/dashboard/sections/prevention-section.tsx:L91-L94`; `app/(app)/prevencion/requisitos-legales/legal-requirements-workbench.tsx:L57-L62`
- **Evidencia:** `counts.applicable` y `gaps` se calculan sólo desde filas de `prevention_legal_applicabilities`, que existen sólo si alguien propuso aplicabilidad. El cumplimiento `(applicable − gaps) / applicable` ignora los requisitos en vigor de una faena sin decisión. No hay vista «vigentes sin evaluar por faena» ni actividad PDTP asociada.
- **Impacto:** con 1 requisito evaluado de 50 vigentes, el tablero muestra 100 %. Gerencia y Prevención leen un cumplimiento inflado; prevencionista y admin_contrato no ven qué obligaciones faltan.
- **Corrección:** calcular `unaddressed = requisitos en vigor × faenas en alcance − decisiones`, contarlo como brecha «sin evaluar», mostrarlo en pestañas y tablero y crear un pendiente para el responsable.

### [HIGH] LEG-02 — No se puede registrar una segunda brecha sobre la misma aplicabilidad
- **Submódulo:** Requisitos legales
- **Criterio:** C1, C14
- **Archivo(s) y línea(s):** `lib/services/prevention-risk-legal.ts:L866-L869`; `lib/services/prevention-capa.ts:L397-L428`; `db/schema/prevention/capa.ts:L98`; `app/(app)/prevencion/requisitos-legales/actions.ts:L34-L37`
- **Evidencia:** la CAPA de una brecha se crea con `sourceItemId: item.id` (la aplicabilidad) y existe un índice único `(source_type, source_item_id)`. El insert no usa `onConflict` ni reutiliza la CAPA previa. Una reevaluación `partial` o `noncompliant` con una CAPA ya existente (en cualquier estado) viola el índice y `fail()` devuelve un error genérico. No hay prueba de la segunda brecha.
- **Impacto:** la evaluación anual con una brecha nueva no se puede guardar. Afecta a prevencionista y jefa_chome.
- **Corrección:** `sourceItemId` por evento (`legal_requirement:${item.id}:v${item.version}`, como MIPER) y mapear el 23505 a mensaje de dominio. Prueba PGlite.

### [HIGH] CPHS-01 — El acta cerrada del comité (texto, fecha, asistencia, excusas, acuerdos) se guarda pero no se puede consultar
- **Submódulo:** Comités paritarios (CPHS)
- **Criterio:** C1, C7
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs.ts:L802-L847`, `L1112-L1132`; `app/(app)/prevencion/cphs/[committeeId]/page.tsx:L98-L114`; `app/(app)/prevencion/cphs/[committeeId]/committee-detail.tsx:L239-L283`
- **Evidencia:** `preventionCommitteeMeetings.minutes` no se lee en ningún lugar de `app/`, `lib/`, `components/` ni `scripts/`. La asistencia y los acuerdos sólo se cuentan. No hay detalle de sesión, exportación ni PDF; la UI muestra «asistió n/m» y «acuerdos n».
- **Impacto:** Prevención no puede mostrar al fiscalizador ni al comité el acta, quién asistió, quién se excusó ni los acuerdos.
- **Corrección:** vista `/prevencion/cphs/[committeeId]/sesiones/[id]` con acta, `heldAt`, asistencia nominativa, excusas y acuerdos con el estado de su CAPA; impresión o .xlsx. E2E en `prevencion-cphs-gestion.spec.ts`.

### [MEDIUM] FAE-01 — La regla de dotación excluye la N°11 en faenas de 10 a 25 trabajadores, donde el órgano exigible es el delegado
- **Submódulo:** Estructura preventiva por faena
- **Criterio:** C8 · PDTP N°11
- **Archivo(s) y línea(s):** `lib/services/pdtp/worksites.ts:L323-L361` (`L333`); `app/(app)/prevencion/pdtp/actions/activities.ts:L404-L430`; `lib/services/pdtp-adapters/obligation-kit.ts:L177`; `lib/services/pdtp-adapters/preventive-organization-connector.ts:L120-L153`, `L187-L208`; `lib/prevention/cphs-organization.ts:L71-L82`; `lib/__tests__/pdtp-preventive-organization-obligation.test.ts:L208-L235`
- **Evidencia:** `syncPdtpCphsHeadcountExclusion` excluye la N°11 si `resolvePreventiveOrganization(headcount) !== "cphs"`, es decir, con 25 o menos. En 10–25 el órgano exigible es el delegado, y designarlo cierra la N°11 por el conector. Con la N°11 excluida, `ensureSubjectObligation` devuelve `skipped_excluded` y la designación no acredita nada. La prueba no cubre la combinación con exclusiones.
- **Impacto:** en faenas de 10–25 trabajadores, la obligación del DS 44 queda sin vía funcional en cuanto alguien use el botón R4. Producción: 0 exclusiones de la N°11, así que hoy es latente. Además, el único comité paritario está `expired` desde su mandato de 2024, sin sesiones ni programa, y no hay delegados designados: ninguna faena cumple hoy la N°11.
- **Corrección:** excluir la N°11 sólo cuando `resolvePreventiveOrganization === "none"` (<10). Prueba: R4 con 20 trabajadores mantiene la N°11.

### [HIGH] SAL-01 — Vigilancia de salud, casos reservados (Ley Karin) y archivos sensibles existen sólo como API, sin pantalla ni listado
- **Submódulo:** Salud ocupacional, casos reservados y archivos sensibles
- **Criterio:** C1, C4
- **Archivo(s) y línea(s):** `app/api/prevencion/salud/route.ts`; `app/api/prevencion/salud/[id]/restrictions/route.ts`; `app/api/prevencion/salud/[id]/clinical/route.ts`; `app/api/prevencion/casos-reservados/route.ts`; `app/api/prevencion/casos-reservados/[id]/route.ts`; `app/api/prevencion/archivos-sensibles/[id]/route.ts`; `lib/services/module-toggles-routes.ts:L151`, `L157`, `L168`; `modules/prevention/manifest.ts:L907-L915`; `app/(app)/prevencion/documentacion/regularizacion/document-integrity-workbench.tsx:L144-L150`
- **Evidencia:** un grep de las tres URLs en `app/`, `components/`, `lib/` y `scripts/` sólo encuentra el mapa de interruptores y pruebas. Las rutas de alta son sólo POST y no hay GET de listado. La única UI relacionada pide un `targetEntityId` tecleado que no tiene de dónde salir. `view_clinical`, `upload_clinical`, `reserved_case:view` y `reserved_case:investigate` no tienen grant (nominativos documentados).
- **Impacto:** no existe un flujo usable de vigilancia de salud ni de casos Ley Karin. Crear un caso exige un POST JSON manual, sin plazos, investigación ni cierre.
- **Corrección:** pantallas y listado con alcance, propósito y auditoría, o declarar el dominio no operativo y retirar sus permisos del seed.

### [HIGH] PRIV-01 — Los derechos del titular no cubren incidentes ni terceros, y el acceso/portabilidad entrega sólo salud
- **Submódulo:** Datos personales (Ley 21.719)
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/prevention-privacy-rights.ts:L36`, `L469`, `L560-L566`; `lib/services/prevention-privacy.ts:L370`; `lib/services/prevention-privacy-export.ts:L64`; `lib/prevention/privacy-inventory.ts`
- **Evidencia:** ni `prevention-privacy*.ts` ni `privacy-inventory.ts` mencionan incidentes: `prevention_incident_people`, su payload cifrado, las declaraciones, el expediente RE-20 y sus anexos quedan fuera del inventario, de la exportación, de la rectificación y de la supresión. El paquete de acceso incluye sólo la ficha del trabajador y sus registros de salud, no PPA ni documentos. `hasRequiredPrivacyExecutionEvidence` da por cumplido el acceso con cualquier entrega. Quien no es trabajador (contratista, visita) no puede ser titular (`subjectWorkerId` obligatorio).
- **Impacto:** una solicitud de acceso de un accidentado se «completa» sin sus datos más sensibles.
- **Corrección:** agregar el dominio incidentes (con vínculo `workerId`, INC-10) al inventario y al export; escribir `blocked_retention` con motivo donde la ley obligue a retener; declarar en la hoja «Alcance» qué dominios quedan fuera.

### [HIGH] PRIV-02 — Oposición y limitación no tienen efecto: las restricciones nunca se consultan ni se revocan
- **Submódulo:** Datos personales (Ley 21.719)
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/prevention-privacy-rights.ts:L17`, `L93`, `L505-L506`; `db/schema/prevention/privacy.ts` (`prevention_subject_processing_restrictions`, estado `revoked`)
- **Evidencia:** la tabla sólo se inserta (`L93`) y se lista dentro de la misma solicitud (`L505`). Ninguna lectura de salud, casos, PPA, documentos, incidentes ni exportes la consulta. `revoked` no tiene escritor.
- **Impacto:** el sistema registra una restricción que no restringe nada y da la solicitud por completada.
- **Corrección:** compuerta central que consulte las restricciones activas antes de cada tratamiento no obligatorio y acción para revocarlas con motivo.

### [HIGH] HIG-01 — Los integrantes de un GES no tienen baja y el padrón de la N°50 arrastra a personas que ya no están
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C1, C2 · PDTP N°50
- **Archivo(s) y línea(s):** `db/schema/prevention/hygiene.ts:L66`, `L70`; `lib/services/prevention-hygiene.ts:L164-L195`, `L600-L605`; `lib/services/pdtp/subject-registry.ts:L118`, `L273-L283`
- **Evidencia:** `leftOn` no lo escribe ninguna acción, servicio ni script. El padrón de expuestos cuenta `leftOn IS NULL` y `surveillanceRequired`, sin cruzar con `workers.isActive` (la fuente `dotacion` sí lo hace en `L118`). `enrollGroupInSurveillance` matricula a inactivos o trasladados. `addExposureGroupMember` no deja historial.
- **Impacto:** el denominador de la N°50 crece con cada desvinculación o traslado y la cobertura no llega al 90 %. Afecta a PRF y jefa_chome.
- **Corrección:** acción «retirar del GES» con motivo que escriba `leftOn`; exigir `workers.isActive` y la misma faena en `expuestosGesMembership` y `enrollGroupInSurveillance`; cerrar membresías al desactivar o trasladar. Prueba PGlite.

### [HIGH] SST-01 — El acta impresa de evaluación SST trae un «✓ Acepto términos y condiciones» fijo y no tiene las firmas que exige el instrumento
- **Submódulo:** Evaluaciones SST / trabajador nuevo
- **Criterio:** C6, C7
- **Archivo(s) y línea(s):** `app/(print)/sst/[id]/print/document.tsx:L246-L283`; `app/(print)/sst/[id]/print/acta-data.ts:L62-L63`; `lib/sst/definitions/trabajador-nuevo.ts:L23-L31`; `app/(app)/prevencion/[id]/evaluation-detail/evaluation-acta-section.tsx:L84-L98`; `lib/services/sst-module/evaluations.ts:L232-L246`; `db/schema/sst.ts:L37-L62`
- **Evidencia:** `closingAct.signatureRoles` (`supervisor`, `prevencionista`) no se usa en el PDF; la pantalla promete «Firmas requeridas (en acta impresa)» y el PDF no dibuja líneas de firma. En su lugar imprime un checkbox estático «Acepto términos y condiciones», sin dato detrás, también en borradores. El texto «<creador> certifica que…» usa a quien creó el acta, no a quien la cerró. `sst_evaluations` no tiene `closedBy/closedAt`.
- **Impacto:** un registro DS 44 inmutable imprime una aceptación que nadie dio y no se puede firmar en papel. Afecta a prevencionista_faena, admin_contrato y supervisor.
- **Corrección:** reemplazar el bloque por líneas de firma desde `closingAct.signatureRoles`, quitar el checkbox, registrar `closedByUserId`/`closedAt` y atribuir el acta al cierre. Prueba en `e2e/sst-pdf.spec.ts` del contenido.

---

## Medium

### PDTP y Constancias

### [MEDIUM] PDTP-01 — La cantidad ejecutada no tiene tope por celda y la bandeja de aprobación no la muestra
- **Submódulo:** Programa de Trabajo Preventivo (PDTP)
- **Criterio:** C14, C6
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/pdtp.ts:L28`, `L36`; `lib/services/pdtp/executions.ts:L284-L291`, `L760`, `L796`; `lib/services/pdtp/compliance.ts:L370-L372`, `L957-L960`; `app/(app)/prevencion/pdtp/aprobaciones/page.tsx:L106-L131`; `app/(app)/prevencion/pdtp/[programId]/ejecucion/[executionId]/page.tsx:L70`
- **Evidencia:** `markPdtpExecution` sólo limita la cantidad a 100.000; no la compara con lo planificado de la celda. El indicador topa por actividad y mes y suma las semanas, así que una carga en la semana 1 con cantidad igual al plan mensual deja el mes al 100 %. `listPendingPdtpExecutions` devuelve `executedQuantity` y `executedByUserId`, pero la página de Aprobaciones no los muestra; la cantidad aparece sólo en el detalle.
- **Impacto:** un aprobador que no abre el detalle acredita más de lo realizado.
- **Corrección:** mostrar cantidad, plan de la celda y autor en la bandeja; exigir motivo si la cantidad supera el plan. Prueba en `lib/__tests__/pdtp-execution-action.test.ts`.

### [MEDIUM] PDTP-02 — El paso «Aprobación Legal y RRHH» del programa no excluye a quien lo elaboró
- **Submódulo:** PDTP
- **Criterio:** C5
- **Archivo(s) y línea(s):** `lib/services/pdtp/approval-flow.ts:L25-L36`, `L246-L267`; `lib/services/prevention-signing.ts:L22-L24`; `modules/prevention/manifest.ts:L285-L290`, `L671-L679`
- **Evidencia:** sólo el paso `jdpr` lleva `not_elaborator`; el paso `legal` lleva `different_from_previous`, que sólo lo separa del aprobador JDPR. `administrador` tiene `program:manage`, `submit_review` y `sign_legal`: puede elaborar, enviar a revisión y firmar Legal con una sola persona más en JDPR. `gerente_legal_rrhh` no tiene `sign_legal` (producción: confirmado; el rol tiene 1 usuario activo). El manifiesto y `prevention-signing.ts` afirman «nadie aprueba el programa que elaboró, sin excepciones».
- **Impacto:** el programa anual del DS 44 puede quedar aprobado con dos personas donde el diseño exige tres.
- **Corrección:** agregar `not_elaborator` al paso `legal` en `DEFAULT_PDTP_APPROVAL_STEPS` y en `copyPdtpApprovalSteps`; revisar si `gerente_legal_rrhh` debe tener `sign_legal`. Prueba PGlite del ciclo.

### [MEDIUM] PDTP-03 — Programas en revisión y ejecuciones por aprobar no avisan ni aparecen en la cola de quien debe aprobar
- **Submódulo:** PDTP / Mis pendientes
- **Criterio:** C9, C1
- **Archivo(s) y línea(s):** `lib/services/pdtp/lifecycle.ts:L316-L376`; `lib/services/pdtp/reminders.ts:L476-L556`; `app/(app)/prevencion/pdtp/actions/program-lifecycle.ts:L78-L89`, `L120`, `L133`, `L147`; `app/(app)/prevencion/pdtp/actions/executions.ts:L94`, `L111`; `lib/services/operational-work-queue.ts:L972`, `L1032-L1127`; `lib/services/pdtp/executable-instances.ts:L189-L231`; `lib/services/pdtp/review-requests.ts:L38-L62`; `lib/services/pdtp/deviations.ts:L174`
- **Evidencia:** `lifecycle.ts`, `approval-flow.ts` y las acciones del programa no llaman a `createNotifications`. `findPendingSignatures` cubre planes de emergencia, MIPER y documentos, no programas `in_review`. La rama PDTP de la cola sólo entra con `pdtp:execute`; quien tiene `pdtp:approve`, `sign_legal` o `activate` no recibe filas por ejecuciones `submitted`, desvíos `pending_review` ni versiones por firmar. Tampoco hay aviso al rechazar.
- **Impacto:** la aprobación de ejecuciones y del programa anual depende de que alguien entre a `/prevencion/pdtp/aprobaciones`, y ese retraso frena la acreditación de la meta de 90 %.
- **Corrección:** notificar al enviar a revisión (`dedupeKey` por `programId` y `contentVersion`) y al rechazar; agregar programas `in_review` a `findPendingSignatures`; ramas de cola por `pdtp:approve`, `sign_legal` y `activate`.

### [MEDIUM] PDTP-04 — La misma evidencia (mismo sha256) puede acreditar celdas distintas sin detección
- **Submódulo:** PDTP
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/services/pdtp/evidence-references.ts:L290-L320` (`L302`); `lib/services/pdtp/evidence-files.ts:L18-L40`; `db/schema/prevention/pdtp.ts:L811-L826`
- **Evidencia:** el sha256 se guarda por archivo, pero `pdtp_evidence_uploads` no tiene índice ni chequeo de duplicado, y `assertPdtpEvidenceLinkable` permite vincular a otra celda de la misma faena un archivo ya referenciado. Volver a subir el mismo PDF cada semana tampoco se detecta.
- **Impacto:** el aprobador no ve que el archivo ya acreditó otras actividades o semanas.
- **Corrección:** al vincular, buscar el sha256 en ejecuciones `submitted`/`approved` de otras celdas y marcarlo en la bandeja o exigir motivo.

### [MEDIUM] PDTP-05 — Plan de acción PDTP: «completado» y «cancelado» cuentan como cerradas; cancelar no pide motivo
- **Submódulo:** PDTP (plan de acción) / CAPA
- **Criterio:** C2, C5, C6
- **Archivo(s) y línea(s):** `lib/services/pdtp/checklist-domain.ts:L21-L22`, `L41-L43`, `L133-L135`; `lib/services/pdtp/compliance.ts:L1630-L1639`; `lib/services/pdtp/capa-view.ts:L34-L42`, `L204`, `L212-L219`; `lib/services/pdtp/action-plan.ts:L201-L217` (`L208`); `lib/validation/prevention-module/pdtp.ts:L710-L712`; `app/(app)/prevencion/pdtp/actions/action-plan-actions.ts:L63-L90`
- **Evidencia:** `PDTP_ESTADOS_CERRADOS = {completado, verificado, cancelado}`. `completado` equivale a `pending_verification` (declarado por el ejecutor, sin verificar). Los tres cuentan como cierre en el eje «Cierre» del índice de gestión (peso 0,2) y salen de «vencidas»; la rama de hallazgos de inspección sólo cuenta `closed|verified`. `deletePdtpActionPlanItemAction` cancela con un motivo fijo y su schema sólo pide `itemId`; ni esa acción ni `updatePdtpActionPlanItemAction` tienen llamador en la UI.
- **Impacto:** quien tiene `pdtp:action:manage` (jefe_terreno, admin_contrato, supervisor_terreno) sube el índice de gestión declarando o cancelando sus acciones. El tooltip aclara que el índice no modifica el cumplimiento formal.
- **Corrección:** contar sólo `verificado` como cierre; exigir motivo (≥10) al cancelar; UI de editar y cancelar con motivo o quitar las acciones sin llamador.

### [MEDIUM] PDTP-06 — Los recordatorios de obligaciones con plazo en horas corren una vez por semana
- **Submódulo:** PDTP
- **Criterio:** C9
- **Archivo(s) y línea(s):** `app/api/cron/pdtp-weekly-reminders/route.ts:L42-L56`; `docker-compose.yml:L521`; `lib/services/pdtp/obligations.ts:L663-L686`; `lib/services/pdtp/reminders.ts:L268-L272`, `L280`; `scripts/apply-pdtp-2026-demand-slas.ts:L118-L180`
- **Evidencia:** `runPdtpObligationReminders` sólo corre desde el cron de los lunes 07:15, con ventanas `due_7d`, `due_1d` y `overdue`. Las N°66–78 tienen plazos de 3 a 72 horas. Una obligación nacida un martes con 24 h se notifica el lunes siguiente, ya vencida. El cron horario de incidentes cubre los carriles legales, no las obligaciones PDTP.
- **Impacto:** responsables con `pdtp:execute` no reciben aviso a tiempo.
- **Corrección:** mover el recordatorio de obligaciones a `pdtp-daily-reconcile` (o un cron horario) con ventana en horas; incluirlo en `prevention-cron-contract.test.ts`.

### [MEDIUM] PDTP-A-03 — La revisión por la dirección «de toda la organización» (valor por defecto) no acredita la N°9
- **Submódulo:** PDTP × Comités paritarios
- **Criterio:** C8 · PDTP N°9
- **Archivo(s) y línea(s):** `app/(app)/prevencion/cphs/cphs-dialogs.tsx:L88`, `L97`, `L115-L116`; `lib/services/prevention-cphs.ts:L897`, `L926-L939`, `L994-L1008`; `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L327-L357`, `L451-L482`
- **Evidencia:** el diálogo parte con `"_all"` y envía `worksiteId: null`; `closeManagementReview` sólo acredita `if (review.worksiteId)`. N°1 y N°2 sí reparten a todas las faenas del programa (`onPdtpProgramLegallyApproved`); N°9 no. El cierre no pide acta, asistentes ni archivo.
- **Impacto:** la reunión corporativa cierra sin efecto en el PDTP y sin aviso. Afecta a JDPR y Legal/RRHH.
- **Corrección:** con `worksiteId` nulo, expandir a las faenas del programa o exigir faena; exigir acta. Prueba PGlite del cierre corporativo.

### [MEDIUM] PDTP-A-04 — N°63 tiene dos vías de acreditación (acta de trabajador nuevo y CAP-03)
- **Submódulo:** PDTP × Evaluaciones SST × Capacitación
- **Criterio:** C8 (doble vía) · PDTP N°63
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/worker-onboarding-connector.ts:L39-L45`, `L88`, `L192-L214`; `lib/prevention/training-occurrences-catalog.ts:L100-L109`; `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L179`; `lib/services/pdtp/compliance.ts:L247-L295`, `L1099-L1101`
- **Evidencia:** cada acta cerrada con `capacitacion_epp` conforme acredita N°63 por la vía directa, y CAP-03 acredita la misma N°63 por `capacitacion_ocurrencia`. Las acreditaciones de integración se suman por celda y se topan al plan.
- **Impacto:** un ingreso en un mes con celda planificada satura N°63 sin que se dicte la capacitación por tipo de EPP. El contrato sólo documenta la vía de Capacitación.
- **Corrección:** dejar una sola vía (sacar N°63 de `ITEM_ACTIVITIES` o cambiar el `sourceType` del acta). Prueba en `compliance-cells.test.ts`.

### [MEDIUM] PDTP-A-05 — N°76: los seguimientos de incidentes acreditan pero el indicador los ignora
- **Submódulo:** PDTP × Incidentes
- **Criterio:** C8 · PDTP N°76
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/incident-accreditation-connector.ts:L71`, `L383-L395`; `lib/services/prevention-incidents.ts:L2852-L2859`; `lib/services/pdtp/compliance.ts:L1180-L1192`; `lib/services/pdtp/catalog.ts:L92`
- **Evidencia:** N°76 no tiene celdas y nace en modo `closed_on_time`, que sólo mira obligaciones. El conector la acredita como ejecución directa, y N°76 queda fuera de las 12 obligaciones que abre el RE-20 (`L71`). El SLA de 15 días no mide nada.
- **Impacto:** los seguimientos quincenales no mueven el cumplimiento y dejan ejecuciones `submitted` que nadie necesita aprobar.
- **Corrección:** abrir una obligación por quincena tras la investigación, o medirla `completed_count`. Producción: N°76 está en `closed_on_time` en el programa 2026.

### [MEDIUM] PDTP-A-06 — N°36: un solo acuse satura el mes, y el contrato declara el permiso equivocado
- **Submódulo:** PDTP × Registro documental
- **Criterio:** C8, C4 · PDTP N°36
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/distribution.ts:L319-L344`; `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L577-L609`; `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L206-L210`; `lib/services/prevention-documents/taxonomy.ts:L233-L243`; `modules/prevention/manifest.ts:L803-L806`
- **Evidencia:** cada acuse crea su propia ejecución y N°36 no está en modo cobertura, así que el primer acuse completa el mes (plan = 1). El contrato exige `docs:distribute`, pero lo que acredita es el acuse (`docs:ack`); `supervisor_terreno` no tiene `docs:ack`.
- **Impacto:** la difusión de la MIPER cuenta como hecha aunque la reciba una sola persona.
- **Corrección:** acreditar al completar la entrega a la dotación (`assessDocumentWorkforceRollout`, como N°18) y corregir el permiso del contrato.

### [MEDIUM] PDTP-A-08 — N°17 exige cobertura mensual del 95 % de la dotación, pero el barrido real es semestral
- **Submódulo:** PDTP × Evaluaciones SST (RE-28)
- **Criterio:** C8 · PDTP N°17
- **Archivo(s) y línea(s):** `scripts/apply-pdtp-2026-catalog-decisions.ts:L124-L131`, `L155-L171` (decisión pendiente en `L163-L169`); `lib/services/pdtp/compliance.ts:L1150-L1179`; `db/seed/pdtp-catalog-2026.json:L798`; `lib/services/pdtp-adapters/worker-sensitivity-connector.ts:L36-L60`
- **Evidencia:** N°17 tiene 9 meses planificados y cada mes exige actas cerradas ≥ 95 % de la dotación, todo o nada. El DO-47 fija un barrido cada 6 meses.
- **Impacto:** con 2 barridos al año, 7 de 9 meses quedan en 0 con denominador igual a la dotación, y eso domina el % de cada faena.
- **Corrección:** replanificar a 2 celdas o medir por ventana semestral, con motivo y change log.

### [MEDIUM] PDTP-A-09 — N°15 y N°52 (plazo 0 días): las altas tempranas siempre resultan tardías
- **Submódulo:** PDTP × Evaluaciones SST
- **Criterio:** C8, C14 · PDTP N°15, N°52
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/worker-onboarding-connector.ts:L103-L105`, `L194`, `L216-L225`; `lib/services/pdtp-adapters/obligation-kit.ts:L254`; `lib/services/pdtp/obligations.ts:L43-L49`, `L188`; `lib/services/pdtp/compliance.ts:L212`; `lib/services/workers.ts:L151`; `docker-compose.yml:L461`
- **Evidencia:** `dueAt` es el instante del alta + 0 días; `reportedAt` es `fechaEvaluacion` a las 12:00Z; «a tiempo» es `reportedAt <= dueAt`. Las altas de la sincronización Talana (06:30 hora local) nacen con `dueAt` anterior a las 12:00Z, así que cualquier acta del mismo día queda tardía.
- **Impacto:** se cuentan fuera de plazo las N°15 y N°52 de casi todos los ingresos.
- **Corrección:** comparar por día civil de Chile o reportar con la hora real del cierre del acta. Prueba con alta 06:30 y acta del mismo día.

### [MEDIUM] PDTP-A-10 — La acreditación de 18 actividades depende de pasos manuales posteriores al deploy
- **Submódulo:** PDTP (datos de arranque)
- **Criterio:** C10 · PDTP N°2, 3, 10, 20, 24–27, 29, 33, 34, 39–41, 64, 65, 83, 84
- **Archivo(s) y línea(s):** `scripts/apply-pdtp-2026-mechanisms.ts:L394-L483`; `scripts/deploy-prod.sh:L572`, `L578`, `L604`, `L610`; `docker-compose.yml:L862-L865`, `L985-L1000`; `lib/services/pdtp/program-acknowledgments.ts:L14-L18`, `L151-L154`; `lib/services/pdtp-adapters/external-engagement-accreditation-connector.ts:L119-L140`, `L182-L205`; `lib/services/pdtp-adapters/inspection-templates-2026.ts:L19-L23`
- **Evidencia:** `pdtp:apply-mechanisms` corre en el deploy, pero sobre un programa firmado sólo abre una revisión v+1 en borrador; hasta firmarla, N°2, N°3 y N°20 siguen con el mecanismo viejo (N°20 queda diferida y la repone el cron diario). Las 13 plantillas de inspección se instalan en borrador y su aprobación es manual, fuera del deploy. El plan de emergencia se siembra en borrador y N°83 sólo acredita al aprobarlo. El preflight informa, no bloquea.
- **Impacto:** sin esos pasos, las inspecciones se ejecutan sin acreditar y N°2, 3, 20, 83 y 84 no acreditan. Producción: el programa sigue en borrador (PDTP-00); los 10 planes de emergencia están en `draft`; de las plantillas con actividades PDTP, 12 están aprobadas y 1 en borrador; N°2, N°3 y N°20 ya figuran como `enganche` en el borrador y 5 actividades siguen `sin_definir`.
- **Corrección:** registrar esos pasos como puertas de salida del deploy y alertar (cron de staleness) si hay v+1 en borrador o plantillas cableadas en borrador.

### [MEDIUM] PDTP-A-11 — Capacitación e inspecciones se auto-aprueban por el propio actor sin verificar la evidencia
- **Submódulo:** PDTP (motor de acreditación)
- **Criterio:** C5, C7 · PDTP N°10, 16, 24–27, 29, 33, 34, 37–41, 51, 53–60, 63, 64, 65, 85–89
- **Archivo(s) y línea(s):** `lib/services/pdtp/accreditation.ts:L520-L526`, `L615-L622`, `L878`, `L914`; `lib/services/prevention-training-occurrences.ts:L755-L756`, `L880`; `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L129`; `lib/services/prevention-inspections/runs.ts:L769-L777`; `lib/services/pdtp/integration-evidence.ts:L63-L64`; `lib/services/pdtp/executions.ts:L579`
- **Evidencia:** `capacitacion_ocurrencia` e `inspeccion` están en `AUTO_APPROVE_SOURCE_TYPES_UNCONDITIONAL`: se aprueban con `autoApproveByUserId` igual a quien marca la ocurrencia o cierra la inspección. Basta que exista un archivo; no se verifica propietario, faena ni sha256 (no están en `VerifiableSource`). La vía manual sí exige otra persona (`executions.ts:L579`). Es decisión documentada del 2026-09-19.
- **Impacto:** el responsable completa su propio porcentaje en solitario con cualquier archivo.
- **Corrección:** verificar la evidencia como en alcotest, emergencia o CGRD (propietario, faena, sha256), o dejar `submitted` lo que no se pueda verificar. Prueba negativa PGlite.

### [MEDIUM] PDTP-A-12 — Las actividades por persona dejan una ejecución por aprobar por cada hecho, sin aprobación en lote
- **Submódulo:** PDTP
- **Criterio:** C14, C12 · PDTP N°17, 18, 23, 36, 50, 62, 63
- **Archivo(s) y línea(s):** `lib/services/pdtp/accreditation.ts:L541-L547`, `L878`; `lib/services/pdtp/compliance.ts:L841-L851`; `lib/services/pdtp/executions.ts:L556-L585`; `app/(app)/prevencion/pdtp/pdtp-approval-buttons.tsx:L57`; `lib/services/pdtp-adapters/worker-onboarding-connector.ts:L197-L214`; `lib/services/pdtp-adapters/hygiene-accreditation-connector.ts:L245-L269`; `lib/services/deliveries-worker-stock.ts:L487-L503`; `modules/prevention/manifest.ts:L636`, `L640`, `L674`
- **Evidencia:** actas SST, vigilancia, entregas de EPP y acuses no se auto-aprueban, el indicador sólo cuenta `approved` y sólo `pdtp:approve` (prevencionista, jefa_chome, administrador) aprueba, una por una.
- **Impacto:** para N°17 con umbral de 95 % son cientos de aprobaciones individuales; la cobertura depende del ritmo de tres roles. Producción: los 234 hechos de EPP pendientes de PDTP-00 entrarán como ejecuciones por aprobar una a una al activar el programa.
- **Corrección:** aprobación en lote por actividad, faena y mes, o auto-aprobar fuentes inmutables con evidencia verificada.

### [MEDIUM] CONST-01 — «No se hizo» en Constancias no saca la deuda de la lista y difiere de /pendientes
- **Submódulo:** Constancias
- **Criterio:** C2, C14
- **Archivo(s) y línea(s):** `lib/services/pdtp/constancias.ts:L31-L33`, `L104-L129`; `lib/services/operational-work-queue.ts:L1103-L1118`; `lib/services/pdtp/deviations.ts:L10-L13`; `lib/__tests__/pdtp-constancias.test.ts:L186`
- **Evidencia:** `programConstanciaDebts` sólo descuenta meses con ejecución `submitted` o `approved`; ignora los desvíos `not_performed` activos, que /pendientes sí excluye. La fila queda vencida apuntando al mismo mes. La prueba no cubre `not_performed`.
- **Impacto:** el contador de Constancias no coincide con /pendientes; la única salida es registrar una ejecución falsa o un «No aplica».
- **Corrección:** excluir las celdas con `not_performed` activo en `programConstanciaDebts`, como la cola. Caso de prueba.

### [MEDIUM] CONST-02 — Quien envía una constancia no ve su estado ni el motivo de rechazo
- **Submódulo:** Constancias
- **Criterio:** C1, C6
- **Archivo(s) y línea(s):** `app/(app)/prevencion/constancias/constancias-workbench.tsx`; `lib/services/pdtp/constancias.ts:L18-L42`; `app/(app)/prevencion/pdtp/aprobaciones/page.tsx:L34`; `lib/services/pdtp/executions.ts:L716-L722`; `docs/prevencion/GUIA_OPERATIVA_ACREDITACION_PROGRAMA_PREVENTIVO_2026.md:L82`
- **Evidencia:** la guía dice «revisa su estado en Aprobaciones», pantalla que exige `pdtp:approve` (admin_contrato, jefe_terreno, supervisor_terreno y jefe_mantencion no lo tienen). Al enviar, la fila desaparece; al rechazar, `rejectPdtpExecution` no notifica y la deuda reaparece sin motivo.
- **Impacto:** el ejecutor no se entera del rechazo ni de su causa.
- **Corrección:** notificar al ejecutor al rechazar; incluir estado y `rejectionReason` en `PdtpConstanciaDebt`; corregir la guía.

### Alcotest

### [MEDIUM] ALC-02 — `admin_contrato` y `administrador` tienen `alcotest:register` pero el servicio los rechaza después de subir la evidencia
- **Submódulo:** Alcotest
- **Criterio:** C3, C4, C8
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L723-L725`, `L731-L732`; `lib/prevention/program-slots-2026.ts:L38-L56`; `lib/services/prevention-alcotest.ts:L114-L120`; `app/(app)/prevencion/alcotest/alcotest-workbench.tsx:L136`, `L348-L352`; `lib/services/prevention-alcotest-slots.ts:L251`, `L260`; `lib/services/pdtp-adapters/slot-deviation-connector.ts:L190-L203`
- **Evidencia:** `resolveAlcotestActivityNumber` sólo mapea prevencionista(_faena) y supervisor/jefe de terreno; para los demás `recordAlcoholTest` lanza «Tu rol no está habilitado…». El diálogo sube la evidencia antes, que queda activa y huérfana en la casilla; un control posterior de otra persona la cumple sin subir nada. El «no aplica» de esos roles no llega al PDTP (`declareOnActivityNumbers = []`, sólo `logger.warn`).
- **Impacto:** flujo roto y casillas que la UI promete excluir siguen exigibles en el PDTP.
- **Corrección:** quitar `register` a esos roles (y `db:sync-rbac`) o mapearlos; validar el rol antes de subir; rechazar en el servicio el «no aplica» sin mapeo.

### [MEDIUM] ALC-03 — N°30 y N°31 comparten una sola serie de 12 casillas
- **Submódulo:** Alcotest
- **Criterio:** C7, C8 · PDTP N°31
- **Archivo(s) y línea(s):** `lib/prevention/program-slots-2026.ts:L100-L112`; `lib/services/prevention-program-slots.ts:L152`, `L402-L410`; `lib/services/prevention-alcotest.ts:L204-L224`; `lib/services/pdtp/accreditation.ts:L597-L606`, `L619-L622`; `lib/services/pdtp/executions.ts:L772-L774`; `modules/prevention/manifest.ts:L727`, `L729`
- **Evidencia:** hay 12 casillas de control por faena y año para dos actividades de 12 celdas. Si el PRF cumple la casilla, el control del supervisor entra como «extraordinario» con `evidenceRef` sintético y queda `submitted`.
- **Impacto:** a lo sumo 12 de 24 celdas se acreditan solas; el resto depende de aprobación manual sin archivo.
- **Corrección:** una serie de casillas por actividad, o permitir que ambos roles acrediten su actividad sobre la misma casilla.

### [MEDIUM] ALC-04 — No se puede anular ni corregir un control, un envío ni su evidencia
- **Submódulo:** Alcotest
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `db/schema/prevention/alcotest.ts:L167`, `L171-L173`, `L181-L182`; `lib/services/prevention-alcotest-slots.ts:L195-L205`; `app/(app)/prevencion/alcotest/actions.ts:L47-L71`
- **Evidencia:** los estados de evidencia `replaced` y `annulled` no tienen escritor. Una casilla `completed` es inmutable; el mensaje dice «deshacerlo es desvincularlo», pero esa acción no existe.
- **Impacto:** un control con persona, fecha o resultado erróneo queda fijo con su acreditación PDTP viva.
- **Corrección:** `annulAlcoholTest`, `annulAlcoholTestDispatch` y `annulAlcotestSlotEvidence` con motivo, historial y `recordPdtpFulfillmentRevocation`; permiso propio; pruebas.

### [MEDIUM] ALC-05 — La evidencia de las casillas de alcotest no se puede abrir desde ninguna pantalla
- **Submódulo:** Alcotest
- **Criterio:** C7
- **Archivo(s) y línea(s):** `components/prevention/program-slot-list.tsx:L142-L145`; `lib/services/pdtp/evidence-href.ts:L35-L39`, `L53-L58`; `app/api/prevencion/alcotest/evidence/[name]/route.ts:L17-L57`
- **Evidencia:** la casilla muestra «N evidencias adjuntas» sin enlace; `MODULE_DOWNLOAD_ROUTES` no incluye `storage/prevention-alcotest-evidence/`; la ruta GET existe pero nadie la referencia.
- **Impacto:** el aprobador del PDTP y el fiscalizador no ven el respaldo del control.
- **Corrección:** agregar el prefijo a `MODULE_DOWNLOAD_ROUTES` y listar los archivos con enlace en `program-slot-list`.

### MIPER y Requisitos legales

### [MEDIUM] MIP-02 — Ediciones hechas durante la revisión no se detectan al sellar la MIPER
- **Submódulo:** Matriz IPER (MIPER)
- **Criterio:** C5, C14
- **Archivo(s) y línea(s):** `lib/services/miper/shared.ts:L93-L96`; `lib/prevention/miper/workspace-mode.ts:L43`; `lib/services/miper/workflow.ts:L154-L166`, `L207-L226`, `L260-L266`; `lib/services/miper/queries.ts:L76-L78`; `lib/__tests__/miper-workflow.test.ts:L95-L123`
- **Evidencia:** `assertEditable` sólo bloquea matrices legacy o reemplazadas; se editan filas con la matriz `in_review` o `pending_approval`. El sellado usa la foto de la ronda y no la compara con el estado vivo. Al sellar, `updatedAt = publishedAt`, así que `hasUnsentChanges` da `false` con filas vivas no aprobadas.
- **Impacto:** lo firmado puede diferir de lo que los demás módulos leen, sin aviso.
- **Corrección:** bloquear la edición durante la revisión, o comparar `snapshotSha` vivo con el de la ronda al sellar y dejar `updatedAt` posterior si difieren.

### [MEDIUM] MIP-03 — La obligación de 30 días (MIPER y aplicabilidad legal) no tiene aviso ni barrido
- **Submódulo:** MIPER / Requisitos legales
- **Criterio:** C9, C1
- **Archivo(s) y línea(s):** `lib/services/miper/workflow.ts:L285-L293`; `lib/services/prevention-risk-legal.ts:L812-L820`, `L1031-L1033`, `L1154`; `db/schema/prevention/risk-legal.ts:L569`
- **Evidencia:** cada versión sellada y cada aplicabilidad aprobada crean una obligación con `dueAt = hoy + 30`. El único lector es `getPdtpCoverage`, que además marca `overdue` con un UPDATE dentro del render de `/prevencion/pdtp/cobertura`. No hay cron, notificación ni cola. `waived` no tiene escritor.
- **Impacto:** un plazo del DS 44 vence sin que nadie lo sepa.
- **Corrección:** barrido diario registrado en `prevention-cron-contract.test.ts` que marque `overdue` y notifique; sacar la escritura del render.

### [MEDIUM] MIP-05 — La verificación de un control crítico se respalda con 5 caracteres de texto
- **Submódulo:** MIPER
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/risk-legal.ts:L90`; `lib/services/prevention-risk-legal.ts:L344`
- **Evidencia:** `evidenceReference: z.string().min(5)` se guarda tal cual; «eficaz» pasa a `verified` sin artefacto.
- **Impacto:** un control crítico queda «verificado» sin prueba auditable.
- **Corrección:** subida de evidencia (`storePreventionEvidence`, ya existe para MIPER) al menos para controles críticos.

### [MEDIUM] LEG-03 — El registro de requisitos legales arranca vacío
- **Submódulo:** Requisitos legales
- **Criterio:** C10
- **Archivo(s) y línea(s):** `app/(app)/prevencion/requisitos-legales/legal-requirements-workbench.tsx:L59`; `db/migrations/*.sql`, `db/seed/`, `scripts/` (sin INSERT en `prevention_legal_requirements`)
- **Evidencia:** no hay migración, semilla, script ni importador con requisitos (DS 44, DS 594, Ley 16.744…). La única vía es crear cada requisito a mano con cuatro firmas segregadas.
- **Impacto:** hasta que Prevención cargue el catálogo, el módulo y su % (LEG-01) no significan nada. Producción: `prevention_legal_requirements` tiene 0 filas.
- **Corrección:** carga inicial como paso de despliegue documentado e importador `.xlsx`.

### [MEDIUM] LEG-04 — Un requisito legal no se puede rechazar, devolver ni derogar
- **Submódulo:** Requisitos legales
- **Criterio:** C2
- **Archivo(s) y línea(s):** `lib/services/prevention-risk-legal.ts:L602-L603`, `L605-L690`; `db/schema/prevention/risk-legal.ts:L466`; `app/(app)/prevencion/requisitos-legales/legal-requirements-workbench.tsx:L41`, `L69`
- **Evidencia:** las transiciones son `draft → in_review → reviewed → approved → published`; el CHECK no admite `rejected` ni `retired`. `validTo` sólo se escribe al crear (el formulario no lo envía) o por supersesión.
- **Impacto:** una norma derogada sin reemplazo sigue vigente para siempre y un borrador erróneo no se devuelve.
- **Corrección:** «devolver a borrador» y «derogar» (`validTo` + motivo, aprobación segregada).

### [MEDIUM] LEG-05 — El cumplimiento legal se autodeclara con 3 caracteres, sin archivo ni segunda firma
- **Submódulo:** Requisitos legales
- **Criterio:** C7, C5
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/risk-legal.ts:L161`, `L171`; `lib/services/prevention-risk-legal.ts:L826-L897`; `app/(app)/prevencion/requisitos-legales/legal-requirements-workbench.tsx:L93`
- **Evidencia:** `compliant` exige `evidenceReference.length >= 3`; `assessLegalCompliance` no tiene aprobación y quien propuso la aplicabilidad puede declarar «cumple».
- **Impacto:** evidencia no oponible ante fiscalización.
- **Corrección:** archivo por evaluación y verificación por otro usuario para `compliant`.

### [MEDIUM] LEG-06 — `evidenceDueAt` y `nextAssessmentAt` vencidos no generan aviso
- **Submódulo:** Requisitos legales
- **Criterio:** C9
- **Archivo(s) y línea(s):** `lib/services/prevention-risk-legal.ts:L547-L559`; `lib/services/deadline-reminders.ts`
- **Evidencia:** los plazos sólo cambian el cálculo de brecha al abrir el tablero; ningún cron los lee.
- **Impacto:** reevaluaciones y evidencias vencen sin aviso.
- **Corrección:** barrido diario con avisos a 30, 7 y 0 días.

### Indicadores SST y Daño material

### [MEDIUM] IND-01 — Un mes sin horas trabajadas no se puede cerrar ni declarar «no aplica»
- **Submódulo:** Indicadores SST
- **Criterio:** C2 · PDTP N°7
- **Archivo(s) y línea(s):** `lib/prevention/safety-indicators-calc.ts:L323-L330`; `lib/services/prevention-indicadores.ts:L773-L776`; `app/(app)/prevencion/indicadores/canonical-indicators-dashboard.tsx:L147`
- **Evidencia:** `workedHours === 0 || !workerAverage` da `non_calculable`; `createApprovedSnapshot` sólo cierra `reconciled` y la UI sólo ofrece «Cerrar» en ese estado. No hay «no aplica» y el error es genérico.
- **Impacto:** faenas con meses sin operación nunca acreditan la N°7 desde el módulo.
- **Corrección:** cierre «sin actividad» con motivo, o propagar un «no aplica» al PDTP; mensaje específico.

### [MEDIUM] IND-02 — La evidencia de horas y dotación (denominador de las tasas) es texto libre
- **Submódulo:** Indicadores SST
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/safety-indicators.ts:L42-L52`; `lib/services/prevention-indicadores.ts:L666-L676`, `L744-L747`
- **Evidencia:** `sourceReference` y `evidenceReference` son `min(3)`; ninguna pantalla produce el hash y el propio comentario reconoce que una huella tecleada no acredita nada.
- **Impacto:** las tasas de accidentabilidad descansan en un texto.
- **Corrección:** subida de la planilla de RRHH con sha256 en servidor, exigida antes de enviar a revisión.

### [MEDIUM] DMA-01 — Daño material y ambiental sólo se cuenta por `eventType`
- **Submódulo:** Daño material y ambiental
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/prevention-indicadores.ts:L962-L982`; `db/schema/prevention/incidents.ts:L62`; `lib/prevention/safety-indicators-calc.ts:L338-L345`
- **Evidencia:** `eventType` tiene un solo valor por incidente; no hay banderas de daño material ni de impacto ambiental. Un volcamiento con derrame registrado como `vehicle_event` no aparece en el tablero ni en el Excel. El módulo no captura magnitud.
- **Impacto:** subconteo de daños.
- **Corrección:** banderas `hasMaterialDamage` y `hasEnvironmentalImpact` en el incidente, y contar por banderas.

### Inspecciones

### [MEDIUM] INS-02 — La evidencia de inspecciones no tiene limpieza programada, y la función existente ignora dos de las tres tablas
- **Submódulo:** Inspecciones
- **Criterio:** C7, C9
- **Archivo(s) y línea(s):** `lib/services/pdtp/evidence-gc.ts:L226-L259` (`L243-L249`); `app/api/cron/pdtp-evidence-gc/route.ts:L70-L74`; `lib/services/prevention-inspections/evidence.ts:L108`, `L216`; `app/api/prevencion/inspecciones/documento/route.ts:L27-L29`; `db/schema/prevention/inspections.ts:L411`; `docs/deploy/DESPLIEGUE_PREVENCION_2026-09.md:L461-L477`
- **Evidencia:** `cleanupInspectionEvidenceOrphans` no tiene llamador; el cron sólo barre PDTP y mapa de riesgos. La función considera referenciado sólo `prevention_inspection_answer_evidence`, aunque hallazgos y planillas escriben en el mismo directorio. Los comentarios afirman que «el GC ya lo recoge».
- **Impacto:** los huérfanos se acumulan. Si alguien agenda la función tal cual, borra fotos de hallazgos y planillas fuente.
- **Corrección:** incluir `prevention_inspection_finding_evidence` y `prevention_inspection_run_documents` en las referencias, agendarla en modo prueba y corregir los comentarios. Prueba PGlite con las tres tablas.

### [MEDIUM] INS-03 — Reabrir y volver a cerrar una inspección duplica los hallazgos que ya tenían CAPA
- **Submódulo:** Inspecciones
- **Criterio:** C1, C14
- **Archivo(s) y línea(s):** `lib/services/prevention-inspections/runs.ts:L617-L645`; `lib/services/prevention-inspections/transitions.ts:L108-L112`; `lib/__tests__/prevention-inspections-postgres.test.ts:L1302-L1315`
- **Evidencia:** al reabrir sobreviven los hallazgos con CAPA; al volver a cerrar se inserta un hallazgo por cada «no cumple» sin saltar los ítems que ya tienen uno. No hay índice único (run, answer). La prueba cubre reabrir, no el nuevo cierre.
- **Impacto:** el mismo defecto queda dos veces; si es alto, bloquea la revisión y derivarlo abre una segunda CAPA (y OT).
- **Corrección:** al derivar, omitir los `answerId` que ya tengan hallazgo vigente. Prueba reabrir + cerrar con CAPA.

### [LOW] INS-04 — Los programas de equipos trasladados fallan cada noche sin aviso y el cron informa éxito
- **Submódulo:** Inspecciones (programación)
- **Criterio:** C9, C14
- **Archivo(s) y línea(s):** `lib/services/prevention-inspection-scheduler.ts:L132-L137`, `L225-L226`; `lib/services/prevention-inspections/programs.ts:L250-L257`; `app/api/cron/prevention-inspection-programs/route.ts:L25-L33`; `lib/services/fleet-transfers.ts`
- **Evidencia:** `resolveSubject` exige que la faena del equipo coincida con la del programa y no mira `isActive`. `transferVehiclesTx` no toca los programas; tras un traslado, la transacción del programa lanza, el `catch` sólo cuenta el error y `nextDueOn` no avanza. El cron devuelve `outcome: success` con `errors > 0`.
- **Impacto:** los reportes diarios de los equipos trasladados dejan de generarse sin señal (PDTP N°25/26). Producción: ninguno de los 7 programas apunta hoy a un equipo de otra faena; el defecto es latente. Aparte, 81 de las 87 inspecciones planificadas están vencidas sin aviso (INS-10).
- **Corrección:** notificar a `inspections:manage` en el `catch`, devolver `outcome: "partial"` si hay errores, y mover o detener los programas en `transferVehiclesTx`.

### [MEDIUM] INS-05 — Una inspección cerrada sin conexión queda sin fotos de hallazgos y después ya no se pueden agregar
- **Submódulo:** Inspecciones
- **Criterio:** C12, C7
- **Archivo(s) y línea(s):** `app/(app)/prevencion/inspecciones/[runId]/offline-inspection-queue.ts:L42-L71`; `app/(app)/prevencion/inspecciones/[runId]/_components/inspection-evidence.tsx:L39-L48`; `lib/services/prevention-inspections/evidence.ts:L24-L36`; `app/(app)/prevencion/inspecciones/[runId]/_components/findings-section.tsx:L144`, `L167`; `app/(app)/prevencion/inspecciones/[runId]/_components/deviation-panels.tsx:L357`
- **Evidencia:** la cola offline guarda respuestas y acta, no archivos. La evidencia por respuesta sólo se admite con la inspección `planned` o `in_progress`; los hallazgos derivados se muestran no editables.
- **Impacto:** en terreno sin señal, el ejecutor elige entre cerrar sin foto o esperar; cerrada la inspección, no hay forma de fotografiar los «No cumple».
- **Corrección:** encolar las fotos en IndexedDB junto al cierre; admitir evidencia complementaria en `completed` hasta la revisión, con historial.

### [MEDIUM] INS-06 — La foto por respuesta no guarda sha256, tipo ni tamaño, y ningún escaneo de integridad la cubre
- **Submódulo:** Inspecciones
- **Criterio:** C7
- **Archivo(s) y línea(s):** `db/schema/prevention/inspections.ts:L419-L432`, `L438-L460`, `L533-L548`; `lib/services/prevention-inspections/evidence.ts:L96`, `L112-L135`; `lib/services/pdtp/evidence-integrity.ts:L51`
- **Evidencia:** `prevention_inspection_answer_evidence` guarda sólo `path` y `caption`, mientras planillas y hallazgos sí guardan sha256, mime y tamaño. `deleteRunDocument` no tiene llamador ni historial.
- **Impacto:** la foto de un «No cumple» no se puede probar íntegra.
- **Corrección:** columnas de huella por migración, calcularlas en la ruta de subida e incluir la tabla en `scanPdtpEvidenceIntegrity`; «quitar planilla» con motivo.

### [MEDIUM] INS-07 — Un hallazgo alto o crítico se cierra a mano sin CAPA, y puede cerrarlo quien ejecutó
- **Submódulo:** Inspecciones
- **Criterio:** C5, C2
- **Archivo(s) y línea(s):** `lib/services/prevention-inspections/runs.ts:L1094-L1131`; `app/(app)/prevencion/inspecciones/actions.ts:L412-L416`; `lib/prevention/inspections.ts:L966-L973`
- **Evidencia:** `closeInspectionFinding` pide `inspections:review` y motivo ≥10, sin mirar criticidad ni comparar con `executedByUserId`; `assessRunReview` ignora los hallazgos `closed`. `prevencionista` y `prevencionista_faena` tienen `execute` y `review`.
- **Impacto:** la regla «alto/crítico exige CAPA» se evade con texto.
- **Corrección:** limitar el cierre manual a criticidades que no exigen CAPA, o exigir `approve` y otra persona; bloquear al ejecutor.

### EPP y Permisos de trabajo

### [MEDIUM] EPP-01 — Un requisito de EPP «global» o «por cargo» con faena elude la regla de alcance y rige en todas las faenas
- **Submódulo:** Requisitos de EPP
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/prevention-epp.ts:L57-L69`, `L126-L170`, `L319`; `lib/prevention/epp.ts:L101-L113`; `app/(app)/prevencion/epp-preventivo/epp-dialogs.tsx:L97-L109`
- **Evidencia:** el schema sólo exige `worksiteId` para el alcance `worksite` y no lo prohíbe en `global`/`position`. `requireRequirementScope` autoriza al usuario de esa faena, pero `requirementApplies` ignora `worksiteId` en esos alcances y `listEppCoverageGaps` no filtra por faena. Alcanzable con una llamada directa a la acción.
- **Impacto:** un rol de faena impone una obligación bloqueante de EPP en todas las faenas.
- **Corrección:** forzar `worksiteId == null` en `global`/`position` y obligatorio en `worksite`. Prueba con actor de alcance `some`.

### [MEDIUM] EPP-02 — Dos requisitos que aplican al mismo trabajador y tipo de EPP duplican brechas y CAPA
- **Submódulo:** Requisitos de EPP
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/prevention/epp.ts:L141-L165`; `lib/services/prevention-epp.ts:L359-L399` (`L378`); `app/(app)/prevencion/epp-preventivo/epp-gap-list.tsx:L154`
- **Evidencia:** se emite una brecha por par trabajador × requisito; `escalateBlockingEppGapsToCapa` calcula `alreadyOpen` una vez y no lo actualiza en el bucle.
- **Impacto:** contadores inflados y CAPA duplicadas sin responsable.
- **Corrección:** deduplicar por trabajador + tipo y agregar cada `sourceId` creado a `alreadyOpen`.

### [MEDIUM] PTW-01 — Los límites aceptables de una medición los escribe quien mide
- **Submódulo:** Permisos de trabajo
- **Criterio:** C5, C14
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/permits.ts:L104-L137`; `lib/services/prevention-permits.ts:L440-L478`; `lib/prevention/permits.ts:L207-L240`
- **Evidencia:** `acceptableMin/Max` llegan con cada medición y `withinRange` se calcula contra ellos; `parameter` es texto libre y la comparación es por cadena exacta.
- **Impacto:** en espacio confinado o trabajo en caliente, un límite mal tecleado habilita el permiso; una lectura errónea no se anula y deja el permiso bloqueado.
- **Corrección:** catálogo de parámetros con unidad y límites por tipo de permiso; anulación de medición con motivo.

### [MEDIUM] PTW-02 — Una lectura fuera de rango o un control des-verificado en un permiso vigente no lo suspende ni avisa
- **Submódulo:** Permisos de trabajo
- **Criterio:** C1, C9
- **Archivo(s) y línea(s):** `lib/services/prevention-permits.ts:L338-L361`, `L385-L407`, `L440-L478`, `L577-L640`; `lib/prevention/permits.ts:L63-L72`
- **Evidencia:** la habilitación se evalúa sólo al pasar a `active`; las mutaciones posteriores sólo suben `version`. El único barrido es el vencimiento.
- **Impacto:** un gas fuera de rango registrado con el permiso vigente deja el trabajo habilitado.
- **Corrección:** reevaluar tras cada mutación con el permiso `active` y suspender o notificar al supervisor. Prueba.

### [MEDIUM] PTW-03 — La verificación de controles no deja historial y el «no aplica» no guarda quién ni cuándo
- **Submódulo:** Permisos de trabajo
- **Criterio:** C6, C2
- **Archivo(s) y línea(s):** `lib/services/prevention-permits.ts:L338-L361`; `lib/validation/prevention-module/permits.ts:L76-L84`; `lib/prevention/permits.ts:L187-L193`
- **Evidencia:** `verifyPermitControl` no llama a `history`. Con `verified = false` borra `verifiedByUserId/At` y guarda sólo `notApplicableReason`, que basta para cumplir un control obligatorio.
- **Impacto:** un control obligatorio se elude con un «no aplica» sin autor ni hora.
- **Corrección:** historial en cada verificación; columnas `notApplicableByUserId/At`; motivo ≥10; `approve` para controles obligatorios.

### [MEDIUM] PTW-04 — Cancelar un permiso suspendido evita el control de aislamientos retirados
- **Submódulo:** Permisos de trabajo (LOTO)
- **Criterio:** C1, C5
- **Archivo(s) y línea(s):** `lib/prevention/permits.ts:L68`; `lib/services/prevention-permits.ts:L563-L571`, `L607-L616`, `L631`; `app/(app)/prevencion/permisos/actions.ts:L50-L58`
- **Evidencia:** `suspended → cancelled` exige sólo `permits:request`; el chequeo de aislamientos aplicados sin retirar sólo corre al pasar a `closed`.
- **Impacto:** un permiso con candados puestos termina «cancelado» sin declarar su retiro.
- **Corrección:** aplicar el chequeo también a `cancelled` y exigir `close` o ser el solicitante.

### [MEDIUM] PTW-05 — Un aislamiento mal registrado no se puede retirar sin aplicarlo, y reaplicar pisa a quien lo aplicó
- **Submódulo:** Permisos de trabajo (LOTO)
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-permits.ts:L385-L436`; `lib/prevention/permits.ts:L187-L200`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:L363-L364`
- **Evidencia:** `removePermitIsolation` rechaza lo que «nunca se aplicó» y bloquea la activación (`isolation_missing`); la única salida es declarar energía cero y retirar. `applyPermitIsolation` no comprueba si ya estaba aplicado ni el estado del permiso.
- **Impacto:** un error de tag obliga a registrar un hecho falso y el candado queda atribuido a otra persona.
- **Corrección:** rechazar reaplicar, permitir anular un aislamiento sin aplicar con motivo y exigir estado no terminal.

### [MEDIUM] PTW-06 — Extender un permiso no está segregado del solicitante
- **Submódulo:** Permisos de trabajo
- **Criterio:** C5
- **Archivo(s) y línea(s):** `lib/services/prevention-permits.ts:L601-L603`, `L645-L690`; `modules/prevention/manifest.ts:L243`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:L180-L190`
- **Evidencia:** el manifiesto dice «aprobar, rechazar o extender … de forma segregada del solicitante», pero sólo `approved` compara con `requestedByUserId`; `extendWorkPermit` no. `prevencionista` y `administrador` reúnen request, verify, approve, activate y close.
- **Impacto:** el solicitante extiende su propio permiso con texto libre.
- **Corrección:** rechazar la extensión por el solicitante; decidir si activar y cerrar exigen otra persona. Prueba de `extendWorkPermit` (hoy sin ninguna).

### [MEDIUM] PTW-07 — Los tipos de permiso no se siembran, no se editan ni se desactivan, y no traen controles base
- **Submódulo:** Permisos de trabajo
- **Criterio:** C10, C2
- **Archivo(s) y línea(s):** `lib/services/prevention-permits.ts:L193-L216`, `L262-L278`; `db/schema/prevention/permits.ts`; `scripts/seed-demo.ts:L734`
- **Evidencia:** ninguna migración ni paso de deploy crea tipos (sólo la semilla demo); no existe editar ni desactivar; `createPermitType` no deja historial; los controles por defecto son `[]`.
- **Impacto:** el módulo arranca vacío; un tipo mal definido no se corrige; un permiso sin controles se habilita. Producción: 0 tipos de permiso y 0 permisos de trabajo; hay que crear los tipos (`permit-dialogs.tsx`) antes del primer permiso.
- **Corrección:** semilla de tipos base por paso de despliegue, editar/desactivar con historial y controles obligatorios por tipo.

### Capacitación, CAPA y Coordinación

### [MEDIUM] CAP-02 — Capacitación sin asistentes ni fecha de realización, auto-aprobada por quien la marca
- **Submódulo:** Capacitación y campañas
- **Criterio:** C7, C5
- **Archivo(s) y línea(s):** `db/schema/prevention/training-occurrences.ts:L6-L10`; `lib/services/prevention-training-occurrences.ts:L761-L767`, `L879-L881`, `L1081`; `lib/services/pdtp/accreditation.ts:L520-L526`, `L619-L622`
- **Evidencia:** la única prueba es ≥1 archivo de cualquier contenido; no hay asistentes, relator, duración ni fecha de realización (`completedAt` es la digitación). Ver PDTP-A-11 para la auto-aprobación.
- **Impacto:** una capacitación no es demostrable por persona ante una fiscalización.
- **Corrección:** `heldOn` y evidencia tipo «lista de asistencia» con conteo de asistentes.

### [MEDIUM] CAP-03 — «No hecha» y «corregir a no hecha» no piden motivo
- **Submódulo:** Capacitación y campañas
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-training-occurrences.ts:L115-L143`, `L978-L992`; `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:L548-L557`; `lib/services/pdtp-adapters/occurrence-gap-connector.ts:L243-L246`
- **Evidencia:** sólo «no aplica» exige motivo ≥10. Pasar de hecha a no hecha anula la evidencia y revoca la acreditación PDTP con un motivo de relleno; `not_completed` abre además la obligación N°16/N°57.
- **Impacto:** se revierten acreditaciones sin explicación.
- **Corrección:** motivo ≥ `REASON_MIN_LENGTH` para `not_completed` y para salir de `completed`, con CHECK.

### [MEDIUM] CAPA-02 — La evidencia subida a una CAPA no se puede abrir
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C7
- **Archivo(s) y línea(s):** `app/api/prevencion/capa/evidence/route.ts:L26`; `app/(app)/prevencion/capa/[id]/page.tsx:L96-L102`; `lib/services/pdtp/evidence-href.ts:L35-L39`
- **Evidencia:** sólo existe POST; la ficha muestra `item.reference` como texto y `MODULE_DOWNLOAD_ROUTES` no incluye CAPA.
- **Impacto:** el verificador y el cerrador «verifican» sin poder abrir la evidencia.
- **Corrección:** GET `/api/prevencion/capa/evidence/[name]` con `capa:view` y alcance; enlace en la ficha.

### [MEDIUM] CAPA-06 — Las CAPA `verified` no aparecen en ninguna cola ni se recuerdan a quien debe cerrarlas
- **Submódulo:** Acciones correctivas (CAPA) / Mis pendientes
- **Criterio:** C1, C9
- **Archivo(s) y línea(s):** `lib/services/operational-work-queue.ts:L579`, `L628`; `lib/services/work-queue-eligibility.ts:L59-L63`; `lib/services/prevention-capa-reminders.ts:L91-L106`; `lib/services/prevention-capa.ts:L268-L269`, `L358-L360`; `modules/prevention/manifest.ts:L932`, `L937`
- **Evidencia:** `CAPA_OPEN_STATUSES` excluye `verified`, el recordatorio hace `continue` en `verified` y nadie avisa a quienes tienen `capa:close` (jefa_chome y administrador). La rama de cola muestra a quien sólo cierra filas que no puede resolver.
- **Impacto:** acciones verificadas quedan sin cierre indefinidamente, y el cierre de incidentes exige `closed`.
- **Corrección:** incluir `verified` para `capa:close` en la cola, filtrar estados por permiso y notificar al pasar a `verified`.

### [MEDIUM] CAPA-07 — Asignar responsable no concilia la CAPA; sólo `administrador` puede conciliar
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C1, C4
- **Archivo(s) y línea(s):** `lib/services/prevention-capa.ts:L391-L392`, `L565-L585`, `L1128-L1194`; `app/(app)/prevencion/capa/manual-capa-dialog.tsx`; `modules/prevention/manifest.ts:L939`; `lib/services/operational-work-queue.ts:L620`
- **Evidencia:** las CAPA manuales, de MIPER crítico, SST y PPA nacen `needs_assignment`; `updateCapaActionWithClient` fija el responsable pero no toca `reconciliationStatus`; `capa:reconcile` sólo lo tiene `administrador`.
- **Impacto:** «Por conciliar» y `blocked` quedan permanentes aunque haya responsable.
- **Corrección:** derivar `reconciled` al asignar responsable o permitir la transición con `manage`.

### [MEDIUM] CAPA-08 — El Excel de CAPA se trunca a 500 filas sin aviso y no tiene permiso de exportación propio
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C11
- **Archivo(s) y línea(s):** `lib/services/prevention-capa.ts:L958`, `L1213-L1215`; `app/api/prevencion/capa/export/route.ts:L14-L15`
- **Evidencia:** `listCapaActions` hace `Math.min(limit ?? 500, 500)` y la exportación no pagina; `rowLimitApplied = actions.length > 10_000` nunca es verdadero. El permiso es `capa:view`, que incluye `jefe_mantencion`; el Excel trae hallazgos y causa raíz de incidentes.
- **Impacto:** un registro entregado a fiscalización sale incompleto sin señal.
- **Corrección:** paginar hasta 10.000 y marcar el truncado; permiso `prevention:capa:export`.

### [MEDIUM] CAPA-09 — Plazo, prioridad y responsable de una CAPA se cambian sin motivo
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C6
- **Archivo(s) y línea(s):** `lib/services/prevention-capa.ts:L241-L255`, `L565-L612`; `app/(app)/prevencion/capa/[id]/capa-controls.tsx:L155-L163`
- **Evidencia:** `capaUpdateSchema` no tiene `reason`; correr `targetDate` saca la acción de «Vencidas» y la bitácora guarda «Actualización de acción CAPA».
- **Impacto:** vencimientos y prioridades se maquillan sin trazabilidad.
- **Corrección:** `reason` ≥10 al cambiar plazo, prioridad o responsable.

### [MEDIUM] CAPA-10 — Una evidencia CAPA equivocada no se puede retirar ni reemplazar
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C2
- **Archivo(s) y línea(s):** `db/schema/prevention/capa.ts:L170-L184`; `app/(app)/prevencion/capa/[id]/page.tsx:L100-L107`; `lib/services/prevention-capa.ts:L843`; `lib/services/mantencion/work-orders/capa-link.ts:L208-L210`
- **Evidencia:** `status = 'superseded'` sólo lo escribe la anulación de OT de Mantención; no hay acción en Prevención.
- **Impacto:** evidencia errónea sigue sosteniendo verificación y cierre.
- **Corrección:** `supersedeCapaEvidence` con motivo que reevalúe la compuerta.

### [MEDIUM] COO-01 — No se puede adjuntar acta o correo a una visita o coordinación; N°20 queda con evidencia de texto
- **Submódulo:** Visitas y coordinación
- **Criterio:** C7, C8 · PDTP N°20
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/external-engagement-accreditation-connector.ts:L73-L93`, `L164-L169`; `app/(app)/prevencion/documentacion/[id]/document-links-card.tsx:L16-L25`; `lib/services/prevention-documents/links.ts:L30-L47`; `app/(app)/prevencion/coordinacion/engagements-workbench.tsx:L314`; `app/(app)/prevencion/coordinacion/[id]/page.tsx`
- **Evidencia:** la única evidencia real para N°20 es un documento vinculado con `entityType 'external_engagement'`, pero el selector de Documentación no ofrece ese tipo y la ficha de la visita no tiene carga. Fiscalizaciones y visitas OAL se respaldan con `officialReference` (≥3 caracteres).
- **Impacto:** N°20 nunca se auto-aprueba y las fiscalizaciones no guardan su acta.
- **Corrección:** carga del acta en la ficha (`storePreventionEvidence` con claim) o agregar el tipo al selector; exigir evidencia al cerrar fiscalizaciones.

### [MEDIUM] COO-02 — Una visita o coordinación no se puede reabrir, corregir ni anular
- **Submódulo:** Visitas y coordinación
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-external-engagements.ts:L139`; `app/(app)/prevencion/coordinacion/actions.ts:L34-L52`
- **Evidencia:** el mensaje «reábrela para agregar medidas» remite a una acción que no existe; sólo hay crear, agregar medida y cerrar.
- **Impacto:** un registro mal cargado o un N°20 acreditado por error no se corrige ni se revoca.
- **Corrección:** `reopenExternalEngagement` y corrección con motivo y revocación del hecho N°20.

### [MEDIUM] COO-03 — El responsable de una medida prescrita sale de una lista global sin validar la faena
- **Submódulo:** Visitas y coordinación
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/prevention-external-engagements.ts:L318-L326`; `app/(app)/prevencion/coordinacion/page.tsx:L36-L37`; `app/(app)/prevencion/coordinacion/engagements-workbench.tsx:L375-L377`; `lib/services/prevention-capa.ts:L363-L368`
- **Evidencia:** `listEngagementResponsibles` usa `getUserIdsWithPermission("prevention:capa:manage")` global; `createCapaActionWithClient` sólo valida `isActive`.
- **Impacto:** una medida de la faena A queda a cargo de alguien que no ve esa faena.
- **Corrección:** candidatos por `getUserIdsWithPermissionForWorksite` y validación en el servicio.

### Incidentes, Salud y Datos personales

### [MEDIUM] INC-04 — El reloj PDTP de las N°68–78 parte al registrar el incidente, no al conocer el hecho
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C8 · PDTP N°68–78
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L566-L571`, `L756`, `L766-L775`; `lib/services/pdtp-adapters/incident-accreditation-connector.ts:L132`, `L233-L252`; `lib/services/pdtp/obligations.ts:L43-L48`, `L114`
- **Evidencia:** `dueAt = sourceOccurredAt + horas` y `sourceOccurredAt = createdAt`; los carriles legales cuentan desde `knownAt`.
- **Impacto:** un reporte offline sincronizado tarde reinicia los plazos de 3/24/72 h e infla `closed_on_time`.
- **Corrección:** usar `knownAt` (u `occurredAt`) como origen y guardar la fecha de registro aparte.

### [MEDIUM] INC-05 — Las fechas de hitos con valor PDTP y legal vienen del navegador sin tope
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C8, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L237`, `L1647`, `L1681`, `L2129`, `L2133`; `lib/services/pdtp/obligations.ts:L241`, `L313-L314`, `L362`; `app/(app)/prevencion/incidentes/[id]/re20/stages/diat.tsx:L68`, `L100`
- **Evidencia:** `completedAt`, `signedAt` y `sentAt` se aceptan con `validIso` sin cota; `wasLate` se calcula con ese dato. La ejecución queda `submitted` (atenuante).
- **Impacto:** con `investigate` o `notify` se dejan N°68, 69, 70 y 72 «a tiempo».
- **Corrección:** hora de servidor para los hitos, o acotar a `≤ ahora` y `≥ knownAt`, guardando la fecha declarada con motivo.

### [MEDIUM] INC-06 — La evidencia de DIAT, DIEP, avisos a DT/Seremi y reinicio es texto libre
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L238`, `L432`, `L1350`, `L1725-L1735`; `app/(app)/prevencion/incidentes/[id]/incident-workflow-panel.tsx:L290-L295`; `app/(app)/prevencion/incidentes/[id]/re20/stages/diat.tsx:L91`
- **Evidencia:** un folio o «documento de respaldo» de 3 caracteres basta; el cierre sólo exige que no esté vacío. El propio panel admite que la plataforma no guarda el PDF.
- **Impacto:** la autorización de reinicio (Ley 16.744 art. 76) y los avisos legales quedan sin respaldo verificable.
- **Corrección:** adjuntar el comprobante con la infraestructura de anexos cifrados, permitido con `notify` y `authorize_restart`.

### [MEDIUM] INC-07 — Una aprobación de calidad RE-20 no se invalida con ediciones posteriores
- **Submódulo:** Incidentes y accidentes (RE-20)
- **Criterio:** C2, C14
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L1387`, `L2141-L2289`, `L2347-L2376`; `app/(app)/prevencion/incidentes/[id]/re20/use-re20-workspace.ts:L381`; `db/schema/prevention/incidents.ts:L215`
- **Evidencia:** tras aprobar, el expediente sigue editable; una revisión `changes_required` posterior sólo reabre la tarea `definitive_report` y `investigation.status` sigue `completed`. `reopened` no se escribe nunca.
- **Impacto:** se cierra con un informe distinto del aprobado.
- **Corrección:** reabrir la revisión e `investigation` al editar tras la aprobación, o exigir en el cierre que la última aprobación corresponda a la versión actual.

### [MEDIUM] INC-08 — Los carriles fatal/grave vencidos se notifican una sola vez
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C9
- **Archivo(s) y línea(s):** `lib/services/prevention-incident-reminders.ts:L70`, `L95`, `L110`; `db/schema/audit.ts:L170-L181`; `modules/prevention/manifest.ts:L1008-L1012`
- **Evidencia:** para `fatal_dt` y `fatal_seremi` el `dedupeKey` es siempre `…:immediate`, también cuando el carril pasa a `overdue`; los demás carriles usan clave diaria.
- **Impacto:** si el primer aviso se ignora, el aviso atrasado a la DT/Seremi no vuelve a avisar ni escalar.
- **Corrección:** clave por día en `overdue`, también para fatales. Prueba de dos corridas en días distintos.

### [MEDIUM] INC-09 — El buzón del trabajador se corta en 20 sin avisar y lo ve quien sólo reporta
- **Submódulo:** Incidentes y accidentes (reporte público)
- **Criterio:** C3, C14
- **Archivo(s) y línea(s):** `lib/services/prevention-incident-reports.ts:L111-L120`; `app/(app)/prevencion/incidentes/page.tsx:L89`; `app/(app)/prevencion/incidentes/public-reports-panel.tsx:L19`, `L26`, `L38`; `modules/prevention/manifest.ts:L975-L976`, `L983-L984`
- **Evidencia:** el panel muestra los 20 más recientes y el contador es el largo de esa lista. Se muestra a quien tiene `report` o `triage`: jefe_terreno y supervisor_terreno (sólo `report`) ven `reporterName` y la narrativa. La falta de aviso está en TRANS-01.
- **Impacto:** la identidad de quien reportó queda expuesta a la línea de mando, de quien puede temer represalias, y los reportes más allá de 20 no se ven.
- **Corrección:** mostrar el panel sólo con `triage`, paginar y mostrar el total real.

### [MEDIUM] INC-10 — Las personas de un incidente nunca se vinculan a `workers` ni a sexo
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C1, C6
- **Archivo(s) y línea(s):** `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:L172-L184`; `lib/services/prevention-incidents.ts:L712`, `L1082-L1088`, `L1187`; `lib/services/prevention-indicadores.ts:L226`; `lib/prevention/safety-indicators-calc.ts:L333`
- **Evidencia:** ningún componente escribe `workerId` ni `sex` de `prevention_incident_people`; la auditoría de lectura reservada nunca recibe `workerId`.
- **Impacto:** no se puede responder «quién vio los datos de X», la desagregación por sexo queda en «unspecified» y los derechos del titular no encuentran el incidente (PRIV-01).
- **Corrección:** selector de trabajador con alcance al reportar o clasificar y pasar `workerId` a la auditoría.

### [MEDIUM] INC-11 — La cola offline de reportes marca como rechazo permanente cualquier `ok: false`
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C12
- **Archivo(s) y línea(s):** `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:L98-L103`; `lib/auth/can.ts:L88-L94`; `lib/actions/action-error-result.ts`; `app/(app)/prevencion/incidentes/reportar/offline-incident-queue.ts`
- **Evidencia:** `res.ok ? res : { ...res, retriable: false }`, incluidos «módulo inactivo», «no se pudo verificar el estado del módulo» y fallos transitorios de BD.
- **Impacto:** un reporte hecho sin señal, con las 24 h corriendo, queda «rechazado» tras un fallo pasajero.
- **Corrección:** distinguir errores permanentes de transitorios con un código `retriable` en la respuesta.

### [MEDIUM] INC-12 — La pantalla offline RE-20 es pública y muestra los borradores en claro
- **Submódulo:** Incidentes y accidentes (RE-20 offline)
- **Criterio:** C12, C3
- **Archivo(s) y línea(s):** `lib/security/public-paths.ts:L26-L28`; `lib/prevention/re20-offline-drafts.ts:L1-L15`; `app/(public)/prevencion/incidentes/re20-offline/offline-shell.tsx:L12-L16`, `L110-L135`; `app/(app)/prevencion/incidentes/[id]/re20/use-re20-workspace.ts:L436-L452`
- **Evidencia:** IndexedDB sin cifrar y la ruta no exige sesión; muestra incidente, narrativa, lugar, personas, notificaciones y CAPA del último usuario del equipo (sin lo reservado). La purga ocurre al cerrar sesión. Si la expiración la dispara: no verificable estáticamente.
- **Impacto:** cualquiera con el equipo compartido de faena lee casos abiertos sin credenciales.
- **Corrección:** cifrar con clave de sesión o reautenticación local, y purgar al expirar la sesión.

### [MEDIUM] INC-13 — Lesión y sexo del afectado quedan en los datos públicos del RE-20
- **Submódulo:** Incidentes y accidentes (RE-20)
- **Criterio:** C3, C11
- **Archivo(s) y línea(s):** `lib/services/prevention-incident-re20-schema.ts:L177`, `L225-L227`; `app/(app)/prevencion/incidentes/[id]/re20/stages/investigacion/team-section.tsx:L134`; `app/(app)/prevencion/incidentes/[id]/re20/stages/preliminar.tsx:L184`; `app/(print)/prevencion/incidentes/[id]/re20/print/document.tsx:L479`; `app/(app)/prevencion/incidentes/[id]/re20/stages/difusion/model.ts:L66`; `modules/prevention/manifest.ts:L204`, `L216`
- **Evidencia:** `affectedPerson.injurySummary`, `preliminary.injuryDescription` (2.000 caracteres) y `sex` se guardan en el JSON público: los ve cualquier `incidents:view`, salen en el PDF y en el borrador offline. `view_sensitive` dice cubrir «identidad, lesión y evidencia sensible».
- **Impacto:** datos de salud accesibles sin el permiso nominativo ni auditoría.
- **Corrección:** mover esos campos al payload sensible, o declarar la lesión general como operacional y alinear el manifiesto.

### [MEDIUM] SAL-02 — Los ciclos de vida de salud y casos reservados están incompletos
- **Submódulo:** Salud ocupacional, casos reservados y archivos sensibles
- **Criterio:** C1, C2, C9
- **Archivo(s) y línea(s):** `lib/services/prevention-health.ts:L137`; `lib/services/prevention-reserved-cases.ts:L117`; `db/schema/prevention/privacy.ts:L26`, `L28`, `L62`; `lib/services/prevention-privacy-rights.ts:L276`
- **Evidencia:** salud sólo escribe `vigente` (`borrador` y `reemplazado` sin escritor); casos sólo `abierto` (`en_investigacion`, `cerrado`, `archivado` inalcanzables); los miembros se fijan al crear; el índice `valid_until` no tiene consumidor.
- **Impacto:** registros vigentes duplicados y casos que no se cierran ni reasignan.
- **Corrección:** transiciones con motivo e historial, alta de miembros auditada, reemplazo de aptitud y cron de vencimiento.

### [MEDIUM] SAL-03 — El acta RE-28 (salud declarada) se archiva en la biblioteca general sin cifrar
- **Submódulo:** Salud ocupacional / archivos sensibles
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/services/sst-module/evaluation-archive.ts:L113`, `L120-L132`; `lib/services/prevention-sensitive-files.ts:L134`, `L138`, `L200`
- **Evidencia:** el PDF del acta cerrada se guarda con `persistFileOnDisk`; la «relocación cifrada» es manual y requiere un destino que no se puede crear desde la UI (SAL-01); la reubicación no borra ni cifra el origen. Cifrado del volumen: no verificable estáticamente.
- **Impacto:** datos de salud declarados quedan en claro en el almacenamiento general.
- **Corrección:** cifrar el archivo al generarlo y que la reubicación elimine o cifre el origen.

### [MEDIUM] SAL-04 — La llave de cifrado de datos sensibles no admite rotación
- **Submódulo:** Salud ocupacional / Incidentes (cifrado)
- **Criterio:** C14, C7
- **Archivo(s) y línea(s):** `lib/security/prevention-field-encryption.ts:L21-L30`, `L81`, `L97-L99`
- **Evidencia:** una sola llave por entorno y `decrypt*` exige `keyVersion === getKeyVersion()`; no hay llavero ni script de recifrado.
- **Impacto:** cambiar la llave o su versión deja ilegibles declaraciones, casos reservados, salud y anexos.
- **Corrección:** llavero versionado y script idempotente de recifrado con verificación.

### [MEDIUM] PRIV-03 — Una solicitud de derechos se completa con una sola ejecución, sin cubrir el inventario
- **Submódulo:** Datos personales (Ley 21.719)
- **Criterio:** C1, C2
- **Archivo(s) y línea(s):** `lib/services/prevention-privacy-rights.ts:L395`, `L560-L575`; `lib/prevention/privacy-inventory.ts:L116-L119`; `lib/services/prevention-privacy.ts:L103-L120`
- **Evidencia:** basta una ejecución `applied` (`limit(1)`) para completar; `outcome` es siempre `"applied"`; `partially_applied` y `blocked_retention` no tienen escritor.
- **Impacto:** un derecho irreversible queda a medias y figura como cumplido.
- **Corrección:** exigir ejecución o exclusión fundamentada por cada registro del inventario y escribir los resultados parcial y bloqueado.

### [MEDIUM] PRIV-04 — La auditoría de accesos sensibles es modificable, se trunca a 500 filas y se infla con duplicados
- **Submódulo:** Datos personales (Ley 21.719)
- **Criterio:** C6
- **Archivo(s) y línea(s):** `db/migrations/0340_audit_append_only.sql:L25-L33`; `db/schema/prevention/privacy.ts:L105-L107`; `app/(app)/prevencion/privacidad/auditoria/page.tsx:L25-L29`, `L47-L66`; `lib/services/prevention-privacy.ts:L444-L452`; `lib/services/prevention-incidents.ts:L1082`, `L2049`; `app/(app)/prevencion/incidentes/[id]/page.tsx:L80`, `L102`
- **Evidencia:** el trigger append-only cubre sólo `audit_log` y `pdtp_change_log`; `prevention_sensitive_access_audit` acepta UPDATE y DELETE. La pantalla lista 500 filas sin filtros y con el actor como ID crudo. Cada carga de la vista reservada de un incidente escribe dos filas.
- **Impacto:** el registro pierde valor probatorio y el ruido desplaza accesos reales.
- **Corrección:** trigger append-only como en 0340, una fila por sesión y propósito, filtros y paginación.

### [MEDIUM] PRIV-05 — La supresión (borrado físico) no tiene segregación ni confirmación y la rectificación se escribe en JSON
- **Submódulo:** Datos personales (Ley 21.719)
- **Criterio:** C5, C12
- **Archivo(s) y línea(s):** `lib/services/prevention-privacy.ts:L254`; `lib/services/prevention-privacy-rights.ts:L205`; `app/(app)/prevencion/privacidad/solicitudes/[id]/privacy-right-execution-workbench.tsx:L213`, `L217`
- **Evidencia:** quien crea la solicitud puede validar identidad, ejecutar la supresión (`tx.delete` del payload clínico) y completarla; no hay confirmación; rectificación y redacción se escriben como JSON en un `Textarea`.
- **Impacto:** error irreversible sin control cruzado.
- **Corrección:** actor distinto para validar y ejecutar, `ConfirmDialog` en la supresión y formularios por dominio.

### CPHS, CGRD, Emergencias y Estructura por faena

### [MEDIUM] CPHS-02 — El acta cerrada y la revisión por la dirección no se pueden anular ni rectificar
- **Submódulo:** Comités paritarios (CPHS)
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs.ts:L349`, `L414-L433`, `L961`; `lib/services/prevention-cgrd.ts:L847-L923`
- **Evidencia:** un acta cerrada sólo admite `markMinutesSentToManagement`; la revisión cerrada no se anula y su N°9 no se revoca. CGRD sí tiene `annulGrdMeeting` con revocación PDTP.
- **Impacto:** un acta con fecha, asistencia o quórum erróneos queda permanente y alimenta cadencia, calendario y certificación.
- **Corrección:** `annulCommitteeMeeting` y `reopenManagementReview` con motivo ≥10, historial y `recordPdtpFulfillmentRevocation`.

### [MEDIUM] CPHS-03 — Constitución, aviso a la DT, actas y revisión por la dirección sin evidencia verificable
- **Submódulo:** Comités paritarios (CPHS)
- **Criterio:** C7, C8 · PDTP N°9, N°11
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L314`, `L351`; `lib/services/prevention-cphs.ts:L212-L234`, `L681-L701`; `lib/services/prevention-documents/links.ts:L33-L37`; `lib/services/pdtp/integration-evidence.ts:L73`; `lib/validation/prevention-module/cgrd.ts:L18-L25`
- **Evidencia:** N°11 y N°9 llegan `submitted` con un rótulo de texto; el cierre del acta no acepta archivo; `cphs` no es fuente verificable. CGRD sí exige evidencia.
- **Impacto:** quien aprueba N°9 y N°11 no ve ningún archivo.
- **Corrección:** exigir evidencia subida (patrón CGRD con `claimPreventionEvidenceUpload`) en constituir, cerrar acta, cerrar revisión y designar delegado.

### [MEDIUM] CPHS-04 — La N°11 se acredita con un comité sin integrantes y con fecha de constitución futura
- **Submódulo:** Comités paritarios / Estructura preventiva
- **Criterio:** C8 · PDTP N°11
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs.ts:L55-L101`; `lib/services/prevention-cphs-organization-read.ts:L108-L112`; `lib/prevention/cphs-organization.ts:L61-L69`; `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L290-L317`; `lib/validation/prevention-module/cgrd.ts:L21-L33`
- **Evidencia:** `constituteCommittee` dispara la acreditación tras el INSERT, sin integrantes, composición ni aviso a la DT; `constitutedOn` sólo valida formato.
- **Impacto:** la N°11 se cierra con una constitución de papel.
- **Corrección:** acreditar al completar quórum, presidente, secretario y DT; validar `constitutedOn ≤ hoy` (también en CGRD).

### [MEDIUM] CPHS-05 — Las 12 sesiones mensuales obligatorias ignoran la fecha de constitución
- **Submódulo:** Comités paritarios (programa y certificación)
- **Criterio:** C14, C9
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs-program.ts:L158-L183`, `L194-L224`; `lib/prevention/cphs-program.ts:L97-L116`; `lib/services/prevention-cphs-reminders.ts:L170-L193`; `lib/prevention/committee-session-calendar.ts:L140-L147`; `lib/services/prevention-cphs-certification.ts:L141`; `lib/prevention/cphs-certification.ts:L162`
- **Evidencia:** `ensureMonthlySessionActivities` genera enero a diciembre; un comité constituido en septiembre nace con 8 sesiones «atrasadas», 8 avisos mensuales y un requisito Bronce imposible. El calendario sí parte en la constitución.
- **Impacto:** ruido y un % del comité falso; la única salida es cancelar cada sesión.
- **Corrección:** generar desde el mes de constitución o activación y contar la certificación desde ahí.

### [MEDIUM] CPHS-06 — La sesión mensual obligatoria se marca hecha sin acta y una extraordinaria suple a la ordinaria
- **Submódulo:** Comités paritarios (programa)
- **Criterio:** C7, C14
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs-program.ts:L169`, `L369-L412`; `app/(app)/prevencion/cphs/[committeeId]/programa/program-panel.tsx:L441-L451`, `L487-L494`; `lib/services/prevention-cphs.ts:L864-L886`; `lib/prevention/committee-session-calendar.ts:L98`
- **Evidencia:** con una nota ≥10 se completa la sesión de cualquier mes sin acta; la evidencia es texto; una sesión extraordinaria completa la ordinaria del mes.
- **Impacto:** el cumplimiento del comité se cubre sin sesionar.
- **Corrección:** las sesiones obligatorias sólo se completan con acta ordinaria cerrada; archivo con checksum para el resto.

### [MEDIUM] CPHS-07 — El comité y sus integrantes no se pueden corregir ni renovar
- **Submódulo:** Comités paritarios (CPHS)
- **Criterio:** C2, C1
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs.ts:L55-L65`, `L169-L178`, `L224-L228`, `L254-L260`, `L301-L320`, `L489-L545`, `L1028-L1033`; `db/schema/prevention/cphs.ts:L240`; `lib/services/prevention-cphs-reminders.ts:L141`
- **Evidencia:** no hay edición de cargo, fuero, fecha de elección ni mandato; el reemplazo fija `hasFuero: false`; un mandato vencido es terminal y reconstituir crea un comité vacío; las comisiones no dan de baja.
- **Impacto:** datos erróneos permanentes en la certificación (`fuero_declared`, `roles_assigned`).
- **Corrección:** `updateCommitteeMember`, `promoteSubstitute`, `renewCommitteeMandate` y baja de comisión, con historial.

### [MEDIUM] CPHS-08 — La capacitación obligatoria de los integrantes del comité sólo se declara a mano
- **Submódulo:** Comités paritarios (certificación)
- **Criterio:** C1, C7
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/catalog-activities-2026.ts:L106`; `lib/prevention/cphs-certification.ts:L194-L205`, `L248-L252`; `lib/services/prevention-cphs-certification.ts:L455-L474`
- **Evidencia:** N°12 se retiró del PDTP «al programa del CPHS», pero ese programa no mide cursos por persona y Capacitación no sabe quién integra el comité; la certificación acepta texto de 3 caracteres.
- **Impacto:** los cursos de 8 h / 20 h del DS 44 quedan sin vía nominativa.
- **Corrección:** vincular integrantes con ocurrencias de capacitación o exigir archivo verificable.

### [MEDIUM] CGRD-01 — El mandato del comité de gestión de riesgos de desastres nunca vence
- **Submódulo:** Gestión de riesgos de desastres (CGRD)
- **Criterio:** C1, C9 · PDTP N°79
- **Archivo(s) y línea(s):** `db/schema/prevention/cgrd.ts:L27`, `L37`; `lib/prevention/cgrd.ts:L8`, `L52-L56`; `lib/services/prevention-cgrd.ts:L105-L127`, `L626`; `lib/services/prevention-cphs-reminders.ts`; `app/(app)/prevencion/cgrd/cgrd-workbench.tsx:L319`
- **Evidencia:** `expired` no tiene escritor ni cron; `satisfied` ignora `mandate_ends_on`. Producción: el único CGRD sigue `active` con mandato vencido el 2026-10-27.
- **Impacto:** un CGRD vencido sigue vigente y mantiene la N°79 acreditada.
- **Corrección:** `expireLapsedGrdCommittees` con historial y revocación, y avisos de renovación en `prevention-cphs-alerts`.

### [MEDIUM] CGRD-02 — N°82 «Mapa de riesgos» sigue como constancia manual aunque el mapa existe en CGRD
- **Submódulo:** Gestión de riesgos de desastres (mapa de riesgos)
- **Criterio:** C8 (doble registro) · PDTP N°82
- **Archivo(s) y línea(s):** `scripts/apply-pdtp-2026-mechanisms.ts:L166-L185`; `lib/services/prevention-risk-map.ts:L1-L12`, `L75-L100`, `L127-L158`; `scripts/apply-pdtp-2026-demand-slas.ts:L241-L243`; `lib/services/prevention-cphs-certification.ts:L235-L243`
- **Evidencia:** el plano con marcadores se elabora en `/prevencion/cgrd/mapa` sin conector; N°82 se cierra por Constancias con otra evidencia. La certificación del comité sí lee el mapa automáticamente.
- **Impacto:** PRF y admin_contrato cargan lo mismo dos veces o dejan N°82 sin acreditar.
- **Corrección:** conector al guardar plano y marcadores y pasar N°82 a `enganche` con destino `/prevencion/cgrd/mapa`.

### [MEDIUM] CGRD-03 — La matriz GRD no se enlaza con el plan de emergencia ni exige las amenazas obligatorias
- **Submódulo:** CGRD / Plan de emergencia
- **Criterio:** C1, C14 · PDTP N°80, N°83
- **Archivo(s) y línea(s):** `lib/services/prevention-cgrd.ts:L458-L481` (`L472`), `L525-L526`; `app/(app)/prevencion/cgrd/cgrd-workbench.tsx:L555`; `lib/services/prevention-emergency.ts:L404-L421`; `lib/prevention/emergency.ts:L136-L145`; `lib/prevention/emergency-threats.ts:L11-L13`
- **Evidencia:** `emergencyScenarioId` se guarda sin validar faena y la UI nunca lo envía; publicar exige ≥1 amenaza y aprobar el plan ≥1 escenario; nada verifica las cinco amenazas mínimas del DO-41.
- **Impacto:** N°80 y N°83 se acreditan con una amenaza o un escenario.
- **Corrección:** selector de escenario al crear la amenaza y chequeo de cobertura de amenazas obligatorias (o motivo de no aplicabilidad).

### [MEDIUM] EME-02 — La evidencia de simulacros no se abre, no se anula y un reintento la duplica
- **Submódulo:** Plan de emergencia y simulacros
- **Criterio:** C7, C2, C12
- **Archivo(s) y línea(s):** `app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:L823-L851`; `lib/services/prevention-emergency.ts:L907-L912`, `L1002`; `db/schema/prevention/emergency.ts:L337-L338`; `lib/services/pdtp/evidence-href.ts:L41-L45`
- **Evidencia:** los archivos se suben antes de completar y no se limpian si falla; el PDTP referencia `activeEvidence[0]` (el más antiguo); `replaced`/`annulled` sin escritor; el prefijo no está en `MODULE_DOWNLOAD_ROUTES`.
- **Impacto:** nadie ve la evidencia que sustenta N°84 y no se retira un archivo equivocado.
- **Corrección:** lista con descarga y anulación, subir en la misma operación, usar la evidencia más reciente y agregar el prefijo.

### [MEDIUM] EME-03 — Escenarios, roles y contactos del plan sólo se agregan, no se corrigen ni se quitan
- **Submódulo:** Plan de emergencia y simulacros
- **Criterio:** C2
- **Archivo(s) y línea(s):** `lib/services/prevention-emergency.ts:L192-L201`, `L211-L268`, `L374-L391`, `L545-L567`
- **Evidencia:** sólo hay INSERT; un plan aprobado queda congelado y archivarlo exige `emergency:approve`; no existe clonado.
- **Impacto:** planes con teléfonos o titulares erróneos, o reescritura completa cada año.
- **Corrección:** editar y quitar en borrador con historial y `cloneEmergencyPlan` al archivar.

### [MEDIUM] EME-04 — No hay cron de emergencias: extintores por vencer, simulacros vencidos y planes sin aprobar no avisan
- **Submódulo:** Plan de emergencia y simulacros
- **Criterio:** C9
- **Archivo(s) y línea(s):** `lib/services/prevention-attention.ts:L449-L529`; `scripts/cron-runner.mjs`; `lib/cron-cadence.ts:L10-L30`; `lib/services/prevention-emergency.ts:L1335-L1364`
- **Evidencia:** los vencimientos sólo aparecen en el panel de la home; no hay job de emergencias en el runner ni en la cadencia.
- **Impacto:** extintores vencidos y planes en borrador sin que Prevención lo sepa.
- **Corrección:** job diario `prevention-emergency-alerts` registrado en el contrato, el runner, docker-compose y la cadencia.

### [MEDIUM] EME-06 — Un simulacro o acta de hoy puede cumplir la casilla de un mes futuro, sin control de concurrencia
- **Submódulo:** Plan de emergencia y simulacros / CGRD
- **Criterio:** C8, C14 · PDTP N°81, N°84
- **Archivo(s) y línea(s):** `lib/services/prevention-emergency.ts:L958-L983`; `lib/services/prevention-cgrd.ts:L651-L672`; `app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:L945-L955`; `lib/services/pdtp/accreditation.ts:L294-L330`
- **Evidencia:** la celda acreditada es la de la casilla, no la del hecho; el UPDATE no lleva `status`/`version` en el WHERE; el motor no rechaza `plannedPeriod` futuro. Misma causa que ALC-01.
- **Impacto:** adelanto del % PDTP y posible doble conteo concurrente.
- **Corrección:** exigir `slot.scheduledMonth ≤ mes del hecho` y `WHERE status <> 'completed'` verificando el resultado; guarda de futuro en el motor (ALC-01).

### Higiene y Registro documental

### [MEDIUM] HIG-03 — En Higiene no se puede corregir ni anular nada de lo registrado
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C1, C2
- **Archivo(s) y línea(s):** `db/schema/prevention/hygiene.ts:L34`, `L55`, `L116`, `L122`, `L239`, `L257`; `lib/services/prevention-hygiene.ts:L99-L107`, `L307-L313`, `L466-L476`; `lib/prevention/hygiene.ts:L126`
- **Evidencia:** ningún UPDATE o DELETE toca agentes, `isActive` de GES, estado de programa, estado de evidencia ni mediciones; los estados `suspended`, `closed`, `replaced` y `annulled` no tienen escritor. Una medición mal digitada fija `surveillanceRequired = true`.
- **Impacto:** datos erróneos permanentes.
- **Corrección:** anular medición, reemplazar evidencia, editar agente, suspender/cerrar programa, desactivar GES y reabrir casilla, con motivo e historial.

### [MEDIUM] HIG-04 — El informe de laboratorio no se reclama y no se puede abrir desde Higiene
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/services/prevention-hygiene.ts:L26`, `L212-L239`, `L414-L421`; `lib/services/prevention-evidence-upload.ts:L100-L110`, `L124-L149`; `lib/services/prevention-campaigns.ts:L168`; `lib/services/prevention-cgrd.ts:L156`; `lib/services/pdtp/evidence-href.ts:L36`
- **Evidencia:** Higiene valida la ruta pero no llama a `claimPreventionEvidenceUpload`; cualquier archivo de `hygiene-evidence/` es aceptable si se conoce el nombre. La tabla de mediciones no enlaza el informe.
- **Impacto:** el informe no queda ligado a quien lo subió ni a la faena.
- **Corrección:** reclamar la subida en `recordExposureMeasurement` y enlazar «Informe» en la tabla.

### [MEDIUM] HIG-05 — Las fechas del hecho en Higiene no se validan y deciden la celda del PDTP
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C14, C8 · PDTP N°45–50
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/hygiene.ts:L22`, `L33`, `L37-L40`; `lib/services/prevention-hygiene.ts:L168`, `L430`, `L583`, `L777`, `L1144`; `lib/services/pdtp-adapters/hygiene-accreditation-connector.ts:L75`
- **Evidencia:** `measuredOn`, `attendedOn`, `lastAssessedOn`, `joinedOn` y `startingOn` sólo validan formato: aceptan `2026-13-45` y fechas futuras, y fijan el `occurredAt` de la acreditación.
- **Impacto:** con `measure` o `assess` se acreditan celdas pasadas o futuras sin hecho real.
- **Corrección:** schema `plainDate` común (fecha válida ≤ `todayInChile()`).

### [MEDIUM] HIG-06 — N°46–49 se acreditan con un pronunciamiento de texto que se puede re-guardar
- **Submódulo:** Higiene y vigilancia (protocolos MINSAL)
- **Criterio:** C7, C8 · PDTP N°46–49
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/hygiene.ts:L15-L27`; `lib/services/prevention-hygiene.ts:L1125-L1217`; `lib/services/pdtp-adapters/hygiene-accreditation-connector.ts:L178-L231` (`L220`)
- **Evidencia:** el pronunciamiento lleva sólo `justification`; cada guardado sube la versión y crea una ocurrencia nueva con `evidenceRef` textual.
- **Impacto:** re-guardar llena celdas sin estudio de la mutual.
- **Corrección:** exigir archivo para `applicable`/`not_applicable` y registrar la etapa del protocolo en vez de re-guardar.

### [MEDIUM] HIG-07 — La N°45 se auto-aprueba por quien registra la medición
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C5, C8 · PDTP N°45
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/hygiene-accreditation-connector.ts:L93-L165` (`L151`); `lib/services/pdtp/accreditation.ts:L541-L551`, `L618-L622`; `lib/services/pdtp/integration-evidence.ts:L113-L123`
- **Evidencia:** `higiene` está en `AUTO_APPROVE_SOURCE_TYPES_WITH_REAL_EVIDENCE`; la verificación sólo comprueba que el archivo exista con el mismo sha256 y faena, y esa fila la crea el propio registro.
- **Impacto:** PRF o administrador dejan la N°45 aprobada en un solo acto con cualquier PDF.
- **Corrección:** dejar la N°45 `submitted` o exigir un `assess` distinto del registrante.

### [MEDIUM] DOC-02 — La etapa de revisión documental no está segregada del autor
- **Submódulo:** Registro documental
- **Criterio:** C5
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/workflow.ts:L197-L240`; `lib/services/prevention-signing.ts:L6-L8`
- **Evidencia:** `markDocumentVersionReviewed` y `observeDocumentVersion` no llevan `preventUploader`; sólo `approveDocumentVersion` lo tiene. Revisar repetidas veces pisa `reviewedBy`.
- **Impacto:** el ciclo efectivo es de dos personas (autor-revisor y aprobador), no tres.
- **Corrección:** `preventUploader` en revisar y observar, y bloquear la re-revisión.

### [MEDIUM] DOC-03 — El acuse de la dotación sin cuenta sólo se resuelve con una exención masiva irreversible de 3 caracteres
- **Submódulo:** Registro documental
- **Criterio:** C2, C6, C7 · PDTP N°18
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/distribution.ts:L201`, `L275`, `L350-L490` (`L355`, `L419`); `db/schema/prevention/library.ts:L243-L248`; `lib/validation/reason-thresholds.ts:L23`; `lib/services/pdtp-adapters/riohs-rollout-connector.ts:L17-L19`
- **Evidencia:** el acuse exige cuenta; para cerrar la N°18 se eximen hasta 200 personas con un motivo de 3 caracteres, sin artefacto; `exento` es terminal.
- **Impacto:** la N°18 queda «completa» sin prueba de entrega.
- **Corrección:** motivo ≥ `REASON_MIN_LENGTH`, acuse en papel con archivo y «revertir exención».

### [MEDIUM] DOC-04 — Un destinatario de un documento restringido o sensible no puede abrirlo ni acusarlo
- **Submódulo:** Registro documental
- **Criterio:** C1, C4
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/distribution.ts:L97-L100`, `L253`; `lib/services/prevention-documents/utils.ts:L116-L130`, `L158-L172`; `app/api/prevencion/documentacion/[id]/route.ts:L50-L52`; `modules/prevention/manifest.ts:L799`, `L817-L818`, `L831-L832`
- **Evidencia:** leer y acusar exigen `manage_restricted`/`manage_sensitive`, permisos de gestión que sólo tienen prevencionista, jefa_chome y administrador.
- **Impacto:** la distribución de documentos confidenciales sólo funciona entre jefaturas.
- **Corrección:** separar lectura de gestión o permitir leer y acusar el documento asignado a uno mismo.

### [MEDIUM] DOC-05 — La bitácora del expediente documental se trunca a 200 filas y las vistas desplazan al flujo de aprobación
- **Submódulo:** Registro documental
- **Criterio:** C6
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/search.ts:L52`, `L203-L205`; `app/api/prevencion/documentacion/[id]/route.ts:L76-L77`; `app/(app)/prevencion/documentacion/[id]/document-detail-view.tsx:L87-L91`; `app/api/prevencion/documentacion/[id]/expediente/route.ts:L25-L30`, `L107-L114`
- **Evidencia:** cada apertura del detalle inserta una fila `view`; `getDocumentBundle` corta en 200 y el Excel del expediente usa ese bundle.
- **Impacto:** en documentos consultados, la creación y aprobación desaparecen del expediente.
- **Corrección:** excluir `view`/`download` del bundle y traer todo el flujo sin límite para el expediente.

### [LOW] DOC-06 — El recordatorio de acuse genera uno o dos correos por cada destinatario sin cuenta hacia los gestores
- **Submódulo:** Registro documental
- **Criterio:** C9, C14
- **Archivo(s) y línea(s):** `lib/services/prevention-document-ack-reminders.ts:L76-L112`; `lib/services/prevention-documents/distribution.ts:L196-L215`; `lib/services/notification-create.ts:L113-L193`
- **Evidencia:** con `userId` nulo, los destinatarios caen a `managers` y se crea una notificación con correo por asignación, más el escalamiento. Producción: 5 notificaciones de acuse en los últimos 30 días; el volumen crecerá con la distribución a dotación.
- **Impacto:** cientos de correos repetidos a prevencionistas.
- **Corrección:** agrupar por documento, versión y faena; no recordar a exentos ni a quien no tiene cuenta.

### [MEDIUM] DOC-07 — Los documentos por vencer no avisan y la cola compara contra un estado que nunca se escribe
- **Submódulo:** Registro documental / Mis pendientes
- **Criterio:** C9, C1
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/utils.ts:L28`, `L219-L228`; `lib/services/operational-work-queue.ts:L1278-L1279`, `L1288`
- **Evidencia:** `vencido` es sólo derivado; la cola compara `status = 'vencido'`; `EXPIRY_ALERT_THRESHOLDS` no tiene consumidor.
- **Impacto:** documentos con vigencia caducan sin aviso y con prioridad normal.
- **Corrección:** usar `expiresAt < hoy` en la cola y crear el barrido 30/15/7 días en el contrato de crons.

### [LOW] DOC-08 — Las carpetas raíz por sujeto no tienen paso de despliegue
- **Submódulo:** Registro documental
- **Criterio:** C10
- **Archivo(s) y línea(s):** `package.json:L53`; `scripts/seed-document-root-folders.ts:L1-L30`; `docker-compose.yml:L553`, `L817-L832`; `Dockerfile:L144`, `L673`; `scripts/deploy-prod.sh:L566`
- **Evidencia:** la taxonomía se siembra en el deploy; las carpetas raíz sólo con `npm run` local, sin `.mjs`, servicio ni paso en `deploy-prod.sh`. Producción: las 8 carpetas raíz ya existen; el defecto sólo afecta a ambientes nuevos.
- **Impacto:** en una base nueva la biblioteca queda sin estructura.
- **Corrección:** one-shot idempotente en la imagen, llamado desde el deploy.

### Gestión del cambio

### [MEDIUM] GDC-01 — La gestión del cambio quedó sin vía funcional tras retirar el módulo
- **Submódulo:** Gestión del cambio
- **Criterio:** C1
- **Archivo(s) y línea(s):** `db/schema/prevention/change.ts:L7-L14`, `L19-L89`; `lib/auth/bootstrap.ts:L25-L30`; `lib/prevention/capa.ts:L76-L78`; `lib/sst/definitions/auditoria-sgsst-sections.ts:L139`
- **Evidencia:** servicio, acciones, UI y permisos `prevention:change:*` se retiraron (commit `cfe3a9256`); las tablas siguen sin lector ni escritor. Sólo queda el ítem `control_cambio` de la Auditoría SGSST. Ninguna actividad PDTP 2026 depende de esto.
- **Impacto:** la plataforma audita el requisito pero no permite registrar un cambio, sus evaluaciones ni su aprobación.
- **Corrección:** decisión de Prevención: restaurar un registro mínimo con aprobación segregada, o respaldarlo como tipo documental y reformular `control_cambio`.

### Inicio, Evaluaciones SST, PPA y transversales

### [MEDIUM] HOME-01 — «Atención requerida» del Inicio omite casi todos los pendientes de Prevención
- **Submódulo:** Inicio de Prevención
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/prevention-attention.ts:L29`, `L140-L142`; `app/(app)/prevencion/prevention-home.tsx:L35-L52`
- **Evidencia:** el PPA se consulta sólo en `detenido`/`en_correccion` (excluye `pendiente_verificacion`); no hay incidentes, permisos, documentos, CAPA por verificar o cerrar ni aprobaciones PDTP.
- **Impacto:** jefa_chome y prevencionistas no ven en el Inicio lo que sólo ellos pueden destrabar.
- **Corrección:** agregar esos kinds, idealmente reutilizando `operationalSourceBranches`.

### [MEDIUM] TRANS-02 — Tipos de pendiente de Prevención sin fila en «Mis pendientes»
- **Submódulo:** Transversal (Mis pendientes)
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/operational-work-queue.ts:L972-L1503`; `lib/services/work-queue-eligibility.ts:L49-L69`; `lib/services/pdtp/reminders.ts:L476`
- **Evidencia:** la cola cubre actividades y obligaciones PDTP, acción PDTP, CAPA abierta, inspección, documento, PPA, seguimiento SST, CPHS y MIPER. Faltan, además de lo listado en TRANS-01, PDTP-03 y CAPA-06: permisos de trabajo por verificar, aprobar o activar; actas SST borrador y semanas de acompañamiento; PPA `autorizado`; plantillas de inspección por aprobar; aplicabilidad legal por aprobar; planes de emergencia en borrador; acuses documentales.
- **Impacto:** los roles con firma segregada dependen de entrar a cada módulo o de un aviso semanal.
- **Corrección:** una rama por tipo en `operationalSourceBranches`, con `WorkQueueSource`, permiso de acción y prueba de elegibilidad.

### [MEDIUM] TRANS-04 — La CAPA nacida de un PPA aparece duplicada en la cola y apunta a una ficha sin controles
- **Submódulo:** Transversal (Mis pendientes) / PPA
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/operational-work-queue.ts:L1224-L1236`, `L1291-L1317`; `app/(app)/prevencion/capa/[id]/capa-controls.tsx:L177-L198`; `lib/services/ppa-module/reportes.ts:L124`
- **Evidencia:** la rama `capa` no excluye `source_type = 'ppa'`; la ficha CAPA oculta los controles de esa CAPA («se gestionan desde su PPA»). La prueba de duplicados cubre sólo el origen `pdtp`.
- **Impacto:** conteo inflado y una acción que lleva a una pantalla sin salida.
- **Corrección:** excluir `ppa` en la rama `capa` o dirigir el enlace al PPA; ampliar la prueba.

### [MEDIUM] TRANS-05 — La cola de documentos no ve las versiones nuevas de documentos vigentes
- **Submódulo:** Transversal (Mis pendientes) / Registro documental
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/operational-work-queue.ts:L1272-L1289`; `lib/services/prevention-documents/workflow.ts:L152`; `lib/services/work-queue-eligibility.ts:L64`
- **Evidencia:** `transitionVersion` actualiza `sst_documents.status` sólo si no hay versión vigente; la cola filtra por el estado del documento. `aprobado` no está en la lista y `docs:approve`/`docs:publish` solos no abren la rama.
- **Impacto:** revisores, aprobadores y publicadores de actualizaciones (RIOHS, procedimientos) no reciben fila.
- **Corrección:** basar la rama en `sst_document_versions.status` con permiso por estado.

### [MEDIUM] TRANS-07 — La cola y el PDTP ignoran los interruptores de módulo, y los crons de un módulo apagado fallan contra el runner
- **Submódulo:** Transversal (activación de módulos)
- **Criterio:** C3, C8, C9
- **Archivo(s) y línea(s):** `lib/services/operational-work-queue.ts`; `app/(app)/pendientes/page.tsx`; `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L182-L186`; `proxy.ts:L52-L66`, `L101-L113`; `scripts/cron-runner.mjs:L327-L335`
- **Evidencia:** el proxy redirige a `/modulo-inactivo` los href de un submódulo apagado, pero la cola sigue emitiéndolos (el Inicio sí filtra con `routeIsEnabled`). Con un submódulo apagado el proxy responde 503 a su cron y el runner sale con `DTE_CRON_RUNNER_CONTRACT`. Las actividades PDTP de un módulo apagado siguen exigidas. Producción: hoy no hay ningún módulo ni submódulo apagado (`system_settings`), así que el defecto es latente.
- **Impacto:** alertas hacia pantallas bloqueadas y caída del % PDTP por un apagado deliberado.
- **Corrección:** filtrar la cola por `routeIsEnabled`, decidir si el PDTP excluye actividades de módulos apagados y tratar el 503 de módulo inactivo como `disabled`.

### [MEDIUM] SST-02 — Un acta SST cerrada no se puede anular ni corregir
- **Submódulo:** Evaluaciones SST
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `lib/services/sst-module/evaluations.ts:L38`, `L357`; `db/schema/sst.ts:L9-L30`; `lib/services/sst-module/helpers.ts:L11`
- **Evidencia:** el error de borrado remite a «un flujo de anulación auditada» que no existe; `sst_evaluation_visits` tiene columnas de cierre y reapertura que nadie escribe.
- **Impacto:** un acta cerrada con trabajador o resultado erróneo no se invalida y su acreditación N°15/52 queda viva.
- **Corrección:** «Anular acta» con permiso propio, motivo y revocación de la acreditación.

### [MEDIUM] SST-03 — `conductor_lider` recibe RUT, resultados y observaciones de todas las evaluaciones de su faena
- **Submódulo:** Evaluaciones SST / ficha del trabajador
- **Criterio:** C3
- **Archivo(s) y línea(s):** `app/(app)/prevencion/evaluations-page.tsx:L16`, `L24`; `app/(app)/prevencion/evaluation-list.tsx:L96-L135`; `app/(app)/prevencion/trabajador/[workerId]/page.tsx:L70`, `L118-L120`; `app/(app)/prevencion/[id]/page.tsx:L36-L45`, `L97-L103`; `modules/sst/manifest.ts:L29`, `L59`
- **Evidencia:** las tres pantallas aceptan `sst:view` o `sst:evaluate_acompanamiento`; la lista y el detalle envían al cliente RUT, resultado, restricciones, observaciones y respuestas completas. `conductor_lider` sólo tiene `evaluate_acompanamiento` (producción: 1 usuario activo con ese rol).
- **Impacto:** un conductor líder ve el resultado de habilitación de todos los evaluados de su faena.
- **Corrección:** sin `sst:view`, devolver sólo lo propio y recortar los props en el servidor.

### [MEDIUM] SST-04 — El bloqueo y el cierre de la semana de acompañamiento sólo se aplican en el navegador
- **Submódulo:** Evaluaciones SST
- **Criterio:** C2, C14
- **Archivo(s) y línea(s):** `lib/services/sst-module/weekly.ts:L13-L26`; `lib/services/sst-module/responses.ts:L10-L33`; `app/(app)/prevencion/actions/responses.ts:L35-L44`; `app/(app)/prevencion/[id]/evaluation-detail/use-evaluation-navigation.ts:L52-L67`
- **Evidencia:** `saveResponses` no mira el estado de la semana ni la fecha de desbloqueo; `markWeekCompleted` no exige respuestas; con `sst:create` se omite `writableSectionIds`.
- **Impacto:** se reescriben semanas completadas y se marcan semanas sin evaluar.
- **Corrección:** validar estado, fecha y respuestas en el servicio y aplicar siempre `writableSectionIds`.

### [MEDIUM] SST-05 — El conductor líder no recibe aviso ni fila por sus semanas y la alerta de mora se envía una sola vez
- **Submódulo:** Evaluaciones SST / cron `sst-weekly-alerts`
- **Criterio:** C1, C9
- **Archivo(s) y línea(s):** `lib/services/sst-alerts.ts:L60`, `L91-L96`, `L104`, `L125`; `lib/services/sst-module/evaluations.ts:L78-L96`; `lib/services/work-queue-eligibility.ts:L69`
- **Evidencia:** no hay notificación al desbloquear; la alerta a los 3 días va a IDs fijos de rol y no al evaluador; `alertSentAt` se marca después de enviar, sin `dedupeKey`, y no hay reiteración.
- **Impacto:** el evaluador en terreno no sabe que le toca.
- **Corrección:** notificar al conductor líder, rama de cola con `sst:evaluate_acompanamiento`, `dedupeKey` y recordatorio posterior.

### [MEDIUM] SST-06 — Las evaluaciones SST «en terreno» no tienen modo sin conexión y el autosave sobreescribe con vacíos
- **Submódulo:** Evaluaciones SST
- **Criterio:** C12
- **Archivo(s) y línea(s):** `app/(app)/prevencion/[id]/evaluation-detail/use-checklist-responses.ts:L29-L79`; `modules/sst/manifest.ts:L28`
- **Evidencia:** el autosave llama a una Server Action sin cola local ni reintento; envía todos los ítems editables, también los vacíos.
- **Impacto:** se pierde el trabajo sin señal y dos pestañas se pisan con `null`.
- **Corrección:** cola offline como en PPA y enviar sólo los ítems modificados.

### [MEDIUM] PPA-01 — La página pública `/ppa` entrega a cualquier visitante los permisos de trabajo vigentes de todas las faenas
- **Submódulo:** Para, Piensa y Actúa (PPA)
- **Criterio:** C3
- **Archivo(s) y línea(s):** `app/(public)/ppa/page.tsx:L44-L53`; `lib/services/ppa-module/evaluaciones.ts:L347-L361`
- **Evidencia:** `listActiveWorkPermitsForPublicForm` selecciona id, código, descripción y faena de todos los permisos `active` y se llama antes de verificar el enlace acreditado; el resultado viaja al cliente.
- **Impacto:** descripciones de tareas de alto riesgo de todas las faenas expuestas a personas sin sesión.
- **Corrección:** listar sólo los permisos de la faena acreditada, o servirlos tras identificar al trabajador.

### [MEDIUM] PPA-02 — El Excel de PPA excluye el último día del rango
- **Submódulo:** Para, Piensa y Actúa (PPA)
- **Criterio:** C11, C14
- **Archivo(s) y línea(s):** `app/api/prevencion/ppa/export/route.ts:L29-L37`; `lib/validation/ppa.ts:L199-L200`; `lib/services/ppa-module/calculos.ts:L31-L32`; `lib/services/ppa-module/reportes.ts:L421-L424`, `L452-L453`
- **Evidencia:** `dateTo` (`YYYY-MM-DD`) va directo a `lte(createdAt, dateTo)`, que compara contra el inicio del día; las fechas se formatean con `toLocaleString("es-CL")` sin zona.
- **Impacto:** el Excel de un período pierde los PPA del último día.
- **Corrección:** convertir `dateTo` a fin de día de Chile y usar `formatDateTime`.

### [MEDIUM] PPA-03 — El panel PPA ofrece foto y documento que siempre se rechazan, y una URL cualquiera habilita la verificación
- **Submódulo:** Para, Piensa y Actúa (PPA)
- **Criterio:** C7, C12
- **Archivo(s) y línea(s):** `app/(app)/prevencion/ppa/[id]/ppa-workflow-panel.tsx:L63-L77`, `L186-L212`; `app/(app)/prevencion/ppa/actions.ts:L178-L186`; `lib/validation/evidence-contract.ts:L22-L30`; `app/(app)/prevencion/ppa/[id]/page.tsx:L238`, `L260`
- **Evidencia:** el panel no sube archivos; foto y documento exigen ruta y checksum y siempre fallan; un `url` cualquiera cuenta y basta para declarar controles implementados.
- **Impacto:** el reinicio de una tarea detenida se sostiene en un enlace.
- **Corrección:** subida en el panel (reutilizar `/api/prevencion/capa/evidence`) y no aceptar `url` como evidencia suficiente.

### [MEDIUM] PPA-04 — Tras la revisión inicial, el PPA avanza sin avisos y `autorizado` no entra a la cola
- **Submódulo:** Para, Piensa y Actúa (PPA)
- **Criterio:** C1, C9
- **Archivo(s) y línea(s):** `lib/services/ppa-module/reportes.ts:L75-L379`; `lib/services/ppa-module/evaluaciones.ts:L211-L229`; `lib/services/operational-work-queue.ts:L1317`; `lib/services/work-queue-eligibility.ts:L67`
- **Evidencia:** sólo se avisa al detener el trabajo; declarar controles, verificar y autorizar no notifican; no hay cron de PPA; la cola excluye `autorizado`.
- **Impacto:** un trabajo detenido espera días y los autorizados no llegan a cerrarse.
- **Corrección:** notificar al siguiente rol en cada transición, incluir `autorizado` para `ppa:close` y cron de recordatorio.

---

## Low

### PDTP y Constancias

### [LOW] PDTP-07 — `sign_legal` activa el programa sin exigir `prevention:pdtp:activate` y las advertencias posteriores se pierden
- **Submódulo:** PDTP
- **Criterio:** C3, C4
- **Archivo(s) y línea(s):** `app/(app)/prevencion/pdtp/actions/program-lifecycle.ts:L49-L76` (`L57`), `L108-L110`, `L132-L144`; `lib/services/pdtp/lifecycle.ts:L556-L592`
- **Evidencia:** tras la última aprobación se llama a `activatePdtpProgram` con el firmante, sin comprobar `activate`, y se ignoran las `postActivationWarnings`.
- **Impacto:** si se separan los permisos en `/admin/roles`, la separación no se cumple; el firmante no ve las advertencias.
- **Corrección:** exigir `activate` o documentar que va junto con `sign_legal`; devolver las advertencias.

### [LOW] PDTP-08 — `prevention:pdtp:export` sólo protege el Excel de cierres
- **Submódulo:** PDTP
- **Criterio:** C3, C11
- **Archivo(s) y línea(s):** `app/api/prevencion/pdtp/cierres/[closureId]/export/route.ts:L57-L58`; `app/api/prevencion/pdtp/export/route.ts:L49`; `app/api/prevencion/pdtp/expediente-auditor/route.ts:L53`; `app/api/prevencion/pdtp/reporte-gestion/route.ts:L76`; `modules/prevention/manifest.ts:L132`, `L258-L260`, `L1275-L1277`
- **Evidencia:** RE-36, el expediente del auditor y el reporte de gestión se exportan con `view` (incluido `cphs`); todas respetan la faena.
- **Impacto:** el opt-in de exportación se elude por otra ruta, sin fuga entre faenas.
- **Corrección:** aplicar `pdtp:export` a las cuatro rutas o ajustar la descripción del permiso.

### [LOW] PDTP-09 — El cron semanal del PDTP no aísla sus pasos
- **Submódulo:** PDTP
- **Criterio:** C9, C14
- **Archivo(s) y línea(s):** `app/api/cron/pdtp-weekly-reminders/route.ts:L39-L56`; `app/api/cron/pdtp-daily-reconcile/route.ts:L32-L45`
- **Evidencia:** seis `await` en un solo `try`; si falla el primero, no corren los demás esa semana. El cron diario sí aísla.
- **Impacto:** avisos de la semana perdidos por una falla puntual.
- **Corrección:** patrón `STEPS` del cron diario.

### [LOW] PDTP-10 — Reversibilidad incompleta del ciclo del programa y de los cierres
- **Submódulo:** PDTP
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `lib/services/pdtp/lifecycle.ts:L610-L616`; `app/(app)/prevencion/pdtp/[programId]/program-lifecycle-controls.tsx:L196`, `L245`; `lib/services/pdtp/period-closures.ts:L470-L496`; `lib/services/pdtp/year-close.ts:L324-L336`
- **Evidencia:** no hay «retirar de revisión» (reabrir exige `rejected` por un tercero); el cierre anual no se deshace; reabrir y cerrar un mes sobrescribe `snapshotJson` en la misma fila.
- **Impacto:** el elaborador depende de terceros para corregir y la foto anterior del cierre sólo queda como digest.
- **Corrección:** «retirar de revisión» con motivo y tabla de versiones de cierre.

### [LOW] PDTP-11 — «Reenviar» un cierre no reenvía y lo deja marcado como distribuido
- **Submódulo:** PDTP
- **Criterio:** C14, C9
- **Archivo(s) y línea(s):** `lib/services/pdtp/period-closure-distribution.ts:L134-L150`; `lib/services/notification-create.ts:L136-L148`, `L192-L195`; `app/(app)/prevencion/pdtp/actions/period-closures.ts:L69-L82`
- **Evidencia:** la clave de dedupe es la misma en el reintento, así que `createNotifications` no hace nada; igual se escribe `distributedAt` y la acción responde `ok`.
- **Impacto:** quien cierra el mes cree que el aviso salió.
- **Corrección:** que el reenvío ignore el dedupe o quitar el botón; no marcar `distributedAt` sin envío efectivo.

### [LOW] PDTP-12 — Las obligaciones manuales cuentan en el indicador sin revisión de que el evento existió
- **Submódulo:** PDTP
- **Criterio:** C5
- **Archivo(s) y línea(s):** `lib/services/pdtp/obligations.ts:L144-L158`; `lib/validation/prevention-module/pdtp.ts:L474-L482`; `lib/services/pdtp/compliance.ts:L195-L217`
- **Evidencia:** cualquier `execute` crea una obligación manual con 10 caracteres de motivo y `sourceId` libre; si se informa a tiempo y se aprueba, suma +1 planificado y +1 ejecutado.
- **Impacto:** relleno del indicador frenado sólo por el aprobador.
- **Corrección:** segunda persona o vínculo verificable al crear obligaciones manuales de actividades disparadas.

### [LOW] PDTP-14 — Año por defecto con `new Date().getFullYear()` en exportaciones
- **Submódulo:** PDTP / Indicadores SST
- **Criterio:** C14
- **Archivo(s) y línea(s):** `app/api/prevencion/pdtp/export/route.ts:L56`; `app/api/prevencion/pdtp/reporte-gestion/route.ts:L108`; `app/api/prevencion/indicadores/export/route.ts:L37`; `app/api/prevencion/indicadores-material-ambiental/export/route.ts:L28`; `lib/services/prevention-indicadores.ts:L957`
- **Evidencia:** el año depende de la zona del contenedor; la regla del repo manda `codeYear()`.
- **Impacto:** entre las 20:00 y la medianoche del 31 de diciembre se exporta el año siguiente.
- **Corrección:** `codeYear()` de `@/lib/utils`.

### [LOW] PDTP-A-13 — La cobertura de N°17, N°18 y N°23 cuenta actas, no personas distintas
- **Submódulo:** PDTP × Evaluaciones SST
- **Criterio:** C14 · PDTP N°17, N°18, N°23
- **Archivo(s) y línea(s):** `db/schema/sst.ts:L37-L70`; `lib/services/sst-module/evaluations.ts:L20-L60`; `lib/services/pdtp/compliance.ts:L1178`; `lib/services/pdtp/subject-registry.ts:L305-L316`
- **Evidencia:** el numerador suma ejecuciones y el denominador cuenta `distinct workerId`; varias actas de la misma persona en un mes inflan la cobertura (mitigado: quedan `submitted`).
- **Impacto:** cobertura inflable.
- **Corrección:** una acreditación por persona y mes o `distinct` en el numerador.

### [LOW] CONST-03 — Constancias sin E2E ni borrador para terreno
- **Submódulo:** Constancias
- **Criterio:** C12, C13
- **Archivo(s) y línea(s):** `app/(app)/prevencion/pdtp/pdtp-execution-form.tsx`; `e2e/` (ninguna spec menciona `constancias`); `e2e/pdtp-registrar-movil.spec.ts`
- **Evidencia:** hay pruebas unitarias, pero ningún E2E del registro, «no aplica» y rechazo; el formulario no guarda borrador.
- **Impacto:** un corte de conexión pierde el formulario (reintentar es seguro).
- **Corrección:** spec E2E de Constancias y borrador local.

### Alcotest

### [LOW] ALC-06 — Envíos de alcotest: lectura de toda la tabla, carrera y envío con 0 controles
- **Submódulo:** Alcotest
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-alcotest.ts:L300-L307`, `L323-L344`, `L388-L396`
- **Evidencia:** `listAlcoholTestDispatches` hace `select()` de toda la tabla y filtra en JS; existencia e insert en pasos separados; se acepta `testCount = 0` y acredita N°32.
- **Impacto:** lecturas crecientes y mensajes confusos.
- **Corrección:** filtro en SQL, `onConflictDoNothing` y motivo para 0 controles.

### [LOW] ALC-07 — `alcotest:register` basta para declarar «no aplica» en casillas de envío (N°32)
- **Submódulo:** Alcotest
- **Criterio:** C3
- **Archivo(s) y línea(s):** `app/(app)/prevencion/alcotest/actions.ts:L68-L71`; `app/(app)/prevencion/alcotest/alcotest-workbench.tsx:L248-L257`; `lib/services/prevention-alcotest-slots.ts:L181-L190`
- **Evidencia:** la acción usa `register` para ambos tipos de casilla; la UI exige `dispatch`.
- **Impacto:** inconsistencia de autorización sin escalada.
- **Corrección:** exigir `dispatch` si `slot.kind === "envio"`.

### [LOW] ALC-08 — Un resultado positivo de alcotest no dispara ninguna consecuencia
- **Submódulo:** Alcotest
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/prevention-alcotest.ts:L150-L163`; `app/(app)/prevencion/alcotest/alcotest-workbench.tsx:L165`
- **Evidencia:** sólo cambia el badge; no crea CAPA, incidente ni aviso.
- **Impacto:** sin seguimiento del positivo.
- **Corrección:** definir con el DO-48 si abre CAPA o notifica a Prevención.

### [LOW] ALC-09 — Sin E2E del flujo de alcotest
- **Submódulo:** Alcotest
- **Criterio:** C13
- **Archivo(s) y línea(s):** `e2e/` (ninguna spec menciona alcotest); `lib/__tests__/prevention-alcotest.test.ts`
- **Evidencia:** hay cobertura unitaria y PGlite, sin recorrido en navegador ni flujo offline.
- **Impacto:** regresiones de UI sin red.
- **Corrección:** spec E2E subir evidencia → registrar → cumplir casilla.

### MIPER, Requisitos legales e Indicadores

### [LOW] MIP-04 — Sellar una MIPER o cerrar un período de indicadores no acredita solo y la pantalla no avisa
- **Submódulo:** MIPER / Indicadores SST
- **Criterio:** C8 · PDTP N°35, N°7
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L508-L523`, `L694-L709`; `lib/services/pdtp/accreditation.ts:L541-L547`; `lib/services/pdtp/executions.ts:L772-L774`
- **Evidencia:** quedan `submitted` con evidencia de texto y requieren otra aprobación con motivo en la cola PDTP.
- **Impacto:** una cuarta aprobación no señalada tras la firma triple.
- **Corrección:** avisar en ambas pantallas o auto-aprobar con el snapshot sellado como evidencia.

### [LOW] MIP-06 — Catálogo de factores de riesgo: escritura y bitácora fuera de transacción
- **Submódulo:** MIPER
- **Criterio:** C6, C14
- **Archivo(s) y línea(s):** `lib/services/miper/risk-factors.ts:L41-L68`
- **Evidencia:** `recordModuleHistory(db…)` después del UPDATE/INSERT sin transacción y sin estado previo.
- **Impacto:** cambios sin bitácora si falla el segundo paso.
- **Corrección:** `db.transaction` y before/after.

### [LOW] MIP-07 — La importación del RE-04 no valida tamaño ni tipo antes de ExcelJS
- **Submódulo:** MIPER
- **Criterio:** C14
- **Archivo(s) y línea(s):** `app/(app)/prevencion/miper/actions.ts:L253-L263`; `lib/services/miper/import.ts:L158-L163`, `L257-L260`
- **Evidencia:** sólo se rechaza el archivo vacío; el tope real es el `bodySizeLimit` de 21 MB.
- **Impacto:** consumo de memoria con libros grandes.
- **Corrección:** tope de bytes y filas y `validateFileBuffer`.

### [LOW] MIP-08 — La exportación MIPER convierte cualquier error en 404
- **Submódulo:** MIPER
- **Criterio:** C14
- **Archivo(s) y línea(s):** `app/api/prevencion/miper/[id]/export/route.ts:L50-L52`
- **Evidencia:** `catch {}` devuelve «no encontrada o fuera de alcance» sin log, también ante fallos de ExcelJS.
- **Impacto:** fallos invisibles.
- **Corrección:** distinguir `RiskLegalDomainError` y registrar el resto.

### [LOW] LEG-07 — El responsable de la aplicabilidad y de su CAPA es texto libre
- **Submódulo:** Requisitos legales
- **Criterio:** C1
- **Archivo(s) y línea(s):** `app/(app)/prevencion/requisitos-legales/legal-requirements-workbench.tsx:L81`, `L93`; `lib/services/prevention-risk-legal.ts:L866-L875`
- **Evidencia:** la UI sólo envía `responsibleSnapshot`; la CAPA nace `needs_assignment`.
- **Impacto:** sin destinatario para recordatorios.
- **Corrección:** selector de usuario de la faena.

### [LOW] LEG-08 — `gerente_legal_rrhh` no tiene acceso al registro legal
- **Submódulo:** Requisitos legales
- **Criterio:** C4
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L868-L869`, `L891-L906`
- **Evidencia:** el rol firma la MIPER como Legal/RRHH pero no tiene `legal:view` ni `legal:approve_applicability`.
- **Impacto:** la gerencia legal no ve el registro normativo.
- **Corrección:** confirmar con Prevención y conceder si corresponde.

### [LOW] LEG-09 — El E2E de requisitos legales sólo carga la vista
- **Submódulo:** Requisitos legales
- **Criterio:** C13
- **Archivo(s) y línea(s):** `e2e/prevencion-cumplimiento-legal.spec.ts:L18`
- **Evidencia:** el ciclo con segregación tiene cobertura PGlite, no en navegador.
- **Impacto:** regresiones de UI sin red.
- **Corrección:** spec con dos usuarios.

### [LOW] IND-03 — Se puede cargar y cerrar un mes de indicadores que no ha terminado
- **Submódulo:** Indicadores SST
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-indicadores.ts:L630-L720`, `L849-L899`; `lib/validation/prevention-module/safety-indicators.ts:L18-L24`, `L87-L92`
- **Evidencia:** no hay chequeo de mes terminado; el snapshot sellado exige reapertura si luego entra un incidente.
- **Impacto:** reaperturas evitables.
- **Corrección:** rechazar el cierre mientras `periodEnd > hoy`.

### [LOW] IND-04 — Re-cerrar un período ya cerrado reescribe quién y cuándo cerró
- **Submódulo:** Indicadores SST
- **Criterio:** C6
- **Archivo(s) y línea(s):** `lib/services/prevention-indicadores.ts:L860-L880`
- **Evidencia:** `onConflictDoUpdate` sin chequeo de `closed` pisa `closedByUserId` y `closedAt`.
- **Impacto:** el registro de cierre original se pierde (el historial sí se anexa).
- **Corrección:** rechazar si ya está `closed`.

### [LOW] IND-05 — El enlace del PDTP con `?faena=` no preselecciona la faena en Indicadores
- **Submódulo:** Indicadores SST
- **Criterio:** C12
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L146-L148`; `app/(app)/prevencion/indicadores/page.tsx:L15-L32`; `app/(app)/prevencion/indicadores/canonical-indicators-dashboard.tsx:L58`
- **Evidencia:** la página ignora `?faena=`.
- **Impacto:** un paso extra.
- **Corrección:** leer y preseleccionar.

### [LOW] IND-06 — Un `?year=` fuera de rango rompe las páginas de indicadores
- **Submódulo:** Indicadores SST / Daño material y ambiental
- **Criterio:** C14
- **Archivo(s) y línea(s):** `app/(app)/prevencion/indicadores/page.tsx:L30`; `app/(app)/prevencion/indicadores-material-ambiental/page.tsx:L27`
- **Evidencia:** `Number(query.year) || currentYear` pasa 1999 al servicio, que lanza un error de dominio sin captura.
- **Impacto:** página de error.
- **Corrección:** acotar el año con fallback.

### Inspecciones, EPP y Permisos

### [LOW] INS-08 — La ruta de foto por respuesta escribe el archivo antes de validar acceso y estado
- **Submódulo:** Inspecciones
- **Criterio:** C14, C7
- **Archivo(s) y línea(s):** `app/api/prevencion/inspecciones/evidence/route.ts:L61`, `L78-L82`; `app/api/prevencion/inspecciones/finding-evidence/route.ts:L41-L45`
- **Evidencia:** `writeBuffer` antes de `addAnswerEvidence`; la ruta de hallazgos valida antes.
- **Impacto:** archivos de hasta 25 MB con `answerId` ajeno quedan sin limpieza (INS-02).
- **Corrección:** validar antes de escribir y borrar si falla el insert.

### [LOW] INS-09 — Sacar un equipo de servicio revisa la faena de la inspección y no la del equipo
- **Submódulo:** Inspecciones
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/prevention-inspections/runs.ts:L955-L960`, `L1040-L1062`
- **Evidencia:** `stopVehicleForFinding` usa la faena del run; `createFindingCapa` sí rechaza equipos de otra faena.
- **Impacto:** tras un traslado, la faena antigua puede detener un equipo ajeno.
- **Corrección:** verificar la faena actual del equipo y un hallazgo abierto de gravedad alta.

### [LOW] INS-10 — Inspecciones vencidas o sin revisar sólo tienen avisos de una vez
- **Submódulo:** Inspecciones
- **Criterio:** C9, C13
- **Archivo(s) y línea(s):** `lib/services/prevention-inspection-scheduler.ts:L236-L278` (`L263`); `lib/services/prevention-inspections/runs.ts:L727-L745`; `lib/services/prevention-inspections/reminders.ts:L15-L37`; `app/api/cron/prevention-cron-contract.test.ts:L55`
- **Evidencia:** sin barrido diario de `planned` vencidas ni de `completed` sin revisar; `alertCriticalFindingsWithoutCapa` sólo se prueba con mock. Producción: 81 de 87 inspecciones planificadas están vencidas.
- **Impacto:** sin presión recurrente.
- **Corrección:** barrido diario con `dedupeKey` por fecha y prueba PGlite real.

### [LOW] INS-11 — `inspections:ingest` no lo tienen supervisor ni prevencionista de faena
- **Submódulo:** Inspecciones
- **Criterio:** C4
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L1115-L1116`, `L1123`, `L1131`; `lib/services/prevention-inspections/evidence.ts:L73-L76`, `L100`
- **Evidencia:** sólo `jefe_terreno` y `admin_contrato` pueden adjuntar la planilla de papel; el responsable de N°26 es `supervisor_terreno`.
- **Impacto:** quien transcribe el reporte no puede adjuntar su respaldo.
- **Corrección:** conceder `ingest` a esos roles si corresponde y `db:sync-rbac`.

### [LOW] INS-12 — Quien ejecuta no puede marcar «no se realizó» una inspección planificada
- **Submódulo:** Inspecciones
- **Criterio:** C2, C12
- **Archivo(s) y línea(s):** `lib/prevention/inspections.ts:L1001-L1008`; `app/(app)/prevencion/inspecciones/actions.ts:L387-L396`; `app/(app)/prevencion/inspecciones/[runId]/_components/run-record-actions.tsx:L67`
- **Evidencia:** cancelar exige `manage`, que no tienen jefe ni supervisor de terreno; sólo una por una.
- **Impacto:** la bandeja acumula planificadas vencidas.
- **Corrección:** «No se realizó» con motivo para `execute` y cancelación masiva por programa.

### [LOW] INS-13 — Alta de inspecciones sin validar al asignado ni el alcance del replay
- **Submódulo:** Inspecciones
- **Criterio:** C3, C12
- **Archivo(s) y línea(s):** `lib/services/prevention-inspections/runs.ts:L76-L82`, `L117-L122`, `L146`; `lib/services/prevention-inspections/programs.ts:L36-L37`, `L111`; `lib/services/prevention-inspections/catalogs.ts:L200-L206`
- **Evidencia:** `assignedToUserId` no se valida contra `execute`; el replay por `clientSubmissionId` devuelve el run antes de validar su faena; `listInspectionAssignees` lista usuarios de todas las faenas con `view`.
- **Impacto:** inspecciones asignadas a quien no puede ejecutarlas.
- **Corrección:** validar con `getUserIdsWithPermissionForWorksite`, comparar faena antes del replay y exigir `manage`.

### [LOW] INS-14 — Seguimiento y Excel de inspecciones sin tope; frecuencias en días fijos
- **Submódulo:** Inspecciones
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-inspection-followup.ts:L79-L125`; `lib/services/prevention-inspections/queries.ts:L252-L283`; `lib/prevention/inspections.ts:L114-L123`
- **Evidencia:** se carga todo el universo con el snapshot completo; mensual = 30 días.
- **Impacto:** crecimiento sin cota y calendarios que derivan.
- **Corrección:** paginar con aviso de truncado y cadencia por mes calendario.

### [LOW] INS-16 — El catálogo maestro de desviaciones llega vacío a un ambiente nuevo
- **Submódulo:** Inspecciones
- **Criterio:** C10 · PDTP N°39–41
- **Archivo(s) y línea(s):** `db/migrations/0266_milky_matthew_murdock.sql:L62-L97`; `lib/services/prevention-deviations.ts:L307-L345`
- **Evidencia:** la migración sólo copia lo existente; no hay semilla. Con catálogo vacío sólo queda «Otra desviación» con gravedad elegida en terreno. Producción: `prevention_deviation_catalog` tiene 0 filas.
- **Impacto:** criticidad y plazo de CAPA a criterio de terreno.
- **Corrección:** semilla o paso de despliegue y aviso en el preflight.

### [LOW] EPP-03 — Un requisito de EPP «bloqueante» no bloquea nada
- **Submódulo:** Requisitos de EPP
- **Criterio:** C1
- **Archivo(s) y línea(s):** `app/(app)/prevencion/epp-preventivo/epp-gap-list.tsx:L79-L95`; `lib/services/prevention-permits.ts:L281-L308`
- **Evidencia:** sólo el escalamiento a CAPA lee `enforcement === "blocking"`; la cuadrilla de un permiso no consulta brechas.
- **Impacto:** una persona con brecha bloqueante entra a un trabajo de alto riesgo.
- **Corrección:** advertir o bloquear al armar la cuadrilla, o renombrar a «prioritaria».

### [LOW] EPP-04 — Los requisitos de EPP desactivados no se reactivan y el historial no guarda el estado anterior
- **Submódulo:** Requisitos de EPP
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-epp.ts:L202-L285` (`L234-L241`); `app/(app)/prevencion/epp-preventivo/epp-dialogs.tsx:L193-L195`
- **Evidencia:** no hay reactivación («sólo editando la base de datos»); bajar a advertencia reutiliza el motivo anterior.
- **Impacto:** se pierde el vínculo con el original y el porqué del cambio.
- **Corrección:** `reactivateEppRequirement` con motivo y `beforeState`.

### [LOW] EPP-05 — El cargo del requisito se escribe a mano y no hay requisitos iniciales
- **Submódulo:** Requisitos de EPP
- **Criterio:** C10, C12
- **Archivo(s) y línea(s):** `app/(app)/prevencion/epp-preventivo/epp-dialogs.tsx:L124-L126`; `lib/prevention/epp.ts:L101-L113`
- **Evidencia:** comparación por texto normalizado sin selector ni aviso de «0 trabajadores»; sin siembra. Producción: 0 requisitos de EPP.
- **Impacto:** un cargo mal escrito no aplica a nadie y el tablero dice «sin brechas».
- **Corrección:** selector con `workers.position` y contador de afectados.

### [LOW] EPP-06 — Excel de brechas de EPP: truncado sin aviso, faena como id y exportable con `view`
- **Submódulo:** Requisitos de EPP
- **Criterio:** C11
- **Archivo(s) y línea(s):** `lib/services/epp-coverage-export.ts:L17-L31`, `L47-L56`; `app/api/prevencion/epp/export/route.ts:L8`, `L34-L41`
- **Evidencia:** el truncado a 10.000 sólo va en una cabecera HTTP; columna «Faena ID»; no hay `prevention:epp:export`.
- **Impacto:** un Excel truncado se lee completo; datos nominales sin permiso de exportación.
- **Corrección:** `rowLimitApplied` en el libro, nombre de faena y permiso propio.

### [LOW] PTW-08 — Cuadrilla, controles y cabecera de un permiso no se corrigen; se puede activar antes de la ventana
- **Submódulo:** Permisos de trabajo
- **Criterio:** C2, C1
- **Archivo(s) y línea(s):** `lib/services/prevention-permits.ts:L229-L308`; `lib/prevention/permits.ts:L63-L72`, `L261-L264`
- **Evidencia:** no hay edición tras crear; la habilitación revisa que la ventana no haya terminado, no que haya empezado.
- **Impacto:** reemplazar a un integrante obliga a recrear el permiso.
- **Corrección:** editar en `draft` y `pending_approval`; bloquear `active` antes de `plannedStartAt`.

### [LOW] PTW-09 — El enlace de acuse del AST sin cuenta lo ve cualquiera con `permits:view`
- **Submódulo:** Permisos de trabajo
- **Criterio:** C5, C6
- **Archivo(s) y línea(s):** `app/(app)/prevencion/permisos/[permitId]/page.tsx:L20-L24`, `L130`; `lib/services/prevention-permits.ts:L735-L777`; `lib/services/prevention-ack-token.ts:L1-L30`
- **Evidencia:** la ficha muestra el token de cada integrante a todo `permits:view`; el acuse no se ata a la identidad del integrante.
- **Impacto:** quien arma el permiso puede acusar por la cuadrilla (queda IP y agente).
- **Corrección:** mostrar el enlace sólo a `request`/`verify` o pedir RUT.

### [LOW] PTW-10 — La lista y el Excel de permisos se cortan en 500 sin aviso
- **Submódulo:** Permisos de trabajo
- **Criterio:** C11
- **Archivo(s) y línea(s):** `lib/services/prevention-permits.ts:L859-L861`; `lib/services/prevention-permits-export.ts:L30-L40`; `app/api/prevencion/permisos/export/route.ts:L19-L21`
- **Evidencia:** la exportación reutiliza `listWorkPermits` (500) sin filtros ni marca de truncado.
- **Impacto:** el expediente pierde los permisos antiguos sin avisar.
- **Corrección:** consulta propia con filtros, `rowLimitApplied` y contexto.

### [LOW] PTW-11 — Sin E2E del ciclo de permisos ni prueba de extender
- **Submódulo:** Permisos de trabajo
- **Criterio:** C13
- **Archivo(s) y línea(s):** `e2e/prevencion-ptar-loto.spec.ts:L19`, `L32`; `lib/__tests__/prevention-permits-postgres.test.ts:L91`
- **Evidencia:** el E2E cubre bandeja y Excel; ninguna prueba llama a `extendWorkPermit`.
- **Impacto:** regresiones visibles sólo en producción.
- **Corrección:** E2E solicitar → aprobar → verificar → activar → cerrar con dos usuarios y unit de extender.

### Capacitación, CAPA y Coordinación

### [LOW] CAP-05 — Un archivo de capacitación equivocado no se anula sin cambiar toda la ocurrencia
- **Submódulo:** Capacitación y campañas
- **Criterio:** C2
- **Archivo(s) y línea(s):** `db/schema/prevention/training-occurrences.ts:L105`; `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:L114`; `lib/services/prevention-training-occurrences.ts:L904-L923`
- **Evidencia:** el estado `replaced` existe sin escritor.
- **Impacto:** evidencia errónea persiste en una ocurrencia hecha.
- **Corrección:** «reemplazar/anular archivo» con motivo.

### [LOW] CAM-01 — La página legada de campañas conserva un selector sin efecto y una carrera al cerrar
- **Submódulo:** Capacitación y campañas (campañas legadas)
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-campaigns.ts:L75`, `L114-L130`, `L160-L183`, `L195-L212`; `app/(app)/prevencion/campanas/campanas-client.tsx:L177`, `L213-L217`
- **Evidencia:** `closeCampaign` ya no acredita pero el selector «Actividad» sigue editable; el UPDATE de cierre no exige `status = 'pending'` y el claim va fuera de la transacción.
- **Impacto:** bajo; dos cierres concurrentes se pisan.
- **Corrección:** `WHERE status = 'pending'`, claim en la transacción y quitar el selector.

### [LOW] CAPA-11 — Cancelar, reabrir y cerrar CAPA con motivo de 5 caracteres, sin confirmación ni segregación
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C5, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-capa.ts:L297-L299`, `L323`, `L327-L361`; `db/schema/prevention/capa.ts:L130-L131`; `lib/validation/reason-thresholds.ts:L23`; `app/(app)/prevencion/capa/[id]/capa-controls.tsx:L221`
- **Evidencia:** motivo mínimo 5 frente a `REASON_MIN_LENGTH = 10`; «Cancelar CAPA» (terminal) sin diálogo; segregación sólo en `verified`.
- **Impacto:** cancelaciones irreversibles sin segundo actor, incluidas medidas art. 70.
- **Corrección:** `REASON_MIN_LENGTH`, `ConfirmDialog` y cerrador ≠ ejecutor.

### [LOW] CAPA-12 — Orígenes de CAPA sin productor o sin etiqueta
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C1
- **Archivo(s) y línea(s):** `lib/services/prevention-capa.ts:L109`; `db/schema/prevention/capa.ts:L118`; `lib/prevention/capa.ts:L29-L45`, `L59-L81`; `app/(app)/prevencion/capa/capa-list.tsx:L179`
- **Evidencia:** `training` y `work_permit` no tienen productor; `cgrd` y `gps_onway` sí, pero no están en `CAPA_SOURCE_LABELS` ni en el filtro.
- **Impacto:** CAPA de CGRD y GPS no se filtran ni enlazan al origen.
- **Corrección:** etiquetas y href; retirar los orígenes muertos.

### [LOW] CAPA-13 — Eficacia: la UI sólo ofrece «eficaz» y devolver marca «ineficaz»
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `app/(app)/prevencion/capa/[id]/capa-controls.tsx:L149`, `L212`, `L218`, `L235`; `lib/services/prevention-capa.ts:L331-L336`, `L706`; `app/(app)/prevencion/capa/[id]/page.tsx:L81-L84`
- **Evidencia:** `verify()` siempre manda `effective`; devolver desde `pending_verification` fuerza `ineffective`; la ficha imprime el enum crudo.
- **Impacto:** el indicador de eficacia mezcla rechazos con ineficacia.
- **Corrección:** «no aplica» con motivo y no tocar eficacia al devolver.

### [LOW] CAPA-14 — Sin prueba con base de datos del ciclo CAPA completo
- **Submódulo:** Acciones correctivas (CAPA)
- **Criterio:** C13
- **Archivo(s) y línea(s):** `lib/__tests__/prevention-capa.test.ts`; `lib/__tests__/prevention-capa-postgres.test.ts`; `lib/__tests__/prevention-capa-actions.test.ts`; `e2e/prevencion-capa-lifecycle.spec.ts:L20`, `L40`
- **Evidencia:** no hay prueba PGlite de verificar → cerrar → reabrir con evidencia y segregación fuera de PPA; `reconcileCapaAction` sólo con mocks; el E2E no llega a verificar ni cerrar.
- **Impacto:** CAPA-01, 03, 06 y 07 no tienen red.
- **Corrección:** PGlite del ciclo y de `reconcile`; E2E verificar → cerrar.

### [LOW] COO-04 — La clave idempotente de medidas prescritas no es idempotente
- **Submódulo:** Visitas y coordinación
- **Criterio:** C12, C14
- **Archivo(s) y línea(s):** `lib/services/prevention-external-engagements.ts:L141-L155`, `L197-L199`; `lib/prevention/external-engagements.ts:L97-L105`; `db/schema/prevention/capa.ts:L98`
- **Evidencia:** `sourceItemId = engagementId:(count+1)`: un reintento crea otra CAPA y dos envíos concurrentes chocan con el índice; el cierre cuenta `cancelled` como resuelta.
- **Impacto:** duplicados por reintento y cierre con medidas obligatorias canceladas.
- **Corrección:** clave del cliente o del contenido; no contar `cancelled` sin segundo actor.

### [LOW] COO-05 — El servicio de visitas y coordinación no tiene pruebas
- **Submódulo:** Visitas y coordinación
- **Criterio:** C13
- **Archivo(s) y línea(s):** `lib/prevention/external-engagements.test.ts`; `lib/services/pdtp-adapters/external-engagement-accreditation-connector.test.ts`; `lib/services/prevention-external-engagements.ts`
- **Evidencia:** `createExternalEngagement`, `addPrescribedMeasure` y `closeExternalEngagement` no tienen prueba; no hay E2E.
- **Impacto:** regresiones de autorización sin detección.
- **Corrección:** PGlite del servicio y E2E registrar → medida → cerrar.

### [LOW] COO-06 — RUT de contraparte sin validar y lista cortada en 500
- **Submódulo:** Visitas y coordinación
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/external-engagements.ts:L23`; `lib/services/prevention-external-engagements.ts:L258`
- **Evidencia:** `counterpartyRut` es texto ≤20 sin dígito verificador; el listado corta en 500.
- **Impacto:** datos inconsistentes y registros antiguos invisibles.
- **Corrección:** helper de RUT y paginación.

### Incidentes, Salud y Datos personales

### [LOW] INC-14 — Acciones de servidor de incidentes sin llamador que se saltan el flujo RE-20
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C14, C1
- **Archivo(s) y línea(s):** `app/(app)/prevencion/incidentes/actions.ts:L238-L267`; `lib/services/prevention-incidents.ts:L1443`, `L2598-L2639` (`L2617`, `L2625`)
- **Evidencia:** `createPreliminaryReportAction` y `recordIncidentStatementAction` no tienen uso en la UI; quien tenga `investigate` puede llamarlas y pisan `preliminaryReportAt` sin historial.
- **Impacto:** reacreditación de N°68/70 fuera del expediente.
- **Corrección:** retirarlas o llevarlas al expediente con historial.

### [LOW] INC-15 — El estado `acknowledged` no tiene escritor y un envío legal no se puede corregir
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C1, C2
- **Archivo(s) y línea(s):** `db/schema/prevention/incidents.ts:L176`; `lib/prevention/incidents.ts:L67`; `app/(app)/prevencion/incidentes/[id]/incident-workflow-panel.tsx:L255`; `app/(app)/prevencion/incidentes/[id]/re20/stages/diat.tsx:L79-L88`; `lib/services/prevention-incidents.ts:L1648-L1657`
- **Evidencia:** «Recepcionada» no la escribe nadie; el servicio acepta re-registrar un envío, pero los formularios se ocultan tras `sent`.
- **Impacto:** un folio o fecha mal digitado no se corrige.
- **Corrección:** «corregir envío» con motivo, o retirar el estado.

### [LOW] INC-16 — Las difusiones de incidentes se pueden duplicar y no se anulan
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C12, C2
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L2755`, `L2910`
- **Evidencia:** `publishOnePageDiffusion` sin dedupe; la segunda queda `pending_confirmation` para siempre.
- **Impacto:** un doble toque en terreno duplica la difusión.
- **Corrección:** clave idempotente y acción de anular.

### [LOW] INC-17 — La política de plazos RE-20 se cambia sin historial
- **Submódulo:** Incidentes y accidentes (configuración RE-20)
- **Criterio:** C6
- **Archivo(s) y línea(s):** `lib/services/prevention-incidents.ts:L2528-L2543`, `L2584`
- **Evidencia:** se sobreescribe la fila `default` sin `recordModuleHistory` (el catálogo sí lo tiene).
- **Impacto:** no se sabe qué plazos regían antes.
- **Corrección:** antes/después en `recordModuleHistory`.

### [LOW] INC-18 — El archivo en Cloudreve y el PDF RE-20 exponen más de lo minimizado
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C11
- **Archivo(s) y línea(s):** `lib/services/prevention-incident-export.ts:L117-L135`, `L142`, `L150`; `app/(print)/prevencion/incidentes/[id]/re20/print/pdf/route.ts:L14`
- **Evidencia:** el expediente archivado en carpeta compartida incluye `workerId`, etiquetas y relato; el PDF se descarga con sólo `incidents:view`.
- **Impacto:** datos del afectado fuera del control de permisos.
- **Corrección:** excluir esos campos y exigir `incidents:export` en el PDF.

### [LOW] INC-19 — Sin prueba del cierre por la vía RE-20 ni E2E de cierre y reinicio
- **Submódulo:** Incidentes y accidentes
- **Criterio:** C13
- **Archivo(s) y línea(s):** `lib/__tests__/prevention-incidents-postgres.test.ts:L178`; `e2e/prevencion-incidentes-re20.spec.ts`
- **Evidencia:** la prueba de cierre usa la investigación heredada; el E2E llega hasta CAPA, ONE PAGE y seguimiento.
- **Impacto:** INC-01 no tenía red.
- **Corrección:** PGlite del cierre RE-20 y E2E de cierre y reinicio.

### [LOW] PRIV-06 — El recordatorio de solicitudes difunde el nombre del titular y la pantalla carga el padrón con RUT
- **Submódulo:** Datos personales (Ley 21.719)
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/deadline-reminders.ts:L353`, `L366`; `app/(app)/prevencion/privacidad/solicitudes/page.tsx:L38-L48`
- **Evidencia:** el título lleva el nombre del titular a todos los `manage_requests` sin alcance; la pantalla envía todos los trabajadores con RUT al cliente.
- **Impacto:** difusión innecesaria de datos personales.
- **Corrección:** notificar sin nombre y buscar trabajadores por demanda.

### [LOW] PRIV-07 — El E2E de privacidad sólo navega
- **Submódulo:** Datos personales (Ley 21.719)
- **Criterio:** C13
- **Archivo(s) y línea(s):** `e2e/prevencion-privacidad-karin.spec.ts`
- **Evidencia:** dos pruebas de navegación; crear, validar, ejecutar, exportar y completar no se prueban por UI (sí hay PGlite).
- **Impacto:** regresiones de UI sin red.
- **Corrección:** E2E del ciclo de una solicitud.

### CPHS, CGRD, Emergencias y Faenas

### [LOW] FAE-02 — El destino de la N°11 es la ficha de faena, pero el comité se constituye en CPHS
- **Submódulo:** Estructura preventiva por faena
- **Criterio:** C12 · PDTP N°11
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L113-L119`; `app/(app)/prevencion/faenas/[worksiteId]/worksite-profile.tsx:L145-L157`; `app/(app)/prevencion/cphs/page.tsx:L65-L69`, `L103-L130`
- **Evidencia:** la ficha sólo permite designar delegado y enlaza «Ir a CPHS»; ahí el botón «Crear comité» sólo aparece en la franja de brechas >25. Los permisos coinciden.
- **Impacto:** pasos de más para PRF y admin_contrato.
- **Corrección:** «Constituir comité» en la ficha (`NewCommitteeDialog`) o apuntar el contrato a CPHS cuando corresponda comité.

### [LOW] FAE-03 — Terminar el período del delegado no revoca la N°11; la designación no tiene evidencia
- **Submódulo:** Estructura preventiva por faena
- **Criterio:** C2, C7, C8 · PDTP N°11
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs-organization.ts:L142-L148`, `L158-L195`; `lib/services/prevention-documents/links.ts:L24-L46`
- **Evidencia:** `endDelegate` no llama a `recordPdtpFulfillmentRevocation` (disolver un comité sí); `designatedOn` admite cualquier fecha; no hay vínculo documental de delegado.
- **Impacto:** cumplimiento N°11 desfasado.
- **Corrección:** revocar al terminar, exigir evidencia y validar `designatedOn ≤ hoy`.

### [LOW] CGRD-04 — La publicación de la matriz GRD (N°80) sólo está segregada para PRF y admin_contrato
- **Submódulo:** Gestión de riesgos de desastres (CGRD)
- **Criterio:** C5 · PDTP N°80
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L748-L749`, `L762-L763`; `lib/services/prevention-cgrd.ts:L514-L523`; `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L266-L276`
- **Evidencia:** prevencionista y administrador tienen `matrix:edit` y `matrix:publish`; el servicio no compara con el creador; el contrato declara «segregated».
- **Impacto:** quien crea la matriz puede publicarla.
- **Corrección:** comparar creador y publicador en el servicio o ajustar el contrato.

### [LOW] CGRD-05 — Los marcadores del mapa de riesgos se borran sin historial
- **Submódulo:** Gestión de riesgos de desastres (mapa de riesgos)
- **Criterio:** C6
- **Archivo(s) y línea(s):** `lib/services/prevention-risk-map.ts:L97`, `L127-L176` (`L173`)
- **Evidencia:** alta y baja de marcadores no llaman a `history` y la baja es un DELETE.
- **Impacto:** no queda quién ubicó o quitó un peligro del mapa (DS 44 art. 62).
- **Corrección:** `recordModuleHistory` con motivo.

### [LOW] EME-05 — Los contadores del panel de emergencias cuentan equipos dados de baja
- **Submódulo:** Plan de emergencia y simulacros
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-emergency.ts:L1178-L1183`; `lib/services/prevention-attention.ts:L485`
- **Evidencia:** `expired` y `overdueInspection` no excluyen `out_of_service`; la home sí.
- **Impacto:** cifras infladas e inconsistentes con la home.
- **Corrección:** filtrar las bajas y separar `needs_maintenance`.

### [LOW] CPHS-10 — Certificación del comité: declaración manual sin historial y sin aviso de vencimiento
- **Submódulo:** Comités paritarios (certificación)
- **Criterio:** C6, C7, C9
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs-certification.ts:L461`, `L472-L474`, `L503-L521`, `L703`; `lib/services/prevention-cphs.ts:L414-L433`
- **Evidencia:** el upsert pisa la declaración previa sin historial; evidencia de 3 caracteres; `validUntilOn` sin cron; «acta enviada a gerencia» se cumple con un clic.
- **Impacto:** sin trazabilidad y vencimientos inadvertidos.
- **Corrección:** historial, aviso a 60/30 días y evidencia con archivo.

### [LOW] CPHS-11 — Listados de CPHS con tope silencioso de 300 sesiones y 2.000 trabajadores
- **Submódulo:** Comités paritarios / Estructura por faena
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs.ts:L1112-L1132`, `L1169-L1186`; `app/(app)/prevencion/cphs/[committeeId]/page.tsx:L39`, `L49-L50`; `app/(app)/prevencion/cphs/[committeeId]/programa/page.tsx:L33-L36`; `app/(app)/prevencion/faenas/[worksiteId]/page.tsx:L34-L36`
- **Evidencia:** `limit(300)` y `limit(2000)` globales antes de filtrar por comité o faena.
- **Impacto:** pérdida silenciosa de visibilidad (latente).
- **Corrección:** filtrar en SQL.

### [LOW] CPHS-12 — Constitución del comité no transaccional; invitados y comisiones sin historial
- **Submódulo:** Comités paritarios (CPHS)
- **Criterio:** C14, C6
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs.ts:L71-L81`, `L447-L485`, `L516-L545`
- **Evidencia:** INSERT y bitácora con `db` sin transacción; `addMeetingGuest` y `assignCommissionMember` sin historial.
- **Impacto:** comité sin bitácora si falla el segundo paso.
- **Corrección:** `db.transaction` e historial.

### Higiene y Registro documental

### [LOW] HIG-08 — Los controles de vigilancia vencidos no generan aviso
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C9
- **Archivo(s) y línea(s):** `lib/services/prevention-attention.ts:L94-L96`, `L456-L505`; `lib/services/prevention-hygiene.ts:L1070-L1075`; `app/(app)/prevencion/higiene/hygiene-dashboard.tsx:L110`
- **Evidencia:** el conteo `overdue` sólo se ve dentro de Higiene; no hay cron ni cola.
- **Impacto:** el PRF se entera al abrir la pantalla.
- **Corrección:** fuente en el Inicio o cron con aviso.

### [LOW] HIG-09 — `healthRecordId` de la matrícula es texto libre sin validar contra trabajador ni faena
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/prevention-hygiene.ts:L778`, `L847`; `app/(app)/prevencion/higiene/programas/[programId]/program-detail.tsx:L231-L233`
- **Evidencia:** sólo se apoya en la FK; la UI pide pegar el id.
- **Impacto:** vínculo clínico erróneo (Higiene no lee el registro).
- **Corrección:** validar `healthRecord.workerId = enrollment.workerId` y la faena.

### [LOW] HIG-10 — El diálogo de informe de Higiene acepta Word y Excel que el servidor rechaza
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C12
- **Archivo(s) y línea(s):** `app/(app)/prevencion/higiene/grupos/[groupId]/group-detail.tsx:L344`; `lib/file-validation.ts:L41`; `lib/services/prevention-evidence-upload.ts:L88`
- **Evidencia:** `accept` incluye .doc/.xlsx; el dominio usa `MimeType.PROOF` (pdf/jpg/png).
- **Impacto:** error recién al subir.
- **Corrección:** alinear `accept` con el dominio.

### [LOW] HIG-11 — Altas de agente, GES y programa no son atómicas con su historial
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-hygiene.ts:L110-L162`, `L554-L574`
- **Evidencia:** `history(db, …)` fuera de transacción.
- **Impacto:** registro sin historial y reintento que choca con el código único.
- **Corrección:** `db.transaction` pasando `tx`.

### [LOW] HIG-13 — Sin E2E del flujo principal de Higiene
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C13
- **Archivo(s) y línea(s):** `e2e/prevencion-salud-ocupacional.spec.ts:L13-L21`
- **Evidencia:** sólo se renderiza el panel; hay pruebas PGlite.
- **Impacto:** regresiones de UI sin red.
- **Corrección:** E2E GES → medición con informe → casilla N°45 → PDTP.

### [LOW] HIG-14 — El catálogo de agentes de exposición no tiene semilla y el PRF no puede crearlos
- **Submódulo:** Higiene y vigilancia
- **Criterio:** C10
- **Archivo(s) y línea(s):** `db/schema/prevention/hygiene.ts:L8-L12`; `lib/services/prevention-hygiene.ts:L110-L112`
- **Evidencia:** ninguna migración inserta agentes y crear uno exige `hygiene:manage`, que `prevencionista_faena` no tiene. Producción: 0 agentes y 0 GES.
- **Impacto:** sin agentes, la faena no puede crear GES.
- **Corrección:** semilla idempotente en el deploy o alta previa documentada.

### [LOW] DOC-09 — Mover un documento no exige permiso de confidencialidad
- **Submódulo:** Registro documental
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/folders-move.ts:L163-L189` (`L172`); `lib/services/prevention-documents/crud.ts:L131-L133`, `L255`, `L372`
- **Evidencia:** `moveDocumentToFolder` no recibe permisos ni llama a `assertConfidentialityAllowed`.
- **Impacto:** un `docs:manage` mueve un documento sensible si conoce su id.
- **Corrección:** pasar permisos y validar confidencialidad; bloquear archivados.

### [LOW] DOC-10 — La IP de la bitácora y del acuse documental viene de `x-forwarded-for`
- **Submódulo:** Registro documental
- **Criterio:** C6
- **Archivo(s) y línea(s):** `app/(app)/prevencion/documentacion/actions/shared.ts:L25`; `lib/services/prevention-documents/distribution.ts:L299`, `L315`; `app/api/prevencion/documentacion/[id]/relocate/route.ts:L50`
- **Evidencia:** las acciones guardan el header crudo; las rutas sensibles ya usan `trustedAuditIp`.
- **Impacto:** IP falsificable en el registro de acuse.
- **Corrección:** `trustedAuditIp` en `clientCtx`.

### [LOW] DOC-11 — Se puede publicar una versión aprobada más antigua sobre la vigente
- **Submódulo:** Registro documental
- **Criterio:** C14, C2
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/workflow.ts:L242-L299`; `lib/services/prevention-documents/publication.ts:L134-L155`; `lib/services/prevention-documents/crud.ts:L386-L424`
- **Evidencia:** `publishDocumentVersion` sólo exige `aprobado` y que no sea la actual.
- **Impacto:** una v2 publicada tarde reemplaza a la v3 vigente.
- **Corrección:** archivar las aprobadas anteriores al publicar o rechazar versión menor.

### [LOW] DOC-12 — Archivar un documento no exige motivo y restaurarlo no reabre sus versiones
- **Submódulo:** Registro documental
- **Criterio:** C2, C6
- **Archivo(s) y línea(s):** `lib/validation/prevention-module/sst-documents.ts:L110-L113`; `lib/services/prevention-documents/crud.ts:L363-L430`
- **Evidencia:** `comment` opcional; `restore` vuelve a `borrador` sin reactivar versiones archivadas.
- **Impacto:** un documento legal se archiva sin explicación.
- **Corrección:** motivo obligatorio y reapertura de versiones.

### [LOW] DOC-14 — Cambiar `requiresApproval` o el cableado PDTP de un tipo documental no queda auditado
- **Submódulo:** Registro documental (taxonomía)
- **Criterio:** C6
- **Archivo(s) y línea(s):** `app/(app)/admin/taxonomia-sst/actions.ts:L154-L161`
- **Evidencia:** `newState` sólo incluye categoría, código, nombre y estado.
- **Impacto:** apagar la aprobación de un tipo (que habilita DOC-01) no deja rastro.
- **Corrección:** incluir `requiresApproval`, `requiresAcknowledgment`, `distributionDueDays` y bindings.

### [LOW] DOC-15 — La bitácora completa del documento (con IP) viaja al cliente de cualquier `docs:view`
- **Submódulo:** Registro documental
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/prevention-documents/search.ts:L26-L79`; `app/(app)/prevencion/documentacion/[id]/page.tsx:L37-L41`, `L150-L157`; `app/(app)/prevencion/documentacion/[id]/document-detail-view.tsx:L1`
- **Evidencia:** `db.select()` de la auditoría incluye `ip` y `metadata`, y la distribución dice quién acusó o fue eximido.
- **Impacto:** datos de auditoría visibles para roles de lectura.
- **Corrección:** proyectar sólo lo que se muestra y condicionar la distribución a `docs:distribute`.

### [LOW] DOC-16 — La copia automática del acta SST registra al que cerró como aprobador del documento
- **Submódulo:** Registro documental / Evaluaciones SST
- **Criterio:** C6
- **Archivo(s) y línea(s):** `lib/services/sst-module/evaluation-archive.ts:L132-L151`, `L166-L171`
- **Evidencia:** nace `vigente` con `uploadedBy = approvedBy = session.user.id` y `approvalMode` `workflow`.
- **Impacto:** el expediente muestra una aprobación que no ocurrió.
- **Corrección:** `approvalMode: "not_required"` sin `approvedBy`.

### [LOW] DOC-17 — Sin E2E del ciclo documental completo
- **Submódulo:** Registro documental
- **Criterio:** C13
- **Archivo(s) y línea(s):** `e2e/prevencion-documentacion.spec.ts:L15-L58`
- **Evidencia:** cuatro pruebas (listado, modal, carta, papelera); sin recorrido borrador → acuse ni prueba de DOC-01.
- **Impacto:** regresiones del ciclo sin red.
- **Corrección:** E2E del ciclo con prueba del abuso de reclasificación.

### Inicio, Evaluaciones SST, PPA y transversales

### [LOW] HOME-02 — El Inicio elige filas por permiso de vista, se corta en 12 y no enlaza a «Mis pendientes»
- **Submódulo:** Inicio de Prevención
- **Criterio:** C14
- **Archivo(s) y línea(s):** `app/(app)/prevencion/prevention-home.tsx:L37-L39`, `L61-L70`; `lib/services/prevention-attention.ts:L110`, `L209`; `lib/services/work-queue-eligibility.ts:L49-L69`
- **Evidencia:** usa `pdtp:view`, `sst:view` y `ppa:view` en vez del permiso de acción; `limit = 12` sin aviso.
- **Impacto:** alertas sin salida para roles de lectura.
- **Corrección:** gatear con `canActOnQueueSource` y «Ver todos (N)».

### [LOW] TRANS-05b — Documentos archivados con vencimiento pasado quedan en la cola para siempre
- **Submódulo:** Transversal (Mis pendientes) / Registro documental
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/operational-work-queue.ts:L1288`; `lib/services/prevention-documents/crud.ts:L380`
- **Evidencia:** el filtro `expiresAt <= hoy` no excluye `archivado` ni `reemplazado`.
- **Impacto:** tarea de prioridad alta que reaparece.
- **Corrección:** `status NOT IN ('archivado', 'reemplazado')`.

### [LOW] TRANS-08 — Las subidas de evidencia de CAPA, campañas, CGRD, capacitación e higiene nunca se limpian
- **Submódulo:** Transversal (evidencia)
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/services/pdtp/evidence-gc.ts:L75`, `L234`, `L280`; `app/api/cron/pdtp-evidence-gc/route.ts:L41-L45`, `L72-L73`; `lib/services/prevention-evidence-upload.ts:L100-L110`; `docker-compose.yml:L131`, `L276`
- **Evidencia:** el cron barre sólo PDTP y mapa de riesgos, y corre en modo prueba salvo `PDTP_EVIDENCE_GC_DELETE=true` (producción: vacía).
- **Impacto:** crecimiento de disco con subidas no reclamadas.
- **Corrección:** extender el barrido por dominio con `claimed_at IS NULL` y ventana ≥ 24 h.

### [LOW] TRANS-09 — El cron que vigila los crons de Prevención no se vigila a sí mismo
- **Submódulo:** Transversal (crons)
- **Criterio:** C9
- **Archivo(s) y línea(s):** `lib/cron-cadence.ts:L9-L26`; `docker-compose.yml:L495`
- **Evidencia:** los otros 14 jobs están en el mapa de cadencias; `prevention-cron-staleness` no.
- **Impacto:** si se detiene, nadie lo nota.
- **Corrección:** healthcheck externo o registro en TI › Apps.

### [LOW] TRANS-10 — Permiso declarado sin uso y permisos retirados que siguen referenciados
- **Submódulo:** Transversal (permisos)
- **Criterio:** C4
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L54`, `L189`; `lib/services/work-queue-eligibility.ts:L49`; `app/(app)/prevencion/pdtp/[programId]/pdtp-destination-labels.ts:L46`; `lib/auth/bootstrap.ts:L15`
- **Evidencia:** `prevention:health:manage_surveillance` no tiene grants ni enforcement; `prevention:pdtp:manage` (retirado) sigue en la elegibilidad de la cola; `prevention:training:execute` es una etiqueta de un permiso inexistente.
- **Impacto:** sin efecto de seguridad; código muerto.
- **Corrección:** retirar o conectar `manage_surveillance` y quitar los dos slugs muertos; prueba «usado en código ⇒ declarado».

### [LOW] TRANS-11 — `/prevencion/campanas` cae bajo el interruptor de SST y no bajo el de Capacitación
- **Submódulo:** Transversal (activación de módulos) / Capacitación y campañas
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/module-toggles-routes.ts:L23-L26`, `L123`; `app/(app)/prevencion/campanas/page.tsx`
- **Evidencia:** sin prefijo propio, la ruta calza con el patrón SST de un solo segmento.
- **Impacto:** apagar Capacitación no cierra la página; apagar SST sí.
- **Corrección:** alias `prefix: "/prevencion/campanas"` con `submoduleHref: "/prevencion/capacitacion"`.

### [LOW] SST-07 — Los roles de faena no gestionan seguimiento, plan de acción ni borrado de sus borradores SST
- **Submódulo:** Evaluaciones SST
- **Criterio:** C4
- **Archivo(s) y línea(s):** `modules/sst/manifest.ts:L30-L60`; `app/(app)/prevencion/actions/followups.ts:L19`; `app/(app)/prevencion/actions/action-plan.ts:L19`, `L36`; `app/(app)/prevencion/actions/evaluations.ts:L119`
- **Evidencia:** `sst:manage` sólo lo tienen prevencionista y administrador.
- **Impacto:** un borrador creado por error en faena no se elimina y reaparece como pendiente.
- **Corrección:** decidir permiso de faena para seguimiento, plan y borrado.

### [LOW] SST-08 — Carrera entre guardar respuestas y cerrar el acta SST
- **Submódulo:** Evaluaciones SST
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/sst-module/evaluations.ts:L232-L246`; `lib/services/sst-module/responses.ts:L17`; `lib/services/sst-module/helpers.ts:L11-L17`
- **Evidencia:** `assertEditable` es un SELECT sin `FOR UPDATE`; un guardado concurrente escribe después del cálculo del cierre.
- **Impacto:** acta «inmutable» distinta del % congelado.
- **Corrección:** `SELECT … FOR UPDATE` en ambas rutas.

### [LOW] SST-09 — El archivado del PDF del acta SST es best-effort sin reintento
- **Submódulo:** Evaluaciones SST
- **Criterio:** C7
- **Archivo(s) y línea(s):** `lib/services/sst-module/evaluation-archive.ts:L50`, `L169`; `app/(app)/prevencion/actions/evaluations.ts:L115`
- **Evidencia:** `archiveEvaluationPdf` traga los errores con `logger.error` y no hay reintento.
- **Impacto:** actas cerradas sin copia en la biblioteca sin que nadie lo note.
- **Corrección:** `enqueueGeneratedDocument` con reintento del cron.

### [LOW] SST-10 — `?faena=` y `?seguimiento=` de los enlaces se ignoran
- **Submódulo:** Evaluaciones SST
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L182-L186`; `app/(app)/prevencion/nueva/page.tsx:L17-L26`; `lib/services/operational-work-queue.ts:L1335`; `app/(app)/prevencion/[id]/page.tsx:L24-L28`
- **Evidencia:** las páginas no leen `searchParams`.
- **Impacto:** fricción.
- **Corrección:** leer ambos parámetros.

### [LOW] PPA-05 — La cola PPA se abre por cualquiera de tres permisos y muestra todos los estados
- **Submódulo:** Para, Piensa y Actúa (PPA)
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/work-queue-eligibility.ts:L67`; `lib/services/operational-work-queue.ts:L1291-L1317`; `modules/ppa/manifest.ts:L33-L69`
- **Evidencia:** `jefa_chome` ve `en_correccion` sin `ppa:correct`; `prevencionista_faena` ve «Verificar» sin `verify`.
- **Impacto:** alertas sin salida.
- **Corrección:** filtrar estados por permiso.

### [LOW] PPA-06 — El enlace público PPA por faena no se puede revocar
- **Submódulo:** Para, Piensa y Actúa (PPA)
- **Criterio:** C3
- **Archivo(s) y línea(s):** `lib/services/ppa-module/worksite-access-token.ts:L13-L24`, `L66-L70`; `lib/services/ppa-module/evaluaciones.ts:L118`
- **Evidencia:** el token es un HMAC del id de faena, sin expiración ni revocación salvo rotar `AUTH_SECRET` (decisión anotada).
- **Impacto:** un QR filtrado permite enviar PPA a esa faena (con cuota por IP).
- **Corrección:** tabla de enlaces con revocación.

### Calidad del código (C14, tamaño)

### [LOW] SIZE-01 — 78 archivos fuente del alcance superan 500 líneas
- **Submódulo:** Transversal
- **Criterio:** C14
- **Archivo(s) y línea(s):** los mayores: `lib/services/prevention-incidents.ts` (2.987), `db/schema/prevention/pdtp.ts` (1.868), `lib/services/pdtp/compliance.ts` (1.762), `lib/services/pdtp/fulfillment.ts` (1.655), `lib/services/prevention-capa.ts` (1.372), `lib/services/prevention-emergency.ts` (1.364), `lib/services/prevention-risk-legal.ts` (1.346), `lib/prevention/inspections.ts` (1.266), `lib/services/pdtp/accreditation.ts` (1.255), `lib/services/prevention-hygiene.ts` (1.217), `lib/services/prevention-cphs.ts` (1.197), `lib/services/prevention-training-occurrences.ts` (1.195), `lib/services/pdtp/activities.ts` (1.195), `lib/services/prevention-indicadores.ts` (1.136), `lib/services/prevention-inspections/runs.ts` (1.131), `lib/services/pdtp/re36-document.ts` (1.024), `lib/services/pdtp/imports.ts` (1.015); y 61 más entre 500 y 1.000 líneas (PDTP 27, Inspecciones 9, CPHS 6, Incidentes 5, MIPER 3, Emergencias 2, CGRD 2, otros 7).
- **Evidencia:** `wc -l` sobre `app/(app)/prevencion/**`, `app/api/prevencion/**`, `lib/prevention/**`, `lib/sst/**`, `db/schema/prevention/**`, `lib/services/{pdtp,pdtp-adapters,miper,prevention-*,sst*,ppa*}` y crons de Prevención, sin pruebas.
- **Impacto:** archivos difíciles de revisar; concentran varios hallazgos de este informe (INC-01, CAPA-01, PDTP-A-11).
- **Corrección:** partir por responsabilidad al tocar cada archivo, empezando por `prevention-incidents.ts` (triage, RE-20, cierre, difusión).

---

## Informational

### [INFORMATIONAL] PDTP-15 — El GC de evidencia del PDTP está agendado pero corre en modo de prueba por defecto
- **Submódulo:** PDTP
- **Criterio:** C7
- **Archivo(s) y línea(s):** `app/api/cron/pdtp-evidence-gc/route.ts:L41-L45`; `docker-compose.yml:L131`, `L276`, `L484-L488`; `docs/deploy/RUNBOOK.md:L62`
- **Evidencia:** sin `PDTP_EVIDENCE_GC_DELETE=true` no se borra nada; la variable está vacía por defecto. Producción: la variable está vacía en el contenedor `app`; el cron corre a diario en modo prueba.
- **Impacto:** huérfanos acumulados hasta que se decida encender el borrado.
- **Corrección:** decisión operativa documentada.

### [INFORMATIONAL] PDTP-A-16 — Documentos y comentarios del PDTP desalineados con el código
- **Submódulo:** PDTP / Capacitación / CPHS / Evaluaciones SST
- **Criterio:** Desalineación documental
- **Archivo(s) y línea(s):** `docs/prevencion/MAPA_MODULOS_ACREDITACION_PDTP_2026.md:L19`, `L34`, `L48`, `L50`, `L62`; `docs/prevencion/AUDITORIA_SE_HIZO_NO_SE_HIZO_NO_APLICA_2026-09-22.md:L100`, `L173`; `lib/services/pdtp/connectors.ts:L99-L104`, `L168-L197`; `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L228-L232`; `modules/sst/manifest.ts:L46-L52`; `lib/services/pdtp-adapters/worker-onboarding-connector.ts:L56-L69`; `lib/services/pdtp-adapters/worker-lifecycle-connector.ts:L37-L44`; `lib/services/prevention-cphs.ts:L994`; `lib/services/pdtp/executions.ts:L574-L575`; `lib/services/prevention-capa.ts:L1338`
- **Evidencia:** el mapa dice que `training.session_closed` sigue registrado (retirado: `supportedEvents: []`), que una URL http cuenta como evidencia real de alcotest (se rechaza), cita `prevention:risk:publish` (retirado) y apunta N°62 a la vista EPP (el código manda a `/entregas`). La auditoría de septiembre dice que `meeting_closed` está declarado (ya no). El manifiesto SST dice que el acta acredita N°19 (salió el 2026-09-24). Otros comentarios citan «actividad 14», `executedByUserId` nulo en integración y que CAPA no registra dueño de la subida.
- **Impacto:** documentación que orienta mal a quien opera o mantiene el PDTP.
- **Corrección:** actualizar el mapa, la auditoría de septiembre y los comentarios citados.

### [INFORMATIONAL] TRANS-12 — Comentarios obsoletos de permisos en el manifiesto de Prevención
- **Submódulo:** Transversal (permisos)
- **Criterio:** Desalineación documental
- **Archivo(s) y línea(s):** `modules/prevention/manifest.ts:L803-L806`, `L1042-L1047`, `L1056-L1058`; `lib/__tests__/prevention-rbac.test.ts:L107-L121`
- **Evidencia:** el manifiesto cita `deliver`, `training:approve`, `convalidate` y `revoke` (inexistentes), una sección «Contratistas DS 76» con `accredit` y `authorize_access` (retirados a propósito y prohibidos por prueba) y que N°36 acredita «al asignar destinatarios».
- **Impacto:** confusión al editar permisos (contribuyó a PDTP-A-01).
- **Corrección:** reescribir esos comentarios.

### [INFORMATIONAL] ALC-10 — `evidenceUrl` de alcotest es código muerto
- **Submódulo:** Alcotest
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-alcotest.ts:L50`, `L212`, `L378`; `db/schema/prevention/alcotest.ts:L41`, `L74`; `lib/validation/prevention-module/alcotest.ts:L3-L41`
- **Evidencia:** ningún schema acepta `evidenceUrl`; columnas y parámetro sin uso.
- **Impacto:** ninguno funcional.
- **Corrección:** eliminarlo.

### [INFORMATIONAL] MIP-09 — `sign_own_work` alcanza la aprobación final de la MIPER, contra lo que dice `prevention-signing.ts`
- **Submódulo:** Matriz IPER (MIPER)
- **Criterio:** C5 (latente)
- **Archivo(s) y línea(s):** `lib/services/prevention-signing.ts:L20-L21`; `lib/services/miper/workflow.ts:L219`; `modules/prevention/manifest.ts:L1281`; `lib/auth/bootstrap.ts:L38`
- **Evidencia:** el comentario dice que la excepción no levanta etapas intermedias; `approveMiperFinal` sí la aplica. Hoy inactivo: sólo `prevencionista` tiene `sign_own_work` y no tiene `approve_legal`.
- **Impacto:** se activaría con un usuario que combine ambos roles.
- **Corrección:** alinear código y comentario.

### [INFORMATIONAL] IND-07 — `upsertSafetyIndicatorMonth` no tiene llamadores
- **Submódulo:** Indicadores SST
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/services/prevention-indicadores.ts:L475-L526`
- **Evidencia:** escribe la tabla legacy `safety_indicators` sin historial y nadie la llama.
- **Impacto:** ninguno funcional.
- **Corrección:** eliminarla.

### [INFORMATIONAL] INS-15 — La ingestión de planillas de inspección está en modo sombra
- **Submódulo:** Inspecciones
- **Criterio:** C1
- **Archivo(s) y línea(s):** `app/api/prevencion/inspecciones/documento/route.ts:L84-L96`; `lib/services/prevention-inspections/runs.ts:L315-L337`; `scripts/reconcile-inspection-history.ts:L110-L125`
- **Evidencia:** ninguna ruta pone `needsConfirmation: true`; las filas de importación `pending_review` no tienen UI.
- **Impacto:** infraestructura sin disparador.
- **Corrección:** documentar el estado o retirar la compuerta hasta encender el pre-llenado.

### [INFORMATIONAL] EPP-07 — El conector N°62 declara un permiso distinto del de su destino
- **Submódulo:** Requisitos de EPP
- **Criterio:** PDTP N°62
- **Archivo(s) y línea(s):** `lib/services/pdtp-adapters/fulfillment-contract-2026.ts:L236`; `lib/services/pdtp/connectors.ts:L168-L175`
- **Evidencia:** el contrato pide `deliveries:create` y el conector `prevention:epp:manage`; hoy el PRF tiene ambos.
- **Impacto:** sin efecto actual.
- **Corrección:** alinear `executePermission` con `deliveries:create`.

### [INFORMATIONAL] CPHS-13 — El backfill de sesiones CPHS figura como parte de `migrate`, pero el compose no lo ejecuta
- **Submódulo:** Comités paritarios (CPHS)
- **Criterio:** C10
- **Archivo(s) y línea(s):** `docs/deploy/DESPLIEGUE_PREVENCION_2026-09.md:L257`; `docker-compose.yml:L553`; `Dockerfile:L512-L519`, `L707`
- **Evidencia:** el compose encadena `migrate.mjs`, `ensure-prevention-program-slots.mjs` y `backfill-fuel-equipment-loads.mjs`; el script de sesiones sólo se empaqueta. Producción: no hay programas de comité (0 filas), así que hoy no hay nada que rellenar.
- **Impacto:** programas CPHS anteriores a la migración 0322 pueden carecer de las 12 sesiones.
- **Corrección:** agregar el paso o corregir el documento.

### [INFORMATIONAL] CPHS-14 — Textos que citan el DS 54 derogado y código muerto en Emergencias
- **Submódulo:** Comités paritarios / Plan de emergencia
- **Criterio:** Desalineación documental
- **Archivo(s) y línea(s):** `lib/services/prevention-cphs-program.ts:L131`, `L169`; `lib/prevention/cphs.ts:L68-L74`; `lib/services/prevention-emergency.ts:L284`, `L437-L439`; `lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts:L651-L653`
- **Evidencia:** la descripción de cada sesión cita «DS 54»; el comentario de cantidad de escenarios no coincide con `executedQuantity: 1`; `addEmergencyResource` sólo lo usan pruebas.
- **Impacto:** ninguno funcional.
- **Corrección:** corregir textos y eliminar el código muerto.

### [INFORMATIONAL] HIG-12 — El manual de Higiene describe protocolos y números que el código no tiene
- **Submódulo:** Higiene y vigilancia
- **Criterio:** Desalineación documental
- **Archivo(s) y línea(s):** `docs/manual-prevencion/parte-3-eventos-criticos-y-contingencias/15-higiene-protocolos-minsal.md:L14-L25`, `L41-L62`, `L76-L92`; `lib/services/pdtp-adapters/hygiene-accreditation-connector.ts:L52-L57`; `lib/prevention/minsal-protocols.ts:L30-L125`
- **Evidencia:** el manual dice 6 protocolos con PLANESI = N°47; el código mapea prexor 46, tmert 47, psicosocial 48, uv 49 y define 8 protocolos; promete «aptitud laboral» que no se registra.
- **Impacto:** guía equivocada para el PRF.
- **Corrección:** actualizar el capítulo 15.

### [INFORMATIONAL] DOC-18 — El manual del registro documental describe funciones inexistentes
- **Submódulo:** Registro documental
- **Criterio:** Desalineación documental
- **Archivo(s) y línea(s):** `docs/manual-prevencion/parte-4-gobernanza-y-seguimiento/21-registro-documental-pts.md:L37`, `L49-L53`
- **Evidencia:** promete «Distribuir a dotación» por cargo, firma desde teléfono o kiosco y carga del PDF firmado en «Acuses de recibo».
- **Impacto:** guía equivocada.
- **Corrección:** actualizar el capítulo 21.

### [INFORMATIONAL] GDC-02 — Documentos que presentan Gestión del cambio como módulo activo
- **Submódulo:** Gestión del cambio
- **Criterio:** Desalineación documental
- **Archivo(s) y línea(s):** `docs/prevencion/GUIA_OPERATIVA_ACREDITACION_PROGRAMA_PREVENTIVO_2026.md:L314-L322`; `docs/manual-prevencion/guia-facilitacion-uso-plataforma.md:L52`; `docs/prevencion/AUDITORIA_SE_HIZO_NO_SE_HIZO_NO_APLICA_2026-09-22.md:L104`, `L268`
- **Evidencia:** los tres lo describen vigente; el módulo se retiró (`lib/auth/bootstrap.ts:L25-L30`).
- **Impacto:** guía equivocada.
- **Corrección:** actualizar los tres documentos.

### [INFORMATIONAL] ORF-01 — Tablas de Prevención sin lector ni escritor en tiempo de ejecución
- **Submódulo:** Gestión del cambio / Inspecciones
- **Criterio:** C14
- **Archivo(s) y línea(s):** `db/schema/prevention/change.ts:L19-L89`; `db/schema/prevention/capa.ts:L118`; `db/schema/prevention/inspections.ts:L100-L125`, `L551-L570`; `db/migrations/0266_milky_matthew_murdock.sql:L61-L115`; `scripts/reconcile-inspection-history.ts:L7-L30`; `scripts/seed-demo.ts:L73`
- **Evidencia:** `prevention_change_requests` y `prevention_change_assessments` sin referencias en `lib/`, `app/`, `components/`; `prevention_inspection_deviation_catalog` migró al maestro y nunca se eliminó; `prevention_inspection_import_batches/_rows` sólo los usa un script puntual. Producción: `prevention_change_requests` tiene 0 filas.
- **Impacto:** deuda de esquema.
- **Corrección:** decidir DROP con respaldo o documentar su conservación.

### [INFORMATIONAL] ORF-02 — Funciones y endpoints de Prevención sin llamadores
- **Submódulo:** Transversal
- **Criterio:** C14
- **Archivo(s) y línea(s):** `lib/prevention/training-list-filters.ts`; `lib/services/prevention-hygiene.ts:L1101`; `lib/prevention/minsal-protocols.ts:L163`; `lib/services/prevention-documents/distribution.ts:L394`; `lib/services/prevention-documents/crud.ts` (`getDocumentById`, `getVersionById`); `app/api/prevencion/documentacion/upload/route.ts`; `app/api/prevencion/pdtp/evidence/gc/route.ts`
- **Evidencia:** grep fuera de pruebas sin resultados.
- **Impacto:** superficie de código sin uso.
- **Corrección:** eliminar o documentar.

### [INFORMATIONAL] SIZE-02 — 109 archivos fuente del alcance tienen entre 300 y 500 líneas
- **Submódulo:** Transversal
- **Criterio:** C14
- **Archivo(s) y línea(s):** PDTP 33 (`lib/services/pdtp/**` 19, `app/(app)/prevencion/pdtp/**` 13, otros 1), MIPER 7, Inspecciones 12, Incidentes 6, Registro documental 10, PPA 3, Higiene 3, CPHS 2, CGRD 2, Emergencias 2, Privacidad 3, Evaluaciones SST 4, y 22 más repartidos en el resto.
- **Evidencia:** mismo `wc -l` que SIZE-01.
- **Impacto:** ninguno funcional.
- **Corrección:** ninguna inmediata.

### [INFORMATIONAL] PROD-01 — Nivel de uso real de Prevención en producción (contexto para priorizar)
- **Submódulo:** Transversal
- **Criterio:** C1 (contexto)
- **Archivo(s) y línea(s):** `db/schema/prevention/*.ts`, `db/schema/sst.ts`, `db/schema/ppa.ts` (tablas consultadas)
- **Evidencia:** Producción, conteo de filas al 2026-11-30: incidentes 1, CAPA 0, inspecciones 108 (14 completadas, 87 planificadas, 5 en curso, 2 canceladas), plantillas 24, alcotest 1, ocurrencias de capacitación 3.991 (17 completadas), comités paritarios 1 (vencido, 0 sesiones), CGRD 1, planes de emergencia 10 (todos en borrador), simulacros 0, permisos de trabajo 0, matrices MIPER 3, requisitos legales 0, agentes/GES 0, requisitos EPP 0, coordinaciones 0, documentos SST 104, evaluaciones SST 6, PPA 14, solicitudes de privacidad 0, registros de salud 0, casos reservados 0. Los 16 crons de Prevención corrieron sin fallas los últimos 7 días.
- **Impacto:** la mayoría de los submódulos no tiene uso real todavía. Las fallas de flujo descritas en este informe todavía no han producido datos erróneos, y lo urgente es lo que impide empezar (PDTP-00, catálogos vacíos, comité vencido).
- **Corrección:** priorizar PDTP-00 y los datos de arranque (LEG-03, PTW-07, HIG-14, INS-16, EPP-05) antes que las correcciones de flujo.

---

## Anexo — Submódulos sin hallazgos

Ninguno: los 26 submódulos del inventario tienen al menos un hallazgo.
