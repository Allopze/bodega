> Anexo del informe [Prevención: lo que hay hoy y lo que debería haber](../README.md). Las capturas citadas por nombre están en `audit/screenshots/prevencion-2026-12-09/` (no versionado; ver §14 del informe) y las principales se copiaron a [evidencia/](../evidencia/).

# INC — Incidentes, investigación, acciones correctivas y coordinación

Nota de IDs: los `INC-NN` de este informe son del informe UI/UX. Los de la auditoría funcional del 2026-11-30 se citan como «AF INC-nn», «AF TRANS-01», «AF CAPA-nn».

## Pantallas revisadas
| Pantalla (ruta) | Capturas vistas | Qué es hoy (1 línea) |
|---|---|---|
| `/prevencion/incidentes` | desktop y mobile prevencion-incidentes (9 incidentes, página completa); modales | Bandeja con 2 contadores (plazos atrasados 1, fatal o grave 1), pestañas por estado, filtros tipo de evento y faena, buzón del trabajador (1 sin triar) y actividades PDTP |
| `/prevencion/incidentes/reportar` | desktop y mobile reportar; modal fecha (mobile y desktop) | Formulario de reporte con cola offline; gravedad real/potencial, medidas inmediatas, «Operación suspendida», «Hubo evacuación», una persona involucrada |
| `/prevencion/incidentes/[id]` | desktop y mobile detalle, grave (EV-2026-0010), cerrado (0003), trayecto (0005), sin-triage (0007), ep-hipoacusia (0009); modal «Seleccionar fecha» | Ficha con expediente RE-20 en 7 etapas, panel de ciclo de vida (triage, CAPA, indicadores, notificaciones, reinicio), «Carriles legales» y línea de tiempo |
| Impreso RE-20 `/prevencion/incidentes/[id]/re20/print` | desktop y mobile re20-print y grave-re20-print | Documento imprimible de ~14 secciones (RE-20-02, 04, 06, 08) con firmas |
| Reporte offline `/prevencion/incidentes/re20-offline` (público, sin sesión) | desktop y mobile re20-offline | Pantalla «Trabajo sin conexión»: borradores guardados en el equipo y formulario de reporte offline. Con equipo vacío sólo muestra un estado vacío |
| `/prevencion/incidentes/configuracion` | desktop y mobile configuracion; modales «Nuevo valor» | Catálogos y plazos de la política RE-20. Sin efecto normativo directo; no se analiza a fondo |
| `/prevencion/capa` y `/prevencion/capa/[id]` | desktop y mobile capa (21 CAPA) y capa-detalle; modales «Nueva acción» | Lista de CAPA con pestañas por estado y ficha con controles de transición, evidencia e historial |
| `/prevencion/coordinacion` y `[id]` | desktop y mobile coordinacion y detalle; modales «Agregar medida» | «Visitas y coordinación»: coordinación DS 76 / art. 20, fiscalizaciones y visitas del organismo administrador, con medidas prescritas como CAPA |

Capturas fallidas o vacías: ninguna. Todas son de página completa. La parte sensible cifrada sale vacía o velada porque el servidor de capturas no tiene la llave: no se reporta como hallazgo. Un accidente de trayecto grave y un incidente fatal real no están sembrados: INC-06 se apoya en el código para ese caso. Los reportes públicos (`/reportar-incidente`) quedan fuera del grupo, salvo lo que se cruza con la bandeja. Ley Karin no tiene captura en este grupo.

## Matriz normativa: hoy vs debería
| Requisito | Fuente [etiqueta] | Hoy en la app (pantalla/evidencia) | Estado | Debería haber |
|---|---|---|---|---|
| Definición de accidente grave (amputación, rescate o reanimación, caída >1,8 m, hiperbaria, afectación masiva) | Compendio SUSESO Libro IV Título I letra D [SUSESO/OAL] | El reporte pide «Gravedad real» (sin lesión/menor/tratamiento médico/tiempo perdido/grave/fatal) sin criterios. Triage tiene «Clasificación fatal/grave» como casilla libre (`incident-workflow-panel.tsx:133`). Ningún texto menciona 1,8 m ni rescate | No cubre | Preguntas guía en «Reportar» (¿amputación? ¿caída >1,8 m? ¿rescate o reanimación? ¿afectó a varias personas?) que marquen grave aunque no haya lesión aparente |
| Suspensión inmediata de faena y evacuación si hay riesgo de repetición | Art. 76 Ley 16.744; Compendio SUSESO [LEY][SUSESO/OAL] | Si se elige Grave/Fatal, la UI marca «Operación suspendida» y avisa «suspende la operación y documenta las medidas inmediatas» (`incident-report-form.tsx:300-306`). Sólo si el usuario escogió esa gravedad. En la ficha del grave (EV-2026-0010) la suspensión es la frase «operación suspendida» y la hora (10:25) sólo está en texto libre de las medidas inmediatas: no existe campo de hora (FR-23) | Parcial | Bloque de emergencia con instrucción explícita (detener, evacuar, preservar el sitio, sólo ingresa personal entrenado), registrado con hora |
| Aviso inmediato a Inspección del Trabajo y SEREMI de Salud, con el dato de contacto y contenido mínimo | Art. 76 Ley 16.744; Compendio SUSESO; teléfono 600 42 000 22 [LEY][SUSESO/OAL] | Se crean carriles `fatal_dt` y `fatal_seremi` (`prevention-incidents.ts:471,555`). Nada en el reporte ni en el expediente RE-20 nombra la SEREMI ni la Inspección del Trabajo, ni da el 600 42 000 22 o los datos exigidos al avisar (RUN y nombre, razón social y RUT, dirección, tipo, descripción). La grilla de acciones inmediatas sólo dice «Aviso a la autoridad (accidente grave o fatal)» como casilla (print `document.tsx`) | No cubre | Tarjeta «Accidente grave o fatal» en reporte y ficha, con ese teléfono, los datos a tener a mano y un botón por organismo |
| Registro con hora de cada aviso (IT, SEREMI, DIAT) | Compendio SUSESO; art. 71 b) DS 101 [SUSESO/OAL][LEY] | Panel «Denuncias y notificaciones»: «Registrar envío ahora» fija la hora al enviar (`sentAt: new Date()`, `incident-workflow-panel.tsx:263`), con folio de texto libre. Sólo aparece con permiso `notify`. La DIAT sí deja elegir la hora (`diat.tsx:123`) | Parcial | Fecha-hora editable (≤ ahora y ≥ conocimiento), medio, nombre de la persona que atendió, folio. Ver AF INC-05 y INC-06 |
| Reanudar sólo con autorización del fiscalizador | Art. 76 Ley 16.744 [LEY] | Formulario de «Levantamiento de la suspensión» con organismo, folio, fecha y documento de respaldo (`incident-workflow-panel.tsx:279-303`). Es lo mejor resuelto | Cubre | Adjuntar el documento (ver AF INC-06). Permitir levantar la suspensión de eventos no fatales (AF INC-02) |
| DIAT ≤ 24 h | Art. 71 b) DS 101 [LEY] | Etapa 3 «DIAT» con borrador interno, plazo legal visible y registro de presentación con folio (`diat.tsx`). El reloj parte del conocimiento | Cubre | Alerta al reportar a quien debe presentarla (AF TRANS-01) |
| DIEP (enfermedad profesional) | DS 101 [LEY] | Tipo «Presunta enfermedad profesional» crea carril `diep`. No hay etapa ni borrador DIEP: sólo el panel genérico, con la etiqueta cruda `DIEP` (`incident-workflow-panel.tsx:263`) | Parcial. EV-2026-0009 lo confirma en pantalla | Etapa o bloque DIEP equivalente a la DIAT, con vínculo a vigilancia de la salud |
| Distinguir incidente peligroso, accidente con tiempo perdido, trayecto, enfermedad profesional | Art. 73 DS 44 [LEY] | «Tipo de evento» tiene incidente peligroso, accidente del trabajo, de trayecto y presunta EP. Gravedad «Con tiempo perdido» separada. Trayecto con DIAT | Parcial | El trayecto real sembrado (EV-2026-0005, 4 días de reposo) se ve bien: sólo carril DIAT y etapas 4 a 7 «no aplica». Un trayecto marcado grave abriría carriles `fatal_dt` y `fatal_seremi` por código (`requiredIncidentNotificationTypes`), pero los de trayecto no se suspenden ni notifican a fiscalizadores (6.4). Excluir trayecto de ese camino |
| Registro de incidentes peligrosos con lugar, fecha, hora, personas, descripción, causas y acciones | Art. 73 DS 44; FUF 46 [LEY] | Se captura casi todo, pero el expediente de un incidente sin lesión exige un RE-20 de 7 etapas | Parcial | Vía corta para incidente sin lesión: sólo hechos, causa y acción |
| Registro de accidentes y EP con sexo; tasas por sexo (frecuencia mensual, gravedad semestral) | Arts. 73-74 DS 44; FUF 46 [LEY] | La tabla de personas tiene `sex` y el Excel lo exporta, pero ningún formulario lo escribe: el reporte pide sólo «Referencia mínima» y «Empleador»; la ficha reservada no tiene sexo ni vínculo con el padrón (AF INC-10). El RE-20 tiene «Sexo (registro estadístico)» dentro del JSON del expediente, que no alimenta los indicadores | No cubre | Selector de persona del padrón al reportar (copia sexo, cargo y antigüedad) y campo «Sexo» obligatorio si no hay vínculo |
| Investigación con enfoque de género, participación de trabajadores, CPHS y Departamento, medidas con responsable y plazo, actualizar MIPER | Art. 71 DS 44; FUF 59 [LEY] | RE-20: equipo investigador, árbol de causas, sección «Enfoque de género e inclusión», medidas, verificación «Se actualizó la matriz IPER». CAPA con responsable y plazo | Cubre | La sección de género en el impreso sale vacía; hacerla obligatoria al cerrar |
| CPHS decide negligencia inexcusable | Art. 47 DS 44; FUF 38 [LEY] | El impreso tiene «Pronunciamiento del Comité Paritario» con cita de «art. 70, Ley 16.744» (correcto). Reunión extraordinaria del CPHS ante accidente grave o fatal (art. 39) no se dispara | Parcial | Al clasificar grave o fatal, crear la reunión extraordinaria del CPHS y mostrarla en la ficha |
| Aviso a mandante (ITO o administrador de contrato) | [MANDANTE] | No hay campo ni carril de aviso al mandante; sólo «Administrador de contrato» como firma del RE-20 | No cubre | Carril «Aviso al mandante» con hora y nombre del ITO |
| Responsabilidad de Chome cuando el accidentado es suyo en faena ajena | Compendio SUSESO [SUSESO/OAL] | El reporte pide «Empresa o empleador» en texto libre | Parcial | Indicar «persona de Chome en faena de mandante» y avisar que Chome notifica y suspende |
| Coordinación con mandante (art. 20 DS 44, DS 76) | Art. 20 DS 44; DS 76 [LEY] | `/coordinacion` registra entregas y recepciones, con alerta de reciprocidad por faena. La pantalla no cita DS 76 ni cuántos días rige cada obligación | Parcial | Ver INC-09 |
| Medidas prescritas por fiscalizadores (art. 70) | Art. 70 y ss. DS 44 / [GUÍA] No verificado el artículo exacto | Cada fiscalización permite «Agregar medida»: hallazgo, responsable, plazo y prioridad como CAPA. No deja cerrar con medidas abiertas (`prevention-external-engagements.ts:191-202`) | Parcial | Plazo oficial de la resolución, fecha del acta y adjunto. «No verificado»: confirmar el artículo con la skill |
| Ley Karin: denuncias y reserva | Art. 211-A y 211-C CT; DS 21/2024 [LEY] | Las denuncias de acoso no pasan por Incidentes: no hay tipo «acoso» en los ocho tipos de evento. Viven en casos reservados (`prevention-reserved-cases.ts`, categoría `ley_karin`) | No verificable | El otro grupo debe evaluar esa pantalla. Desde aquí, ver INC-13 |

## Hallazgos (ordenados por severidad)

### INC-01 · Crítico · El flujo de accidente grave o fatal no guía a avisar a la Inspección del Trabajo ni a la SEREMI
- **Pantalla:** `/prevencion/incidentes/reportar`, `/prevencion/incidentes/[id]` · desktop-prevencion-incidentes-reportar.png, mobile-prevencion-incidentes-reportar.png, desktop-prevencion-incidentes-detalle.png
- **Requisito:** suspender la faena, evacuar si hay riesgo de repetición y avisar de inmediato a la Inspección del Trabajo y a la SEREMI de Salud (600 42 000 22). Reanudar sólo con autorización del fiscalizador — **Fuente:** art. 76 Ley 16.744; Compendio SUSESO Libro IV, Título I, letra D [LEY][SUSESO/OAL]
- **Hoy:** al elegir Grave o Fatal aparece una alerta amarilla: «suspende la operación y documenta las medidas inmediatas» (`incident-report-form.tsx:300-306`). No hay teléfono ni nombre del organismo, ni qué datos dar al avisar (nombre y RUN, razón social y RUT, dirección, tipo, descripción), ni nada sobre evacuar o dejar el sitio intacto. En la ficha, los avisos están en la columna lateral («Carriles legales») como «Fatal: Dirección del Trabajo» y «Fatal: Seremi de Salud», con plazo `knownAt` y sin instrucción (`[id]/page.tsx:36-42,257`). La grilla del preliminar sólo tiene la casilla «Aviso a la autoridad (accidente grave o fatal)». Quien reporta en terreno desde el celular no ve nada de esto. Los carriles se crean en el servidor, pero nada avisa a quien reporta (AF TRANS-01).
- **Debería:** al elegir Grave/Fatal o cumplir un criterio de la skill, mostrar en el reporte una tarjeta de emergencia (`Callout tone="danger"`, ya existe) con cuatro pasos numerados: detener y evacuar; llamar a la SEREMI de Salud y a la Inspección del Trabajo (600 42 000 22, botón «Llamar» en móvil) con los datos a tener a mano; avisar al mandante; no reanudar sin autorización. Tras enviar, abrir la ficha con la tarjeta arriba y los tres avisos (IT, SEREMI, mandante) como filas con botón «Registré el aviso» que pida hora, medio y folio. Y una alerta («Mis pendientes») a quienes puedan avisar. Reutilizar `Callout` y el carril existente.
- **Con las capturas nuevas:** en EV-2026-0010 los avisos a IT (11:10) y SEREMI (11:18) quedaron escritos a mano en el campo de evidencia («Aviso telefónico a la Inspección del Trabajo de Los Ángeles a las 11:10; atendió funcionaria de turno»). La ficha no ofrece ningún campo, teléfono ni guía para hacerlo; la grilla del preliminar sólo tiene «Aviso a la autoridad (accidente grave o fatal): Sí / Prevencionista», sin hora. En EV-2026-0007 (pluma a menos de 1 m de línea de media tensión, potencial Fatal) el reporte quedó «Reportado» sin triage, sin alerta y con «Este tipo no genera DIAT/DIEP o notificación fatal-grave». Confirmado.
- **Cruce:** AF TRANS-01; AF INC-06 y AF INC-08 (alerta que no insiste)

### INC-02 · Crítico · El accidente grave sin lesión aparente no se detecta: la clasificación depende de que la persona elija «Grave»
- **Pantalla:** `/prevencion/incidentes/reportar` · desktop-prevencion-incidentes-reportar.png
- **Requisito:** caída de más de 1,8 m, rescate o reanimación o afectación masiva obligan a notificar y suspender aun sin lesión aparente — **Fuente:** Compendio SUSESO (skill 6.4) [SUSESO/OAL]
- **Hoy:** «Gravedad real conocida» es una lista de lesiones y no menciona esos criterios. La casilla de clasificación fatal/grave aparece sólo en el triage, después del reporte (`incident-workflow-panel.tsx:133`). Un evento «Sin lesión conocida» con caída desde 3 m pasa como incidente peligroso, sin carriles ni suspensión. Corregir después la clasificación no se puede (AF INC-02). Tampoco hay alerta al marcar «Operación suspendida» en un evento no grave.
- **Debería:** debajo del tipo de evento, una pregunta de cuatro casillas («¿Hubo caída de más de 1,8 m, rescate o reanimación, amputación o afectación de varias personas?»). Si marca alguna, el evento pasa a grave, activa INC-01 y exige medidas inmediatas. Si el usuario duda, ofrecer «No lo sé: avisar a Prevención ahora».
- **Con las capturas nuevas:** EV-2026-0007 muestra el triage con «Gravedad real: Sin lesión», «Potencial: Fatal» y «Clasificación fatal/grave» sin marcar; nada sugiere marcarla. FR-25: un grave exige medidas inmediatas de 10+ caracteres y suspensión marcada antes de existir el reporte. Confirmado.
- **Cruce:** AF INC-02

### INC-03 · Crítico · Un accidente grave reportado sin conexión no se avisa a nadie y la pantalla offline no da el teléfono de emergencia
- **Pantalla:** `/prevencion/incidentes/re20-offline` · desktop-prevencion-incidentes-re20-offline.png, mobile-prevencion-incidentes-re20-offline.png
- **Requisito:** aviso inmediato a IT y SEREMI; DIAT ≤ 24 h — **Fuente:** art. 76 Ley 16.744; art. 71 b) DS 101 [LEY]
- **Hoy:** el texto dice que el reporte «se envía cuando abras la aplicación con conexión» y que al cerrar sesión se borra (`offline-shell.tsx`). Un reporte grave guardado sin señal no tiene ninguna indicación de llamar por teléfono. En el formulario offline el callout de grave aparece igual, sin teléfono. Faena = sin señal es el caso típico. La cola marca como rechazo permanente cualquier `ok:false` (AF INC-11) y la pantalla es pública con borradores en claro (AF INC-12).
- **Debería:** si el evento es grave o fatal, antes de «Guardar para enviar después» mostrar una pantalla de dos botones: «Llamar al 600 42 000 22» y «Llamar a Prevención» (enlaces `tel:`, funcionan sin datos), con el texto «Guardar no reemplaza el aviso». Dejar en la cola la hora y el medio de ese aviso telefónico y copiarlos a los carriles al sincronizar.
- **Con las capturas nuevas:** EV-2026-0007 llegó por la cola offline: ocurrió el 07-12 a las 15:40 y se sincronizó el 09-12 (línea de tiempo: «Sincronización de reporte offline»). Dos días entre el hecho y el registro, sin aviso intermedio. Confirmado.
- **Cruce:** AF INC-11, AF INC-12

### INC-04 · Mayor · La hora de cada aviso se fija «ahora» y no se puede declarar el aviso ya hecho
- **Pantalla:** `/prevencion/incidentes/[id]` · desktop-prevencion-incidentes-detalle.png
- **Requisito:** dejar registro con hora de cada aviso — **Fuente:** art. 76 Ley 16.744 [LEY]; skill 7.14 [GUÍA]
- **Hoy:** en «Denuncias y notificaciones» el botón «Registrar envío ahora» manda `sentAt: new Date().toISOString()` (`incident-workflow-panel.tsx:263`). Si el aviso a la SEREMI se hizo a las 10:05 y se anota a las 16:40, queda a las 16:40 y la plataforma cuenta atraso. La DIAT sí permite escoger la hora (`diat.tsx:123`), pero con una fecha sin tope (AF INC-05). Sólo se pide folio; falta medio (teléfono, correo, portal), nombre de quien avisó y de quien lo recibió. El panel sólo se ve con permiso `notify`.
- **Con las capturas nuevas (FR-24):** el servicio acepta `sentAt` real y referencia libre, pero no hay canal ni quién atendió, y no existe aviso a la mutualidad. Además la hora ingresada para IT/SEREMI queda tras el plazo `knownAt`: ver INC-22.
- **Debería:** igual que la DIAT: fecha-hora editable con tope (≤ ahora, ≥ conocimiento), «Medio» (teléfono/portal/correo), «Quién avisó» (por defecto el usuario), «Quién recibió» y folio. Guardar siempre la hora de registro aparte. Reutilizar `Re20DateTime`.
- **Cruce:** AF INC-05, AF INC-06

### INC-05 · Mayor · Las personas del incidente no llevan sexo ni vínculo al padrón, así que las tasas por sexo quedan vacías
- **Pantalla:** `/prevencion/incidentes/reportar`, ficha reservada · desktop-prevencion-incidentes-reportar.png
- **Requisito:** registro de accidentes y EP con sexo y tasas diferenciadas por sexo — **Fuente:** arts. 73-74 DS 44; FUF 46 [LEY]
- **Hoy:** «Hay una persona involucrada» pide «Referencia mínima» y «Empleador». `workerId` y `sex` no se escriben desde ninguna pantalla (`incident-report-form.tsx:170-183`; `sensitive-person-form.tsx`). El servicio sólo copia el sexo si viene `workerId` (`prevention-incidents.ts:712`). Sólo se admite una persona por reporte. «Sexo (registro estadístico)» del RE-20 queda en el JSON del expediente y en el impreso, sin llegar a los indicadores (`prevention-indicadores.ts:226`).
- **Debería:** en el bloque de persona, un selector del padrón de la faena (como en EPP) que copie nombre, sexo, cargo y antigüedad. Sin vínculo (tercero), pedir «Sexo» obligatorio. Permitir varias personas. Mostrar en la bandeja si faltan datos («Sin sexo registrado») para que Prevención lo complete antes del cierre.
- **Con las capturas nuevas:** en el impreso de EV-2026-0010 «Sexo (registro estadístico): Hombre» está en el RE-20 y la persona aparece con nombre completo en «Personas involucradas», pero la clasificación para indicadores DS 44 sigue plegada y sin sexo en la fila. FR-26: al convertir un reporte del buzón se pasa `people: []` (`prevention-incident-reports.ts:204`): el evento queda sin persona y fuera de las tasas por sexo.
- **Cruce:** AF INC-10, AF INC-13

### INC-06 · Menor · Un accidente de trayecto marcado grave dispararía carriles de suspensión y aviso a fiscalizadores (sólo por código)
- **Pantalla:** `/prevencion/incidentes/reportar` · desktop-prevencion-incidentes-reportar.png
- **Requisito:** los accidentes de trayecto no se suspenden ni se notifican a fiscalizadores — **Fuente:** Compendio SUSESO (skill 6.4) [SUSESO/OAL]
- **Hoy:** la captura de EV-2026-0005 (trayecto, tiempo perdido, 4 días de reposo) está bien resuelta: único carril DIAT, etapas 4 a 7 «no aplica: el protocolo pide solo los pasos 1 a 3». El defecto no se ve en pantalla porque ese caso no es grave; se mantiene por código y baja a Menor. `requiredIncidentNotificationTypes` agrega `fatal_dt`, `fatal_seremi` y `restart_authorization` a cualquier evento con `isFatalOrSerious`, incluido `commute_accident` (`prevention-incidents.ts:473-481`), y la UI marca «Operación suspendida» al elegir Grave. Se generan avisos atrasados que no corresponden y se contaminan los contadores «Fatal o grave».
- **Debería:** para trayecto, DIAT sí, pero sin los carriles de fiscalizadores ni la compuerta de reinicio. Si el usuario elige Grave en un trayecto, mostrar «Un accidente de trayecto no suspende la faena ni se avisa a IT/SEREMI; sí se presenta la DIAT».
- **Cruce:** —

### INC-07 · Mayor · No hay etapa de DIEP ni de vigilancia de la salud
- **Pantalla:** `/prevencion/incidentes/[id]` · desktop-prevencion-incidentes-detalle.png
- **Requisito:** DIEP para enfermedades profesionales; investigación de EP — **Fuente:** skill 7.13-7.14; art. 71 DS 44 [LEY]
- **Hoy:** el tipo «Presunta enfermedad profesional» crea el carril `diep`, pero el expediente RE-20 tiene una etapa «DIAT» (`diat.tsx`) con campos de accidente («Qué hacía la persona al momento del accidente»). Para una EP sólo queda el panel genérico con la etiqueta cruda `DIEP`.
- **Con las capturas nuevas:** en EV-2026-0009 la ficha dice «3. DIAT: no aplica. La DIAT corresponde solo a accidentes…» y no hay etapa de reemplazo; el preliminar sigue con campos de accidente (Lesión, Turno, Acciones inmediatas). La DIEP está «Atrasada» («Plazo legal vencido» en la bandeja) y se registra con el formulario genérico (folio y observaciones). Confirmado.
- **Debería:** cuando el tipo es EP, la etapa 3 se llama «DIEP» y pide agente causal, puesto, fecha de inicio de síntomas y exposición. Enlazar con la vigilancia de la salud del puesto (skill 7.22).
- **Cruce:** —

### INC-08 · Mayor · «ODI» sigue en el expediente RE-20 y en su impreso
- **Pantalla:** impreso RE-20, etapa «Declaraciones», investigación · desktop-prevencion-incidentes-re20-print.png
- **Requisito:** «ODI» u «Obligación de Informar» del DS 40 es hoy información de los riesgos laborales, art. 15 DS 44 — **Fuente:** skill 2.6; art. 15 DS 44 [LEY]
- **Hoy:** «ODI / información de riesgos» en `print/document.tsx:95,105,474`, `stages/investigacion/checks.ts:34,59`, `team-section.tsx:127` y «Obligación de informar los riesgos (ODI)» en `declaraciones/interview.tsx:51`. Como la información de riesgos es lo más sancionado, el expediente debería preguntar si se entregó antes de empezar, con fecha y registro.
- **Con las capturas nuevas:** el impreso de EV-2026-0010 trae «ODI / información de riesgos: Sí» sin fecha ni fuente. 
- **Debería:** renombrar a «Información de riesgos laborales (art. 15 DS 44)» y pedir fecha de entrega y enlace al registro de la persona (ficha del trabajador). El anexo «F» del control de anexos igual.
- **Cruce:** —

### INC-09 · Mayor · Coordinación con mandante: no hay vínculo con DS 76 ni lista de lo que debe intercambiarse, y las fiscalizaciones no tienen plazo oficial
- **Pantalla:** `/prevencion/coordinacion` · desktop-prevencion-coordinacion.png, mobile-prevencion-coordinacion.png
- **Requisito:** coordinación preventiva con el mandante y otras empresas; DS 76 — **Fuente:** art. 20 DS 44; DS 76 [LEY]
- **Hoy:** la lista tiene Fecha, Tipo, Contraparte, Asunto, Faena, Medidas, Estado y «Agregar medida / Cerrar». Muestra una alerta de reciprocidad (`engagements-workbench.tsx:64-88`) pero la pantalla no menciona DS 76 ni qué se intercambia (riesgos existentes, programa, dotación); el asunto es texto libre. Las medidas de una fiscalización piden «Plazo», pero no la fecha de la resolución ni un adjunto del acta (N° de acta es texto). La descripción de página («con sus medidas prescritas …») sale cortada. «Cerrar» sin confirmar el contenido.
- **Debería:** al registrar coordinación, lista de verificación de la información que se entrega y recibe (riesgos de la faena, programa de trabajo, dotación, plan de emergencia, accidentes). En una fiscalización: fecha del acta, funcionario, plazo fijado, adjunto, y sugerir alerta para la fecha de cumplimiento. Mostrar «Prescritas por la IT» en lugar de «Medidas».
- **Cruce:** —

### INC-10 · Mayor · La pantalla pública offline filtra datos de casos al equipo compartido
- **Pantalla:** `/prevencion/incidentes/re20-offline` · desktop-prevencion-incidentes-re20-offline.png
- **Requisito:** protección de información sensible en los registros — **Fuente:** art. 73 inc. final DS 44 [LEY]
- **Hoy:** sin sesión muestra borradores de investigación del último usuario (`offline-shell.tsx`). Ya reportado en AF INC-12; aquí se suma que el mensaje no informa a la persona que otro puede leer lo guardado.
- **Debería:** cifrado o reautenticación local, aviso visible «Este equipo guarda casos abiertos» y purga al expirar la sesión.
- **Cruce:** AF INC-12, AF INC-13

### INC-11 · Mayor · Una CAPA muestra estados y datos en inglés crudo: «high», «reconciled», «pending», «created»
- **Pantalla:** `/prevencion/capa/[id]` · desktop-prevencion-capa-detalle.png, mobile-prevencion-capa-detalle.png
- **Requisito:** medidas correctivas con responsable, plazo, verificación y eficacia — **Fuente:** art. 71 DS 44 [LEY]; A6 del repo
- **Hoy:** la ficha muestra «Prioridad / plazo: high · 2026-06-20», «Conciliación: reconciled», «Eficacia: pending» y «Historial inmutable: created»; la evidencia expone la ruta interna `storage/captures/capa-guarda-lateral.jpg`. Un fiscalizador o el CPHS no entiende «reconciled» ni puede abrir el archivo. La lista no tiene columna de verificación de eficacia. Se acepta evidencia con ruta inexistente (AF CAPA-01), una CAPA cancelada bloquea el cierre del incidente (AF CAPA-03) y se asigna a quien no puede verla (AF CAPA-05).
- **Debería:** etiquetas en español con `Badge` («Alta», «Conciliada», «Eficacia pendiente de verificar»), fecha con `formatDate` y evidencia como enlace descargable con nombre. Mostrar «Plazo vencido hace N días» en la ficha. Reutilizar los mapas de etiquetas de la lista.
- **Cruce:** AF CAPA-01, AF CAPA-03, AF CAPA-05

### INC-12 · Menor · Etiquetas crudas en el panel de notificaciones y términos jerga en la ficha
- **Pantalla:** `/prevencion/incidentes/[id]` · desktop-prevencion-incidentes-detalle.png
- **Requisito:** estados legibles — **Fuente:** A6 del repo [BP]
- **Hoy:** el panel «Denuncias y notificaciones» imprime `lane.notificationType.toUpperCase()` (`incident-workflow-panel.tsx:263`): «FATAL_DT», «FATAL_SEREMI» (visibles en EV-2026-0010). En la columna lateral el mismo carril sale como «Fatal: Dirección del Trabajo» en un accidente grave, no fatal. La página tiene un mapa `NOTIFICATION_LANE_LABELS` (`[id]/page.tsx:36`) que el panel no usa. «Denuncias» confunde con la denuncia de Ley Karin. «Triage» y «CAPA» sin glosario.
- **Debería:** reutilizar el mapa y renombrar a «Avisos legales». Llamar el carril «Aviso a la Dirección del Trabajo (grave o fatal)». Además el aviso hecho a los 38 minutos (11:10 tras conocer a las 10:32) muestra «Atraso/escalamiento conservado» (ver INC-22). Explicar CAPA en la primera mención («acción correctiva y preventiva»).
- **Cruce:** —

### INC-13 · Menor · No hay camino visible para denuncias de acoso o violencia (Ley Karin) desde Incidentes
- **Pantalla:** `/prevencion/incidentes/reportar` · desktop-prevencion-incidentes-reportar.png
- **Requisito:** canales de denuncia informados y reserva; los eventos de violencia o acoso externo también se registran — **Fuente:** art. 211-A CT; DS 21/2024; art. 7 DS 44 [LEY]
- **Hoy:** el tipo de evento tiene ocho opciones y ninguna es acoso o violencia, ni siquiera violencia externa (agresión de un tercero). Los casos reservados viven en `prevention-reserved-cases.ts` (categoría `ley_karin`), fuera de este grupo. El buzón público y la bandeja muestran el nombre de quien reportó a la línea de mando (AF INC-09), lo que desincentivaría una denuncia sensible por esa vía.
- **Debería:** texto en «Tipo de evento»: «Si se trata de acoso o violencia en el trabajo, no lo registres aquí: usa el canal reservado» con enlace. No exponer el reportante a quien sólo reporta. Evaluar con el grupo GOB el checklist 7.17.
- **Cruce:** AF INC-09, AF PRIV-01

### INC-14 · Menor · La bandeja no muestra qué hay que hacer ni la hora de los avisos
- **Pantalla:** `/prevencion/incidentes` · desktop-prevencion-incidentes.png, mobile-prevencion-incidentes.png
- **Requisito:** plazos vigilados — **Fuente:** art. 71 b) DS 101 [LEY]; TB3 y TB5 del repo
- **Hoy:** dos contadores (Plazos atrasados 1; Fatal o grave 1) más 9 pestañas de estado; filas con código, faena, ocurrencia, gravedad y estado. La única señal de plazo es un texto rojo «Plazo legal vencido» bajo el estado de EV-2026-0009; no hay columna del siguiente plazo (DIAT, aviso) ni filtro «Requiere tu atención». El grave EV-2026-0010 y el reporte sin triage EV-2026-0007 («Reportado», potencial Fatal) no se distinguen por nada más que la gravedad. Un evento «Pendiente CAPA» no dice quién debe actuar. La pestaña «Todos 1 / Abiertos 1» duplica la cifra.
- **Debería:** columna «Siguiente plazo» («DIAT vence en 3 h»), filtro «Requiere tu atención» y la fila fatal/grave con insignia roja «Suspendida · avisar IT/SEREMI».
- **Cruce:** AF TRANS-01

### INC-22 · Mayor · Los carriles de aviso a DT y SEREMI nacen vencidos y un aviso a los 38 minutos queda «fuera de plazo»
- **Pantalla:** `/prevencion/incidentes/[id]` · desktop-prevencion-incidentes-grave.png
- **Requisito:** aviso inmediato a IT y SEREMI y registro con hora — **Fuente:** art. 76 Ley 16.744; Compendio SUSESO [LEY][SUSESO/OAL]
- **Hoy:** el plazo de `fatal_dt` y `fatal_seremi` es el mismo `knownAt` (`prevention-incidents.ts:571`) y `wasLate` se calcula contra él (:1647) (FR-24). En EV-2026-0010 se conoció a las 10:32 y se avisó a la DT a las 11:10 y a la SEREMI a las 11:18, pero ambos carriles muestran «Atraso/escalamiento conservado: 24-11-2026 10:32» y la línea de tiempo dice «Notificación registrada fuera de plazo». La ley dice «inmediato» sin horas, de modo que la plataforma marca atraso desde el segundo cero y dispara alertas falsas (el contador «Plazos atrasados» de la bandeja).
- **Debería:** mostrar el tiempo transcurrido («avisado a los 38 min») en vez de «atraso»; definir en la política RE-20 una tolerancia (p. ej. 1 h, a confirmar con Prevención y marcada como [BP]) y avisar sólo al superarla. Un aviso hecho no debe quedar con marca roja.
- **Cruce:** AF INC-08 (el recordatorio sólo avisa una vez)

### INC-23 · Mayor · La suspensión de faena no tiene hora ni responsable, y el reinicio queda sin fecha visible
- **Pantalla:** `/prevencion/incidentes/[id]` · desktop-prevencion-incidentes-grave.png
- **Requisito:** suspender de inmediato y reanudar sólo con autorización — **Fuente:** art. 76 Ley 16.744 [LEY]
- **Hoy:** la suspensión es un booleano en el reporte y el triage y `{marked, responsible}` en el RE-20 (FR-23; `prevention-incident-re20-schema.ts:39-46`). La hora real (10:25 en EV-2026-0010) sólo existe como texto de las medidas inmediatas. La ficha dice «Fatal/grave · operación suspendida» sin desde cuándo ni quién. Para reiniciar hace falta investigación completa, CAPA verificada y evidencia DT/SEREMI (FR-28); mientras tanto no se ve cuántos días lleva detenida la faena. Un jefe de operaciones puede no tener `authorize_restart` (FR-27).
- **Debería:** campos «Suspendida desde» (fecha-hora), «Quién la ordenó» y, tras el reinicio, «Autorizada el… por…». Mostrar en la cabecera «Faena suspendida hace N horas» y un indicador de reinicio pendiente en la bandeja.
- **Cruce:** AF INC-02

## Usabilidad y móvil (sin efecto normativo directo)
- INC-15 · Menor · Reportar (móvil) · el formulario ocupa ~3 pantallas antes de llegar a gravedad, medidas y «Operación suspendida». En una emergencia lo urgente queda al final → subir un interruptor «Es grave o fatal» arriba y plegar Empresa, Lugar y Relato.
- INC-16 · Menor · Reportar · «Empresa o empleador» es texto libre y obligatorio sin sugerencia → precargar la razón social de la faena y ofrecer lista de contratistas.
- INC-17 · Menor · Ficha (móvil) · la barra inferior fija «Guardar / Ir a 2. Declaraciones» tapa el botón «Completar jefatura a cargo» de la tarjeta «Siguiente paso» (mobile-prevencion-incidentes-detalle.png) → dejar espacio inferior en el cuerpo.
- INC-18 · Menor · Ficha · en EV-2026-0010 «Plazo crítico: Sin atraso abierto» convive con «vencido hace 13 días» en «Siguiente paso» y con «Atraso/escalamiento conservado» en dos carriles; en EV-2026-0005 «vencido hace 81 días». Antes: «Plazo vencido hace 184 días» y «Sin atraso abierto» conviven en la misma pantalla (la tarjeta superior sólo cuenta carriles y la «Siguiente paso» el plazo interno del preliminar). Es ambiguo → unificar en un solo «Plazo crítico».
- INC-19 · Observación · Impreso RE-20 · 14 secciones con casi todos los campos en «—» cuando falta información (incluye «Enfoque de género»); no distingue «no aplica» de «no registrado». El pie dice «Los registros de la plataforma no constituyen firma electrónica legal»: correcto, pero debería existir espacio para ruta de firma y fecha de revisión.
- INC-20 · Observación · Coordinación · «Agregar medida» y «Cerrar» repetidos en cada fila (TB4): llevar a `RowActions`. La columna «Medidas» muestra «—» en vez de «Sin medidas».
- INC-24 · Observación · Ficha · aprobar la revisión de calidad exige una tercera persona con `review_quality`, que sólo tiene el administrador (FR-27); la pantalla no dice quién puede aprobar (ya en AF INC-01). Una CAPA sin evidencia o con ids repetidos de medida falla con «Failed query» crudo (FR-29).
- INC-25 · Observación · Bandeja · la serie EV salta de 0001 a 0003: los folios de reportes fallidos no se revierten (FR-30) y un fiscalizador vería huecos sin explicación.
- INC-21 · Observación · CAPA · fuente con códigos internos («CPHS», «PPA», «cgrd» en minúscula y «Manual · hallazgo-captura-1») → etiquetas de fuente en español con enlace al origen.

## Lo que está bien resuelto (breve)
- Autorización de reinicio con organismo, folio, fecha y documento, y la nota del art. 76 (`incident-workflow-panel.tsx:279-303`).
- DIAT con borrador interno, plazo legal de 24 h visible y registro de hora y folio, sin duplicar datos.
- La gravedad «Grave/Fatal» fuerza «Operación suspendida» y medidas inmediatas obligatorias.
- Cola offline con idempotencia, conservación de lo tecleado y descarte con confirmación.
- Separación de datos reservados con propósito de acceso auditado, incluido el intento denegado.
- Coordinación: alerta de reciprocidad del art. 20 y bloqueo de cierre con medidas prescritas abiertas.
- Indicadores: la clasificación de personas con días de ausencia y de cargo, con reposo por fechas (norma de gravedad semestral).

## No verificado / dudas para el prevencionista
- Artículo exacto del DS 44 para «medidas prescritas por fiscalización» (la skill no lo cita): **No verificado**; confirmar en LeyChile.
- Quién en Chome hace el aviso a IT y SEREMI y por qué medio: ¿teléfono o portal? Define el diseño de INC-01 y INC-04.
- Si Chome tiene faenas con accidentados de Chome en recintos de mandante: la skill indica que Chome debe notificar; ¿hay un procedimiento con el ITO de cada mandante?
- Organismo administrador y cotización adicional: no confirmados (afecta DIAT/DIEP y a quién se avisa).
- Las capturas no incluyen un incidente grave ni de trayecto, ni un DIEP: se evaluaron por código.
- Ley Karin: no se vio la pantalla de casos reservados (otro grupo); falta confirmar que el flujo de 30 días y la derivación a la IT en 3 días estén allí.
