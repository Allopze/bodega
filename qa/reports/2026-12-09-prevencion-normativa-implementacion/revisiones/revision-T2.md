# Revisión T2 (rango 77c0dec73..ac0441bad + c28fc4c2b), solo lectura

Rama `feat/prevencion-normativa`. No se corrieron tests ni puertas (instrucción del brief). Todo lo de abajo sale de leer el código.

**Resultado: hay 3 hallazgos Alta (1 de privacidad Ley Karin, 1 de operación del caso, 1 de integridad de stock). Ninguno es un error de autorización por faena: los permisos y alcances de las acciones, rutas y páginas nuevas se verificaron en el servidor.**

## Hallazgos

### Alta

**A1. La auditoría de accesos revela quién denunció y cuándo (rompe la reserva de la denuncia)**
- `lib/services/prevention-reserved-cases.ts:299-345` (`insertKarinCase`, escribe la fila con `actorUserId: input.creatorUserId`; `:388` propósito `denuncia_formulario`) y `app/(app)/prevencion/privacidad/auditoria/page.tsx:95-96`.
- Qué falla: cada denuncia por formulario inserta una fila `domain: reserved_case, action: create` en `prevention_sensitive_access_audit` con el id del denunciante como actor. La pantalla «Auditoría de accesos» la lista a todo usuario con `prevention:privacy:audit` (que no es miembro del caso) con nombre del actor, fecha, «Creó el registro» y el propósito `denuncia_formulario`. El test de la propia tanda lo fija así (`lib/__tests__/prevention-reserved-cases-pglite.test.ts:175`, `actorUserId: "reporter"`).
- Escenario: una auditora de privacidad de la faena abre la auditoría y lee «Casos reservados · Creó el registro · Juan Pérez · denuncia_formulario · 09-12-2026 14:03». Ahora sabe quién denunció y cuándo, sin ser miembro. El brief y el plan piden «ningún nombre en listados y auditoría de accesos» y que quien denuncia no quede expuesto.
- Corrección: para el alta por formulario guardar `actorUserId: null` (la auditoría ya resuelve null como «Sistema») o excluir/ofuscar `reserved_case`+`create`+`denuncia_formulario` en `listPreventionSensitiveAccessAudit`; el creador sigue en `created_by_user_id` para «Mis denuncias».

**A2. Una denuncia sin investigadores designados queda huérfana y no hay forma de asignarle miembros después**
- `lib/services/prevention-reserved-cases.ts:378-392` (miembros = quienes tienen `investigate` en la faena en ese instante), `:299-345`; no existe ningún otro `insert` en `preventionReservedCaseMembers` fuera de la creación (revisado con grep en `lib/` y `app/`).
- Qué falla: `investigate` y `view` no tienen grant por defecto (`modules/prevention/manifest.ts`, comentario del bloque de roles: «se asignan a mano»). En el estreno nadie los tiene. El formulario sólo avisa (`noRecipients`) y el caso nace con 0 miembros. Si después designan a alguien con `investigate`, ese usuario no es miembro, `getPreventionReservedCase`/`listReservedCasesForMember`/`recordReservedCaseStep` exigen membresía y le contestan «no encontrado». El reloj de 3 y 30 días corre y nadie puede leer, derivar ni cerrar el caso. Tampoco hay alerta de plazo.
- Escenario: lunes la primera trabajadora denuncia acoso en la faena X (sin investigadores); el martes RRHH le da `investigate` a Marta. Marta no ve el caso; la denuncia vence el día 3 sin que nadie pueda derivarla a la IT.
- Corrección: al conceder `investigate` en una faena (o desde una acción «Asumir caso» para quien tenga `investigate` en esa faena y el caso tenga 0 miembros) insertar la membresía con auditoría; como mínimo un barrido que agregue a los investigadores nuevos a los casos abiertos de su faena.

**A3. La «carga inicial» de EPP descuenta stock actual de Bodega por entregas históricas**
- `lib/services/deliveries-worker-stock.ts:279-290` (sin tope de 90 días), `:441-453` (`applyMovementTx` tipo `egreso_entrega` con `-item.quantity` en todas las entregas, también las `initialLoad`), `app/(app)/entregas/actions.ts:45-49`.
- Qué falla: la carga inicial es «historial real del arranque» (papel anterior a la plataforma), pero escribe un egreso de stock real a la fecha de hoy y además puede avanzar solicitudes (`deliverItemTx`). Si hay stock, se descuenta dos veces algo que ya salió físicamente hace meses; si no hay, la carga falla con stock insuficiente y no se puede cargar el historial.
- Escenario: Prevención carga la entrega de 20 cascos de marzo 2026 «como carga inicial»; el saldo de cascos de la faena baja 20 y el kardex muestra un egreso hoy; el inventario físico deja de cuadrar.
- Corrección: en `initialLoad` insertar la entrega y sus líneas sin `applyMovementTx` ni `deliverItemTx` (el egreso es de antes de la plataforma), o exigir confirmación explícita y registrar el movimiento con la fecha histórica. Debe cubrirse con un test de stock (hoy el test de acción sólo mockea el servicio).

### Media

**M1. Un control de alcohol con consentimiento rechazado igual cumple la casilla y acredita el PDTP**
- `lib/services/prevention-alcotest.ts:270-292` (cumple la casilla `fulfillAlcotestSlotTx` sin mirar `consent`), `:294-327` (`recordPdtpTriggerEventSafe` y `recordPdtpFulfillmentEvent` con `autoApproveByUserId`). La tendencia sí excluye los rechazados (`:393-414`), pero la acreditación no.
- Escenario: el trabajador se niega a soplar; se registra «rechazado» (se guarda como `negativo` sin valor) en la casilla del mes. La casilla queda cumplida y la actividad del alcotest queda acreditada como ejecutada aunque no hubo medición.
- Corrección: si `consent === "rechazado"` no cumplir la casilla ni llamar al motor de acreditación (guardar el registro solamente), o dejar la ejecución en `submitted`/sin acreditar.

**M2. El informe mensual se «entrega al CPHS» sin estar firmado por el experto**
- `lib/services/pdtp/period-closure-distribution.ts:164-180` (`recordCommitteeDeliveries` + `deliveredToCphsAt`), `lib/services/pdtp/period-closures.ts` (`expertSignedAt` sólo si quien cierra es el experto).
- Qué falla: si cierra otra persona, el informe sale a destinatarios y al comité con `expert_signed_at = null` y queda registrado como entregado al CPHS (art. 52 N°15: el informe es del experto). Cuando el experto firma después, no se reenvía ni se actualiza la entrega.
- Escenario: la prevencionista cierra enero y distribuye; el CPHS recibe el aviso y la ficha del comité dice «Informe mensual entregado» sin firma del experto.
- Corrección: registrar la entrega al CPHS (y `deliveredToCphsAt`) sólo cuando exista `expertSignedAt` (o ofrecer el envío al firmar), o rotularla «sin firma del experto» en el título de la entrega.

**M3. Escrituras de negocio sin `recordAudit`/historial**
- `lib/services/prevention-reserved-cases.ts:665-700` (`recordKarinChannelNotice`: inserta la difusión semestral sin auditoría), `lib/services/miper/diffusion.ts:177-203` (`recordMiperCommitteeDelivery`) y `:206-232` (`linkDiffusionDocumentToMiperVersion`, `UPDATE` de `sst_documents.extraMetadata`), `lib/services/pdtp/annual-evaluation.ts:295-370` (`savePdtpAnnualEvaluation` sólo deja entrada en control de cambios; la firma sí audita).
- Escenario: alguien registra o ata una difusión equivocada y no queda quién ni cuándo en la auditoría general.
- Corrección: `recordAudit` (o `recordModuleHistory`) en la misma transacción en esas cuatro escrituras.

### Baja

**B1. `deliveredOn` de la entrega de MIPER al CPHS sin tope de hoy** — `lib/services/miper/diffusion.ts:177-186` sólo valida el formato; se puede registrar una entrega futura, y por la unicidad `(comité, tipo, refType, refId)` una segunda llamada con otra fecha no corrige la primera (`onConflictDoNothing` silencioso). Corrección: rechazar `> todayInChile()` y devolver «ya registrada» cuando `inserted === 0`.

**B2. Feriado «Día de los Pueblos Indígenas» fijo en 21-06** — `lib/prevention/miper/business-days.ts:38`. La ley lo fija en el solsticio de invierno (20-06 en 2024 y 2025). Archivo no modificado en T2, pero ahora gobierna el plazo legal de 15 días hábiles del acta del CPHS (`lib/prevention/cphs-election.ts:44-47`): una elección cuyo plazo cruza el 20-06 se desplaza un día. Corrección: derivar la fecha del solsticio o tabla por año con rótulo «Verificar».

**B3. `businessDaysLeft` se equivoca en fin de semana y feriado** — `lib/prevention/cphs-election.ts:89` (`businessDaysBetween(today, dueOn) - 1` supone que «hoy» es hábil). Sábado con vencimiento el martes: cuenta lun+mar = 2, menos 1 = 1 (quedan 2). El aviso «a 1 día hábil» (`lib/services/prevention-cphs-reminders.ts`, umbrales 5 y 1) sale un día antes. Corrección: contar desde el día siguiente (`addDaysToPlainDate(today, 1)`).

**B4. `sexPendingLegacy` lo acepta cualquier cliente** — `lib/services/prevention-incidents.ts:158` y `:220`. El comentario dice que sólo lo manda la cola offline, pero el servidor lo admite de cualquier llamada con permiso de reporte y salta la obligatoriedad del sexo para terceros (INC-05). Queda como pendiente en la bandeja, por eso es Baja. Corrección: limitarlo a reenvíos con `clientSubmissionId` o a borradores previos a una fecha.

**B5. «Abrir investigación reservada» no es idempotente** — `lib/services/prevention-alcotest.ts:341-365`. Cada clic crea otro caso `investigacion_interna` para el mismo control. Corrección: guardar la referencia del control en una columna en claro única, o rechazar si ya hay un caso abierto del mismo control.

## Verificado y sin hallazgo (lo que pidió el foco)

- **2-A permisos/alcance:** `readReservedCaseAction` y el servicio exigen permiso + alcance + membresía y auditan el rechazo (`prevention-reserved-cases.ts:197-257`). Listas, ficha (`getReservedCaseSummary`) y «Mis denuncias» (`listMyReservedReports`, filtrado por `created_by_user_id`) devuelven sólo código, faena, fechas, etapa y plazos; el relato, el tipo y los nombres viven en el payload cifrado. Quien denuncia no es miembro (se excluye de `investigators`) ni siquiera con `investigate`. La notificación lleva sólo el código. Descarga del respaldo de difusión: permiso + archivo registrado.
- **Plazos Karin:** 30 días y 3 días corridos desde la recepción en día civil de Chile (`karin.ts:116-131`, `chileDayStartInstant`); el «3 días» va rotulado «Verificar si son hábiles o corridos» (`karin.ts:25`, `[id]/page.tsx`). Etapas con orden validado en transacción con `FOR UPDATE`. Las citas (art. 211-C, 211-A, DS 21 art. 17, Ord. DT 3032/047, art. 154 bis) coinciden con la skill.
- **2-B:** los 15 días hábiles usan `addBusinessDays` con feriados (`cphs-election.ts:44-47`); registro de elección con acta reclamada (`claimPreventionEvidenceUpload`), votos validados y resultados de la faena del comité. Avisos a 5 y 1 día hábil y vencido mensual, con `dedupeKey`. Sugerencia extraordinaria idempotente por `incident:<id>`/`imminent_risk:<id>` (índice único parcial en 0418). Acciones nuevas con `guardPermission("prevention:cphs:manage")` y alcance por faena en el servicio. Delegado: acta con `claim`, mandato máx. 2 años, texto «Sin fuero» con dictamen de la skill.
- **2-D:** `closePdtpProgramYear` exige evaluación firmada bajo lock del año (`year-close.ts:312-321` vía `computeReadiness`); la firma reguarda lo que está en pantalla y es inmutable (`annual-evaluation.ts:295-420`). `cphs` quedó en `PDTP_CLOSURE_DISTRIBUTION_ROLES` y tiene `prevention:pdtp:view` en el manifest (`manifest.ts:727`), así que sí recibe aviso. Ver M2 para la firma del experto.
- **2-G:** la firma sólo se exige si hay una línea EPP (`deliveries-worker-stock.ts:375-384`), dentro de la transacción de la entrega; una entrega sin EPP (herramientas, insumos) no se rompe. Reintentos idempotentes por `clientSubmissionId`. Ver A3 para la carga inicial.
- **2-H (ZIP):** `app/api/prevencion/carpeta/route.ts` exige `prevention:docs:view`, `scopeAllows` sobre la faena pedida (`prevention-legal-folder-export.ts:100-104`), y el ZIP vuelve a filtrar por alcance del documento, confidencialidad y vigencia; tope de 40 archivos / 150 MB; índice en Excel (no CSV) con neutralización de fórmulas; audita lo entregado y la exportación. Cada módulo se lee con los permisos de la persona («Sin acceso»).
- Reglas de repo: no hay `toLocaleDateString`; los tres `toISOString().slice(0,10)` nuevos operan sobre fechas planas normalizadas. Exportaciones nuevas son Excel.

## Tabla de cumplimiento (plan T2)

| ID | Estado | Evidencia |
|---|---|---|
| 2-A GOB-07 (lista sin contenido, detalle con propósito, plazos, difusión) | Hecho, con A1 y A2 | `prevention-reserved-cases.ts:216-460`, `casos-reservados/page.tsx`, `[id]/page.tsx`, `view-content.tsx` |
| 2-A INC-13 (denunciar sin ver otros casos; enlace desde Incidentes) | Hecho (enlace en `incidentes/page.tsx`) | `actions.ts:44-65`, `denunciar/page.tsx` |
| 2-A PRG-09 (selección, consentimiento+firma, valor, RIOHS obligatorio, iniciales, positivo abre flujo) | Hecho, con M1 y B5 | `alcotest-control.ts`, `prevention-alcotest.ts:210-260`, `alcotest-rows.ts` |
| 2-B CTL-05..11 (elección 15 h., curso, extraordinaria, acta, entregas, art. 47) | Hecho; B2/B3 menores | `cphs-election.ts`, `prevention-cphs.ts`, `prevention-cphs-deliveries.ts`, `(print)/…/reuniones/[id]/print` |
| 2-B GOB-09/10 (Delegado) | Hecho | `prevention-cphs-organization.ts:52-110` |
| 2-C GOB-04, RIE-23, PRG-25 | Hecho (umbrales, experto, perfil, marcador de organismo) | `department.ts`, `prevention-department.ts`, `emergency-threats.ts:39-62` |
| 2-D PRG-05 (evaluación anual obligatoria) | Hecho | `annual-evaluation.ts`, `year-close.ts:265-272` |
| 2-D PRG-06 (informe mensual, experto, CPHS destinatario) | Parcial (M2) | `period-closures.ts`, `period-closure-distribution.ts:51-58,164-180` |
| 2-D PRG-11,12,13,17,18,19,22,23,26 | Hecho a nivel de servicio/archivos nuevos (no se revisó la UI en detalle) | `period-closures.ts` (blockers), `change-log-view.ts`, `management-report.ts`, `pdtp-unaccredited-copy.ts` |
| 2-E PRG-04, RIE-08, GOB-25/26 | Hecho; M3 (sin audit en difusión) | `program-acknowledgments.ts`, `miper/diffusion.ts`, `pts-risks.ts`, `document-sections.ts` |
| 2-F INC-05, GOB-06, FR-26 | Hecho; B4 | `prevention-incidents.ts:149-224,1334-1430`, `indicadores/export/route.ts` |
| 2-G PER-08..12, 20, 21, FR-12..14 | Hecho con A3 | `epp.ts`, `deliveries-worker-stock.ts`, `epp-delivery-advisories.ts`, `epp-delivery-export.ts`, `prevention-worker-folder.ts` |
| 2-H GOB-05 (carpeta ZIP) y coordinación/fiscalización | Hecho | `prevention-legal-folder-export.ts`, `app/api/prevencion/carpeta/route.ts`, `external-engagements.ts` |
| 2-I MIPER residual, grupos sensibles, metodología ISP | Hecho (sin revisión profunda; `miper/entry-extras.ts`, `completeness.ts`) | commit `cfaabdc43` |
| Paso 0 `60f9fc51d`/`8a0babe32` (migración 0418, permisos, dueños de interruptor) | Hecho | `db/migrations/0418_prevencion_normativa_t2.sql`, `module-toggles-routes.ts` |
| `c28fc4c2b` (sin «DS 40» visible) | Hecho | `departamento/page.tsx`, `expert-actions.tsx` |
