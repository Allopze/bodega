/**
 * Qué puede hacer de verdad quien mira la cola.
 *
 * `PEND-001` (auditoría 2026-09-14). La bandeja se anuncia como «todo lo que
 * requiere tu acción», pero varias ramas seleccionaban sus filas con un permiso
 * `:view` y las etiquetaban con una CTA de ejecución: «Registrar cumplimiento»,
 * «Verificar corrección», «Convocar sesión». Al seguir el enlace, la pantalla
 * escondía el control o el Server Action rechazaba la operación. La persona
 * recibía una alerta que no podía resolver, y el contador de pendientes de un
 * perfil de lectura contaba tareas ajenas.
 *
 * Las ramas operacionales —compras, recepciones, entregas, aprobaciones— nunca
 * tuvieron el problema: cada una se abre con el permiso de **su** acción
 * (`purchasing:send_order`, `receiving:register_faena`…). Esto extiende ese
 * criterio, ya presente en el mismo archivo, a las ramas de prevención.
 *
 * **Qué NO hace.** No decide qué se ve, sólo qué se ofrece **como tarea**. Un
 * perfil de lectura sigue entrando a cada módulo y leyendo lo suyo; lo que deja
 * de recibir es una fila que le promete una acción que su cuenta no puede
 * completar.
 */

/**
 * Convención de la cola (B-COLA).
 *
 * - **Una fuente, un archivo.** Las fuentes nuevas viven en `lib/services/operational-work-queue-<fuente>.ts`
 *   y en `operational-work-queue.ts` sólo agregan una línea `add()`.
 * - **Permiso por fila.** La rama se abre con el permiso de la ACCIÓN (este catálogo), y quien arma la fuente
 *   calcula booleanos desde `session.user.permissions` y los usa dentro del SQL (`miper` con o sin ejecución,
 *   inspecciones por estado). Una fila sólo existe si esa sesión puede completarla.
 * - **Una fila por tarea.** `source_type:source_id:action_key` es único: una solicitud con diez ítems por
 *   aprobar es UNA fila, y quien envió la solicitud no la ve como pendiente suya.
 * - **«Mías» y «Del equipo».** El trabajo de EJECUCIÓN con dueño nominal ajeno se oculta en «Mías»
 *   (`teamRowSql`, en `operational-work-queue.ts`); revisar, verificar o aprobar nunca lo hace.
 *
 * `work-queue-eligibility-guard.test.ts` vigila que cada fuente declarada tenga su permiso y que el aviso
 * y la cola no se separen.
 */

/** Las ramas de la cola cuya elegibilidad no se resolvía por la acción. */
export type WorkQueueSource =
  | "pdtp"
  | "pdtp_capa"
  | "capa"
  | "documentacion"
  | "ppa"
  | "sst"
  | "cphs"
  | "cphs_minutes"
  | "cphs_extraordinary"
  | "pago_compra"
  | "miper"
  | "mant_ot_assign"
  | "mant_ot_receive"
  | "mant_ot_conform"
  | "mant_ot_execute"
  | "mant_np"
  | "mant_np_approve"
  | "mant_review"
  | "mant_correction_record"
  | "solicitud_borrador"
  | "incident_triage"
  | "incident_work"
  | "incident_meeting"
  | "incident_quality"
  | "incident_notify"
  | "incident_declarations"
  | "incident_diat"
  | "incident_diffuse"
  | "permit_approve"
  | "permit_activate"
  | "reserved_case"
  | "rrhh_absence"

/**
 * El permiso que exige de verdad el destino de la CTA de cada rama. Cada uno
 * está tomado del `requirePermission` de la acción correspondiente, no de la
 * pantalla que la contiene.
 */
export const WORK_QUEUE_ACTION_PERMISSIONS: Record<WorkQueueSource, readonly string[]> = {
  // «Registrar cumplimiento» / «Ejecutar actividad» →
  // app/(app)/prevencion/pdtp/actions/executions.ts y obligaciones/actions.ts.
  pdtp: ["prevention:pdtp:execute", "prevention:pdtp:manage"],
  // «Abrir acción» sobre una CAPA nacida del PDTP. NO es el permiso de CAPA:
  // `jefe_terreno`, `admin_contrato` y `supervisor_terreno` gestionan estas
  // acciones con `prevention:pdtp:action:manage` y no ven el módulo CAPA
  // —quitarles la fila les borraría su trabajo, que es lo que la rama existente
  // ya documenta—.
  pdtp_capa: ["prevention:pdtp:action:manage"],
  // «Avanzar acción»: cada transición pide su propio permiso
  // (`permissionForTransition` en app/(app)/prevencion/capa/actions.ts), así que
  // basta cualquiera de ellos para tener algo que hacer aquí.
  capa: [
    "prevention:capa:manage", "prevention:capa:complete",
    "prevention:capa:verify", "prevention:capa:close",
  ],
  // «Revisar documento» / «Abrir documento» → app/(app)/prevencion/documentacion
  documentacion: ["prevention:docs:review", "prevention:docs:manage"],
  // «Revisar caso PPA» / «Declarar controles» / «Verificar corrección» / «Autorizar reinicio» →
  // app/(app)/prevencion/ppa/actions.ts
  ppa: ["ppa:review", "ppa:correct", "ppa:verify", "ppa:authorize_restart"],
  // «Registrar seguimiento» → app/(app)/prevencion/actions/followups.ts
  sst: ["sst:manage"],
  // «Convocar sesión» / «Revisar mandato» / «Cerrar actividad» →
  // app/(app)/prevencion/cphs/actions.ts
  cphs: ["prevention:cphs:manage"],
  // «Cerrar acta» de la sesión que ya pasó (PV-10, F58) y «Citar reunión» extraordinaria por decidir (F47): son actos del
  // comité, de quien convoca y cierra el acta, no de quien sólo ve el comité. El mismo permiso reparte los avisos (`cphs_manage`).
  cphs_minutes: ["prevention:cphs:manage"],
  cphs_extraordinary: ["prevention:cphs:manage"],
  /*
   * `E2E-004`: el pago de una factura de proveedor. La rama nace ya con el
   * permiso de la acción y no con un `:view`, por la razón que documenta la
   * cabecera de este archivo.
   *
   * `billing:confirm_payments` es el permiso de quien afirma que un pago
   * ocurrió (`registerManualPaymentAction`, `app/(app)/facturacion/cobranza/
   * actions.ts`). Es el único perfil que puede hacer algo con esta fila: para
   * cualquier otro sería una alerta sin salida.
   *
   * PENDIENTE DE PRODUCTO, y por eso la CTA dice «Revisar pago» y no
   * «Registrar pago»: hoy el control para registrar un pago sólo se dibuja en
   * la pantalla de cobranza, que es exclusivamente de venta
   * (`direction = 'sale'`). El destino de esta fila —la ficha de la factura—
   * muestra el estado, los pagos y el saldo, pero no tiene el formulario. Que
   * exista una bandeja de cuentas por pagar depende de decidir cuál de los dos
   * libros manda sobre el pago de una compra, que es exactamente lo que
   * `E2E-003` dejó abierto. Esta rama cierra la ceguera de la cola; no la
   * brecha de producto.
   */
  pago_compra: ["billing:confirm_payments"],
  /*
   * MIPER (§9.1, F3): la cola trae dos cosas del mismo instrumento —la matriz
   * esperando firma y la ocurrencia del Programa de Trabajo que debe trabajo— y
   * cada una exige el permiso de su acto, nunca el `:view` del módulo:
   * «Registrar ejecución» es `prevention:risk:program:execute`; «Revisar» es la
   * revisión técnica de la Jefatura del Depto. de Prevención
   * (`prevention:risk:review`); «Firmar» es la aprobación final de Legal y RRHH
   * (`prevention:risk:approve_legal`).
   *
   * Queda fuera, a propósito, el responsable NOMINAL de una actividad: ése
   * registra con `risk:view` sobre su faena (`requireExecute` en
   * lib/services/miper/program-execution.ts), y su fila la emite la cola con ese
   * caso contemplado. Meter `risk:view` acá abriría la rama entera a quien sólo
   * mira.
   */
  miper: [
    "prevention:risk:program:execute",
    "prevention:risk:review",
    "prevention:risk:approve_legal",
  ],
  /*
   * Mantención («Mis pendientes», brief `docs/mantencion/brief-mis-pendientes.md`
   * §7.1). Seis ramas, cada una con el permiso de su ACCIÓN y no con el de vista
   * (`mant:ot:view_*`, `mant:np:view_worksite`, `mant:records:view_*`):
   *
   * - «Asignar mecánico» es `mant:ot:manage` (`assignWorkOrder`);
   * - «Registrar recepción» y «Dar conformidad» son `mant:ot:receive` y
   *   `mant:ot:conform` (`receiveWorkOrder`, `conformWorkOrder`);
   * - «Ingresar a taller» y «Registrar trabajo» son del mecánico asignado, con
   *   `mant:ot:execute` (`startWorkOrder`, `finishWorkOrder`);
   * - «Resolver nota» es `mant:np:manage` (`resolveNoteItemFromStock` y su familia);
   * - «Revisar registros» es `mant:records:review` (`markRecordsReviewed`).
   *
   * Que el permiso exista no basta para recibir la fila: la cola además la reparte al
   * nivel más cercano a la faena (`lib/mantencion/queue-owners.ts`).
   */
  mant_ot_assign: ["mant:ot:manage"],
  mant_ot_receive: ["mant:ot:receive"],
  mant_ot_conform: ["mant:ot:conform"],
  mant_ot_execute: ["mant:ot:execute"],
  mant_np: ["mant:np:manage"],
  // Aprobar la nota (aceptarla y enviarla a compra) es otro paso y otro permiso que resolverla (NP-1, F11).
  mant_np_approve: ["mant:np:approve"],
  mant_review: ["mant:records:review"],
  /*
   * «Corrección pedida» (MEC-COR-1): el mecánico pide corregir lo que ya envió y no puede editar, y le llega a quien puede hacerlo, con el
   * permiso de SU acto. Corregir un registro firmado es anularlo para que se rehaga: `mant:records:void` (`voidRecord`), un permiso que
   * ninguna otra rama usa y por eso tiene fuente propia. Corregir el ingreso a taller y corregir una nota son actos de quien ya gestiona
   * OT y notas (`mant_ot_assign`: `mant:ot:manage`; `mant_np`: `mant:np:manage`): sus filas se abren con el permiso de esas ramas. Son los
   * mismos permisos de sus avisos (`CORRECTION_OWNER_RULES`): quien recibe el aviso ve la fila.
   */
  mant_correction_record: ["mant:records:void"],
  // «Completar solicitud»: terminar y enviar un borrador propio. El permiso depende del tipo
  // (`lib/request-types.ts`): repuestos y servicios usan su `:submit`; EPP y otros, `requests:create`.
  solicitud_borrador: ["requests:create", "repuestos:submit", "servicios:submit"],
  /*
   * Incidentes (PV-3, F1): cada paso del RE-20 con el permiso de su acto. Todo el expediente se guarda con
   * `investigate` (`savePreventionIncidentRe20Workspace`); la reunión post accidente se ofrece al comité
   * (`cphs:manage`); calidad, difusión y los carriles legales tienen su permiso propio.
   */
  incident_triage: ["prevention:incidents:triage"],
  incident_work: ["prevention:incidents:investigate"],
  incident_meeting: ["prevention:cphs:manage"],
  incident_quality: ["prevention:incidents:review_quality"],
  incident_notify: ["prevention:incidents:notify"],
  /*
   * Declaraciones y entrevista a la persona afectada (`investigate`) y DIAT/DIEP (`notify`): su etapa del expediente está
   * tras el velo de datos reservados, así que además exigen `view_sensitive` (F90, `WORK_QUEUE_ALSO_REQUIRED`).
   * Las demás filas de incidentes siguen con el permiso de su acto: el expediente se abre sin datos reservados.
   */
  incident_declarations: ["prevention:incidents:investigate"],
  incident_diat: ["prevention:incidents:notify"],
  incident_diffuse: ["prevention:incidents:diffuse"],
  /*
   * Permisos de trabajo (PT-2 + PV-7, A14): aprobar es `permits:approve` y habilitar o reanudar es `permits:activate`
   * (`TRANSITION_PERMISSION` en `prevention-permits.ts`); ver la lista de permisos (`permits:view`) no es ninguna de las dos.
   */
  permit_approve: ["prevention:permits:approve"],
  permit_activate: ["prevention:permits:activate"],
  /*
   * Casos reservados (C1): «Derivar a la IT o iniciar la investigación», «Enviar el informe a la DT» y «Cerrar el caso» se
   * registran con `reserved_case:investigate` (`recordReservedCaseStep`), y la pantalla del caso exige además `view`
   * (`WORK_QUEUE_ALSO_REQUIRED`). Ni siquiera con los dos hay fila: la fuente además exige ser MIEMBRO activo del caso como
   * investigador, que es lo que el servicio valida. No es un `NOTICE_OWNER_RULES`: el aviso del caso nuevo va a los miembros.
   */
  reserved_case: ["prevention:reserved_case:investigate"],
  /*
   * Recursos Humanos: resolver una ausencia. Lo hace RR. HH., quien aprueba en la faena o la jefatura directa, que no es un
   * permiso sino un dato de la ficha: por eso entra `rrhh:self:use` y la fuente exige en el SQL ser la jefatura de esa persona.
   */
  rrhh_absence: ["rrhh:absences:manage", "rrhh:absences:approve", "rrhh:self:use"],
}

/**
 * Lo que una rama exige ADEMÁS de alguno de sus permisos de acción: todos, no uno. Es el espejo de `requires` en
 * `NOTICE_OWNER_RULES` (`notification-owners.ts`): quien recibe el aviso es quien ve la fila, también cuando la tarea
 * exige dos permisos. Un guardián (`work-queue-eligibility-guard.test.ts`) los mantiene alineados. La única que no tiene
 * regla de aviso es `reserved_case`: su aviso va a los miembros del caso, no a un titular de permiso.
 */
export const WORK_QUEUE_ALSO_REQUIRED: Partial<Record<WorkQueueSource, readonly string[]>> = {
  incident_declarations: ["prevention:incidents:view_sensitive"],
  incident_diat: ["prevention:incidents:view_sensitive"],
  reserved_case: ["prevention:reserved_case:view"],
}

/**
 * F106: los pasos del equipo investigador que quien es sólo del comité (`committeeOnlyUserSql`: rol `cphs` cuyo
 * `investigate` no le llega por otro rol, sin triage ni revisión de calidad) no recibe como fila de `incident_work`. El rol trae `prevention:incidents:investigate` de fábrica
 * —el permiso con que se abre la rama—, pero su parte es la reunión post accidente y el seguimiento (etapa 7): el informe
 * preliminar y la investigación no se le ofrecen. El aviso «Te toca» de las mismas dos etapas tampoco le llega
 * (`COMMITTEE_ONLY_SKIPPED_TASKS`, `lib/prevention/incident-handoff.ts`); `work-queue-eligibility-guard.test.ts` los alinea.
 * Son claves de acción de `operational-work-queue-incidents.ts`; el permiso del rol no cambia.
 */
export const COMMITTEE_ONLY_SKIPPED_ACTIONS: readonly string[] = ["preliminar", "investigacion"]

/**
 * ¿Esta sesión puede completar lo que la rama promete?
 *
 * `permissions` es la lista efectiva de la sesión. Se comprueba sólo el permiso
 * de acción: tenerlo sin el `:view` del módulo no es una combinación que el
 * catálogo de roles produzca, y si la produjera, quien puede ejecutar puede ver.
 * Una rama con `WORK_QUEUE_ALSO_REQUIRED` pide además todos esos permisos.
 */
export function canActOnQueueSource(permissions: readonly string[], source: WorkQueueSource): boolean {
  return WORK_QUEUE_ACTION_PERMISSIONS[source].some((permission) => permissions.includes(permission))
    && (WORK_QUEUE_ALSO_REQUIRED[source] ?? []).every((permission) => permissions.includes(permission))
}

/** Las ramas que esta sesión sí puede resolver. Útil para explicar una cola vacía. */
export function actionableQueueSources(permissions: readonly string[]): WorkQueueSource[] {
  return (Object.keys(WORK_QUEUE_ACTION_PERMISSIONS) as WorkQueueSource[])
    .filter((source) => canActOnQueueSource(permissions, source))
}
