# Revisión T0 (Fase 0), rango 62aae0e91^..f84c85d38

Sólo lectura. No corrí tests (el brief lo prohíbe por el lock). Línea citada = versión en f84c85d38 salvo que diga HEAD (la rama ya tiene 30 commits más; verifiqué en HEAD que los hallazgos 1-7 siguen vigentes).
Sin bloqueantes de seguridad (autorización por faena correcta en las acciones nuevas, salvo H4). Hay 2 hallazgos Altos sobre el núcleo 0-A/0-B.

## Hallazgos

### Alta

**H1. INC-10 no se cumple: la pantalla pública sin conexión sigue mostrando los casos de la última persona, sólo con un aviso.**
- `app/(public)/prevencion/incidentes/re20-offline/offline-shell.tsx:42-60,106-113`; `lib/prevention/re20-offline-drafts.ts:181-193`.
- Plan: «no muestra borradores de otros usuarios del equipo». El commit agrega un Callout «Si no es tuyo, no lo uses: bórralo» y un botón «Borrar lo guardado»; `lastRe20OfflineDraftOwner()` sigue devolviendo al dueño de la última entrada y el shell monta su expediente RE-20 completo (`sensitivePayload`, declaraciones) y su cola, sin sesión.
- Escenario: la persona A deja de usar el equipo sin cerrar sesión (la sesión vence, o el cierre falla sin red). B abre `/prevencion/incidentes/re20-offline` (ruta pública, `lib/security/public-paths.ts:28`), ve y edita los casos de A. El nuevo reporte de B además se encola con `userId = ownerUserId` de A (`:199`) y se sincroniza a nombre de A.
- Corrección: exigir sesión viva para mostrar borradores, o pedir una confirmación/clave del dueño; como mínimo no cargar `sensitive` ni la cola sin comprobar que la sesión actual coincide con `ownerUserId`.

**H2. El aviso telefónico «declarado» nace como carril «Enviada» con evidencia de relleno y no se puede completar ni se detecta al cerrar.**
- `lib/services/prevention-incidents.ts:630-640` (HEAD `:670`) crea DT y SEREMI con `status:"sent"`, `sentAt`, `channel` y `evidenceReference:"Aviso declarado al reportar el evento; falta folio o nombre de quien atendió"`.
- Efectos verificados:
  - `NoticeLaneCard` oculta el formulario si `done` (`incident-workflow-panel.tsx:216,242`), así que nadie puede cargar el folio ni quién recibió.
  - La compuerta de cierre sólo pide `evidenceReference` no vacío (`:1623-1629`) y el reinicio igual (`:1892`): el texto de relleno pasa.
  - `pendingImmediateNotice` y `incidentNextAction` ya no marcan «Avisar» (`page.tsx`, `incidents.ts`), la `EmergencyCallCard` de la ficha desaparece y la escalada de 60 min nunca corre.
- Escenario: sin conexión, el supervisor marca «Ya llamé por teléfono» (casilla sin verificación) y guarda. Al sincronizar, el evento fatal queda con ambos avisos a la autoridad «Enviados» sin folio ni receptor, y puede cerrarse y reiniciarse la faena con esa «evidencia».
- Corrección: dejar esos carriles en `pending` con la hora declarada precargada (o `sent` pero con la marca «sin folio» como pendiente) y mantener visible el formulario hasta que haya folio/receptor; que las compuertas rechacen el texto de relleno.

### Media

**H3. El carril «Aviso al mandante» dice ser opcional y no bloquea el cierre, pero sí lo bloquea.**
- `prevention-incidents.ts:1982-2030` (comentario `:1988`) crea el carril `pending`; `assertTransition` (`:1623`) exige que todo carril esté en `sent/acknowledged/not_required/authorized` y con evidencia (`:1628`). No hay forma de marcarlo `not_required` ni de quitarlo.
- Escenario: Prevención pulsa «Agregar aviso al mandante» por si acaso; el incidente ya no puede cerrarse hasta inventar una evidencia.
- Corrección: excluir `mandante` de `blocked`/`missingEvidence`, o permitir descartarlo.

**H4. `listRe20QualityReviewersAction` no verifica el alcance de faena (INC-24).**
- `app/(app)/prevencion/incidentes/[id]/re20/quality-reviewers-action.ts:15-31`: sólo `guardPermission("prevention:incidents:view")` y luego lee la faena del incidente y devuelve nombres de quienes tienen `review_quality` en ella.
- Escenario: quien ve incidentes sólo de la faena A llama la acción con el id de un incidente de la faena B y obtiene la lista de personas con ese permiso en B.
- Corrección: `canAccessWorksite`/`requireAccess` con `incident.worksiteId` antes de listar (y 404 igual que el resto).

**H5. «No lo sé» no avisa a Prevención y el botón «Llamar a Prevención» nunca existe (INC-02/INC-03).**
- `unsure` sólo se guarda en `serious_criteria` y el historial (`prevention-incidents.ts:672,849`); no hay notificación en ninguna parte (`git grep unsure`).
- `EmergencyCallCard` tiene la prop `preventionPhone` (`components/prevention/emergency-call-card.tsx:20,58`) pero ningún llamador la pasa (`git grep preventionPhone` sólo en el propio componente). El plan pedía los dos botones en la vista sin conexión.
- Escenario: el reportante marca «No lo sé: avisar a Prevención ahora»: no sale nada hacia Prevención y sólo ve el teléfono del 600.
- Corrección: notificar a quienes tienen `incidents:notify` de la faena al guardar con `unsure`, y pasar el teléfono de Prevención (o quitar el rótulo prometido).

**H6. `phoneNoticeAt` llega sin las validaciones de INC-04 y se arma con la fecha de carga de la página.**
- Servicio: `reportIncidentSchema` sólo exige «no futuro» (`prevention-incidents.ts:170`); a diferencia de `recordPreventionIncidentNotification` (`:1768`) no comprueba `≥ knownAt`.
- Cliente: `phoneNoticeIso(defaultDate, phoneTime)` (`incident-report-form.tsx:73-77`) usa el día en que se cargó la página, no el actual.
- Escenario: página abierta a las 23:50 y reporte guardado a las 00:10; «llamé 00:05» queda como ayer 00:05, antes de la ocurrencia. El carril dice «Avisado al conocerse el evento» (`noticeTimingLabel`, `elapsed<=0`).
- Corrección: validar `phoneNoticeAt >= knownAt` en el servicio (si no, ignorar o rechazar) y derivar el día de `todayInChile()` al guardar.

**H7. El backfill de acuse del PTS genera hallazgos críticos masivos en Regularización documental.**
- Migración 0416 (UPDATE de `sst_documents` a `requires_acknowledgment=true`) + `lib/services/prevention-documents/integrity.ts:314-319`: todo documento con acuse y versión vigente sin destinatarios nominados produce `ACK_WITHOUT_DISTRIBUTION` severidad «crítico».
- Escenario: tras el deploy, cada PTS vigente aparece como crítico en `/prevencion/documentacion/regularizacion` hasta que alguien nomine destinatarios uno por uno. El SQL tampoco deja fila en `sst_document_audit`.
- Corrección: avisarlo en la nota de deploy y/o distribuir el PTS a la dotación afectada en el mismo paso; insertar el audit del cambio.

**H8. INC-19 (impreso RE-20 «No aplica» vs «Sin información») no está hecho; se perdió la distinción que ya existía.**
- `app/(print)/prevencion/incidentes/[id]/re20/print/document.tsx:185,191-192,271`: todo vacío pasa de «—» a «Sin información». No existe ninguna rama que emita «No aplica» (`grep` sin resultados): un campo que legítimamente no aplica (p. ej. el equipo investigador sin visita) se lee como dato faltante.
- Corrección: pasar la aplicabilidad (`applicableTaskIds`/flags `notApplicable`) a `displayValue` y emitir «No aplica» cuando corresponda.

**H9. La brecha de «paridad de género» se vuelve «No cumple» del requisito «Composición legal» y abre una CAPA a 60 días por un punto sólo «Verificar».**
- `lib/prevention/cphs-certification.ts:141-143`: `parity_valid` devuelve `met:false` con `detail` que empieza «Verificar:`; `evaluationStatusLabel` sólo cambia la etiqueta por prefijo de texto. `parityNeedsReview` se calcula (`prevention-cphs-certification.ts:318`) y nadie lo lee.
- Efecto: según el docstring del servicio, al presentar el expediente cada requisito incumplido abre una CAPA; comités sin sexo registrado en `workers.sex` (nullable) quedan con brecha de composición.
- Corrección: usar `parityNeedsReview` para un estado propio («Verificar» no abre CAPA) en vez de comparar prefijos de texto.

### Baja

**H10. INC-25 sólo reduce la ventana; el folio igual se quema si el insert falla.** `prevention-incidents.ts:705-733`: el plan asumía que el folio se revierte; es una `SEQUENCE` y no lo hace (el propio comentario lo reconoce). Dos envíos simultáneos con el mismo `clientSubmissionId` pasan `replayOf` y el segundo falla en el insert único tras consumir `nextval`. Aceptable, pero el plan/informe debe decir «parcial».

**H11. Aviso inmediato escalado a «overdue» se rotula «Plazo legal vencido».** `incident-list.tsx:199` y `hasOverdueNotifications` (SQL `status='overdue'`): tras 60 min (política interna [BP]) la bandeja dice «Plazo legal vencido» para carriles que no tienen plazo legal; contradice INC-22.

**H12. Trayecto con gravedad «Grave» sigue auto-marcando «Operación suspendida» y mostrando el aviso de suspender** (`incident-report-form.tsx:409-412`, `onValueChange` de gravedad). Servidor y panel ya lo excluyen (INC-06); la UI del reporte no.

**H13. RIOHS: página/capítulo por ítem es opcional y usa `<input>`/`<label>` sueltos en vez de `Field`** (`riohs-checklist.tsx:84-98`). El plan dice «Se pide»; hoy no se exige ni al publicar.

**H14. Test de PRG-10 se salta solo** (`pdtp-constancias.test.ts`, `if (CURRENT_MONTH < 4) return`): no prueba nada entre enero y marzo.

**H15 (informativo, ya corregido en HEAD).** En f84c85d38 `EvidenceLink` buscaba el prefijo `storage/capa-evidence/` pero la ruta nueva sube a `storage/indicators-evidence/`, así que el enlace «Abrir archivo de respaldo» nunca aparecía; HEAD ya usa el prefijo correcto (`indicator-denominator-dialog.tsx:461`).

## Tabla de cumplimiento

| ID | Estado | Evidencia |
|---|---|---|
| INC-01 | Hecho (reporte y ficha) | `incident-report-form.tsx:179,372`; `[id]/page.tsx` `EmergencyCallCard` |
| INC-02 | Parcial | criterios y gravedad OK (`incidents.ts:SERIOUS_CRITERIA`, `incident-report-form.tsx:176-184`); «No lo sé» no avisa (H5) |
| INC-03 | Parcial | tarjeta y hora de llamada guardadas (`:226`); sin «Llamar a Prevención» (H5), aviso declarado mal modelado (H2, H6) |
| INC-04 | Hecho | `NoticeLaneCard` + `recordPreventionIncidentNotification:1768`; validaciones en el alta faltan (H6) |
| INC-06 | Hecho en servidor / parcial en UI | `prevention-incidents.ts:524,214,1311`; H12 |
| INC-10 | No hecho (sólo aviso + purga) | H1 |
| INC-12, INC-14, INC-18 | Hecho | `incidents.ts` (`notificationLaneLabel`, `incidentNextAction`, `hasOverdueNotice`), `incident-list.tsx` |
| INC-15, INC-16, INC-17 | Hecho | `incident-report-form.tsx` (orden y `defaultCompanyName`); `re20-workspace-shell` `pb-44` |
| INC-22, INC-23 | Hecho | `markOverdueIncidentNotifications`, `triage` suspensión con hora/responsable; H11 |
| INC-24 | Hecho, con hueco de autorización | H4 |
| INC-25 | Parcial | H10 |
| Carril mandante | Hecho con defecto | H3 |
| INC-08, INC-19, PER-06, GOB-08, GOB-24, CTL-12, CTL-13, RIE-22 | Hecho salvo INC-19 | guardián `normative-references.test.ts`; taxonomía PTS; INC-19 H8 |
| CTL-18 | Hecho | `approve-base-templates.tsx` (acción con su permiso, una a una); script idempotente `republish-normative-inspection-templates.ts` |
| RIE-01, RIE-03, PRG-10 | Hecho | `critical-control.ts:34`, `completeness.ts:77`, `risk-checks.ts:22`, `constancias.ts:121-123` |
| GOB-01 | Hecho / parcial en páginas | secciones 2 i) y j), art. 154 (`riohs.ts`); páginas opcionales (H13). Cita respaldada por la skill (§7.1) |
| CTL-04 | Hecho | `cphs.ts:150-168`, `recordCommitteeParityNote`; art. 29 rotulado «verificar»; H9 |
| CTL-19, CTL-23, CTL-26, CTL-28 | Hecho | `cphs-certification.ts`, `committee-detail.tsx`, `cphs-program.ts:77` (`before_approval`) |
| 0-F (INC-11/21, RIE-26/27/31, PRG-08/14/20/21/24/27, PER-15, GOB-19..23, CTL-21/22, FR-29) | Hecho (etiquetas, glosario, CAPA) | `lib/prevention/capa.ts`, `glossary.ts`, `capaInsertError`; PRG-08 es de la sesión principal |
| GOB-15/16/18, PER-16, FR-08, FR-15 | Hecho | `WhoCanApprove`, `EvidenceField` + rutas `indicadores/evidence` (con permiso y alcance), `DocumentPreviewFrame`, `ppa` `resolvePpaFilledAt`; H15 |
| Migración datos (a)(b) | Hecho, idempotente | 0416 final; H7 |
| Migración datos (c) | Diferido a T1 (permitido por el plan) | `lifecycle.ts:444` |

## Reglas del repo
- Fechas: sin `toISOString().slice(0,10)` nuevos; `approvedOn` usa `todayInChile`. Excel en exportes OK.
- Autorización: acciones nuevas (`addPreventionIncidentMandanteLane`, `recordCommitteeParityNote`, rutas de evidencia de indicadores) verifican permiso y faena en el servidor; la excepción es H4.
- Sin cita normativa inventada: 600 42 000 22, 1,8 m, art. 58 N°2 i)/j), art. 154, art. 39 DS 44 están en la skill; art. 29 y «fuero» van rotulados «verificar».
