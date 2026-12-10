# Revisión T1 (f84c85d38..77c0dec73), solo lectura

No corrí tests, tsc, lint ni vitest (el brief lo prohíbe por las puertas en curso). Todo sale de leer el código en `77c0dec73` (extraído a `/tmp/claude-1001/s/113342089152/scratchpad/final/t1src`; las rutas de abajo son del repo). No encontré bloqueantes de seguridad ni de autorización: las acciones, rutas y servicios nuevos comprueban permiso y alcance de faena en el servidor. Sí hay un hallazgo Alta de integridad de datos que conviene resolver antes del deploy.

## Hallazgos

### Alta

**1. La migración reescribe la etiqueta de pasos de aprobación que ya forman parte de la huella firmada del PDTP**
- `db/migrations/0417_prevencion_normativa_t1.sql:183-184` hace `UPDATE pdtp_approval_steps SET label = 'Representante legal (Legal y RRHH)' WHERE code='legal' AND label='Aprobación Legal y RRHH'`, sobre todos los programas.
- `lib/services/pdtp/content-digest.ts:154-163` y `:448` incluyen `approvalSteps[].label` en el digest sin condición de `schemaVersion`.
- Ese digest se compara en `lib/services/pdtp/approval-flow.ts:251-254` (cada decisión), `lifecycle.ts:489-491` (reactivación idempotente), `lifecycle.ts:542` (activación) y `lib/services/pdtp/backlog.ts:342-345` (`digestDrift`).
- Escenario: un programa `in_review` en el momento de migrar queda con el digest guardado distinto del recalculado. Toda firma posterior falla con «El contenido cambió después de enviarse a revisión» y hay que reabrir la revisión. Un programa ya firmado o activo pasa a mostrar `digestDrift=true`, y volver a activarlo con el mismo usuario lanza «El contenido activo no coincide con la versión firmada».
- Corrección: limitar el UPDATE a programas sin huella (`program_id IN (SELECT id FROM pdtp_programs WHERE content_digest IS NULL)`) y mostrar la etiqueta nueva por código en la UI, o dejar la fila intacta.
- Antes de migrar en prod, verificar si hay programas en revisión o firmados con ese paso. La nota «PDTP 2026 quedará frenado» no cubre este efecto.

### Media

**2. La acreditación del N°15 se pierde en silencio y el acta v02 ya no es respaldo**
- `lib/services/prevention-risk-information.ts:237-252` captura el error de `reportSubjectObligation` y devuelve `false`.
- `reportSubjectObligation` devuelve `no_obligation` cuando no hay obligación abierta (`obligation-kit.ts:249-256`).
- `app/(app)/prevencion/informacion-riesgos/actions.ts:86-92` y `:109` descartan `accredited` y dicen siempre «registrada y firmada». El estado no se persiste ni hay reintento.
- Escenario: el programa se activó después del alta de la persona, o la obligación no abrió. El registro queda `firmado`, la N°15 nunca se acredita y nadie lo ve.
- Con el acta v02 tampoco hay otra vía: `lib/services/sst-module/evaluations.ts` pasa `inductionItemAccredits: !requiresWorkerSignature` y desactiva la N°15 del acta.
- Corrección: guardar el resultado (por ejemplo `pdtp_accredited_at`), mostrarlo en la tarjeta y reintentar `no_obligation` y `error` en el barrido diario.

**3. Cerrar el acta v02 no crea ni liga el registro del art. 15 (plan 1-A), y el plazo de la firma pendiente del acta no se ve**
- El plan dice «se crea ... al cerrar el acta». `closeEvaluation` solo captura la firma `sst_evaluation`.
- `sst_evaluation_id` (`db/migrations/0417...:87`) no se escribe en ningún lado: grep vacío.
- Resultado: la persona firma dos veces (acta y registro), y el acta solo avisa con un texto que el registro se hace en la ficha (`evaluation-acta-section.tsx:146-151`).
- «No pudo firmar» en el acta muestra el badge «Firma pendiente» sin plazo (`evaluation-acta-section.tsx:191-196`). No hay cola de actas con firma pendiente: la cola PER-13 solo mira registros del art. 15.
- Corrección: al cerrar el acta v02 abrir o completar el registro (`pendingRecordId` por trabajador) escribiendo `sst_evaluation_id`, y mostrar plazo o cola de actas con firma pendiente.

**4. «Entregada después del inicio de labores» sale en rojo para motivos que no son de ingreso**
- `lib/services/prevention-risk-information.ts:302-304`: si el pendiente no trae `workStartedOn` (el de `cambio_proceso` nace con `workStart: null`, `risk-information-triggers.ts:139-147`) o el registro es nuevo, se usa el contrato de Talana, que puede tener años.
- `toListItem` (línea 435) y la tarjeta (`risk-information-card.tsx:112,119`) comparan siempre contra ese inicio.
- Escenario: reinducción o cambio de proceso en 2026 de alguien contratado en 2021. El registro queda con la insignia roja «Entregada después del inicio» aunque no hay inicio que respetar. PER-05 infla las entregas tardías.
- Corrección: calcular `timing` solo para `ingreso`, `traslado` y `reactivacion`; para los demás devolver `sin_dato`.

**5. Escrituras de negocio sin `recordAudit`: aviso a puestos afectados y apertura de pendientes**
- `lib/services/prevention-risk-information-triggers.ts:64-83` (`createPendingRiskInformation`) y `:123-151` (`informAffectedPositions`) insertan N filas sin auditoría. `informAffectedPositionsAction` (`actions.ts:130-149`) tampoco audita.
- Escenario: un usuario pulsa «Informar a los puestos afectados» y crea 40 pendientes con vencimiento hoy; en auditoría no queda quién ni cuándo.
- Corrección: un `recordAudit` por la operación (matriz, usuario, creados) en `informAffectedPositions`, y uno por alta de pendiente automático.

**6. Curso previo del OAL: se acredita 8 h sin validar duración ni la fecha mínima**
- `lib/prevention/courses.ts:237-243`: un curso previo cuenta con `Math.max(minutes, 480)`. `lib/services/prevention-courses.ts:113-125` solo exige certificado; no valida `startsOn >= 2025-02-01` ni duración.
- La skill (§7.10 fila 6) limita la transición a cursos del OAL hechos desde el 01-02-2025 que cumplan el art. 16.
- Escenario: se registra un certificado de 2 horas del 2023 y la persona queda «Vigente» por 2 años. El test `lib/prevention/courses.test.ts:71` lo valida como intencional, pero contradice la regla de 8 h y la fecha.
- Además la ventana de 3 meses se aplica a módulos anteriores al 01-11-2026 (vigencia de la Res. 1.117), que quedan «No completado a tiempo».
- Corrección: exigir `startsOn >= 2025-02-01` y `durationMinutes >= 480` para `isPriorRecord`; confirmar con Prevención lo de la vigencia del 01-11.

### Baja

**7. Contenido mínimo del programa: «curso art. 16» se da por incluido con N°15/51**
- `lib/prevention/pdtp/minimum-content.ts:41-47`. En el catálogo 2026 (`db/seed/pdtp-catalog-2026.json`) el N°15 es la inducción IRL (art. 15, la misma que acredita 1-A) y el N°51 es el plan general de capacitación.
- Casi cualquier programa mostrará «Incluido» aunque no tenga el curso de 8 h. Solo es advertencia y lleva nota «Verificar», pero el estado verde engaña.
- Corrección: no marcar «Incluido» por N°15/51; mostrar «Sin verificar» o detectar por una actividad específica.

**8. «Marcar hecha» con nómina no es atómico**
- `lib/services/prevention-courses.ts:266-298`: la sesión se confirma en una transacción y después se llama a `recordTrainingOccurrenceStatus`. La compensación (anular la sesión) es un `update` suelto.
- Escenario: el proceso cae entre ambos pasos. La sesión de EPP queda `cerrada` (cuenta en `evaluateEppTraining`) con la ocurrencia sin acreditar.
- Corrección: hacerlo en la misma transacción, o un barrido que anule sesiones con `training_occurrence_id` sin acreditar.

**9. Los bloqueos del PDTP listan faenas y riesgos de faenas fuera del alcance**
- `lib/services/pdtp/miper-coverage.ts:155-173` nombra faena y peligro. `app/(app)/prevencion/pdtp/[programId]/page.tsx` pasa `miper.coverageAll` (sin filtrar por alcance) a `pdtpMiperCoverageBlockers` para `activateBlockers`, y `getPdtpSubmitReviewBlockers` hace lo mismo.
- Escenario: un prevencionista de una faena lee en el aviso los peligros de otra.
- Corrección: filtrar por alcance, o resumir por conteo para quien no tenga alcance total.

**10. La declaración del representante legal se guarda con el texto que mande el cliente**
- `app/(app)/prevencion/pdtp/actions/program-lifecycle.ts:34-38` y `lib/prevention/pdtp/legal-representative.ts:23-31` solo validan ≥10 caracteres.
- `legalRepresentativeStatement` dice «lo que se muestra es lo que se guarda», pero el servidor no lo recompone.
- Corrección: en el servidor armar el texto con `getCompanyProfile().name` y guardar ese.

**11. Lienzo de firma: sin recálculo al cambiar el ancho, y carrera entre `toBlob` y «Limpiar»**
- `components/ui/signature-pad.tsx:39-57`: `setupCanvas` corre una vez. Si el contenedor cambia de ancho (rotar la tablet con el diálogo abierto), el trazo se desfasa respecto del dedo.
- `:93-101`: `toBlob` es asíncrono. Un trazo seguido de «Limpiar» puede entregar la imagen anterior después de `onChange(null)`, y «Guardar firma» queda habilitado con el lienzo vacío.
- Corrección: `ResizeObserver` que vacíe y reconfigure, e ignorar el blob si `isEmpty` ya es verdadero.

**12. Firma dibujada pero no guardada: el error es genérico**
- `components/prevention/signature-capture.tsx:206-212`: sin pulsar «Guardar firma» no se emiten los campos ocultos.
- El servidor responde «Faltan las firmas...» sin decir que hay que pulsar «Guardar firma».
- Escenario: la persona firma, el supervisor pulsa «Registrar» y vuelve a empezar.
- Corrección: mensaje con esa pista, o guardar automáticamente al terminar el trazo.

**13. Nada impide reutilizar el mismo archivo de firma en varias filas**
- `lib/services/prevention-evidence-upload.ts:193-198`: una vez ligado a la faena, otro usuario de esa faena puede reclamarlo. `0417...` no tiene índice único por `image_path` o `paper_evidence_path` activo.
- Escenario: la misma imagen sirve de firma de la persona y de quien informa. La huella coincide y pasa.
- Corrección: índice único parcial sobre `image_path` y `paper_evidence_path` donde `voided_at IS NULL`. Para papel, permitir reutilizar solo dentro del mismo `subject_id`.

## Cumplimiento del plan (T1)

| ID | Estado | Evidencia |
| --- | --- | --- |
| PER-01, PER-02 (registro con contenido y firmas) | Hecho | `prevention-risk-information.ts:112-194, 263-351`; contenido congelado en `contentSnapshot` y huella de la matriz |
| PER-05 (inicio de labores, tardía en rojo, disparadores) | Parcial | Talana, alta y manual en `risk-information-triggers.ts:38-51`; falso rojo para motivos distintos a ingreso (hallazgo 4); sin auditoría (5) |
| PER-07 (acreditación N°15 sin duplicar) | Parcial | Solo se reporta una obligación abierta (`obligation-kit.ts:249-256`), pero sin reintento ni marca visible (2) |
| PER-13 (pestaña «Sin información de riesgos» + contador) | Hecho | `informacion-riesgos/page.tsx`, `listWorkersWithoutRiskInformation` |
| PER-14 (acta sin respuestas) | Hecho | `evaluations.ts` (nuevo gate) y badge «Acta sin respuestas registradas» |
| PER-22 (cargo legible), PER-23 (preselección), PER-24 («Apto» en español) | Hecho | `lib/sst/cargos.ts` (`cargoLabel`, `cargoKeyForPosition`), `nueva/page.tsx`, `helpers.ts` `resultadoLabel` |
| «Acta cierra con firma o firma pendiente con plazo» (1-A) | Parcial | Firma obligatoria y «No pudo firmar» sí; plazo visible y registro ligado al acta no (3) |
| PER-03, PER-04 (curso 8 h, 3 meses, 2 años) | Hecho con reservas | `lib/prevention/courses.ts` (480 min, ventana de 3 meses, 2 años, alerta a 60 días rotulada [BP]); curso previo sin validar fecha ni horas (6) |
| PER-17, PER-18, PER-19 | Parcial | PER-18 y PER-19: avisos en `capacitacion/page.tsx`; PER-17: queda para T2 según las notas de integración |
| FR-16 («Marcar hecha» con asistentes y evidencia) | Hecho con reservas | `completeOccurrenceWithCourse`; no atómico (8) |
| Tabla «sin curso o vencido» + Excel (1-B) | Hecho | `listCourseGaps`, `exportCourseGapsAction` con permiso `prevention:training:export`, `addExportMetadataSheet` y auditoría |
| RIE-01, RIE-02, RIE-07, RIE-09 (1-C) | No auditado a fondo | Solo leí `coverage.ts`: año de incidentes en zona Chile ya corregido; el resto sin revisar |
| PRG-01 (compuerta de cobertura MIPER) | Hecho | `miper-coverage.ts:155-178`, `lifecycle.ts` (envío y activación); la rama idempotente de un programa ya activo sale antes de la compuerta |
| PRG-02 (firma del representante legal) | Hecho con reservas | Casilla y CHECK de BD; texto no validado en el servidor (10); etiqueta migrada con efecto sobre la huella (1) |
| PRG-03 (contenido mínimo) | Parcial | Advertencia y motivo en el control de cambios; detección débil del curso art. 16 (7) |
| PRG-07 (cierre del reloj de 30 días) | Hecho | `prevention-risk-legal.ts` exige cero faltantes |
| PRG-16 (alta sin elegir faenas) | No auditado | Solo vi el listado en el diff |
| 1-E (GOB-02/03, RIOHS) | Revisado por encima | `prevention-riohs-filings.ts` y `riohs-filing.ts` coherentes con la skill (art. 57: 30 días, 10 días corridos, revisión anual); autorización y alcance correctos |
| Firma en pantalla (`signature-pad`, `signature-capture`, servicio) | Hecho con reservas | Servidor valida huella, PNG y reclamo del archivo; observaciones 11, 12 y 13 |

## Notas de autorización (sin hallazgo)
- `/api/prevencion/firmas`, `/cursos` y `/riohs`: permiso en el handler y archivo servido solo si una fila lo referencia y está en el alcance. Cubierto por `ROUTE_OWNER_ALIASES`.
- La ruta `/prevencion/informacion-riesgos` está en `module-toggles-routes.ts`. Los permisos nuevos están en el manifest con los mismos grants que `sst:create` y `sst:view`.
- En `ficha-preventiva`, `risk_information:view` o `training:view` bastan para entrar. El alcance se verifica antes de renderizar y `WorkerEvaluations` solo se muestra con `sst:view`.

## Tests
No corrí tests (prohibido en este brief).
- Existen PGlite del servicio del art. 15, de cursos, de firmas, de cobertura del PDTP y unit de reglas.
- No hay test que cubra el efecto de la migración sobre el digest (hallazgo 1), ni un caso de `no_obligation` visible al usuario (2).
- `courses.test.ts:71` fija como correcto el curso previo con pocas horas.
