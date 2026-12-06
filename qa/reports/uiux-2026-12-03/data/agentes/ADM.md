# Auditoría UI/UX — Área ADM (Administración, perfil, soporte, pendientes, estados de error)

Alcance: 55 rutas de `ADM.tsv` (todo `/admin/*`, `/perfil`, `/pendientes`, `/soporte*`, `/forbidden`, `/modulo-inactivo`, `[...not-found]`).
Método: lectura de código de cada ruta y de sus componentes cliente, `crawl.ndjson` (sólo había filas de admin/escritorio al momento de auditar), consultas `select` a `bodega_uiux_audit` y capturas Playwright con la sesión `admin`.
Capturas en `qa/reports/uiux-2026-12-03/ADM-*.png`. «Novedad»: se buscó cada archivo/defecto en las nueve auditorías previas listadas en el encargo; sólo `AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md` menciona `parametros-operativos` (otro tema) y `registro-hallazgos.md` trae `BCK-001/002` (vigilancia de respaldos) y `SEC-003` (HTML de plantillas): ninguna cubre estos defectos, salvo donde se indica.

---

### ADM-01 — Crear, extender y revocar suplencias (cuentas con los roles del titular) no deja rastro en la auditoría
Severidad: High
Regla: Prioridad: integridad de datos y seguridad; `app/(app)/AGENTS.md` TB3 («Toda acción que escribe lleva `recordAudit`»)
Rutas: /admin/suplencias
Archivo: lib/services/substitutions.ts:38-150 (crear 38-117, extender 119-137, revocar 139-150; sólo `logger.info` en 111, 135 y 148); app/(app)/admin/suplencias/actions.ts:1-80 (ninguna de las tres acciones llama a `recordAudit`)
Evidencia: [sólo estático] `createTemporarySubstituteUser` inserta un `users` activo, copia `userRoles` y `worksiteUsers` del titular y crea una invitación; `grep -n "audit\|Audit" lib/services/substitutions.ts` → sin resultados. La base de auditoría no tiene cuentas temporales (`select count(*) from users where is_temporary` → 0), así que el defecto se comprueba por código, no por filas; el resto de las acciones de `/admin/*` sí auditan (usuarios, roles, folios, seguridad…).
Impacto: el administrador que crea una cuenta con acceso de, por ejemplo, Compras o Bodega para una persona externa, o que la reactiva con «+15 días», no queda en «Log de auditoría»; quien investigue un acceso indebido no tiene quién, cuándo ni sobre qué titular. A diferencia de las demás operaciones sobre usuarios (crear, invitar, editar, activar, eliminar: todas con `recordAudit`), ésta no deja huella.
Corrección: en el servicio (capa correcta), registrar `recordAudit` con `entityType: "user"` (o `"temporary_substitute"`), `entityId`, `oldState/newState` (`validUntil`, `isActive`, `substituteForUserId`, roles heredados) en las tres funciones y en `expireLapsedTemporaryUsers`; dentro de la misma transacción donde exista. Agregar un test de servicio que exija la fila de auditoría.
Novedad: Nuevo

### ADM-02 — Formularios de configuración con `<form action>` y campos no controlados pierden lo tecleado cuando el servidor rechaza
Severidad: Medium
Regla: Checklist: mutation success/error feedback; `AGENTS.md` «Form Operation Pattern»; comentario vigente de `components/admin/catalog-form-sheet.tsx:79-84` (mismo defecto ya corregido en `CatalogFormSheet`)
Rutas: /admin/configuracion, /admin/parametros-operativos, /admin/roles (hoja «Editar/Nuevo rol»), /admin/usuarios (hoja «Nuevo/Editar usuario» e invitación), /admin/plantillas (editor), /admin/folios (corrección), /admin/desviaciones, /admin/taxonomia-sst (categoría y tipo), /admin/pdtp-catalogos (actividad, hoja, responsable), /admin/productos (panel de categorías), /admin/productos/familias (familia EPP), /admin/flota-catalogos (ajustes de flota)
Archivo: app/(app)/admin/configuracion/config-form.tsx:29 (`<form action={formAction}>` + `defaultValue` en 10 campos); app/(app)/admin/roles/role-form.tsx:121,153,163,172; app/(app)/admin/usuarios/user-form.tsx:59 (`<form action={formAction}>`, `name`/`email`/`expiresInDays` con `defaultValue`) y user-invite-form.tsx:116; app/(app)/admin/parametros-operativos/ops-settings-form.tsx:57; app/(app)/admin/plantillas/template-list.tsx:108,145,160; app/(app)/admin/folios/sequence-list.tsx:158; además taxonomia-sst/type-form.tsx:76 y category-form.tsx:51, desviaciones/deviation-form.tsx:50, pdtp-catalogos/activity-form.tsx:67, sheet-form.tsx:82 y responsible-form.tsx:93, productos/familias/epp-family-form.tsx:60, productos/category-panel.tsx:51, flota-catalogos/fleet-admin-settings.tsx:42 (mismo patrón; detectado con `grep -ln "<form[^>]*action={"` + `defaultValue` + `fieldErrors`, sin `onSubmit`)
Evidencia: [ejecución] /admin/configuracion: dejé «Razón social» en blanco (sólo espacios), cambié «Dirección» y pulsé Guardar. El servidor rechazó (log: `updateSystemSettings({"ok":false}, {})`, sin escritura) y la pantalla volvió a mostrar TODOS los campos con el valor guardado —incluida la razón social «Servicios Industriales Chome Limitada» bajo el error «Ingresa el nombre de la empresa»— y la dirección tecleada desapareció. Captura: `qa/reports/uiux-2026-12-03/ADM-configuracion-reset-tras-rechazo-desktop.png`. Ninguno de estos formularios restaura valores desde `state` (`grep "state.values"` → vacío).
Impacto: quien corrige un RUT, un correo duplicado o un nombre de rol repetido ve el error pero ha perdido lo que escribió (y a veces el campo con el error aparece con un valor válido, contradiciendo el mensaje). En usuarios, un correo ya registrado borra nombre y correo; en plantillas se pierde el cuerpo HTML que se estaba editando.
Corrección: en la capa compartida: (a) llevar estos formularios a `CatalogFormSheet`/un helper `useFormActionState` que envíe por `onSubmit` + `startTransition` como ya hace `catalog-form-sheet.tsx:85-89`, o (b) devolver `values` en `ActionState` y rehidratar `defaultValue` desde `state.values ?? initial`. Preferir (a) en hojas y diálogos; (b) en formularios de página completa (`config-form`, `ops-settings-form`). Agregar un test de componente por formulario que rechace en el servidor y afirme que el campo conserva su valor.
Novedad: Nuevo

### ADM-03 — Los editores de roles y de usuarios muestran claves de módulo en bruto (10 de 21 en roles, 14 de 21 en usuarios) con dos mapas distintos
Severidad: Medium
Regla: A6 (nunca mostrar el valor crudo de un enum/clave); `components/AGENTS.md` (arreglar en la capa compartida; no mantener dos copias)
Rutas: /admin/roles (hoja «Editar/Nuevo rol»), /admin/usuarios (hoja «Nuevo/Editar usuario» → «Excepciones de permisos»)
Archivo: app/(app)/admin/roles/role-form.tsx:48-65 (`MODULE_LABELS` con 12 claves, `moduleLabel` devuelve la clave si falta); app/(app)/admin/usuarios/user-form.helpers.ts:123-135 (`MODULE_LABELS` con 7 claves); consumidores app/(app)/admin/usuarios/permission-section.tsx:36,68
Evidencia: [ejecución] `select module, count(*) from permissions group by 1` → 21 módulos (admin, analytics, approvals, billing, combustibles, deliveries, feedback, flota, mantencion_equipos, operations, ppa, prevention, purchasing, receiving, reports, repuestos, requests, servicios, sst, ti, warehouse). Al abrir «Editar rol» las cabeceras de grupo sin etiqueta son: `analytics, billing, deliveries, feedback, mantencion_equipos, operations, ppa, repuestos, servicios, ti` (lista leída del DOM). En el editor de usuarios sólo 7 módulos tienen etiqueta, el resto aparece como `combustibles`, `flota`, `prevention`, `sst`, `ti`, `billing`… Captura: `qa/reports/uiux-2026-12-03/ADM-roles-modulos-crudos-desktop.png`.
Impacto: quien asigna permisos (la tarea de mayor riesgo del panel) lee `mantencion_equipos` o `ppa` en vez de «Mantención de equipos» o «PPA» y, en el editor de usuarios, los 129 permisos de Prevención (de 310) aparecen bajo la clave `prevention`; con dos mapas distintos, el mismo módulo se llama distinto según la pantalla.
Corrección: un solo mapa derivado del registry (`modules/registry.ts`/manifest: etiqueta por módulo de permiso) importado por ambos formularios, con un test que falle si un `permissions.module` de la BD/seed no tiene etiqueta. Eliminar las dos copias locales.
Novedad: Nuevo

### ADM-04 — Editar los permisos de un rol se aplica a todos sus usuarios sin decir a cuántos ni mostrar qué cambia
Severidad: Medium
Regla: Checklist: destructive-action confirmation (consecuencias dichas en palabras); Prioridad: autorización
Rutas: /admin/roles
Archivo: app/(app)/admin/roles/role-form.tsx:137-143 (el aviso «los cambios se aplican a todos los usuarios asignados» sólo existe para `isProtected`), 241-244 (guardar sin confirmación); app/(app)/admin/roles/actions.ts:30-100
Evidencia: [sólo estático + captura] La hoja «Editar rol» de `administrador` muestra el aviso (captura ADM-roles-modulos-crudos); para cualquier rol no protegido no hay aviso, ni conteo de usuarios con el rol, ni lista de permisos agregados/quitados; «Guardar cambios» envía directo. `RoleRow` no trae el número de usuarios.
Impacto: quitar o dar un permiso a un rol cambia el acceso de todas las personas que lo tienen, en el acto; el administrador decide sin saber el alcance y sin poder revisar el delta antes de guardar.
Corrección: pasar `userCount` en `RoleRow` (consulta `count(user_roles)` en `roles/page.tsx`); en el pie de la hoja mostrar «N usuarios tienen este rol · +3 permisos, −1 permiso» y, si hay permisos `admin:*` agregados o el delta quita permisos, confirmar con `ConfirmDialog` que nombre el efecto. Mover el aviso de «afecta a todos» a todos los roles.
Novedad: Nuevo

### ADM-05 — «Log de auditoría» muestra acción y entidad en bruto (`status_change`, `mant_device_credential`)
Severidad: Medium
Regla: A6 (enums crudos → etiqueta en español + Badge); Checklist: terminology consistency
Rutas: /admin/auditoria
Archivo: app/(app)/admin/auditoria/audit-log.tsx:77,118 (el `MetaBadge` imprime `e.action` tal cual), 30-49 (`ENTITY_LABELS` con 17 entradas; 79,121 caen a `e.entityType` crudo)
Evidencia: [ejecución] Columna «Acción» del DOM: `update, create, status_change, cancel` (la BD trae además `delete`, `export`); columna «Entidad»: `request_item, mant_historical_import, mant_device_credential, mant_work_order, fleet_operation_shift, fleet_operation_shift_import, dispatch_guide, contract_vehicle_assignment`. `select entity_type, count(*) from audit_log` devuelve 108 tipos distintos (`risk_legal:risk:miper`, `inspection:run`, `training_occurrence_evidence`…); sólo `user, worksite, cost_center, supplier, product, product_category, fleet_owner` y 9 configuraciones tienen etiqueta. Captura: `qa/reports/uiux-2026-12-03/ADM-auditoria-enums-desktop.png`.
Impacto: quien audita («¿quién anuló esta entrega?») debe descifrar nombres de tablas; filtrar con la búsqueda de la barra exige escribir el nombre técnico en inglés.
Corrección: `AUDIT_ACTION_LABELS` y `AUDIT_ENTITY_LABELS` en `lib/audit-labels.ts` (compartidos con la bitácora de otros módulos), badge con etiqueta («Cambio de estado», «Credencial de dispositivo»), y fallback legible; test que compare los `entityType` usados en `recordAudit(...)` del código con el mapa.
Novedad: Nuevo

### ADM-06 — El log de auditoría no muestra qué cambió, se corta en 500 eventos sin avisarlo y envía al navegador estados que no dibuja
Severidad: Medium
Regla: Checklist: 5-second comprehension / A4; Prioridad: integridad (trazabilidad usable)
Rutas: /admin/auditoria
Archivo: app/(app)/admin/auditoria/page.tsx:27 (`.limit(500)` sin filtros de fecha/usuario/entidad), 59-60 (`oldState`, `newState` serializados), 40-50 (descripción «N eventos»); app/(app)/admin/auditoria/audit-log.tsx:16-17 (`oldState`/`newState` en el tipo, nunca renderizados), 129-131 (motivo en `line-clamp-1` sin `title`)
Evidencia: [ejecución] El encabezado dice «500 eventos · 6 acciones · 4 usuarios · 35 entidades» (captura ADM-auditoria-enums-desktop.png) y `select count(*) from audit_log` da 6.934 filas; la única ruta a más historia es la URL `?entidad=<id>` (no enlazada desde ninguna pantalla). Las columnas son fecha, usuario, acción, entidad, código y motivo: no hay «antes → después» aunque `old_state/new_state` viajan en el payload RSC de las 500 filas.
Impacto: el administrador no puede responder «qué valor tenía antes» ni retroceder más allá de los últimos 500 eventos (en la base de auditoría, una semana: 22-11 a 28-11); el contador «500 eventos» se lee como total. El payload lleva JSON de estados que podrían incluir datos personales sin uso en pantalla.
Corrección: (1) detalle por fila (fila expandible o `Sheet`) con diff `oldState → newState` legible; (2) filtros de período, usuario y entidad en el servidor con paginación (`ServerPagination`) y el total real en la descripción; (3) no serializar `oldState/newState` hasta abrir el detalle (cargarlos por `id`); (4) `title` en el motivo truncado.
Novedad: Nuevo

### ADM-07 — «Corregir folio» usa un modal casero sin semántica de diálogo, sin Esc y con controles invisibles pero enfocables
Severidad: Medium
Regla: WCAG 2.2 2.1.2/2.4.3/4.1.2 (diálogo modal); `AGENTS.md` «Reuse Before Creating» (`Dialog`/`ConfirmDialog`); Checklist: keyboard accessibility and visible focus
Rutas: /admin/folios
Archivo: app/(app)/admin/folios/sequence-list.tsx:138-202 (`div.fixed.inset-0.z-50`, `aria-hidden={!sheetOpen}` en 140, botón «×» en 149-155), 158-199 (formulario con `<label>`/`<input>` crudos), 165,177 (`label.text-eyebrow` crudos), 186 (borde `--color-border` en el campo de confirmación), 207-217 (`SubmitButton` local sin estado de envío)
Evidencia: [ejecución] Al abrir «Corregir» en la primera fila: `document.querySelector('[role=dialog]')` → no existe; el contenedor tiene `aria-hidden="false"`; 7 elementos enfocables; tras pulsar `Escape` el overlay sigue con `opacity: 1`; el foco no está dentro del modal (`activeElement.closest('.fixed.inset-0.z-50')` → false). [sólo estático] Al cerrar con «Cancelar», `editSeq` no se vacía, así que el contenedor sigue montado con `aria-hidden="true"`, `pointer-events-none opacity-0` y sus 7 controles dentro del orden de tabulación. Captura: `qa/reports/uiux-2026-12-03/ADM-folios-modal-casero-desktop.png`.
Impacto: con teclado o lector de pantalla el administrador puede seguir tabulando por la página de fondo mientras «corrige un folio» (acción de alto impacto), no puede cerrar con Esc, y tras cerrar cae en controles ocultos. El campo de confirmación escrita (borde `#e5e5e5`) no cumple 3:1 (WCAG 1.4.11), a diferencia del campo anterior que usa `--color-border-control`.
Corrección: reemplazar por `Dialog`/`DialogContent` de `components/ui/dialog` (trae `role="dialog"`, trampa de foco, Esc, retorno de foco) con `Field`+`Input` y el `SubmitButton` compartido (con `pending`); desmontar el contenido al cerrar. La confirmación escrita puede usar el patrón de `ConfirmDialog` + campo.
Novedad: Nuevo

### ADM-08 — «Plantillas de correo» vacío no ofrece forma de restaurar las plantillas base (la acción existe pero ninguna pantalla la usa)
Severidad: Medium
Regla: A4 (estado vacío con CTA real); Checklist: empty state + real CTA
Rutas: /admin/plantillas
Archivo: app/(app)/admin/plantillas/template-list.tsx:36-50 (EmptyState: «Restaurar las plantillas base permite volver a enviar…» con CTA «Revisar configuración» → `/admin/configuracion`); app/(app)/admin/plantillas/actions.ts:69 (`seedTemplatesAction`, sin ningún importador: `grep -rn seedTemplatesAction app` → sólo su definición)
Evidencia: [ejecución] En la base de auditoría la lista está vacía y la única acción visible es el enlace «Revisar configuración» (captura `qa/reports/uiux-2026-12-03/ADM-plantillas-vacio-desktop.png`; `emptyHints` del crawl: «No hay plantillas de correo activas»). `/admin/configuracion` no contiene nada de plantillas.
Impacto: con las plantillas vacías el sistema no envía invitaciones ni recuperaciones (el propio texto lo dice) y el administrador queda sin salida: el botón que debería «restaurar» lleva a otra pantalla.
Corrección: CTA «Restaurar plantillas base» que llame a `seedTemplatesAction` (con `ConfirmDialog` si ya hay plantillas personalizadas) y quitar el enlace a configuración; mostrar el mismo botón en la cabecera cuando falten claves.
Novedad: Nuevo

### ADM-09 — Plantillas: «Restaurar default» sobrescribe el contenido personalizado sin confirmar y la vista previa no refleja el borrador
Severidad: Medium
Regla: Checklist: destructive-action confirmation; A6 (vocabulario: «default» vs «por defecto»); Checklist: mutation feedback
Rutas: /admin/plantillas
Archivo: app/(app)/admin/plantillas/template-list.tsx:187-196 (`<form action={resetFormAction}>` + `<button>` «Restaurar default», sin `ConfirmDialog`), 167,220-248 (`PreviewBlock template={template}` usa `template.subject/bodyHtml` guardados, no lo tecleado: los campos son no controlados, 145,160), 118-123,189-203 (botones crudos con clases locales; `hover:bg-[var(--color-primary-shade)]` apunta a un token inexistente, ver ADM-25)
Evidencia: [sólo estático] Un clic en «Restaurar default» reemplaza asunto y HTML personalizados por el original; el editor muestra «Vista previa del correo» pero mientras se escribe sigue mostrando la versión anterior. Tampoco se listan las variables disponibles (sólo «Usa {{variable}}», 139,154) aunque `PREVIEW_VARS` (210-218) conoce siete.
Impacto: se pierde una plantilla trabajada con un clic accidental; quien edita cree validar su cambio al mirar una vista previa que no cambia.
Corrección: `ConfirmDialog` («Se descartará la versión personalizada de «Invitación» y volverá al texto original») con la fecha de la última edición; hacer controlado el cuerpo/asunto del editor y alimentar `PreviewBlock` con el borrador; listar las variables válidas bajo el campo; usar `Button`.
Novedad: Nuevo (el hallazgo SEC-003 de `registro-hallazgos.md` trata del saneamiento del HTML de la vista previa, no de esto)

### ADM-10 — Acciones de alto impacto o irreversibles se ejecutan con un clic, sin `ConfirmDialog` ni consecuencia dicha
Severidad: Medium
Regla: Checklist: destructive-action confirmation; TB4 («Eliminar … pide confirmación»); `components/AGENTS.md`
Rutas: /admin/usuarios (desactivar), /admin/suplencias (Revocar), /admin/notificaciones (Purgar leídas antiguas), /admin/seguridad (Liberar, Purgar bloqueos expirados), /admin/productos/importar/[batchId] (Confirmar y Cancelar importación), /admin/trabajadores, /admin/proveedores, /admin/equipos, /admin/centros-costo, /admin/productos (fila), /admin/cargos, /admin/pdtp-catalogos, /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible (Desactivar)
Archivo: app/(app)/admin/usuarios/user-list.tsx:160-174,237-253 (`<form action={toggleAction}>` directo; sólo «Eliminar» confirma); app/(app)/admin/suplencias/suplencias-client.tsx:218 (`onClick={() => handleRevoke(user.id)}`); app/(app)/admin/notificaciones/notification-admin-list.tsx:64-68; app/(app)/admin/seguridad/rate-limit-list.tsx:76-80,98-103,138-143; app/(app)/admin/productos/importar/[batchId]/epp-import-review.tsx:294-303; components/admin/catalog-row-actions.tsx:82-96 (rama sin `onDeactivateRequest`: submit directo; sólo faenas, tipos de activo y propietarios lo pasan: `faenas-list.tsx:139`, `asset-type-list.tsx:83`, `owner-list.tsx:81`; no lo pasan `worker-list`, `supplier-list`, `equipment-list`, `cost-center-list`, `product-list`); app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:42; …/productos-combustible/product-catalog.tsx:19; …/estanques-combustible/storage-catalog.tsx:59
Evidencia: [sólo estático] `ConfirmDialog` sólo se importa en 17 archivos de `/admin` (usuarios→eliminar, módulos, DTE, Talana, SMTP, almacenamiento, respaldos, faenas, propietarios, tipos de activo, taxonomía, escenarios, desviaciones, producto-bulk). Sin confirmar: desactivar un usuario (le cierra el acceso), revocar una suplencia, purgar notificaciones leídas («eliminadas» según el toast), liberar un bloqueo de rate limit (también en filas no bloqueadas), confirmar/cancelar una importación EPP que «actualizará el catálogo en una sola transacción» sin decir cuántos productos crea, actualiza o fusiona, y desactivar un tipo de equipo/producto de combustible con equipos asignados (`Equipos: N` visible en la fila).
Impacto: un clic accidental en una columna de iconos idénticos desactiva a una persona, borra historial de notificaciones o aplica un lote de cambios al catálogo; en móvil (botones de 44 px pegados) es aún más probable. La consecuencia («los N equipos de este tipo quedan sin tipo activo», «el usuario no podrá iniciar sesión») nunca se dice.
Corrección: en `CatalogRowActions` (capa compartida) hacer obligatorio `onDeactivateRequest` y abrir `ConfirmDialog` con la consecuencia calculada (equipos/personas asociadas); en usuarios/suplencias/seguridad/notificaciones un `ConfirmDialog` con el efecto y el recuento («Se eliminarán N notificaciones leídas de más de 30 días»); en la importación EPP un resumen «Crear 12 · Actualizar 30 · Fusionar 3 · Omitir 2» antes de confirmar y confirmación al cancelar.
Novedad: Nuevo

### ADM-11 — TB4: cada fila de catálogo lleva 2–5 iconos idénticos (editar, alias, fusionar, revisar, activar) y el primitivo `RowActions` no existe
Severidad: Medium
Regla: TB4 («Nunca tres botones iguales repetidos en cada fila»; editar/eliminar en `RowActions`); `components/AGENTS.md` (per-row actions → `RowActions`)
Rutas: /admin/usuarios (3), /admin/cargos (hasta 5), /admin/productos (4), /admin/productos/familias (3), /admin/faenas (3), /admin/trabajadores, /admin/proveedores, /admin/equipos, /admin/centros-costo, /admin/tipos-activo, /admin/flota-catalogos/vehiculos, /admin/flota-catalogos/proveedores-combustible, /admin/flota-catalogos/propietarios (2); /admin/escenarios-emergencia, /admin/flota-catalogos/tipos-equipo, …/productos-combustible (botones de texto «Editar»+«Desactivar» en el 100 % de las filas)
Archivo: components/admin/catalog-row-actions.tsx:38-100 (dos botones icónicos por fila: lápiz y toggle); app/(app)/admin/usuarios/user-list.tsx:151-184 (lápiz, toggle y papelera); app/(app)/admin/cargos/catalog.tsx:117-150 (Editar, Alias, Fusionar, Revisado, Desactivar); `ls components/ui/row-actions.tsx` → «No existe el fichero»
Evidencia: [ejecución] `crawl.ndjson` `maxActionsPerRow`: cargos 4, productos 4, faenas 3, usuarios 3, familias 3; las demás 2. El documento (TB4, `components/AGENTS.md`, `DESIGN.md`) exige `components/ui/row-actions.tsx` (`DropdownMenu` con `DotsThree`), pero el archivo no existe en el repo: `grep -rn "export function RowActions" components app` sólo halla copias locales (`entregas/deliveries-table.tsx`, `combustibles/fuentes/imported-files-table.tsx`). Las listas de admin importan `CatalogRowActions`, que no es ese primitivo. Captura: `qa/reports/uiux-2026-12-03/ADM-usuarios-acciones-fila-desktop.png`.
Impacto: filas con iconos sin texto que significan acciones distintas (editar / alias / fusionar / activar) y de riesgo distinto sin jerarquía: se tocan por error y obligan a pasar el cursor para saber cuál es cuál (`title` sólo en escritorio).
Corrección: crear `components/ui/row-actions.tsx` (menú «Acciones de <identidad>», «Eliminar/Desactivar» al final en `text-danger` con confirmación) y hacer que `CatalogRowActions` lo use; dejar a la vista, como máximo, una acción contextual. Corregir la documentación si se decide otra solución.
Novedad: Nuevo

### ADM-12 — TB2: columnas con el mismo valor en ≥ 80 % de las filas (Estado «Activo», «—», «Operativo») en 15 listas de administración
Severidad: Medium
Regla: TB2; A5 (en `/admin/trabajadores` la pestaña «Activos» ya dice el estado)
Rutas: /admin/cargos (Estado Activo 100 %), /admin/equipos (N° de serie «—» 100 %, Estado 100 %), /admin/escenarios-emergencia (Estado 100 %), /admin/faenas (Estado 100 %), /admin/flota-catalogos/tipos-equipo (Estado 100 %), …/productos-combustible (Unidad «Litro» 100 %, Estado 80 %), /admin/flota-catalogos/vehiculos (Responsable «—» 100 %, Estado operacional «Operativo» 96 %, Estado «Activo» 100 %), /admin/inventario-faena (Estado «Operativo» 95 %), /admin/productos (Estado 100 %, Categoría 96 %), /admin/productos/familias (Marca, Modelo, Certificación «—» 100 %; Vida útil «Sin definir» 100 %), /admin/proveedores (Estado 100 %, Pago «—» 83 %), /admin/tipos-activo (Estado 100 %), /admin/trabajadores (Estado 100 %), /admin/usuarios (Estado «Activo» 88 %), /admin/folios (Última actualización «—» 100 %)
Archivo: p. ej. app/(app)/admin/equipos/catalog-contract.ts:6-7 (N° de serie y Estado), app/(app)/combustibles/vehiculos/vehicle-catalog-items.tsx:38-41 (Responsable/Estado operacional/Estado), app/(app)/admin/productos/familias/epp-family-list.tsx:42-43 (Marca, Modelo, …), app/(app)/admin/trabajadores/catalog-contract.ts:6 + worker-list.tsx:94-96,156-157 (las pestañas Activos/Inactivos ya filtran por `isActive` y la columna `isActive` sigue en ambas tablas)
Evidencia: [ejecución] `tables[].repeated` de `crawl.ndjson` (base = clon de producción) con las cuotas indicadas arriba. La base de auditoría es el clon de producción más filas `mock-*`.
Impacto: cada fila repite «Activo» (o guion) y la señal que importa —la fila inactiva o incompleta— no destaca; en tarjetas móviles ocupa líneas.
Corrección: quitar la columna y marcar sólo la excepción con `StateBadge`/`Badge` junto a la identidad («Inactivo», «Por completar»); en `/admin/trabajadores` quitar `isActive` de las tablas de las pestañas Activos/Inactivos; «Marca/Modelo/Certificación» pasan a texto secundario de la celda de la familia (TB1).
Novedad: Nuevo

### ADM-13 — El buscador «Filtrar en esta página…» de la barra aparece en 14 pantallas de administración donde no filtra nada, y /admin/contenedores suma un segundo buscador propio
Severidad: Medium
Regla: app/AGENTS.md regla 1 y «Routes that own their search» (la barra sólo debe verse donde alimenta una lista; `OWN_SEARCH_PATTERNS` existe para las pantallas sin lista, como `/ti` o `/facturacion`); TRV-04 (mismo defecto ya corregido en `/dashboard`)
Rutas: /admin/almacenamiento, /admin/configuracion, /admin/correo-smtp, /admin/modulos, /admin/plantillas, /admin/parametros-operativos, /admin/flota-catalogos, /admin/backups, /admin/dte, /admin/inventario-faena, /admin/suplencias, /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible (barra inerte); /admin/contenedores (barra + buscador propio)
Archivo: components/layout/top-bar.tsx:58 (`ROUTES_WITH_OWN_SEARCH` incluye sólo `/admin/taxonomia-sst`), 68-110 (`OWN_SEARCH_PATTERNS` sólo cubre `/admin/faenas/[id]`); app/(app)/admin/contenedores/container-list.tsx:77-84 (`<Input placeholder="Filtrar por código o ubicación…" aria-label="Filtrar contenedores">` local, estado propio) y 110 (`TableRoot` crudo, sin `DataTable`); los consumidores reales del texto de la barra son `DataTable` (20 listas de admin) y `admin-area-index.tsx`/`worker-list.tsx`
Evidencia: [ejecución] `crawl.ndjson` (`topbarSearch: true`) para esas 14 rutas, y ninguna monta un `DataTable` ni lee `searchQuery` (backups, dte, inventario y los tres catálogos de flota usan `Table`/`TableRoot` crudos). En /admin/contenedores el DOM tiene dos campos visibles a la vez: «Filtrar en esta página...» y «Filtrar por código o ubicación…». Captura: `qa/reports/uiux-2026-12-03/ADM-contenedores-doble-busqueda-desktop.png`; la barra se ve también en `ADM-backups-config-desktop.png`. `/admin/taxonomia-sst` (dos tablas, dos buscadores rotulados) SÍ está justificada y oculta la barra (`tb false`).
Impacto: el administrador escribe «Cloudreve» en la barra de /admin/backups o «TAE» en /admin/inventario-faena y no pasa nada; en contenedores, dos cajas de búsqueda con comportamiento distinto en la misma pantalla.
Corrección: (1) agregar a `OWN_SEARCH_PATTERNS` (o a un patrón `/^\/admin\/(configuracion|correo-smtp|modulos|plantillas|parametros-operativos|almacenamiento|flota-catalogos|backups|dte|suplencias)$/`) las pantallas sin lista; (2) llevar contenedores, inventario y los tres catálogos de flota a `DataTable` con `searchKeys` (ver ADM-14) y quitar el `Input` local; (3) test que recorra `app/(app)/admin/**/page.tsx` y falle si una ruta muestra la barra sin consumir `searchQuery`.
Novedad: Nuevo

### ADM-14 — Tres catálogos de flota reimplementan la lista (tabla cruda, «Nuevo» fuera del encabezado, sin tarjeta móvil, sin aviso al desactivar, error que no marca nada)
Severidad: Medium
Regla: app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, no toolbar en la lista); TB6; Checklist: mutation feedback / empty state + CTA; `AGENTS.md` «Always use `Field`»; DESIGN.md (`framed`)
Rutas: /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible
Archivo: app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:31 (`div.mb-3.flex.justify-end` con «Nuevo tipo»), 32-33 (`div.overflow-x-auto.border` + `Table min-w-[880px]`), 35 (vacío = fila de tabla de texto), 42 (botones de texto Editar/Desactivar por fila); …/productos-combustible/product-catalog.tsx:19-22; …/estanques-combustible/storage-catalog.tsx:39-40 (`TableRoot` dentro de un `div` con borde: doble marco), 55 (estado «Activo» como texto plano), 59 (`onClick={async () => { await setFuelStorageLocationStatusAction(...) }}` descarta el resultado), 67 (vacío como `<p>` bajo una tabla vacía), 103 (`Revisa los campos marcados.` sin ningún campo marcado), 109 (`function Field` local), 38 (breadcrumb «Flota y catálogos», sin «Inicio»)
Evidencia: [sólo estático + crawl] En `tipos-equipo` el botón «Nuevo tipo» vive dentro del cuerpo de la página (el encabezado ya recibe `PageHeader`); las tres usan `Table` con ancho mínimo 760–880 px sin `renderMobileCard` (medición móvil en ADM-24). En estanques, si `setFuelStorageLocationStatusAction` devuelve `{ok:false}` el usuario no recibe ningún mensaje ni indicador de espera, y los errores de formulario dicen «Revisa los campos marcados» aunque los `Field` locales no reciben `error`.
Impacto: el administrador desactiva un estanque o un tipo sin saber si funcionó; en el teléfono las tres tablas fuerzan scroll horizontal; el buscador de la barra no filtra (ADM-13); dos copias más de `Field` y de tabla para mantener.
Corrección: migrar las tres a `DataTable` + `CatalogRowActions`/`RowActions` (ADM-11) con `renderMobileCard`, `useCatalogSheet` (que ya da toast de éxito/error) y `Field`/`Input` compartidos con `error={state.fieldErrors?.x?.[0]}`; mover «Nuevo …» a `PageHeader.actions`; `EmptyState` con CTA «Nuevo tipo»; `framed` por defecto y sin `div` envolvente.
Novedad: Nuevo

### ADM-15 — Inventario de faena: dos de los cuatro tiles no filtran al subconjunto que cuentan y «Vence» se muestra como fecha ISO cruda
Severidad: Medium
Regla: A1 («cada tile enlaza a su subconjunto, no al total»); TB7 (fechas con valor legal en `formatDate`); `app/(app)/AGENTS.md` A6; `AGENTS.md` «Reuse Before Creating» (`KpiCard href`)
Rutas: /admin/inventario-faena
Archivo: app/(app)/admin/inventario-faena/inventory-list.tsx:146-147 (`onClick={() => setFilters({ vista: null, tipo: null })}` en «En mantención» y «Vencen en 30 días»: sólo limpian el filtro de tipo), 95-100 (`MetricButton` local en vez de `KpiCard`), 183 (`{row.lastMaintenanceAt ?? "—"}` y `{row.expiresAt ?? "—"}` sin `formatDate`); app/(app)/admin/inventario-faena/[id]/page.tsx:233 (`$${service.subtotal.toLocaleString("es-CL")}` en vez de `formatCLP`)
Evidencia: [ejecución] Tile «Vencen en 30 días» = 3; al pulsarlo la URL sigue en `/admin/inventario-faena` y la tabla pasa de 59 a 59 filas (lo mismo con «En mantención» = 2). Las fechas se leen del DOM como `2027-04-08`, `2026-03-25 / 2027-03-25` y la de «Vence» se parte en dos líneas («2027-04-» / «08») porque la celda no es `nowrap`. Captura: `qa/reports/uiux-2026-12-03/ADM-inventario-faena-tiles-desktop.png`.
Impacto: el tile promete «Vencen en 30 días: N» y al pulsarlo lleva a la lista completa; quien busca qué extintores vencen debe revisar fila por fila una columna de fechas `2026-05-12` (formato distinto del resto de la plataforma, `12-05-2026`).
Corrección: añadir parámetros `?estado=needs_maintenance` y `?vence=30` a `useUrlFilters`, aplicarlos en `visibleAssets` y marcar el tile activo; reemplazar `MetricButton` por `KpiCard href`/`SummaryBar`; `formatDate` en 183 y `formatCLP` en `[id]/page.tsx:233`.
Novedad: Nuevo

### ADM-16 — Soporte: tickets «Resueltos» aparecen «Vencido» en rojo y entran en el filtro «Fuera de SLA»; los recordatorios sólo cuentan los abiertos
Severidad: Medium
Regla: Prioridad: correcta lógica de negocio; Checklist: terminology consistency (un estado que no corresponde a la fila)
Rutas: /soporte, /soporte/[id]
Archivo: app/(app)/soporte/report-list.tsx:24-31 (`slaLabel(dueAt)` ignora `estado`), 71,91-93; lib/services/feedback.ts:240-251 (filtro `overdue`/`due_soon` sin excluir `resuelto`/`descartado`); contraste: lib/services/feedback-sla-reminders.ts:23-26 (`inArray(estado, ["abierto","en_progreso"])`); app/(app)/soporte/[id]/page.tsx:188-191 (SLA como fecha sin estado)
Evidencia: [ejecución] Filas leídas de la tabla de /soporte (admin): «Error | Reporte de demostración 5 | … | Resuelto | **Vencido · 05-11-2026**», «… 6 | Resuelto | Vencido · 10-11-2026», «Error en /combustibles/importar | … | Resuelto | Vencido · 06-09-2026», «EVALUACIONES SST LISTA DE TRABAJADORES | … | Resuelto | Vencido · 13-07-2026». BD: `select estado, count(*), count(*) filter (where due_at < now()) from feedback_reports group by 1` → `resuelto|4|4`. Captura: `qa/reports/uiux-2026-12-03/ADM-soporte-sla-resueltos-desktop.png`. El encabezado de la página dice «prioriza los que vencen o ya están fuera de SLA».
Impacto: la bandeja de atención se llena de tickets ya cerrados marcados en rojo; el gestor no distingue lo que realmente está fuera de plazo y el filtro «Fuera de SLA» devuelve cuatro tickets resueltos junto a los abiertos.
Corrección: en `slaLabel` y en el servicio, si `estado` ∈ {resuelto, descartado} mostrar «Resuelto en plazo»/«Resuelto con atraso» (comparando `resolvedAt` con `dueAt`) o «—», y excluir esos estados de los filtros `overdue`/`due_soon`, igual que el job de recordatorios.
Novedad: Nuevo

### ADM-17 — Respaldos: la configuración se carga en el cliente y desaparece si falla, la «hora UTC» está mal descrita, los cambios no se auditan y los errores llegan en inglés
Severidad: Medium
Regla: DESIGN.md «Estados de UI» (carga/error); Checklist: loading feedback, mutation feedback; Prioridad: correcto comportamiento de negocio (texto que no corresponde al dato); TB3 (`recordAudit`)
Rutas: /admin/backups
Archivo: app/(app)/admin/backups/backup-settings-form.tsx:69 (`getBackupConfigAction().then(setConfig).catch(() => setConfig(null))`), 108 (`if (!config) return null`), 30-34 (`label: "Hora UTC del backup"`, descripción «0 = medianoche UTC, 3 = madrugada Chile»), 102 (`err.message` del servidor), 147 (`focus:ring-[var(--color-focus-ring)]`, ver ADM-25); app/(app)/admin/backups/page.tsx:33-37 (el servidor ya tiene `backupConfig` y lo pasa sólo a `BackupDestinationsForm`), 62 (enlace «Revisar configuración» → `#backup-settings`); lib/services/backups.ts:245-305 (`updateBackupConfig`: `throw new Error("retentionDays must be 1-365")`, sin `recordAudit`); app/(app)/admin/backups/actions.ts:221-228
Evidencia: [ejecución] La descripción literal en pantalla es «Hora del backup diario (0 = medianoche UTC, 3 = madrugada Chile)» (captura `qa/reports/uiux-2026-12-03/ADM-backups-config-desktop.png`): 03:00 UTC son las 23:00–00:00 en Chile (UTC−4/−3), no la madrugada; la madrugada chilena es 06:00–07:00 UTC. [ejecución] En la captura móvil (`qa/reports/uiux-2026-12-03/ADM-backups-mobile.png`, a los ~2 s) la sección «Configuración de respaldos» aún no existe entre las tarjetas de estado y «Destinos de respaldo» y aparece después, desplazando el contenido. [sólo estático] Si la lectura inicial falla, la sección entera desaparece sin mensaje y el enlace de la alerta «Aún no existe un respaldo verificable» apunta a un ancla inexistente; al guardar un valor fuera de rango el usuario ve el texto de excepción inglés (en producción Next lo enmascara a un mensaje genérico); `grep -n recordAudit lib/services/backups.ts` → vacío: cambiar retención (borra respaldos antiguos) o el destino no queda en la bitácora; cada campo se guarda con un botón «Guardar» de 11 px y el mensaje «Guardado» no dice cuál.
Impacto: el administrador que quiere el respaldo «en la madrugada» elige 3 y lo programa a medianoche (23:00–00:00 en Chile), no a las 3 de la mañana; bajar «Días de retención» a 1 elimina respaldos sin confirmar ni dejar rastro; con la lectura caída no hay forma de ver ni corregir la política.
Corrección: pasar `backupConfig` desde la página (ya cargado en servidor) y quitar el `useEffect`; mostrar la hora en Chile (`HH:mm America/Santiago`) con conversión visible («03:00 UTC = 23:00 en Chile») o guardar la hora local; usar `Field`+`Input`+`Button`; validar en el servidor con mensajes en español y `recordAudit` con `oldState/newState`; `ConfirmDialog` al reducir la retención («Se eliminarán los respaldos de más de N días en la próxima corrida»).
Novedad: Nuevo (`BCK-001/002` de `registro-hallazgos.md` tratan de la vigilancia del estado, no de este formulario)

### ADM-18 — Tres listas declaran columnas ordenables con una clave que no existe en la fila: el orden es arbitrario y `aria-sort` miente
Severidad: Medium
Regla: Checklist: console errors; accesibilidad (`aria-sort`); A6
Rutas: /admin/roles (Alcance), /admin/productos (Precio ref., Estado), /admin/trabajadores (Trabajador)
Archivo: app/(app)/admin/roles/role-list.tsx:15 (`{ key: "scope", sortable: true }` —la fila trae `isGlobal`, no `scope`); app/(app)/admin/productos/catalog-contract.ts:6-7 (`referencePrice`, `isActive`); app/(app)/admin/trabajadores/catalog-contract.ts:2 (`name`)
Evidencia: [ejecución] Consola de `crawl.ndjson`: `[DataTable] "Roles": la columna ordenable "scope" no existe en la fila. Declara sortValue o usa como key el campo real: si no, el orden es arbitrario y aria-sort miente.`; lo mismo para `"Productos activos"` (`referencePrice`, `isActive`) y `"Trabajadores activos"` (`name`), 2 veces cada una.
Impacto: al ordenar «Trabajador» por nombre en la lista principal de personas o «Precio ref.» en productos, el resultado no sigue el criterio y el lector de pantalla anuncia un orden que no es el real.
Corrección: declarar `sortValue` en cada columna o usar el campo real (`isGlobal`, `price`, `lastName`); test que monte cada `DataTable` de admin con filas de muestra y falle ante este `console.warn`.
Novedad: Nuevo

### ADM-19 — Almacenamiento: cambiar el backend de documentos no pide confirmar, el formulario reimplementa el campo secreto tres veces y los radios no forman un grupo rotulado
Severidad: Medium
Regla: Checklist: destructive-action confirmation; `AGENTS.md` «Reuse Before Creating»; WCAG 2.2 1.3.1/4.1.2 (grupo de radios sin `fieldset`/`legend`); A6 (jerga)
Rutas: /admin/almacenamiento
Archivo: app/(app)/admin/almacenamiento/credentials-form.tsx:191-206 (radios `<input type="radio" name="backend">` crudos; «Backend activo» es un `<p>`), 165-186 (campos usuario/contraseña/carpeta + casillas «Borrar…» escritos a mano, mientras `components/admin/secret-setting-field.tsx` ya generaliza ese patrón y lo usan SMTP, DTE y Talana), 122 (`Backend: {status.backend.value}` → «filesystem»/«cloudreve»), 135-146 (`DTE_SETTINGS_KEYRING`, `docker compose run --rm migrate-sst-to-cloudreve`); app/(app)/admin/almacenamiento/page.tsx (sin `loading.tsx`, lee tres servicios externos)
Evidencia: [ejecución + estático] `rawEnums` del crawl: `DTE_SETTINGS_KEYRING`, `GENERATED_DOCS_ARCHIVE_ENABLED`. Cambiar el radio y pulsar «Guardar configuración» persiste de inmediato el backend de toda la biblioteca SST; sólo si se elige Cloudreve aparece un aviso de migración, y ninguna transición pasa por `ConfirmDialog` (los otros tres formularios de integración sí lo usan para acciones equivalentes).
Impacto: un clic puede dejar a la biblioteca SST leyendo de un destino sin los archivos antiguos («los documentos previos seguirán leyéndose del filesystem local» sólo se avisa para un sentido); quien usa lector de pantalla no oye «Backend activo» como grupo.
Corrección: usar `SecretSettingField` para usuario/contraseña y un campo de texto normal con `Checkbox` «Borrar» para la carpeta; `ChoiceCardGroup` (ya usado en Talana) para el backend; `ConfirmDialog` al cambiar el backend que nombre el efecto en los dos sentidos; etiquetas en español («Carpeta local del servidor», «Cloudreve») y sacar los comandos de consola a un enlace de ayuda; agregar `loading.tsx`.
Novedad: Nuevo

### ADM-20 — Parámetros operativos: bajar las retenciones (notificaciones, evidencias PDTP) no advierte que se borra y «Restablecer» recarga la página
Severidad: Medium
Regla: Checklist: destructive-action confirmation (consecuencias dichas en palabras); `AGENTS.md` «Form Operation Pattern»
Rutas: /admin/parametros-operativos
Archivo: app/(app)/admin/parametros-operativos/ops-settings-form.tsx:192-210 («Retención (días)» de notificaciones), 232-269 («Evidencias PDTP»: foto máxima y retención), 317-320 (`<Button type="button" onClick={() => window.location.reload()}>Restablecer</Button>`), 319 (un solo «Guardar parámetros» para 8 secciones), 273 (jerga «Chromium», «pdfcn»)
Evidencia: [sólo estático] Las descripciones dicen «Cuánto tiempo se conservan las notificaciones leídas antes de purga» y «Tamaño máximo y retención de las fotos…»; no mencionan que reducir el valor elimina en la próxima purga lo que ya existe (evidencia fotográfica de ejecuciones PDTP, de valor legal). «Restablecer» no restablece a los valores predeterminados (los muestra como texto de ayuda en cada campo) sino que recarga la página y descarta lo tecleado sin avisar.
Impacto: un administrador que prueba «30 días» en la retención de evidencias PDTP programa el borrado de fotos de inspecciones con valor legal; quien pulsa «Restablecer» espera volver a los valores por defecto y pierde sus cambios.
Corrección: calcular en el servidor y mostrar «Con 30 días se eliminarán N evidencias (las más antiguas del …)» y pedir `ConfirmDialog` al reducir una retención; renombrar el botón a «Descartar cambios» y hacerlo con `form.reset()` (o «Restaurar valores predeterminados» real); marcar el formulario como modificado.
Novedad: Nuevo

### ADM-21 — Mi perfil: el cambio de contraseña reimplementa `Field` con `<label>` crudo y muestra los errores en naranja sin anunciarlos
Severidad: Medium
Regla: `AGENTS.md` «ALWAYS use `Field` … Never create unaccessible `<label>` wrappers»; app/AGENTS.md regla 8 (naranja `signal` es sólo para pendientes); WCAG 2.2 3.3.1/4.1.3
Rutas: /perfil
Archivo: app/(app)/perfil/password-change-form.tsx:24,40,57 (`<label htmlFor … className="text-xs font-medium text-[var(--color-text-subtle)]">`), 34-36,51-53,68-70 (errores en `<p className="text-xs text-[var(--color-signal-ink)]">` sin `role="alert"`, sin `aria-invalid` ni `aria-describedby`); app/(app)/perfil/page.tsx:34 (contenido en `max-w-lg` dentro de `PageContainer` ancho)
Evidencia: [sólo estático] Los tres campos usan `Input` con `required`/`minLength={8}` nativos y `fieldErrors` del servidor pintados en `signal-ink`; la regla mínima de 8 caracteres sólo se conoce al fallar.
Impacto: quien cambia su contraseña con un lector de pantalla no oye el error ni sabe a qué campo pertenece; el color naranja de «pendiente» se usa para un error y no se distingue de un aviso. La regla de longitud no se ve antes de teclear.
Corrección: `Field` (con `error` y `helper="Mínimo 8 caracteres"`) para los tres campos; `error` usa `--color-danger-ink` por construcción; usar `PageContainer width="form"` en lugar del `max-w-lg` local.
Novedad: Nuevo

### ADM-22 — Suplencias: etiquetas sin asociar a sus campos, sin aviso de éxito y errores sin anunciar
Severidad: Medium
Regla: `AGENTS.md` «ALWAYS use `Field`»; WCAG 2.2 1.3.1/3.3.2/4.1.3; Checklist: mutation success feedback; app/AGENTS.md regla 2 (`PageHeader` con breadcrumb); A6 (nombres de pantalla sin jerga)
Rutas: /admin/suplencias
Archivo: app/(app)/admin/suplencias/suplencias-client.tsx:246,261,269,278 (`<Label>` sin `htmlFor` y sin `id` en `Select`/`Input`), 82-96,109-126 (éxito = `router.refresh()` en 96,114,126, sin toast), 147-151 (error en `div` sin `role="alert"`, arriba de la tabla), 138 (`title="Cuentas temporales de suplencia (R7)"`), 141,172 (`className="bg-[var(--color-primary)] text-white"` sobre `Button`); app/(app)/admin/suplencias/page.tsx:12,19 (`title … (R7)`, `redirect("/admin")` sin permiso en vez de `/forbidden`; ningún `Breadcrumbs`)
Evidencia: [ejecución] Al abrir «Nueva suplencia» las etiquetas leídas del diálogo no tienen `htmlFor` y los `input` no tienen `id`/`aria-labelledby` (`<label for>` = null en los cuatro; los dos `input` sin `id`/`aria-label`/`aria-labelledby`); captura `qa/reports/uiux-2026-12-03/ADM-suplencias-dialogo-desktop.png`. [sólo estático] Tras crear la cuenta el diálogo se cierra y, salvo que el SMTP falle, no hay ningún mensaje de que se envió la invitación; «+15 días» y «Revocar» tampoco confirman el resultado.
Impacto: con lector de pantalla los cuatro campos del diálogo se anuncian sin nombre; el administrador no sabe si la invitación salió; «(R7)» es un código de requisito interno visible para todos; sin permiso `admin:users` el usuario cae silenciosamente en `/admin`.
Corrección: `Field` con `Select`/`Input` (id y `htmlFor` correctos); toast de éxito con el destinatario («Invitación enviada a x@y.cl»); `role="alert"` en el error; quitar «(R7)»; `requirePermission("admin:users")` + `/forbidden`; `Breadcrumbs` como el resto de `/admin`.
Novedad: Nuevo

### ADM-23 — Catálogo de vehículos de combustible: patente y tipo en columnas separadas, sin `VehicleIdentity`
Severidad: Medium
Regla: TB1 («Para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»); components/AGENTS.md (vehículo con el mismo identificador en todas las pantallas)
Rutas: /admin/flota-catalogos/vehiculos (comparte página con /combustibles/vehiculos)
Archivo: app/(app)/combustibles/vehiculos/vehicle-catalog-items.tsx:36-37 (`<TableCell className="font-mono text-sm font-semibold">{vehicle.plate}</TableCell>` y `{vehicle.equipmentTypeName}` en otra celda), 47-48 (tarjeta móvil armada a mano); app/(app)/combustibles/vehiculos/vehicle-table.tsx:112 (cabecera «Sel.»)
Evidencia: [sólo estático + crawl] Columnas: `Sel.|Patente|Tipo|Faena|Responsable|Estado operacional|Estado`; `grep -rn VehicleIdentity "app/(app)/combustibles/vehiculos"` → sin resultados.
Impacto: el mismo equipo se ve distinto aquí que en Flota y Mantención (código interno / «Tipo · patente»), y la cabecera «Sel.» es una abreviatura sin nombre accesible visible.
Corrección: celda única con `VehicleIdentity` (código interno en mono, «Tipo · patente» debajo) y `StateBadge entity="fleet"` para el estado operacional; cabecera de la casilla con `aria-label="Seleccionar"`/`sr-only`.
Novedad: Nuevo

### ADM-24 — Tablas crudas sin tarjeta móvil: Soporte, Respaldos, DTE, Tipos de equipo y otras se cortan a 390 px y los filtros de Soporte quedan sin texto
Severidad: Medium
Regla: TB6 («En móvil, la fila es una tarjeta con menos datos»; `renderMobileCard`); DESIGN.md «Mobile»; WCAG 2.2 1.3.4/1.4.10 (reflujo); Checklist: responsive overflow and clipping
Rutas: /soporte, /admin/backups, /admin/dte, /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible, /admin/inventario-faena, /admin/contenedores, /admin/suplencias
Archivo: app/(app)/soporte/report-list.tsx:56-102 (`TableRoot` de 7 columnas, sin tarjeta); app/(app)/soporte/feedback-filters.tsx:72-103 (`OptionSelect className="h-11 w-full text-xs sm:h-8 sm:w-40"`); app/(app)/admin/backups/backup-list.tsx:58-139 (8 columnas); app/(app)/admin/dte/dte-sync-list.tsx:41-76 (8 columnas); equipment-type-catalog.tsx:33, product-catalog.tsx:22, storage-catalog.tsx:41 (`min-w-[880px|820px|760px]`); app/(app)/admin/inventario-faena/inventory-list.tsx:177,196; app/(app)/admin/contenedores/container-list.tsx:110; app/(app)/admin/suplencias/suplencias-client.tsx:180-230
Evidencia: [ejecución] Móvil 390×844 (sesión admin): `/soporte`, `/admin/flota-catalogos/tipos-equipo` y `/admin/backups` → `tables: 1, cards (article): 0`, `documentElement.scrollWidth = 390` (no desborda la página: la tabla scrollea por dentro; en las capturas de Soporte y Tipos de equipo quedan fuera de pantalla Estado/SLA/Fecha o Medidor/Rendimiento/Acciones). En `/soporte` los cuatro filtros (estado, tipo, prioridad, SLA) se ven como cuatro cajas vacías de ~52 px con sólo la flecha: el texto «Todos los estados…» no cabe. Capturas: `qa/reports/uiux-2026-12-03/ADM-soporte-mobile.png`, `ADM-tipos-equipo-mobile.png`, `ADM-backups-mobile.png`.
Impacto: quien revisa un ticket o un respaldo desde el teléfono no ve el estado ni el plazo sin deslizar una tabla, y no puede saber qué filtra cada caja de Soporte; la columna de acciones de los catálogos de flota queda fuera de pantalla.
Corrección: usar `DataTable` con `renderMobileCard` (identidad + estado/SLA + dos datos, TB6) en las listas con acciones; en `feedback-filters.tsx` dar `min-w-[calc(50%-0.25rem)]` a los selects en móvil o agruparlos en «Más filtros (N)» (A2) y mostrar el valor seleccionado.
Novedad: Nuevo

### ADM-25 — Ocho variables CSS inexistentes en clases de administración y soporte (el estilo se descarta en silencio)
Severidad: Low
Regla: DESIGN.md «Reglas de uso» (sólo tokens del tema); app/AGENTS.md regla 8 (el bug de `--color-primary-contrast` nació igual); DESIGN.md «Accesibilidad» (foco visible: contorno de 2 px en `--color-primary`)
Rutas: /admin/backups, /admin/folios, /admin/suplencias, /admin/plantillas, /admin/productos (previsualización de variantes EPP), /soporte/[id]
Archivo: app/(app)/admin/backups/backup-settings-form.tsx:129 (`--color-text-secondary`), 147 (`--color-focus-ring` ×3); app/(app)/admin/backups/backup-destinations-form.tsx:96 (`--color-focus-ring` ×3); app/(app)/admin/folios/sequence-list.tsx:143 (`--shadow-modal`); app/(app)/admin/suplencias/suplencias-client.tsx:154 (`--color-warning-border`), 191 (`--color-surface-hover`); app/(app)/admin/productos/epp-variant-preview.tsx:44 (`--color-surface-1`); app/(app)/admin/plantillas/template-list.tsx:200 (`--color-primary-shade`); app/(app)/soporte/[id]/page.tsx:88 (`--color-bg-subtle`)
Evidencia: [ejecución] `grep -c -- "--<token>:" app/globals.css` → 0 para los ocho; barrido de todas las `var(--…)` de `admin/ perfil/ soporte/ pendientes/ components/admin` contra `app/globals.css`. Medición en /admin/backups con el campo «Días de retención» enfocado: `box-shadow` = anillo de 1 px en color de texto (cae a `currentColor`), `border-color` sin cambio (`oklab(0.90…)` = `--color-border`), i.e. no se aplica el anillo/borde de foco de la marca y el foco queda como una línea fina oscura; el modal de folios no tiene sombra; el cuadro «Invitación pendiente de entrega» de suplencias pierde su borde de advertencia; no hay hover en las filas de suplencias ni en «Editar» de plantillas, ni cebra en la vista previa EPP.
Impacto: el foco de los campos de respaldo es 1 px frente a los 2 px verde del resto; los demás son retoques visuales perdidos, pero muestran que no hay una guarda que detecte tokens inexistentes (no encontré ninguna en `components/__tests__`).
Corrección: reemplazar por tokens reales (`--color-primary`/`--color-primary-line` para el foco —o la clase global `focus-visible`—, `--color-warning-line`, `--color-surface-2`, `--color-primary-strong`, `--color-text-muted`, `--shadow-lg`) y agregar a `components/__tests__/design-tokens-*.test.ts` un escaneo que falle ante `var(--x)` sin definición en `globals.css`.
Novedad: Nuevo

### ADM-26 — Jerga técnica y códigos internos visibles en pantallas de administración
Severidad: Low
Regla: A6 (lenguaje de usuario; enums crudos); Checklist: terminology consistency
Rutas: /admin/dte, /admin/almacenamiento, /admin/correo-smtp, /admin/flota-catalogos/productos-combustible, /admin/parametros-operativos, /admin/suplencias, /admin/contenedores/[id]
Archivo: app/(app)/admin/dte/dte-sync-list.tsx:61,65 (`run.error`/`run.reconciliationError` con prefijo `DTE_TIMEOUT:` / `DTE_RECONCILIATION_PENDING:`; el segundo con `truncate max-w-[32ch]` y sin `title`); lib/services/dte-portal/sync.ts:359; lib/services/dte-portal/failure.ts:36; app/(app)/admin/almacenamiento/credentials-form.tsx:122,135-146 («keyring», `SST_STORAGE_BACKEND`, `docker compose run …`); app/(app)/admin/dte/credentials-form.tsx:85-90 («legacy», «sobres cifrados», «keyring requiere revisión en el host») frente a «llavero» en `components/admin/secret-setting-field.tsx:106` y en SMTP; app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22 (el `item.code` técnico `HISTORICAL_UNSPECIFIED` bajo el nombre); app/(app)/admin/parametros-operativos/ops-settings-form.tsx:273 («Chromium», «pdfcn»); app/(app)/admin/suplencias/suplencias-client.tsx:138 («(R7)»); app/(app)/admin/contenedores/[id]/page.tsx:70 («Versión del registro»)
Evidencia: [ejecución] `rawEnums` del crawl: 7 coincidencias en /admin/dte (`DTE_TIMEOUT: El portal DTE no respondió…`, `DTE_RECONCILIATION_PENDING: 2 vínculos con diferencia de monto…`), 2 en almacenamiento, 1 en correo-smtp, 1 en productos-combustible (`HISTORICAL_UNSPECIFIED`). El mismo concepto se llama «keyring» (DTE, almacenamiento) y «llavero» (SMTP, Talana, callout compartido).
Impacto: el administrador no técnico lee códigos de error y comandos de consola; el mismo concepto cambia de nombre según la pantalla, lo que dificulta buscarlo en la ayuda.
Corrección: mostrar sólo el resumen en el historial DTE (guardar el código aparte y exponerlo en `title`/detalle), usar «llavero de cifrado» en todas partes, mover comandos de servidor a un enlace «Cómo configurarlo», ocultar slugs de sistema y quitar «(R7)».
Novedad: Nuevo

### ADM-27 — Correo: la pantalla dice a la vez «Entrega confirmada» y «Configurado; requiere prueba», y afirma un «Dominio verificado» que nadie verifica
Severidad: Low
Regla: A5 (una dimensión, una representación); Checklist: terminology consistency; `components/AGENTS.md` (reutilizar `Button`)
Rutas: /admin/correo-smtp
Archivo: app/(app)/admin/correo-smtp/smtp-form.tsx:69 («Entrega confirmada»), 210 (`Configurado; requiere prueba` en la fila «Estado»), 226-228 (`Row label="Dominio verificado"` → texto fijo «portalchome.cl»), 241-249 (`<button>` crudo «Enviar correo de prueba»); lib/services/smtp-settings.ts:16 (`RESEND_FROM` constante, sin verificación de dominio)
Evidencia: [sólo estático] Con `lastTest.ok`, la tarjeta superior dice «Entrega confirmada» y la fila de abajo sigue diciendo «requiere prueba»; «Dominio verificado» es una cadena literal, no el resultado de consultar a Resend.
Impacto: dos lecturas contradictorias del estado del correo y una afirmación de verificación que puede ser falsa si cambia el remitente.
Corrección: derivar la fila «Estado» del mismo estado que la tarjeta (o eliminarla), mostrar el dominio del `RESEND_FROM` real como «Dominio del remitente» (sin «verificado») y usar `Button variant="secondary"`.
Novedad: Nuevo

### ADM-28 — Configuración del sistema: «Vista en OC» no cambia mientras se escribe y los placeholders parecen datos reales
Severidad: Low
Regla: Checklist: 5-second comprehension (un dato que no se corresponde con la acción); A4
Rutas: /admin/configuracion
Archivo: app/(app)/admin/configuracion/config-form.tsx:185 (`<OcHeaderPreview profile={initialCompanyProfile} />`, los campos son no controlados desde 53), 232 («Vista en OC»), 85 (`placeholder="252086"`), 131 (`placeholder="Pedro Aguirre Cerda 1156 Block 4to, Concepción"`)
Evidencia: [ejecución] Captura `qa/reports/uiux-2026-12-03/ADM-configuracion-reset-tras-rechazo-desktop.png`: «N° de adherente» muestra «252086» en gris de placeholder (se confunde con un valor guardado) y la tarjeta «Vista en OC» refleja los datos guardados aunque se esté editando.
Impacto: el administrador cree comprobar el encabezado de la OC al teclear y el cuadro no se mueve hasta guardar; un placeholder con un número de mutualidad creíble puede tomarse por el valor vigente.
Corrección: controlar los campos de la empresa y alimentar la vista previa con el borrador; placeholders genéricos («Ej: 123456»).
Novedad: Nuevo

### ADM-29 — Soporte: prioridad sin etiqueta («Critica» sin tilde) y tres nombres para la misma prioridad; el límite de adjunto es fijo
Severidad: Low
Regla: A6 (enums crudos; vocabulario); Checklist: terminology consistency
Rutas: /soporte, /soporte/[id], /soporte/nuevo
Archivo: app/(app)/soporte/report-list.tsx:87 (`<TableCell className="capitalize">{r.priority}</TableCell>`); app/(app)/soporte/[id]/page.tsx:186 (`<p className="capitalize">{report.priority}</p>`); app/(app)/soporte/feedback-filters.tsx:20-25 («Crítica»); app/(app)/soporte/nuevo/report-form.tsx:30 («Crítico»), 180 (`Máx. 20 MB.` literal); app/(app)/admin/parametros-operativos/ops-settings-form.tsx:213-228 (el máximo de adjunto es configurable de 1 a 20 MB)
Evidencia: [ejecución] Fila leída de la tabla de /soporte: `Sugerencia | Reporte de demostración 2 | Test User | Critica | Abierto …`. El filtro dice «Crítica», el formulario «Crítico» y la lista/ficha «Critica».
Impacto: palabra mal escrita en la columna que el gestor usa para priorizar, y el formulario promete 20 MB aunque el administrador haya bajado el tope.
Corrección: `FEEDBACK_PRIORITY_LABELS` compartido (junto a `FEEDBACK_TIPO_LABELS`) usado en lista, ficha, filtros y formulario; pasar `feedbackAttachmentMaxMb` del servidor a `ReportForm`.
Novedad: Nuevo

### ADM-30 — Formateadores reimplementados en lugar de `todayInChile`, `formatDate` y `formatCLP`
Severidad: Low
Regla: `AGENTS.md` «Date Formatting» (usar `formatDate`/`todayInChile`, nunca `toLocaleDateString` en `.tsx`); TB7
Rutas: /pendientes, /admin/backups, /admin/inventario-faena/[id]
Archivo: app/(app)/pendientes/work-queue-workbench.tsx:44-47 (`chileToday()` con `new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" })`); app/(app)/admin/backups/backup-list.tsx:78-80 (`{b.date}` ISO crudo + `formatDateTime(b.startedAt).slice(11,16)`); app/(app)/admin/inventario-faena/[id]/page.tsx:233 (`$${…toLocaleString("es-CL")}`)
Evidencia: [ejecución] /admin/backups muestra «2026-11-02 00:00» mientras el resto de la plataforma muestra «28-11-2026 16:55» (capturas `ADM-backups-config-desktop.png` y `ADM-auditoria-enums-desktop.png`); el `slice(11,16)` depende del largo exacto del formato y, con una fecha sin hora, imprime un «00:00» inventado.
Impacto: formatos de fecha distintos entre pantallas y un helper local que duplica `todayInChile()`.
Corrección: `todayInChile()` en `/pendientes`; `formatDateTime(b.startedAt)` completo en respaldos; `formatCLP` en inventario.
Novedad: Nuevo

### ADM-31 — Los errores generales de formulario se pintan en un `<p>` sin `role="alert"` (y duplican el toast)
Severidad: Low
Regla: DESIGN.md «Accesibilidad» (`role="alert"` en errores de formulario); WCAG 2.2 4.1.3
Rutas: todas las hojas de catálogo de /admin (faenas, trabajadores, proveedores, equipos, centros de costo, propietarios, tipos de activo, contenedores…), /admin/roles, /admin/usuarios, /admin/plantillas, /admin/configuracion, /admin/parametros-operativos, /admin/folios
Archivo: components/admin/catalog-form-sheet.tsx:114-116 (`<p className="mb-4 text-[var(--color-danger)]">{state.message}</p>`, además de `toast.error` en 65-66); app/(app)/admin/roles/role-form.tsx:134-136; app/(app)/admin/usuarios/user-form.tsx:85-87 (mismo bloque); app/(app)/admin/configuracion/config-form.tsx:40-42; app/(app)/admin/parametros-operativos/ops-settings-form.tsx:58-62; app/(app)/admin/plantillas/template-list.tsx:131-133; app/(app)/admin/folios/sequence-list.tsx:161-163
Evidencia: [sólo estático] `Field` sí emite `role="alert"` por campo (DESIGN.md); el mensaje general no. Ese `<p>` está al inicio del cuerpo de la hoja, que scrollea: quien envía desde el pie no lo ve.
Impacto: un rechazo del servidor («ya existe un rol con ese nombre») no se anuncia a lectores de pantalla y puede quedar fuera de vista en formularios largos.
Corrección: en `CatalogFormSheet` (capa compartida) renderizar el mensaje con `Callout tone="danger" role="alert"` y llevar el foco/scroll a él al fallar; reutilizar el componente en los formularios de página completa.
Novedad: Nuevo

### ADM-32 — Lista de productos: el icono de advertencia usa `text-warning` y su explicación sólo existe como tooltip de ratón
Severidad: Low
Regla: app/AGENTS.md regla 8 (íconos que comunican estado usan `-ink`); WCAG 2.2 1.1.1/1.4.1 (información sólo por hover)
Rutas: /admin/productos
Archivo: app/(app)/admin/productos/product-list.tsx:233,236,315,318 (`<Warning size={14} weight="fill" className="text-warning" alt={warningsFor(p).join(" · ")} />`)
Evidencia: [sólo estático] Phosphor traduce `alt` en un `<title>` dentro del SVG (`node_modules/@phosphor-icons/react/dist/lib/IconBase.es.js`): sólo se ve al pasar el puntero, el icono no es enfocable y no tiene `role="img"`; `--color-warning` mide ~2,3:1 sobre blanco.
Impacto: en teléfono o con teclado nadie sabe por qué el producto trae una advertencia («sin precio», «sin familia»…), y el icono casi no se distingue.
Corrección: reemplazar por una insignia `Badge variant="warning"` con la primera advertencia en texto («Falta precio») y el resto en `title`; `text-[var(--color-warning-ink)]`.
Novedad: Nuevo

### ADM-33 — Cuatro rutas de administración sin `loading.tsx`; `/modulo-inactivo` y la 404 con barra de búsqueda inerte y destino sin validar
Severidad: Low
Regla: DESIGN.md «Estados de UI» (carga inicial = `loading.tsx` por ruta); app/AGENTS.md regla 1; Checklist: loading feedback
Rutas: /admin/almacenamiento, /admin/escenarios-emergencia, /admin/contenedores/[id], /admin/inventario-faena/[id] (sin `loading.tsx`); /modulo-inactivo y /[...not-found] (barra de búsqueda inerte)
Archivo: `find app/(app)/admin -name page.tsx` sin `loading.tsx` hermano: almacenamiento, escenarios-emergencia, contenedores/[id], inventario-faena/[id]; app/(app)/modulo-inactivo/page.tsx:22 (`Destino solicitado: {desde}` sin `safeInternalPath`) y 23-25 (un solo botón «Volver al inicio»); components/layout/top-bar.tsx:68-110 (ni `/modulo-inactivo` ni sus equivalentes están en los patrones sin búsqueda; `/forbidden` sí)
Evidencia: [ejecución] /admin/almacenamiento lee tres servicios (Cloudreve, cola de documentos, ajustes) antes de pintar; sin `loading.tsx` la navegación queda en la pantalla anterior. [ejecución] /modulo-inactivo y la 404 (`/ruta-inexistente-uiux`, h1 «Recurso no encontrado») muestran el input «Filtrar en esta página...» (`topbarSearch: 1` en ambas) sin nada que filtrar; /modulo-inactivo imprime «Destino solicitado: /prevencion/miper» y sólo ofrece «Volver al inicio». Capturas: `qa/reports/uiux-2026-12-03/ADM-modulo-inactivo-desktop.png`.
Impacto: sensación de pantalla colgada al entrar; en el aviso de módulo apagado el usuario ve un buscador que no hace nada y no puede volver a donde estaba (como sí ofrece `/forbidden`).
Corrección: `loading.tsx` con `Skeleton` en las cuatro rutas; en `modulo-inactivo` usar `safeInternalPath`/`sectionLabelFromPath` como `forbidden/page.tsx` y agregar `/^\/modulo-inactivo$/` (y la 404) a `OWN_SEARCH_PATTERNS`.
Novedad: Nuevo

### ADM-34 — Migas de pan inconsistentes entre pantallas de administración
Severidad: Low
Regla: DESIGN.md «TopBar» (breadcrumb por `PageHeader.breadcrumb`); Checklist: terminology consistency
Rutas: /admin/suplencias (sin migas), /admin/contenedores/[id] («Inicio / Contenedores», sin «Administración»), /admin/flota-catalogos/estanques-combustible («Administración / Flota y catálogos / Estanques», sin «Inicio»), /admin/flota-catalogos/* (resto: «Catálogos de flota»)
Archivo: app/(app)/admin/suplencias/suplencias-client.tsx:136-146 (sin `breadcrumb`); app/(app)/admin/contenedores/[id]/page.tsx:41-43; app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:38
Evidencia: [sólo estático] Las otras 40 pantallas de `/admin` usan «Inicio / Administración / <pantalla>» y «Catálogos de flota».
Impacto: pérdida del camino de vuelta a `/admin` y dos nombres para el mismo catálogo («Flota y catálogos» / «Catálogos de flota»).
Corrección: helper `adminBreadcrumb(label, parent?)` en `components/ui/page-header` y usarlo en todas.
Novedad: Nuevo

### ADM-35 — Seguridad y bloqueos: «Liberar» aparece en filas que no están bloqueadas, la lista se corta en 500 y las claves son ilegibles
Severidad: Low
Regla: TB3 (la acción sólo si corresponde a la fila); A4; Checklist: terminology consistency
Rutas: /admin/seguridad
Archivo: app/(app)/admin/seguridad/rate-limit-list.tsx:98-103,138-143 (botón «Liberar» en todas las filas, también «Activo»/«Expirado»), 38-42 (`lockStatus`: «Activo» en verde para una clave con fallos pero sin bloqueo), 70-75 («Mostrando N de M registros» con la búsqueda sólo sobre las N), 127 (`r.key` en mono sin traducción); app/(app)/admin/seguridad/page.tsx:19 (`listRateLimitRecords(500)`)
Evidencia: [ejecución] Filas leídas del DOM (todas con «Activo», sin bloqueo y botón «Liberar»): `mant-device-issue:uiux-mecanico | 1 | 0 | Activo | Liberar`, `pwa-aviso-dev:ppa:6433fc2b-… | 2 | 0 | Activo | Liberar`, `pwa-aviso-ip:unresolved | 2 | 0 | Activo | Liberar`. Captura `qa/reports/uiux-2026-12-03/ADM-seguridad-liberar-desktop.png`. El estado «Activo» (verde) para una clave no bloqueada se confunde con «cuenta activa».
Impacto: se «libera» una clave que no estaba bloqueada; si hay más de 500 claves, buscar un bloqueo reciente por correo no lo encuentra porque la búsqueda es sólo sobre las 500 cargadas.
Corrección: mostrar «Liberar» sólo si `lockUntil > now`; renombrar estados («Bloqueada», «Con fallos», «Libre»); explicar la clave («Inicio de sesión · correo/IP») y mover la búsqueda al servidor (`ROUTES_WITH_OWN_SEARCH`) o ordenar por bloqueo vigente primero.
Novedad: Nuevo

### ADM-36 — Usuarios: «Nuevo usuario» e «Invitar» son dos puertas de alta casi iguales en la cabecera
Severidad: Low
Regla: app/AGENTS.md regla 5 («prefer one entry point button with a dialog to disambiguate over multiple similarly-named buttons»); A3 (varios flujos de alta → un solo botón que pregunta qué)
Rutas: /admin/usuarios
Archivo: app/(app)/admin/usuarios/user-actions.tsx:24-29 (`<Button variant="secondary">Nuevo usuario</Button>` y `<Button>Invitar</Button>`), 30-47 (dos formularios: `UserForm` y `UserInviteForm`, ambos con roles, faenas y trabajador)
Evidencia: [ejecución] Captura `qa/reports/uiux-2026-12-03/ADM-usuarios-acciones-fila-desktop.png`: dos botones contiguos en la barra. «Nuevo usuario» dice «Crea el acceso; el usuario definirá su contraseña» (también termina en invitación por correo, con «Vigencia de invitación») e «Invitar» envía una invitación.
Impacto: el administrador no sabe cuál elegir ni en qué se diferencian (¿uno crea la cuenta ya y el otro espera aceptación?), y debe mantener dos formularios casi idénticos.
Corrección: un botón «Agregar usuario» que abra un diálogo de elección («Crear la cuenta y enviar enlace» / «Sólo enviar invitación», con la diferencia en una línea) o unificar los formularios.
Novedad: Nuevo

### ADM-37 — Notificaciones (admin): la columna «Tipo» muestra el código interno (`system_alert`, `request_submitted`) y el 80 % de las filas dice lo mismo
Severidad: Low
Regla: A6 (enums crudos); TB2
Rutas: /admin/notificaciones
Archivo: app/(app)/admin/notificaciones/notification-admin-list.tsx:86 (`<ResponsiveDataListField label="Tipo">{r.type}</ResponsiveDataListField>`), 112 (`<TableCell className="text-xs">{r.type}</TableCell>`); `entityHref` llega al cliente (app/(app)/admin/notificaciones/page.tsx) y no se usa
Evidencia: [ejecución] `select type, count(*) from notifications group by 1`: `system_alert 2883`, `request_submitted 298`, `oc_sent 246`, `request_approved 174`, `receipt_done 115`, `feedback_sla_overdue 87`…; la tabla los imprime tal cual (captura `qa/reports/uiux-2026-12-03/ADM-notificaciones-admin-tipos-crudos-desktop.png`). `system_alert` ocupa ~80 % de las filas.
Impacto: el administrador ve códigos de programador y no puede enlazar a la entidad aunque el dato exista.
Corrección: etiqueta en español por tipo (mapa compartido con la campana de notificaciones), `Badge` sólo para el tipo no habitual, y enlace a `entityHref` desde el título.
Novedad: Nuevo

### ADM-38 — Folios: la serie de guías GDI se muestra como «Año 0» y su «Próximo código» (`GDI-0-0063`) no es el que emite el sistema (`GDI-000063`)
Severidad: Medium
Regla: Prioridad: correcto comportamiento de negocio (dato que no corresponde); `AGENTS.md` «Reuse Before Creating» (`generateCode` de `lib/id.ts` es la fuente única); A6
Rutas: /admin/folios
Archivo: app/(app)/admin/folios/sequence-list.tsx:36-39 (`formatCode` local: sólo `prefix === "SOL"` omite el año), 94,119 (se usa en la tarjeta y en la tabla), 146,178 (el texto de confirmación `<prefijo>-<año>` también usa `year`); lib/id.ts:14-35 (`CONTINUOUS_CODE_PREFIXES = { SOL: 4, GDI: 6 }` y `generateCode` → `GDI-000001`); lib/code-sequences.ts:15,37 (las series continuas se guardan con año 0)
Evidencia: [ejecución] En la tabla de /admin/folios la fila `GDI | 0 | 63 | — | GDI-0-0063` (captura `qa/reports/uiux-2026-12-03/ADM-folios-modal-casero-desktop.png`, última fila visible): columna «Año» = 0 y código «GDI-0-0063». `generateCode("GDI", 63)` produce `GDI-000063` (`lib/dispatch-guides` usa `nextCodeTx(tx, "GDI")`). Quien abre «Corregir» para GDI debe escribir «GDI-0» para confirmar.
Impacto: el administrador que verifica un desfase de folio compara contra un código que el sistema no va a emitir y, al corregir la serie GDI, se le pide teclear un «año 0»; un prefijo continuo nuevo repetiría el error.
Corrección: usar `generateCode(prefix, nextValue, year)` en vez de `formatCode`, ocultar la columna «Año» (o mostrar «Serie continua») cuando `isContinuousCodePrefix(prefix)` y pedir como confirmación el prefijo solo; test que compare `formatCode` con `generateCode` para todos los prefijos de `CONTINUOUS_CODE_PREFIXES`.
Novedad: Nuevo

---

## Límites de esta pasada
- El servidor de auditoría (:3180) llegó a carga ~52 por el rastreo en paralelo: las rutas dinámicas (`/admin/equipos/[id]`, `/admin/faenas/[id]`, `/admin/productos/[id]`, `/admin/productos/importar/[batchId]`, `/admin/inventario-faena/[id]`, `/admin/contenedores/[id]`), `/soporte/[id]`, `/soporte/nuevo`, `/perfil`, `/pendientes` y `/forbidden` se auditaron sólo por código (ver `ADM-cobertura.tsv`). `/admin/contenedores/[id]` además no tiene datos (`prevention_containers` vacío).
- `crawl.ndjson` sólo traía filas de administrador/escritorio de rutas estáticas: no hubo datos de móvil, de otros roles ni de rutas dinámicas; las mediciones móviles (3 rutas) son propias.
- Único envío de formulario: «Guardar configuración» en `/admin/configuracion` con la razón social en blanco; el servidor lo rechazó por validación antes de escribir (sin cambios en la base). Un primer intento con correo inválido lo detuvo la validación nativa del navegador (mensaje en inglés del propio navegador) y no llegó al servidor.
- Todo lo demás se abrió sin confirmar (diálogos de roles, folios y suplencias sólo para verlos).
