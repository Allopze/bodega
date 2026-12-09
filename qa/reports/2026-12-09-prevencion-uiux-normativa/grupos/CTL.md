> Anexo del informe [Prevención: lo que hay hoy y lo que debería haber](../README.md). Las capturas citadas por nombre están en `audit/screenshots/prevencion-2026-12-09/` (no versionado; ver §14 del informe) y las principales se copiaron a [evidencia/](../evidencia/).

# CTL — Control en terreno y participación (inspecciones, permisos de trabajo, CPHS)

Nota de insumos: capturas de página completa (ronda 2). Siguen truncadas `inspeccion-reporte-equipos` (tope de altura) e `inspeccion-print` (contenedor con scroll); de ellas sólo se ve el inicio y el resto va por código. Ninguna captura falló ni trae errores de cliente.

## Pantallas revisadas
| Pantalla (ruta) | Capturas vistas | Qué es hoy (1 línea) |
|---|---|---|
| `/prevencion/inspecciones` | desktop + mobile, modal «Nueva inspección» (desktop y mobile) | Lista con 4 KPI, tendencia mensual, filtros y Exportar Excel; alta de inspección por plantilla + faena + sujeto. |
| `/prevencion/inspecciones/[runId]` en curso (INSP-0002) y reporte de equipos (RE-EQ-03101) | desktop + mobile, modales «Declarar ejecutada» | Captura por ítem con botones Cumple/No cumple/No aplica de 44 px, barra fija Guardar/Declarar, borrador y cola sin conexión. El Reporte de Equipos es la transcripción del papel por el jefe de faena. |
| `/prevencion/inspecciones/[runId]` cerrada (INSP-0001) y `/print` | desktop + mobile | Lectura con hallazgos y CAPA enlazada; acta PDF con ítems, resumen y hallazgos. |
| `/prevencion/inspecciones/plantillas` | desktop + mobile, modal «Incorporar borrador» | Catálogo de instrumentos versionados (aprobada/borrador), con «Acredita PDTP N°» y gravedad por ítem. |
| `/prevencion/inspecciones/programacion` | desktop + mobile, modal «Nuevo programa» | Programas por instrumento, faena, cadencia y sujeto; «Crear y abrir inspección». |
| `/prevencion/inspecciones/seguimiento` | desktop + mobile | Hallazgos con su CAPA, plazo, avance y último seguimiento. |
| `/prevencion/permisos` | desktop + mobile, modal «Nuevo» (elige Permiso o Tipo de permiso) | Lista por pestañas con estado, ventana, acuses y aislamiento abierto. |
| `/prevencion/permisos/[permitId]` | desktop + mobile, modales Extender/Suspender/Cerrar | Ficha con AST/JSA, controles, LOTO, mediciones y cuadrilla con acuse. |
| `/prevencion/cphs` | desktop + mobile, modal «Nuevo comité» | Calendario anual de sesiones, KPI, lista de comités/sesiones y revisión por la dirección. |
| `/prevencion/cphs/[committeeId]` | desktop + mobile, modales agregar integrante, reemplazar, renuncia | Integrantes, sesiones (convocar, cerrar acta, tabla previa), comisiones, disolución. |
| `/prevencion/cphs/[committeeId]/programa` | desktop + mobile, modal «Nuevo programa» | Programa anual del comité (20 actividades) con 12 sesiones ordinarias generadas. |
| `/prevencion/cphs/[committeeId]/certificacion` | desktop + mobile, modal «Nuevo expediente» | Expediente «Certificación CPHS Mutual», nivel Bronce, 11 requisitos. |

## Matriz normativa: hoy vs debería
| Requisito | Fuente [etiqueta] | Hoy en la app (pantalla/evidencia) | Estado | Debería haber |
|---|---|---|---|---|
| Equipo identificado (patente o código), fecha, inspector | Art. 8 inc. final y art. 10 DS 44 [LEY]; skill 7.18 | Sujeto «Camión LK-45-10 · Mercedes-Benz Atego», fechas, «Ejecutó/Revisó» en lista, ficha y acta PDF (`desktop-prevencion-inspeccion-print.png`). | Cubre | — |
| Ítems críticos según fabricante (frenos, dirección, luces, alarma de retroceso, cinturón, neumáticos, hidráulico, extintor) | Art. 10 DS 44 [LEY]; 7.18 | Plantillas Equipos Móviles (52/54 con gravedad) y Reporte de Equipos cubren frenos, dirección, luces, retroceso, cinturón, extintor (`lib/sst/definitions/*`). | Parcial | Faltan limitador de carga, gancho y pestillo, estabilizadores y accesorios de izaje: no existe plantilla de grúa/alzahombre/horquilla/eslingas (CTL-01). |
| Criterio de «no operar» ante falla crítica | 7.18 [LEY por art. 10; criterio = BP] | Sólo se declara en el texto de la plantilla (`reporte-equipos.ts:48`) y aparece al derivar el hallazgo a CAPA (`finding-dialogs.tsx:107`). La captura no avisa; la baja es sólo una notificación a flota (`runs.ts:1007-1031`). | Parcial | Aviso «NO OPERAR» en el ítem y bloqueo del cierre sin decisión (CTL-02). |
| Cierre de observaciones | 7.18; art. 8 inc. final | Hallazgo alto/crítico exige CAPA para cerrar; seguimiento con plazo y avance (`desktop-prevencion-inspecciones-seguimiento.png`). | Cubre | — |
| Certificaciones de equipos y accesorios, revisión técnica, chequeo diario | 7.18 [MANDANTE] | Sin campos de certificación ni revisión técnica en la inspección; el Reporte de Equipos lo transcribe el jefe de faena después del turno. | No cubre | Ver CTL-01 y CTL-03. |
| ¿Se puede usar desde el teléfono (390 px)? | Criterio del encargo | Captura con botones de 44 px, barra fija, autoguardado y cola sin conexión (`mobile-prevencion-inspeccion-en-curso.png`; `offline-inspection-queue.ts`). Fotos con `accept="image/*"`. | Cubre (captura) / Parcial (creación) | Plantillas aprobadas insuficientes para programar (FR-19, CTL-18). |
| AST/ART: tarea, lugar, fecha y hora | Art. 184 CT; arts. 9-10 DS 44 [LEY]; 7.7 | Tarea, lugar, ventana, supervisor, solicitante (`desktop-prevencion-permiso-detalle.png`). | Cubre | — |
| AST/ART: participantes con firma | 7.7 | Cuadrilla con rol y acuse con hash SHA-256, canal e IP; enlace de acuse sin cuenta (`db/schema/prevention/permits.ts`, `permit-detail.tsx:427-480`). | Cubre | Firma = acuse electrónico; no hay firma manuscrita (CTL-20). |
| Peligros y controles coherentes con MIPER y PTS | Arts. 7, 9-10 DS 44 [LEY]; 7.7, 7.6 | AST con peligros/controles/riesgo residual en texto libre. Vínculo MIPER = ID pegado a mano y opcional (`permit-dialogs.tsx:246-247`). Sin vínculo a PTS. | Parcial | Selector de peligro MIPER y de PTS vigente, obligatorio por tipo (CTL-14). |
| Verificaciones previas (equipos, EPP, aislaciones, mediciones atmosféricas) | 7.7 | Controles verificables, LOTO con energía cero y mediciones con rango, vigencia y calibración; todo bloquea la activación (`permits.ts` bloqueadores). | Cubre | Controles mínimos por tipo no vienen precargados (CTL-15). |
| Quién autoriza y quién cierra | 7.7 | Aprueba quien tiene `permits:approve` y no puede ser el solicitante (`prevention-permits.ts:601`); cierre con resumen mínimo de 10 caracteres. | Cubre | — |
| Condiciones de detención | 7.7 | Suspender con motivo; suspensión automática al vencer la ventana (`prevention-permits.ts:797-840`, cron). Sin disparadores de detención por cambio de condición (viento, falla, alarma). | Parcial | CTL-17. |
| Plan de izaje: equipo y accesorios certificados, operador y rigger, peso, radio, tabla de carga, % de utilización, viento, líneas eléctricas, firmas | 7.8 [MANDANTE/BP]; art. 10 DS 44 | No existe en ninguna pantalla del grupo (búsqueda «izaje» sólo en RE-20, emergencias y capacitación). | No cubre | CTL-01. |
| PTS referenciado por el permiso | 7.6 [LEY cuando la tarea existe] | El permiso no referencia PTS. | No cubre | CTL-14. |
| CPHS constituido en lugar con más de 25 personas (FUF 30) | Art. 23 DS 44 [LEY] | Alerta «faenas con más de 25 trabajadores sin Comité vigente» con acción «Crear comité» (`cphs/page.tsx:98-124`). | Cubre | — |
| Composición 3+3 titulares y suplentes | Art. 25 DS 44 [LEY] | `assessCommitteeParity` verifica 3+3 y un suplente por titular (`lib/prevention/cphs.ts:104`); la certificación muestra «Cumple» (`desktop-prevencion-cphs-certificacion.png`). | Cubre | — |
| Designación patronal, convocatoria con 15 días, votación secreta y directa | Arts. 26-27 DS 44 [LEY] | «Constituir comité» sólo pide faena, nombre, constitución, fin de mandato y día de sesión (`cphs-dialogs.tsx:63-80`). No hay elección. | No cubre | CTL-06. |
| Paridad de género (al menos un trabajador y una trabajadora titulares) | Art. 29 DS 44 [LEY]; FUF; aplica desde 01-02-2025 | No se registra ni valida. `workers.sex` existe (`db/schema/worksites.ts:73`) y no se usa. | No cubre | CTL-04. |
| Requisitos de los representantes y curso de orientación en el primer semestre | Art. 32 DS 44 [LEY]; FUF 31 | Sólo botón manual «Declarar» en la certificación, con «evidencia» de 3 caracteres (`certification-panel.tsx:362-396`). Sin registro por integrante ni plazo. | Parcial | CTL-07. |
| Acta de constitución registrada en la DT en 15 días hábiles | Art. 36 DS 44 [LEY]; FUF 32 | Fecha y folio de registro; el diálogo vive en la ficha de faena, no en CPHS. No calcula el plazo ni alerta (`prevention-cphs.ts:212-235`). | Parcial | CTL-05. |
| Reunión mensual | Art. 39 DS 44 [LEY]; FUF 34 | Calendario anual de 12 meses con Sesionó/Vencido/Por sesionar y recordatorios (`cphs/page.tsx`, `prevention-cphs-reminders.ts`). La alerta del detalle sólo salta a los 2+ meses (`cphs.ts:244`). | Cubre | Alerta del detalle al mes calendario sin acta. |
| Reunión extraordinaria (accidente fatal o grave, riesgo grave e inminente, petición conjunta) | Art. 39 DS 44 [LEY] | Tipo «Extraordinaria» sin motivo ni vínculo; ningún evento la gatilla (`prevention-cphs.ts:632`). | Parcial | CTL-08. |
| Actas con materias, acuerdos y plazos | Arts. 39 y 42 DS 44 [LEY]; FUF 35 | Acta con texto, asistencia y acuerdos con plazo obligatorio y CAPA (`prevention-cphs.ts:680-692`). No se puede ver, imprimir ni exportar el acta. | Parcial | CTL-09. |
| Acuerdos comunicados por escrito al empleador | FUF 36 [LEY] | Botón opcional «Enviada a gerencia» presentado como práctica nivel Oro (`prevention-cphs.ts:~425`). Sin fecha de recepción ni medio. | Parcial | CTL-09. |
| Documentación preventiva entregada al CPHS | Art. 46 DS 44 [LEY]; FUF 37 | «Documentos del comité» sólo vincula acta y comprobante de la DT (`committee-documents.tsx`). Sin entrega ni acuse por documento. | No cubre | CTL-10. |
| Funciones mínimas del art. 47 (incluida negligencia inexcusable) | Art. 47 DS 44 [LEY]; FUF 38 | Participación en investigación vía incidentes y acuerdos a CAPA; ninguna pantalla enumera las funciones. Contenido del art. 47 más allá del enunciado de la skill: **No verificado**. | Parcial | CTL-11. |
| Mandato de 2 años | Skill 7.16 [LEY] | Fecha de fin libre; sólo exige ser posterior a la constitución (`prevention-cphs.ts:62`). Constituido 15-01-2026 hasta 14-01-2028 en el fixture. Avisos a 60/30/7 días. | Parcial | CTL-06. |
| Delegado (10 a 25 sin CPHS) | Art. 66 DS 44 [LEY]; FUF 39-40 | Vive en `/prevencion/faenas`, no en CPHS (ver FR-17). Fuera de mi encargo de pantallas. | No verificable | — |
| Comité Paritario de Faena (más de 25 por más de 30 días) | Art. 14 DS 76 [LEY] | Un comité por faena; la alerta usa dotación propia. | Cubre | — |

## Hallazgos (ordenados por severidad)

### CTL-01 · Crítico · Izaje sin ningún flujo de control en la app
- **Pantalla:** `/prevencion/inspecciones/plantillas`, `/prevencion/permisos` (modal «Nuevo tipo») · captura(s): `desktop-prevencion-inspecciones-plantillas.png`, `mobile-prevencion-permisos-modal-auto-nuevo.png`
- **Requisito:** control de las operaciones de izaje y de los equipos que levantan personas (art. 10 DS 44, art. 184 CT [LEY]; certificación de equipo y accesorios, operador y rigger, plan con peso, radio, % de utilización, viento, líneas eléctricas y firmas [MANDANTE/BP], skill 7.8). La skill clasifica el izaje sin control como Crítico (sección 2.5). Las NCh de izaje no se citan como obligación (sección 11).
- **Hoy:** las 17 plantillas visibles de la lista completa (6 aprobadas, 11 borradores) no incluyen inspección de grúa pluma, grúa móvil, alzahombre, grúa horquilla ni accesorios (`lib/sst/definitions/`). No existe «plan de izaje» en `lib/`, `app/` ni `db/schema` (la búsqueda de «izaje» sólo da RE-20, emergencias y capacitación). El permiso no admite peso, radio, tabla de carga ni certificación del equipo. El catálogo de tipos de permiso no se siembra: sólo el seed de demostración crea «ALTURA» (`scripts/seed-demo.ts:730`).
- **Debería:** (1) Plantillas aprobadas: «Chequeo preuso de grúa móvil/pluma», «Plataforma elevadora», «Grúa horquilla», «Accesorios de izaje» con ítems del fabricante (limitador de carga, gancho y pestillo, estabilizadores, eslingas, grilletes) y marca de «no operar» por ítem. (2) Tipo de permiso «Izaje» con sección «Plan de izaje» (peso carga+accesorios, radio, configuración, capacidad de la tabla, % de utilización, viento máximo, anemómetro, líneas eléctricas, señalero) y bloqueador de activación si falta. (3) Campo «certificación vigente» (fecha de vencimiento) del equipo y de cada accesorio. Reutilizar `PermitTypeSpec`, el motor de inspecciones y `Field`/`ChoiceCardGroup`. **No verificado:** si Chome lleva este control en papel; el prevencionista debe confirmarlo.
- **Cruce:** —

### CTL-02 · Mayor · «No operar» llega tarde y sin responsable en terreno
- **Pantalla:** `/prevencion/inspecciones/[runId]` · captura(s): `mobile-prevencion-inspeccion-reporte-equipos.png`, `mobile-prevencion-inspeccion-en-curso.png`
- **Requisito:** criterio de «no operar» ante falla crítica (skill 7.18; art. 10 DS 44 [LEY]; Reglas Clave 5 «Opera seguro» [MANDANTE]).
- **Hoy:** el ítem marcado «No cumple» o «Falla» no muestra aviso en la captura (`danoPotencial` se carga pero la UI de captura no lo usa; sólo `needsConfirmation`, `item-capture.tsx:93`). La detención aparece cuando alguien deriva el hallazgo a CAPA («La criticidad exige detener de inmediato», `finding-dialogs.tsx:107`). La baja es «se avisa, no se escribe»: notificación «Equipo con falla crítica» a quien tiene `combustibles:manage_vehicles`, no al jefe de faena ni a Prevención, y la función «sacar de servicio» se retiró el 2026-12-02 (`runs.ts:1007-1031`). La plantilla promete «se propone sacar el equipo de servicio» (`reporte-equipos.ts:48`).
- **Debería:** banner rojo fijo en el ítem con gravedad fatal/grave al marcar «No cumple»: «NO OPERAR el equipo hasta que Mantención lo autorice». Al declarar ejecutada una inspección con ítem fatal fallido, mostrar un resumen «Equipo detenido» con botón «Avisar al jefe de faena y a Mantención». Notificar también al jefe de faena y a Prevención. Registrar «Equipo detenido por inspección INSP-… desde [fecha]» y exigir un «Liberación» firmada antes de la siguiente inspección conforme. Texto de la plantilla alineado con lo que hace el sistema.
- **Cruce:** —

### CTL-03 · Mayor · El chequeo diario del equipo se transcribe después, no se hace antes de operar
- **Pantalla:** `/prevencion/inspecciones/insp-audit-equipment-report` · captura(s): `desktop-prevencion-inspeccion-reporte-equipos.png`, `mobile-prevencion-inspeccion-reporte-equipos.png`
- **Requisito:** chequeo de equipos «antes de operar» (objetivo de la propia plantilla); chequeo diario de vehículos [MANDANTE] (skill 7.18).
- **Hoy:** «Paso 1 · Transcribir el Reporte de Equipos. El jefe de faena carga y transcribe el registro físico del operador/mecánico» (`closesOnCompletion: true`, `reporte-equipos.ts:44-51`). El operador no tiene cuenta; el supervisor transcribe 20 obligatorios más hojas del papel. Una falla marcada en el papel a las 06:00 se conoce cuando alguien lo digita.
- **Debería:** modo «Chequeo rápido preuso» de 8-10 ítems vitales (frenos, dirección, luces, alarma de retroceso, cinturón, fugas, neumáticos, extintor) que el supervisor complete en la puerta del equipo desde el teléfono, y que cualquier falla vital active CTL-02. La transcripción del papel queda como respaldo del turno.
- **Cruce:** —

### CTL-04 · Mayor · Paridad de género del art. 29 no se verifica y la certificación igual dice «Cumple»
- **Pantalla:** `/prevencion/cphs/[committeeId]` y `/certificacion` · captura(s): `desktop-prevencion-cphs-comite-detalle.png`, `desktop-prevencion-cphs-certificacion.png`
- **Requisito:** al menos un trabajador y una trabajadora entre los titulares; si no resultan electos, pasa a titular la persona del sexo faltante con la siguiente mayor votación (art. 29 DS 44 [LEY]; comités constituidos o renovados desde 01-02-2025).
- **Hoy:** la tabla de integrantes no muestra sexo y `assessCommitteeParity` sólo cuenta 3+3 (`lib/prevention/cphs.ts:104-170`). «Composición legal del comité: Cumple. La composición del comité cumple lo exigido por el DS 44» (certificación, confirmado en `desktop-prevencion-cphs-certificacion.png`; 7/11 cumplidos). `workers.sex` existe y no se lee.
- **Debería:** columna «Sexo» (dato ya en la ficha de la persona) en la tabla de integrantes; regla nueva `gender_parity` en `assessCommitteeParity` que advierta si los titulares de la representación de las personas trabajadoras no incluyen ambos sexos, con texto «Art. 29 DS 44: debe haber al menos un trabajador y una trabajadora titulares». Si el dato falta, estado «Verificar» y no «Cumple». **No verificado:** si la regla debe medirse sobre los 6 titulares o sólo los de las personas trabajadoras; confirmar el texto del art. 29 en LeyChile.
- **Cruce:** —

### CTL-05 · Mayor · Registro del acta ante la DT: sin plazo de 15 días hábiles, sin alerta y fuera del módulo
- **Pantalla:** `/prevencion/cphs/[committeeId]` y `/prevencion/faenas/[worksiteId]` · captura(s): `desktop-prevencion-cphs-certificacion.png`
- **Requisito:** acta de constitución registrada en la web de la DT dentro de 15 días hábiles desde la elección (art. 36 DS 44 [LEY]; FUF 32).
- **Hoy:** «Registrado el 2026-01-28» con sólo fecha y folio de texto libre (`dtRegistrationSchema`, `prevention-cphs.ts:201-205`). El único diálogo está en la ficha de faena (`worksite-profile.tsx:118`), no en el CPHS. No se calcula el plazo desde la elección, no hay estado «sin registrar» ni «registrado fuera de plazo», y no hay recordatorio (los recordatorios cubren mandato, cadencia y programa). La certificación marca «Cumple» sólo por haber una fecha.
- **Debería:** en el detalle del comité, tarjeta «Registro en la DT» con: fecha de elección, vencimiento (15 días hábiles, descontando feriados) con contador, folio y adjunto del comprobante (desde Documentación SST). Estados «Pendiente (vence el …)», «Registrado en plazo», «Registrado fuera de plazo». Recordatorio a 5 y 1 día hábil.
- **Cruce:** —

### CTL-06 · Mayor · La constitución del comité no registra la elección
- **Pantalla:** `/prevencion/cphs` (modal «Constituir comité paritario») · captura(s): `desktop-prevencion-cphs-modal-auto-nuevo.png`, `mobile-prevencion-cphs-modal-auto-nuevo.png`
- **Requisito:** designación de representantes de la empresa, convocatoria con 15 días de anticipación, votación secreta y directa, presencial o electrónica (arts. 26-27 DS 44 [LEY]); mandato de 2 años (skill 7.16).
- **Hoy:** el diálogo pide faena, nombre, «Constituido el», «Mandato hasta» y día de sesión. «Electo el» es opcional por integrante (`committee-detail.tsx:392`, y la tabla no lo muestra). Los suplentes y titulares se cargan a mano. El fin del mandato es libre (sólo posterior a la constitución, `prevention-cphs.ts:62`): nada sugiere ni valida los 2 años.
- **Debería:** asistente «Constitución» con fecha de convocatoria, fecha de elección, modalidad (presencial/electrónica), actas de designación patronal y de votación como adjuntos, y fin de mandato propuesto a 2 años con aviso si difiere. Reutilizar `DatePicker`, `Field` y Documentación SST para los archivos.
- **Cruce:** —

### CTL-07 · Mayor · Curso de orientación: se «declara» a mano y puede marcarse cumplido sin evidencia real
- **Pantalla:** `/prevencion/cphs/[committeeId]/certificacion` · captura(s): `desktop-prevencion-cphs-certificacion.png`
- **Requisito:** curso de orientación de los miembros durante el primer semestre de su mandato (art. 32 DS 44 [LEY]; FUF 31).
- **Hoy:** el requisito aparece «No cumple · Sin evidencia declarada» con botón «Declarar». El diálogo acepta estado «Cumple» + fundamento de 10 caracteres + «Evidencia» de 3 caracteres como texto (`certification-panel.tsx:362-396`). No hay registro por integrante, fecha ni vencimiento del primer semestre; el código lo admite («ese registro se retiró», `cphs-certification.ts:194-206`). El texto de cabecera dice que «sólo la comunicación de riesgo grave e inminente se declara a mano» (`certification-panel.tsx:99`), contradicho por la propia pantalla.
- **Debería:** tabla «Orientación por integrante» (nombre, curso, fecha, horas, organismo, certificado adjunto) con vencimiento a 6 meses del inicio del mandato y alerta a los 30 días; el requisito se calcula, no se declara. «Declarar» exige adjunto o referencia a Documentación SST.
- **Cruce:** FR-16 (la capacitación ya no tiene nómina por persona).

### CTL-08 · Menor · Reunión extraordinaria sin motivo estructurado ni gatillo (rebajada desde Mayor)
- **Pantalla:** `/prevencion/cphs/[committeeId]` (modal «Convocar sesión») · captura(s): `desktop-prevencion-cphs-comite-detalle.png`
- **Requisito:** extraordinaria ante accidente fatal o grave, riesgo grave e inminente o petición conjunta (art. 39 DS 44 [LEY]; FUF 34).
- **Hoy:** la captura completa muestra que sí se registra: CPHS-2026-0010 «Extraordinaria… por accidente con lesión de mano» (acta cerrada, 6/12, 1 acuerdo); el motivo sólo viaja en el texto de la tabla. El selector «Tipo: Ordinaria/Extraordinaria» sin campo de motivo (`committee-detail.tsx:430`); ningún incidente grave/fatal crea o sugiere la convocatoria. La alerta de cadencia es «Sin sesionar (2+ meses)» (`cphs.ts:244`), más laxa que la reunión mensual.
- **Debería:** al elegir «Extraordinaria», motivo obligatorio (fatal/grave/riesgo grave e inminente/petición conjunta) y vínculo al incidente. Desde un incidente clasificado grave o fatal, botón «Convocar sesión extraordinaria». Alerta del detalle en el primer mes calendario sin acta.
- **Cruce:** INC (grupo incidentes) para el gatillo.

### CTL-09 · Mayor · El acta y los acuerdos no se pueden consultar, imprimir ni entregar por escrito
- **Pantalla:** `/prevencion/cphs/[committeeId]`, sección «Sesiones» · captura(s): `desktop-prevencion-cphs-comite-detalle.png`
- **Requisito:** actas con materias, acuerdos y plazos (arts. 39 y 42 DS 44 [LEY]; FUF 35); acuerdos comunicados por escrito al empleador (FUF 36).
- **Hoy:** confirmado en `desktop-prevencion-cphs-comite-detalle.png`: la tabla de sesiones (6) muestra código, tipo, fecha, estado, asistencia y un conteo de acuerdos. No hay enlace al acta, al texto de la sesión (`minutes`, sólo se escribe en `committee-detail.tsx:552`), a los acuerdos ni a un PDF. «Enviada a gerencia» es un botón opcional sin receptor ni medio, rotulado práctica Oro. El responsable del acuerdo es opcional (`prevention-cphs.ts:690`). Los acuerdos sí tienen plazo obligatorio y CAPA (punto fuerte).
- **Debería:** fila expandible o página «Acta CPHS-2026-0007» con tabla de materias, asistentes, acuerdos (responsable, plazo, estado de la CAPA) y firmas de presidencia y secretaría; botón «Descargar acta (PDF)». Reemplazar «Enviada a gerencia» por «Comunicar acuerdos al empleador» con destinatario, fecha y medio, y volverlo parte del cierre. Responsable obligatorio por acuerdo. Reutilizar el patrón de `app/(print)/prevencion/inspecciones/[runId]/print`.
- **Cruce:** —

### CTL-10 · Mayor · Documentación preventiva entregada al CPHS: no hay cómo acreditarla
- **Pantalla:** `/prevencion/cphs/[committeeId]` · captura(s): —
- **Requisito:** documentación preventiva entregada al comité (art. 46 DS 44 [LEY]; FUF 37).
- **Hoy:** la captura muestra «Documentos del comité (0)» con el vacío «Sube el acta de constitución o el comprobante…». «Documentos del comité» sólo vincula acta de constitución, comprobante DT y difusiones (`committee-documents.tsx`). No hay lista de lo que debe entregarse (MIPER, programa, reglamento, plan de emergencia, estadísticas, etc.) ni fecha/acuse de entrega al comité.
- **Debería:** tabla «Entregado al comité» con documento, versión, fecha de entrega y acuse del presidente/secretario, que alimente el requisito de la certificación. **No verificado:** el listado exacto de documentos del art. 46; confirmar en LeyChile antes de fijarlo en pantalla.
- **Cruce:** coordinar con GOB (documentación).

### CTL-11 · Mayor · Funciones del art. 47 (incluida negligencia inexcusable) no tienen soporte visible
- **Pantalla:** `/prevencion/cphs/[committeeId]` · captura(s): `desktop-prevencion-cphs-programa.png`
- **Requisito:** funciones mínimas del comité (art. 47 DS 44 [LEY]; FUF 38). La skill nombra el artículo sin detallar el contenido; el alcance sobre negligencia inexcusable: **No verificado**, confirmar en LeyChile.
- **Hoy:** el comité participa en investigaciones (kind «cphs» en incidentes), origina inspecciones y deriva acuerdos a CAPA. No existe pantalla ni campo que registre la opinión del comité sobre un accidente ni un pronunciamiento por negligencia inexcusable (búsqueda sin resultados en `app/` y `lib/`).
- **Debería:** en el incidente, bloque «Pronunciamiento del CPHS» (fecha de sesión, acuerdo, observaciones); en el programa del comité, plantilla de actividades por función del art. 47 una vez verificado su texto.
- **Cruce:** INC.

### CTL-12 · Mayor · Referencia obsoleta «DS 54» visible en el programa del comité
- **Pantalla:** `/prevencion/cphs/[committeeId]/programa` · captura(s): `desktop-prevencion-cphs-programa.png`
- **Requisito:** el DS 54/1969 está derogado desde el 01-02-2025; hoy rige el DS 44 (skill 2.6 [LEY]).
- **Hoy:** confirmado en `desktop-prevencion-cphs-programa.png`: las 12 filas «Sesión ordinaria mensual» dicen «12 sesiones/año exigidas por el DS 54» (`prevention-cphs-program.ts:169`), texto que se guarda en base. Otras menciones en comentarios y en el requisito (`committee-detail.tsx:389`, `committee-lifecycle-dialogs.tsx:145`, `cphs.ts:162`).
- **Debería:** «Art. 39 DS 44: reunión mensual» y migrar las descripciones ya guardadas.
- **Cruce:** —

### CTL-13 · Mayor · «DS 40» y «ODI» en las plantillas de inspección
- **Pantalla:** `/prevencion/inspecciones/plantillas` (exportable a Excel y guardado en cada plantilla) · captura(s): `desktop-prevencion-inspecciones-plantillas.png`
- **Requisito:** DS 40 derogado; «ODI» reemplazada por información de los riesgos laborales, art. 15 DS 44 (skill 2.6 [LEY]).
- **Hoy:** `legalFramework` incluye «DS 40» en 8 definiciones: `inspeccion-equipos-moviles`, `observacion-ampliroll`, `observacion-maquinaria`, `inspeccion-contenedores`, `inspeccion-epp`, `observacion-planeada`, `inspeccion-taller`, `inspeccion-carros`, y se copia a la plantilla (`prevention-inspections/templates.ts:346`) y al Excel (`prevention-inspections-export.ts:287`). El ítem «Registro de inducción, ODI o información de riesgos actualizada» (`trabajador-antiguo-sections.ts:34`) usa «ODI».
- **Debería:** reemplazar «DS 40» por «DS 44» y el ítem por «Registro de información de los riesgos laborales (art. 15 DS 44)»; versionar las plantillas.
- **Cruce:** —

### CTL-14 · Mayor · El permiso no se amarra a la MIPER ni al PTS
- **Pantalla:** `/prevencion/permisos` (modal «Permiso de trabajo») · captura(s): `mobile-prevencion-permisos-modal-auto-nuevo.png`
- **Requisito:** peligros y controles coherentes con la MIPER y el PTS (arts. 7, 9-10 DS 44 [LEY]; skill 7.7 y 7.6).
- **Hoy:** el vínculo MIPER es el campo de texto «Peligro MIPER de origen · ID del peligro en la matriz», opcional (`permit-dialogs.tsx:246-247`; `prevention-permits.ts:232`). Nadie conoce ese ID desde terreno. No hay referencia a PTS. El AST se escribe de cero en cada permiso.
- **Debería:** selector con búsqueda de peligros de la MIPER vigente de la faena (nombre del peligro, nivel) y selector de PTS vigente; al elegirlos, precargar peligros y controles en el AST. Obligatorio según el tipo. Reutilizar el selector de riesgos de las inspecciones (`subject-select-field`).
- **Cruce:** —

### CTL-15 · Mayor · Tipos de permiso sin plantilla: altura, caliente, espacio confinado, bloqueo parten vacíos
- **Pantalla:** `/prevencion/permisos` · captura(s): `mobile-prevencion-permisos-modal-auto-nuevo.png`
- **Requisito:** permisos de trabajo para altura, caliente, izaje, espacios confinados y bloqueo (skill 7.7). Las Reglas Clave 1, 3 y 4 de Arauco los exigen [MANDANTE].
- **Hoy:** el catálogo es configurable pero no trae tipos de Chome; sólo la bandera «Exige LOTO / mediciones / AST». Los controles de cada permiso los escribe el supervisor uno a uno (`permit-dialogs.tsx`, lista `controls`). Ejemplo del campo fundamento: «DS 44/2024 art. 18: tarea crítica» (`permit-dialogs.tsx:120`) cita un artículo que la skill no verifica y un año que no corresponde (DS 44/2023).
- **Debería:** sembrar los tipos de Chome con controles mínimos precargados por tipo (altura: anclaje, arnés certificado, línea de vida, plan de rescate; caliente: extintor, vigía, área despejada; espacio confinado: medición atmosférica, vigía, rescate), editables sólo por quien administra. Cambiar el ejemplo del placeholder a «DS 44, arts. 9-10».
- **Cruce:** —

### CTL-16 · Menor · Permiso sin impreso ni PDF para exhibir en el punto de trabajo o entregar al mandante
- **Pantalla:** `/prevencion/permisos/[permitId]` · captura(s): `desktop-prevencion-permiso-detalle.png`
- **Requisito:** trazabilidad y exhibición ante fiscalizador o mandante (skill 7.7: «quién autoriza y quién cierra»; 7.23 [MANDANTE]).
- **Hoy:** sólo existe «Exportar Excel» de la lista. Sin impreso, QR ni PDF del permiso (sin `print` en `app/(app)/prevencion/permisos`), a diferencia de las inspecciones.
- **Debería:** «Permiso PDF» y QR en la cuadrilla que lleve a la ficha en solo lectura. Reutilizar `app/(print)/prevencion/inspecciones/[runId]/print` como base.
- **Cruce:** —

### CTL-17 · Observación · Competencia de la cuadrilla ya no se verifica en el permiso
- **Pantalla:** `/prevencion/permisos/[permitId]` · captura(s): `desktop-prevencion-permiso-detalle.png`
- **Requisito:** operador y rigger con licencia, curso y certificación según lo exija el mandante (skill 7.8 [MANDANTE/BP]).
- **Hoy:** la verificación se retiró el 2026-09-19 (`db/schema/prevention/permits.ts`, comentario del tipo). El permiso activa con cuadrilla que sólo «acusa» el AST. Suspender existe con motivo; no hay disparadores de detención por viento, falla o cambio de condición.
- **Debería:** mostrar en la cuadrilla la licencia y la vigencia de la capacitación declaradas, como advertencia (no bloqueo) mientras el modelo de capacitación se reconstruye; botón «Detener trabajo» de un toque (suspender con motivo precargado: viento, falla de equipo, condición insegura).
- **Cruce:** FR-16.

### CTL-18 · Menor · Programar inspecciones depende de plantillas aprobadas (6 de 17) y no hay atajo
- **Pantalla:** `/prevencion/inspecciones/plantillas`, `/programacion` · captura(s): `desktop-prevencion-inspecciones-plantillas.png`
- **Requisito:** control y vigilancia del programa (art. 8 inc. final DS 44 [LEY]; skill 7.18).
- **Hoy:** 11 de 17 plantillas están en Borrador; el aviso dice «7 instrumentos del programa 2026 están en borrador. Mientras no se aprueben, sus actividades del PDTP no acreditan»; programar una no aprobada falla (`programs.ts:55`). Una plantilla aprobada cuenta «Fuente retirada del catálogo» sin explicación.
- **Debería:** en «Nuevo programa», listar los borradores con «Aprobar y programar» (o su motivo de bloqueo). Explicar «Fuente retirada del catálogo».
- **Cruce:** FR-19.

### CTL-19 · Observación · Certificación «CPHS Mutual» presume el organismo administrador
- **Pantalla:** `/prevencion/cphs/[committeeId]/certificacion` · captura(s): `desktop-prevencion-cphs-certificacion.png`
- **Requisito:** el organismo administrador de Chome no está confirmado (**Verificar**, contexto del encargo); las prescripciones del OAL son obligatorias (art. 70 DS 44 [SUSESO/OAL]).
- **Hoy:** niveles Bronce/Plata/Oro, 60 días para cerrar brechas, «Adherencia a Mutual», «Registro SAGECOP» (`cphs-certification.ts`). La skill no verifica estos criterios.
- **Debería:** rotular «Certificación de comités (programa de la mutualidad) — Verificar con el OAL» y no presentarla como requisito legal; mantener separados los requisitos de ley de los del programa del OAL.
- **Cruce:** —

### CTL-20 · Menor · Firmas son nombres tipeados
- **Pantalla:** `/prevencion/inspecciones/[runId]` (acta de cierre), `/print` · captura(s): `desktop-prevencion-inspeccion-print.png`
- **Requisito:** trazabilidad de firmas (skill 7.7 «participantes con firma»; 7.18 «inspector»).
- **Hoy:** «Firma: {rol}» es un campo de nombre (`closing-act-form.tsx:53`) y el acta de INSP-0001 no trae bloque de firmas. Los permisos usan acuse electrónico con hash e IP (más fuerte).
- **Debería:** unificar con el acuse del permiso (usuario o enlace) y mostrar «Firmado por X el … (canal)» en el PDF.
- **Cruce:** —

## Usabilidad y móvil (sin efecto normativo directo)
- CTL-21 · Menor · Inspecciones/Plantillas · «Acredita PDTP N° 41», «Gravedad ⓘ», «Origen: Departamento de Prevención» sin explicación para un supervisor → mostrar «Actividad 41 del programa preventivo: Caminata de seguridad» y tooltip con el significado.
- CTL-22 · Menor · Inspección cerrada · «Resultado oficial: Sin fórmula en el documento» (`desktop-prevencion-inspeccion-detalle.png`) → ocultarlo o decir «El instrumento no define puntaje».
- CTL-23 · Menor · CPHS mobile · tabla de integrantes recortada a 390 px (Cargo y Fuero fuera de vista) sin pista de scroll (`mobile-prevencion-cphs-comite-detalle.png`) → tarjetas por integrante como en Programación de inspecciones (`mobile-prevencion-inspecciones-programacion.png`).
- CTL-24 · Menor · Permisos mobile · la ficha concentra 6 diálogos y 5 tablas; los botones «Extender/Suspender/Cerrar» sirven pero «Verificar», «Aplicar», «Retirar» y «Registrar medición» quedan en tablas anchas → pestañas «Antes / Durante / Cierre» o lista de pasos con la acción en la tarjeta.
- CTL-25 · Menor · Inspección mobile · «Cancelar inspección» como enlace pequeño junto al título; un toque accidental descarta el trabajo → moverlo al menú «…» con confirmación.
- CTL-26 · Menor · Programa CPHS · enero, febrero, mayo y junio aparecen «Atrasada» al aprobar el programa en diciembre, sin forma de marcar «anterior a la activación» (FR-21, `prevention-cphs-program.ts:158`) → opción «Registrar como previa a la activación».
- CTL-27 · Observación · Permisos · «LOTO», «AST/JSA», «Peligro MIPER de origen», «Acuses 2 / 2» sin glosa → agregar glosas cortas bajo el rótulo.
- CTL-28 · Observación · CPHS · en la captura 3 titulares de las personas trabajadoras figuran con fuero «Sí»; «Fuero» se rotula «Tiene fuero sindical» y el reemplazante nace sin fuero (`committee-detail.tsx`, `prevention-cphs.ts` replace). La skill no verifica el fuero del CPHS: **No verificado**, confirmar el tratamiento con la DT antes de usar el rótulo en una certificación.

## Lo que está bien resuelto (breve)
- Captura de inspección en teléfono: botones de 44 px, barra fija Guardar/Declarar, progreso «n de N obligatorios», autoguardado y cola sin conexión.
- Hallazgo alto o crítico: CAPA obligatoria para cerrar, OT correctiva automática si el sujeto es un equipo de flota, revisión por persona distinta de quien ejecutó.
- Permisos: no se activa sin controles verificados, aislamientos aplicados con energía cero, mediciones vigentes (con calibración) y acuse de la cuadrilla; quien solicita no aprueba; suspensión automática al vencer la ventana; extensión con tope por tipo.
- CPHS: quórum por representación, acuerdos con plazo obligatorio que nacen como CAPA, calendario anual de sesiones, recordatorios de mandato, alerta por faena con más de 25 trabajadores sin comité.

## No verificado / dudas para el prevencionista
- Texto del art. 29 DS 44 sobre paridad (sobre qué conjunto de titulares se mide) y del art. 47 (negligencia inexcusable): confirmar en LeyChile.
- Listado exacto de documentos del art. 46 que debe recibir el CPHS.
- Si el chequeo de grúas, alzahombres y accesorios y el plan de izaje se llevan hoy en papel o en otro sistema.
- Si el quórum «un representante de cada parte» y la exigencia de cerrar acta sólo con quórum provienen del art. 17 del DS 54 o de un artículo del DS 44: la skill no lo detalla (`lib/prevention/cphs.ts:162`).
- «Ley 21.512 (ex DS 594)» en los marcos legales de las plantillas: la skill trata el DS 594 como vigente (art. 98 bis desde 16-01-2026); verificar la norma citada.
- Organismo administrador (mutualidad) y su programa de certificación de comités.
- Reporte de Equipos (10760 px) y acta impresa siguen truncados: lo no visto se evaluó por código.
