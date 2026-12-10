# Revisión T3 (ac0441bad..6ceb4b1cb), solo lectura

Raíz de las rutas: `/home/ubuntu/dev/chome/bodega-wt/prevencion-normativa`. No se corrió ningún test, `tsc` ni lint (lo prohíbe el brief). Todo lo de abajo sale de leer el código.

**Bloqueantes de tipo «permiso de izaje habilitable sin plan por algún camino»: no encontré ninguno.** `transitionWorkPermit` es la única vía a `active`. Evalúa `assessPermitActivation` con `liftingGaps` (`lib/services/prevention-permits.ts:624-649`) y vuelve a llamar `assertLiftingPlanReady` dentro de la transacción (`:727-741`). El único reserva real es el tipo mal categorizado (hallazgo 5) y una carrera estrecha (hallazgo 4).

## Hallazgos

### Alta

**1. Quien ejecuta puede liberar «No operar» al instante si no hay OT abierta**
- `lib/services/prevention-equipment-holds.ts:281-295` (y `:267-305` completo).
- La regla «con OT abierta sólo libera quien revisa» sólo dispara si existe una OT correctiva. Esa OT nace únicamente cuando alguien deriva el hallazgo a CAPA (`createFindingCapa`, `runs.ts:1045-1100`); no nace al abrirse el paro (`runs.ts:776-801`).
- Escenario: el operador o supervisor con `prevention:inspections:execute` hace el chequeo preuso y marca «Frenos: No cumple». Se abre el paro y llega el aviso. Un minuto después, él mismo pulsa «Liberar equipo» (`release-hold-dialog.tsx`), con una nota de 5 caracteres y firma. `listOpenCorrectiveWorkOrders` devuelve `[]`, no se exige override y el equipo con frenos fallados queda libre sin reparación ni revisión.
- Lo mismo vale para paros `imminent_risk` y `manual`: `listOpenCorrectiveWorkOrders` retorna `[]` para ellos (`:179`).
- Corrección: exigir `prevention:inspections:review` (o `OT_PERMISSIONS.manage`) para liberar cuando el origen es una falla vital, y dejar a quien ejecuta sólo cuando exista una OT cerrada vinculada. Alternativa mínima: exigir que quien libera no sea quien abrió el paro.

**2. Generadores de lodos: escritura y baja sin verificar la faena del registro existente**
- `lib/services/prevention-substances.ts:427-469` (`saveSludgeGenerator`) y `:471-485` (`retireSludgeGenerator`).
- `saveSludgeGenerator` sólo comprueba `worksiteVisible(access.scope, data.worksiteId)` sobre el valor NUEVO (`:436`). Nunca revisa `current.worksiteId` en la rama de edición (`:440-454`). `retireSludgeGenerator` ni mira el alcance (`:471-485`), sólo `requireManage`.
- Escenario: usuario con `prevention:substances:manage` y alcance de la faena A llama la acción con el `id` de un generador de la faena B. Puede reasignarlo a A (o a `null`, corporativo), cambiar clase y vencimiento de la autorización, o darlo de baja. La regla del repo es que toda escritura filtra por las faenas del usuario.
- Además `worksiteId = null` pasa `worksiteVisible` (`:101-103`) para cualquiera, así que un usuario acotado puede crear o convertir registros en corporativos.
- Corrección: cargar `current` y exigir `worksiteVisible(access.scope, current.worksiteId)` (y que `null` sólo lo toque alcance `all`); lo mismo en `retire`.

### Media

**3. La liberación del paro no deja auditoría**
- `lib/services/prevention-equipment-holds.ts:106-123` y `:267-305`: no hay `recordAudit` ni `recordModuleHistory` (el archivo no importa `@/lib/audit`).
- El cierre de un paro de equipo es escritura de negocio crítica. Sólo queda la fila del paro y la firma. La apertura sí se audita (`runs.ts:798` y el historial del evento de riesgo inminente), pero la liberación no. Un `UPDATE` de nota o de quién liberó no tendría rastro.
- Corrección: `recordModuleHistory(tx, { module: "prevention_inspections", entityType: "equipment_hold", changeType: "released", ... })` dentro de la misma transacción.

**4. Compuerta de izaje dentro de la transacción no bloquea la fila ni cubre la licencia del operador**
- `lib/services/prevention-permits.ts:727-741` y `lib/services/prevention-lifting.ts:190-287`.
- `transitionWorkPermit` evalúa la preparación fuera de la transacción (`:709-714`). Dentro sólo repite `assertLiftingPlanReady`, sin `FOR UPDATE` del permiso, y `saveLiftingPlan` (que sí bloquea el permiso) no incrementa `preventionWorkPermits.version`. El CAS por versión no ve cambios del plan (el comentario de `bumpPermitVersion` en `:126-133` describe justamente este riesgo para otras mutaciones hijas).
- La licencia del operador (`competenceBlockers`) sólo se evalúa en la lectura previa, no en la segunda mirada.
- Escenario: A pulsa «Habilitar» y pasa la lectura previa. B, en paralelo, cambia el operador del plan por alguien sin licencia vigente. A confirma y el permiso queda activo con un operador que bloquearía. La ventana es de milisegundos, pero es el único hueco del camino.
- Corrección: `.for("update")` sobre el permiso al inicio del bloque de activación y llamar también el cálculo de competencia dentro de la transacción; o `bumpPermitVersion` en `saveLiftingPlan`.

**5. Tipos de permiso ya existentes quedan sin compuerta y sin forma de recategorizarlos**
- `db/migrations/0419_prevencion_normativa_t3.sql:264` (`category ... DEFAULT 'otro'`), `lib/services/prevention-permits.ts:252-282` (seed con `onConflictDoNothing` por `code`), y no existe ninguna función de edición de tipo (`createPermitType` es la única).
- Un tipo de izaje creado a mano antes de la migración (por ejemplo `code = 'IZA'`) queda con `category = 'otro'`. «Cargar tipos de Chome» lo reporta como «ya existía y no se tocó». `transitionWorkPermit` sólo aplica la compuerta si `category === "izaje"` (`:732`), así que sus permisos se habilitan sin plan, y tampoco exigen MIPER (`permitCategoryRequiresRiskLink`).
- La única salida es SQL manual. Es el camino por el que «un permiso de izaje se habilita sin plan».
- Corrección: backfill en la migración o en el seed para los códigos de Chome (actualizar `category` si está en `otro`), y un `updatePermitTypeCategory` con auditoría.

**6. Plan de izaje bloqueado cuando el permiso está `suspended`: reactivación sin salida**
- `lib/prevention/lifting.ts:59` (`LIFTING_PLAN_EDITABLE_PERMIT_STATUSES = ["draft","pending_approval","approved"]`) con `PERMIT_TRANSITIONS.suspended = ["active","closed","cancelled"]` (`lib/prevention/permits.ts:68`).
- Escenario: un izaje se suspende por viento. Al día siguiente la eslinga queda «observada» o vence su certificado. Reactivar exige `assertLiftingPlanReady`, que falla por ese accesorio. `saveLiftingPlan` dice «el plan queda en solo lectura», así que no se puede cambiar el accesorio. Hay que cancelar y rehacer el permiso completo (cuadrilla, AST, aprobación).
- Corrección: permitir editar el plan en `suspended` (la reactivación vuelve a evaluar la compuerta de todos modos).

**7. El vínculo hold ↔ hallazgo se pierde al reabrir y volver a cerrar; con él se pierde la guarda de OT**
- `lib/services/prevention-inspections/runs.ts:640-660` (borra y recrea los hallazgos derivados sin CAPA) y `:787` (`sourceRef` = id del hallazgo nuevo, sólo si se acaba de crear); `equipment-holds.ts:179-182`.
- Escenario: el run abre el paro con `sourceRef = insfnd-X`. Se reabre y se vuelve a declarar ejecutada: `insfnd-X` se borra y se crea `insfnd-Y`, pero el paro sigue abierto (`created:false`) con `sourceRef` apuntando a un id inexistente. `runOfFindings` ya no encuentra la inspección de origen (el banner pierde el enlace) y `listOpenCorrectiveWorkOrders` devuelve `[]` aunque haya OT abierta, así que cae en el hallazgo 1 y la regla «sólo revisión» desaparece.
- Corrección: guardar `run_id` en el paro (columna) en vez de `sourceRef` de hallazgo, o actualizar `sourceRef` al reabrir.

**8. Un paro por riesgo inminente (o manual) sólo se puede liberar desde una inspección nueva del mismo equipo**
- `app/(app)/prevencion/inspecciones/_components/equipment-hold-strip.tsx:30-39` y `app/(app)/flota/[id]/_ficha/equipment-hold-notice.tsx:36-45`.
- Ambos remiten a `/flota/<id>` con el texto «se libera con firma desde una inspección del equipo». El único botón «Liberar equipo» está en `NoOperarBanner`, montado dentro del detalle de una inspección con `subjectVehicleId`. Quien declara un riesgo inminente sobre un equipo no tiene inspección de origen: tiene que crear primero una inspección para ese equipo sólo para ver el banner. Con `source = 'manual'` no hay camino de apertura.
- Corrección: botón de liberar en la franja de la lista y en la ficha del equipo (reutilizando `ReleaseHoldDialog`).

**9. Al re-cerrar un acta se anulan las firmas capturadas de los roles que no se volvieron a firmar**
- `lib/services/prevention-inspections/runs.ts:746-760` y `app/(app)/prevencion/inspecciones/[runId]/_hooks/use-inspection-draft.ts:75-85` (`closingFromRun` no trae `capture`).
- Al reabrir, el formulario carga cada rol sólo con `name` (la captura vive en `prevention_signatures` y no se lee de vuelta). Si se firma de nuevo un solo rol, el servidor anula TODAS las firmas vigentes del acta (`:749-757`) y recrea sólo la capturada. Los otros roles pierden su firma en pantalla o escaneo y pasan a «Firma registrada como nombre (anterior)» (`inspections.ts` `LEGACY_NAME_SIGNATURE_LABEL`), aunque la inspección ya las tenía.
- Corrección: anular sólo las firmas de los roles que traen captura nueva, y que `closingFromRun` cargue el método desde `closingSignatureRecords`.

**10. Riesgo conocido sin resolver: cualquier ítem fatal con equipo abre paro (carga en lote)**
- `lib/services/prevention-inspections/runs.ts:775-801`, condición sólo `run.subjectVehicleId`.
- Ya está en `integracion-3.md` como decisión pendiente; lo dejo como hallazgo porque el código no lo mitiga. Al fusionar `feat/reporte-equipos-carga-lote`, cargar reportes en papel antiguos con «Frenos: No cumple» abrirá paros de equipos y mandará avisos a jefatura, Mantención y Prevención por fallas ya reparadas.
- Corrección: limitar el paro a `sourceDefinitionCode = 'chequeo_rapido_preuso'` o a runs creados el mismo día, o saltarlo cuando la fuente es la carga en lote.

### Baja

**11. Un plan de izaje con 0 accesorios y la grúa sin certificación vigente pasan la compuerta**
- `lib/prevention/lifting.ts:121-133`: `computeLiftingGaps` sólo marca los accesorios elegidos; no exige ninguno ni cruza la certificación del equipo (`getCraneCertification` es informativa en la sección). Si es decisión, confirmar con Prevención; si no, agregar un gap «sin accesorios» y «certificación de la grúa vencida/sin dato».

**12. El plan sigue editable en `approved`**
- `lifting.ts:59`: quien aprobó el permiso no ve el cambio (la compuerta se reevalúa al habilitar, pero la aprobación ya se dio sobre otro plan). Considerar volver a `pending_approval` al editar.

**13. Declaración de riesgo inminente: equipo de otra faena del alcance**
- `lib/services/prevention-imminent-risk.ts:163-167` valida el equipo contra el alcance, no contra `data.worksiteId`; el paro se guarda con la faena del evento (`:220-228`). Un usuario con varias faenas declara en A un equipo de B; el paro queda con `worksiteId` A y la franja de B no lo muestra. Corrección: exigir `row.worksiteId === data.worksiteId`.

**14. Traslado del art. 69 vinculado a una solicitud de otra faena o de otra persona**
- `lib/services/prevention-occupational-health.ts:289-293` sólo comprueba que la solicitud exista (no su faena ni `workerId`); `createAdminOrgRequest` tampoco valida que `workerId` sea de las personas del incidente (`:99-104`). El mensaje distinto («no existe») filtra existencia entre faenas. Corrección: comparar `request.workerId` y la faena resuelta.

**15. Vencimientos de lodos y accesorios sólo se ven en pantalla**
- `app/(app)/prevencion/sustancias/page.tsx` (`sludgeAttention`) y `summarizeAccessoryCertificates`. El plan pedía «vigencia con alerta» para lodos; no hay recordatorio ni notificación (`deadline-reminders.ts` sólo agrega frases para los documentos de flota «Certificación de grúa/accesorio», que el catálogo de accesorios no escribe en `fleetVehicleDocuments`). Si nadie abre la pantalla, una autorización vencida no avisa.

**16. Semántica de `confirmRiskMapUpToDate` sin condición ni bloqueo de fila**
- `lib/services/prevention-risk-map.ts:147-170`: «Revisé los marcadores» se firma con un clic aunque la cobertura sea 0 de M, y no hay `FOR UPDATE` del plano (dos confirmaciones concurrentes pisan `version`). Es consistente con «no mueve marcadores», pero la insignia «al día» puede quedar verde con riesgos Importantes sin ubicar. Evaluar mostrar la cobertura al confirmar o bloquear con M>N.

**17. Datos y listas de sustancias/lodos sin filtro de faena por ruta de evidencia**
- `app/api/prevencion/sustancias/evidence/[name]/route.ts:44-52`: sirve la autorización de un generador con sólo `substances:view`, sin comprobar la faena del generador (nombre aleatorio, riesgo bajo; la lista sí filtra por alcance). Corrección: cruzar `generator.worksiteId` con `canAccessWorksite`.

**18. Semillas de tipos de permiso sin auditoría**
- `lib/services/prevention-permits.ts:252-282` (`seedChomePermitTypes`) inserta 5 tipos y no deja rastro en `recordAudit` (tampoco lo hace `createPermitType`, pero éste es previo).

**19. Cobertura de tests: no está probada la guarda de OT abierta ni el override**
- `lib/__tests__/prevention-preuso-no-operar-pglite.test.ts`: los casos de liberación (`:189-230`) cubren permiso, nota, alcance, firma y atomicidad; ninguno cubre «OT abierta + sólo `execute` ⇒ rechaza» ni «`review` + override + nota ≥ 10». Esa es justo la regla del foco, y el hallazgo 1 se habría visto.

## Citas normativas
Revisadas contra la skill: art. 184 bis CT y arts. 18, 19, 39 DS 44 (riesgo inminente; ya rotulado «Verificar»), arts. 62-63 y Res. Ex. 129/2025 (mapa), arts. 67-70 DS 44 (vigilancia y traslado), DS 4/2009 arts. 15-16, art. 31 DS 298 modificado por DS 40/2022, DS 57/2019, art. 98 bis DS 594. Todas aparecen en la skill. No encontré citas inventadas sin rótulo en lo revisado. No revisé una a una las de RIE-20 (PLANESI, UV, TMERT, DS 3).

## Cumplimiento del plan

| ID | Estado | Evidencia |
| --- | --- | --- |
| CTL-01 (3-A izaje) | Hecho, con reservas (hallazgos 4, 5, 6, 11) | `lib/services/prevention-lifting.ts:117-127`, `prevention-permits.ts:624-649, 727-741`, `lib/prevention/lifting.ts:121-133` |
| CTL-14 (3-B vínculos MIPER/PTS) | Hecho | `prevention-permits.ts:300-380`, `prevention-permit-links.ts:88-130` |
| CTL-15 (3-B tipos de Chome) | Parcial: no recategoriza tipos previos (hallazgo 5) | `prevention-permits.ts:252-282` |
| CTL-16 (3-B impreso con QR) | Hecho; PDF queda en «imprimir del navegador» (decisión ya anotada) | `app/(print)/prevencion/permisos/[permitId]/print/page.tsx` |
| CTL-17 (3-B competencia) | Hecho | `prevention-permit-links.ts:196-245` |
| CTL-24, CTL-27 (3-B móvil y glosas) | No verificado en esta revisión (sólo UI) | — |
| CTL-02 (3-C «No operar») | Parcial: paro y aviso idempotentes bien hechos (`equipment-holds.ts:65-99`, `runs.ts:776-801, 885-896`); liberación débil (hallazgos 1, 3, 7, 8) | |
| CTL-03 (3-C OT correctiva/aviso) | Hecho: no se duplica el aviso (`runs.ts:966-975, 1117-1125`) ni la OT (se reutiliza la de `createFindingCapa`) | |
| CTL-20 (3-C firmas del acta) | Hecho con compatibilidad hacia atrás (`capture` opcional en `runs.ts:496-505`, cola y borrador); falla al re-cerrar (hallazgo 9) | |
| CTL-25 (3-C cancelar al menú) | Hecho | `run-record-actions.tsx` |
| RIE-15 (3-F riesgo inminente) | Hecho: transacción única y `clientKey` idempotente (`prevention-imminent-risk.ts:139-249`); reanuda sólo `emergency:manage` o `authorize_restart` (`:75, :325`). Reserva: hallazgo 13 | |
| RIE-12/13/14 (3-F escenarios, contactos, simulacro) | Hecho | `prevention-emergency.ts:236-262, 456-505, 576-600, 1038-1092` |
| RIE-30, FR-20 (3-F plan con aprobador, WhoCanApprove) | Parcial: aprobador, fecha y difusión hechos; `WhoCanApprove` montado en la página de riesgo inminente; en la ficha del plan no lo verifiqué | |
| RIE-16 (3-D calor) | Hecho | `prevention-heat.ts` |
| RIE-18/19/28/29 (3-D nivel de acción, vigilancia) | Solicitudes y traslado hechos, sin diagnóstico y con aviso de privacidad (`occupational-health.ts:56-62`); reserva: hallazgo 14. Nivel de acción y glosas: no revisados a detalle | |
| RIE-20 (3-D citas «No verificado») | No revisado a detalle | — |
| INC-07 (3-D DIEP) | Hecho: no guarda diagnóstico, acceso acotado (la lista de solicitudes sólo se pasa al formulario si `canEdit`; `diep-section.tsx:30-60`) | |
| RIE-17 (3-E sustancias y lodos) | Parcial: catálogo, entrega de HDS y vigencia hechos; escritura sin alcance (hallazgo 2) y sin alerta proactiva (15) | |
| RIE-10/11/32, FR-18 (3-G mapa) | Hecho: leyenda, pie, cobertura, desfase, impresión y confirmación auditada (`prevention-risk-map.ts:147-170`); reserva: hallazgo 16 | |

Archivos clave:
- `lib/services/prevention-equipment-holds.ts`
- `lib/services/prevention-inspections/runs.ts`
- `lib/services/prevention-substances.ts`
- `lib/services/prevention-permits.ts`
- `lib/services/prevention-lifting.ts`
- `lib/services/prevention-imminent-risk.ts`
- `lib/services/prevention-occupational-health.ts`
- `lib/prevention/lifting.ts`
