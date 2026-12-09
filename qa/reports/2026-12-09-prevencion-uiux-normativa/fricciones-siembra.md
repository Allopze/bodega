# Fricciones de flujo observadas al sembrar datos (2026-12-09)

Anexo del informe [Prevención: lo que hay hoy y lo que debería haber](README.md). Las fricciones las
anotaron los agentes que cargaron los datos por los servicios reales de la app (2026-12-09). Cada punto cita
el código donde ocurre; los grupos las citan por su ID (FR-xx). Las rutas de línea marcadas con «~» son
aproximadas.

## MIPER y PDTP
- FR-01 El importador RE-04 deja vacíos el representante de la empresa y el Administrador de contrato del
  encabezado, y el plazo de medidas «por implementar»; enviar la MIPER a revisión se bloquea por eso y sólo
  se descubre al enviar, con un error y no con lista previa (lib/prevention/miper/completeness.ts:38 y :75;
  lib/services/miper/workflow.ts:88-95).
- FR-02 Devolver con observaciones exige observaciones abiertas; aprobar exige cero abiertas; reenviar obliga
  a repetir la ronda técnica completa (workflow.ts:146, :171, :92).
- FR-03 Segregación poco visible: quien revisa técnicamente no puede firmar Legal y RRHH; quien elabora no
  puede revisar ni aprobar (workflow.ts:~230 resolveOwnWorkSigning; :61-63).
- FR-04 El plan de medidas de la MIPER no genera ocurrencias mientras la matriz es borrador; con riesgos
  Intolerables sin actividad no se puede enviar (lib/services/miper/program-execution.ts:~106-115; workflow.ts:92).
- FR-05 «Se hizo» en una ocurrencia exige evidencia subida en un paso aparte y fecha no futura
  (program-execution.ts:208-216; app/(app)/prevencion/miper/actions.ts:244).
- FR-06 PDTP: toda ejecución exige archivo (file_required) aunque sea un «enganche»; un programa activado a
  mitad de año rechaza meses previos con un mensaje genérico (lib/services/pdtp/executions.ts:~283, :~66).
- FR-07 PDTP: el cierre mensual se bloquea con envíos o «no aplica» pendientes en el mes/faena; no se puede
  cerrar el mes en curso ni uno anterior a la activación; un «no aplica» pendiente bloquea registrar en la
  celda (lib/services/pdtp/period-closures.ts:365-366, :407-422; executions.ts:~158).
- FR-08 PDTP: nadie aprueba lo propio; la cola depende de un segundo usuario con prevention:pdtp:approve, que
  el prevencionista de faena no tiene (executions.ts:~574).
- FR-09 PDTP: el envío a revisión del programa 2026 se bloqueó por «53 actividades sin rol ejecutor para
  acreditar el hecho» (lib/services/pdtp/lifecycle.ts:54, fulfillment.ts:1469-1478). En producción el
  programa 2026 sigue en borrador desde julio: es probable que esta compuerta sea parte del motivo.
- FR-10 PDTP: cargar la planilla en el programa activo falla («ya entró a revisión y su contenido está
  bloqueado»); la carga exige publicar antes 87 actividades candidatas del catálogo.

## Personas, EPP, estructura, indicadores
- FR-11 Productos EPP sin familia no cubren ningún requisito y nada lo avisa al entregar
  (lib/services/prevention-epp.ts:~310-318).
- FR-12 El requisito por cargo compara texto normalizado exacto: «Mecánico» no calza con «Mecánico de
  taller»; esas personas quedan fuera de la brecha sin explicación (lib/prevention/epp.ts:92-103).
- FR-13 Un requisito de EPP por cargo exige alcance global; un prevencionista de faena no puede declararlo
  (lib/services/prevention-epp.ts:~50-62).
- FR-14 Entregas de EPP retroactivas limitadas a 90 días: no se puede cargar el historial real al arrancar
  (lib/validation/operations.ts:284).
- FR-15 Indicadores: quien prepara no aprueba; sin segundo usuario el mes queda «en revisión» y la pantalla
  no dice quién debe aprobar (lib/services/prevention-indicadores.ts:~740). La evidencia de horas/dotación
  es texto libre, sin archivo.
- FR-16 Capacitación: hay que subir el archivo antes de marcar «hecha» y el error aparece recién al completar
  (prevention-training-occurrences.ts:~893). El registro por persona (asistentes) se retiró
  (app/(app)/prevencion/capacitacion/actions.ts:20-26): la capacitación no tiene nómina por RUN.
- FR-17 Delegado de SST: fecha y término manuales; la regla «un delegado vigente por faena» se conoce al
  fallar (prevention-cphs-organization.ts:~94-103). La ficha de faena no declara experto, organismo
  administrador ni horas del experto.

## CPHS, inspecciones, mapa, PPA, emergencias
- FR-18 Mapa de riesgos: sin MIPER vigente no se pueden ubicar marcadores y la pantalla no lo avisa; ofrece
  «Cargar plano» igual (lib/services/prevention-risk-map.ts:109-125). Faena por defecto Cabrero y parámetro
  ?mapWorksite= distinto del ?faena= del resto (risk-map-panel.tsx:75).
- FR-19 Programación de inspecciones: sólo 2 de 17 plantillas estaban aprobadas; programar falla con «Sólo
  puede programarse una plantilla aprobada» sin atajo (lib/services/prevention-inspections/programs.ts:55).
  Un programa con inicio pasado no genera el histórico (prevention-inspection-scheduler.ts nextDueAfter).
- FR-20 Emergencias: «Todavía no hay actividades exigibles en el programa» aparece cuando el plan está en
  borrador y no dice el motivo (lib/prevention/slot-compliance-calendar.ts:119). Quien crea el plan no puede
  aprobarlo y el mensaje no dice quién sí (prevention-emergency.ts:~418). Un plan en borrador con simulacros
  completados es un estado que la regla debería impedir.
- FR-21 CPHS: el acta cierra con heldAt distinto de scheduledFor; códigos de reunión no homogéneos
  (CPHS-2026-006 vs CPHS-2026-0007). Las 12 sesiones mensuales del programa nacen al aprobarlo: aprobarlo en
  diciembre deja enero–noviembre «Atrasadas» sin forma de marcar «anterior a la activación»
  (prevention-cphs-program.ts:158).
- FR-22 PPA: la comparación entre faenas exige 20 PPA por faena en 12 meses y con menos sólo dice «Ninguna
  faena tiene PPA suficientes» sin decir cuántos faltan (ppa-charts-section.tsx:77). createPpaSubmission
  ignora la fecha informada y usa now() (lib/services/ppa-module/evaluaciones.ts:141).

## Incidentes graves, CAPA y buzón (siembra s4)
- FR-23 La hora real de la suspensión de faena no existe: es un booleano en el reporte y el triage
  (lib/services/prevention-incidents.ts:172, :203) y en el RE-20 `suspension` es `{marked, responsible}`
  sin hora (prevention-incident-re20-schema.ts:39-46). El levantamiento sólo tiene el carril de reinicio.
- FR-24 Aviso a DT/SEREMI ya hecho por teléfono: el servicio acepta `sentAt` real y una referencia libre
  (prevention-incidents.ts:233-242), pero no hay canal (teléfono, correo, portal) ni quién atendió. El plazo
  de `fatal_dt` y `fatal_seremi` es el mismo `knownAt` (:571): los carriles nacen vencidos y cualquier aviso,
  aunque sea a los 38 minutos, queda «fuera de plazo» (`wasLate`, :1647). No existe el tipo de aviso a la
  mutualidad (enum: diat, diep, fatal_dt, fatal_seremi).
- FR-25 El reporte de un grave exige medidas inmediatas de 10+ caracteres y suspensión marcada antes de
  existir (:182-193). Es coherente con la norma, pero obliga a completarlo todo en el momento del aviso.
- FR-26 Convertir un reporte del buzón no admite personas: siempre pasa `people: []`
  (prevention-incident-reports.ts:204). El evento queda sin persona vinculada y fuera de los indicadores
  por sexo.
- FR-27 Revisión de calidad del RE-20: quien está en el equipo o guardó por última vez no puede aprobarla
  (:2330). Con prevencionista y jefe de terreno hace falta una tercera persona con `review_quality` (sólo
  admin la tiene). El rol jdpr no tiene `authorize_restart`.
- FR-28 Reinicio de faena: exige investigación completa, CAPA verificada y evidencia DT/SEREMI
  (:1698-1704); mientras tanto la faena queda «suspendida» sin fecha visible.
- FR-29 Unicidad de la CAPA por medida: `sourceItemId = re20-measure:${measure.id}` (:2504) y el índice
  único `prevention_capa_source_item_unique` es global, sin el incidente. Con ids repetidos el error es un
  «Failed query» crudo.
- FR-30 El folio EV se reserva antes del insert (`nextCodeTx`, :643) y no se revierte si la transacción
  falla: cada reporte fallido deja un hueco en la serie (EV-2026-0002 en la siembra).
- Nota: no se sembró la parte sensible cifrada (lesión, declaraciones reservadas). El servidor de capturas
  no tiene la llave de cifrado y `reportPreventionIncident` la rechaza («El dominio sensible está
  deshabilitado»). Las fichas muestran esa parte vacía o velada.
