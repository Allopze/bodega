# AUT — Autorización visible en la UI (auditoría UI/UX 2026-12-03)

Alcance: los 201 archivos `"use server"` bajo `app/` (795 acciones exportadas, más 7 re-exportadas por fábrica), los 164 `route.ts`,
la paridad `modules/*/manifest.ts` ↔ `components/layout/nav-items.ts` (`canSeeNav`) ↔ guarda de cada `page.tsx`, y los componentes cliente
que ocultan por permiso. Método: lectura estática de cada acción y de los servicios que llama (alcance de faena, permiso, `recordAudit`),
barrido automático (guarda por acción, permiso literal por acción, permisos de UI `can(...)` contra los de las acciones del mismo árbol),
`getVisibleAreas()` calculado con los permisos reales de los 5 usuarios `uiux-*` y pruebas de ejecución puntuales (GET) con la sesión de `prev`.

Resultado global: la capa de acciones está bien resuelta (493 `guardPermission` + 299 `requirePermission`; el alcance de faena se delega
casi siempre al servicio y está comentado). No hay una acción de escritura sin autenticación. Los hallazgos de abajo son los desvíos reales.
Lo que **no** es hallazgo y se verificó: páginas públicas (PPA, acuse, reporte de incidente, registro, TAE: cuota por IP, módulo, token o
invitación); enmascaramiento en servidor de costos y datos personales (`fleet.ts`, `dashboard-fuel.ts`, `combustibles:view_personal`,
`admin:workers_hr`, RE-20 sensible); rutas de descarga con alcance (`attachments`, `purchase-orders/invoices`, `flota/documentos`,
`mantencion/fotos`, `mantencion/ot/*/pdf`, archivos sensibles de Prevención); paridad nav↔página para los 5 roles de prueba (estática: guarda de cada
página contra los permisos reales de la base de auditoría; sin diferencias). Limitación: el rastreo `crawl.ndjson` aún sólo tenía filas `admin` (fase A) y el servidor de desarrollo
estaba saturado, así que la matriz de roles por navegación (fase D) no se pudo reproducir; la evidencia de ejecución son las pruebas con la sesión `prev` (AUT-04, AUT-05) y `solicitante` (AUT-09).

### AUT-01 — `admin:users` no tiene techo: quien lo posee puede darse (o dar a otro) cualquier rol o permiso que no sea de administración
Severidad: High
Regla: Prioridad: autorización (AGENTS.md «Rule Priority» 2); «Authorization and Navigation Parity»; segregación de funciones P9 (`lib/auth/segregation.ts`).
Rutas: `/admin/usuarios` (crear, editar, invitar); acciones `createUser`, `updateUser`, `inviteUser`.
Archivo:
- `app/(app)/admin/usuarios/actions.helpers.ts:54-61` (única restricción de rol: `administrador`) y `:99-110` (única restricción de permiso: `isSensitiveGrant`)
- `lib/auth/sensitive-permissions.ts:19-39` (módulo `admin` + 5 permisos nombrados)
- `app/(app)/admin/usuarios/page.tsx:86-89` (la UI ofrece todo lo demás)
- `app/(app)/admin/usuarios/actions/update.ts:24-60` (no hay guarda de «uno mismo»; `delete.ts:36` y `toggle-active.ts:49` sí la tienen)
- `modules/admin/manifest.ts:150,187` (`admin:users` lo tienen también `secretaria` y `prevencionista`)
- `modules/billing/manifest.ts:136,139,146` («Secretaría … NO aprueba propuestas ni confirma pagos»; `billing:approve_proposal` y `billing:confirm_payments` sólo para `jefa_chome`)
Evidencia: [sólo estático]
```
// actions.helpers.ts:54-55   rol: sólo se bloquea «administrador»
const includesAdmin = selected.some((role) => role.name === "administrador")
if (includesAdmin && !canManageAdmins) { return { ok:false, fieldErrors:{ roleIds:["Solo un administrador puede asignar el rol Administrador"] } } }
// actions.helpers.ts:99     permisos: sólo módulo `admin` + lista de 5
const sensitive = selected.filter(isSensitiveGrant)
// page.tsx:86-89            la UI lista todos los roles y permisos salvo esos
const availableRoles = allRolesData.flatMap((role) => canManageAdmins || role.name !== "administrador" ? [...] : [])
```
Impacto: una secretaria o un prevencionista (roles globales con `admin:users`) abre `/admin/usuarios`, edita su propia ficha y se agrega el rol `jefa_chome`
(aprobar propuestas, confirmar y revertir pagos, aceptar excepciones de factura) o permisos sueltos como `billing:confirm_payments`. El manifiesto de Facturación
declara que ese rol no debe poder hacerlo; el techo de `SENSITIVE_GRANT_PERMISSIONS` es una lista de 5 y cualquier permiso con consecuencias de gobierno que no esté
ahí (la lista es «explícita a propósito») se concede sin contraparte. Queda en bitácora, pero nada lo impide ni lo somete a otra persona.
Corrección: en el servidor (`validateRoleWorksiteRules`/`validatePermissionRules`, capa compartida de las tres acciones) exigir que quien no tiene `admin:manage_admins`
sólo pueda conceder roles y permisos que él mismo posee (techo = conjunto efectivo del actor) y rechazar la edición de la propia ficha (`d.id === session.user.id`),
con el mismo mensaje que `toggle-active.ts:49`. Después, filtrar `availableRoles`/`availablePermissions` en `page.tsx` con el mismo predicado (la UI sólo refleja).
Novedad: Ya reportado (auditoria/03-admin-usuarios/hallazgos.md USR-001; auditoria/07-reauditoria/informe.md:63 lo da por cerrado) — sigue vigente: el cierre cubrió sólo las 5 llaves nombradas, no el techo general.

### AUT-02 — «Meta de ralentí» es una configuración global que puede cambiar un rol de una sola faena
Severidad: High
Regla: Prioridad: autorización (alcance de faena); app/(app)/AGENTS.md TB3 («lo decide el servidor … con el alcance de faenas»).
Rutas: `/flota/turnos`
Archivo:
- `app/(app)/flota/turnos/actions.ts:150-163` (`setIdleTargetAction`: sólo `flota:manage_shifts` + interruptor del submódulo; el alcance `actorOf` no se usa)
- `lib/services/fleet-shifts.ts:345-364` (`setIdleTarget` escribe `system_settings["fleet.shifts.idle_target"]`, una sola clave para todas las faenas)
- `app/(app)/flota/turnos/idle-target-form.tsx:12,29,41` («la misma para todos los equipos») y `equipment-grid-view.tsx:118,235,240-246` (`{canManage && <IdleTargetSection …/>}`: se pinta a todo titular de `flota:manage_shifts`)
- `modules/flota/manifest.ts:147-148` (`flota:manage_shifts` → `administrador` y `admin_contrato`); `lib/auth/role-scope.ts:2-12` (`admin_contrato` es rol de faena)
Evidencia: [sólo estático]
```
// fleet-shifts.ts:345-352
export async function setIdleTarget(actor: ShiftActor, pct: number): Promise<SimpleResult> {
  ...
  await tx.insert(systemSettings).values({ key: IDLE_TARGET_SETTING_KEY, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, ... } })
// idle-target-form.tsx:12-14  «la misma para todos los equipos … re-evalúa «En meta» / «Sobre meta» de todos los turnos»
```
Impacto: el administrador de contrato de una faena cambia el umbral con que se colorea y se evalúa el ralentí de TODAS las faenas (el estado se calcula al leer),
y con él los indicadores que las jefaturas comparan. Es el único permiso de un rol acotado a faena que escribe una configuración global.
Corrección: separar la meta del permiso operativo: en `setIdleTarget` exigir alcance global (`actor.scope === "all"`) o un permiso propio (p. ej. `flota:configure_shifts`
sólo para administrador/jefatura), y en `equipment-grid-view.tsx` pintar `IdleTargetSection` sólo cuando la sesión lo cumpla (la UI refleja, no decide).
Novedad: Nuevo.

### AUT-03 — La UI de Usuarios oculta a quienes tienen permisos `admin:*` directos; el servidor sólo protege al rol «administrador»
Severidad: Medium
Regla: Prioridad: autorización; «Hiding an item from the sidebar is not authorization» (AGENTS.md).
Rutas: `/admin/usuarios`; acciones `updateUser`, `toggleUserActive`, `deleteUser`.
Archivo:
- `app/(app)/admin/usuarios/page.tsx:132-133` (oculta a quien tenga un permiso del módulo `admin` si el actor no es administrador)
- `app/(app)/admin/usuarios/actions/update.ts:57`, `delete.ts:47`, `toggle-active.ts:57` (sólo `userHasAdministratorRole`)
- `app/(app)/admin/usuarios/actions/update.ts:107-109` (`delete(userPermissions)` + `insert(permissionIds)`: reemplaza el conjunto completo)
Evidencia: [sólo estático]
```
// page.tsx:133  UI
if (!canManageAdmins && uPermissions.some((permission) => permission.permissionModule === "admin")) return []
// update.ts:57  servidor: no mira permisos admin:* del objetivo
if (!actorCanManageAdmins && await userHasAdministratorRole(d.id)) { return { ok:false, message:"Solo un administrador puede modificar usuarios administradores" } }
```
Impacto: la pantalla promete que un no administrador no gestiona a quien tiene llaves de administración (p. ej. `admin:backups`, `admin:security` concedidas a un usuario sin rol administrador),
pero una petición armada a mano (`updateUser`, `toggleUserActive`, `deleteUser`) sí lo permite: puede desactivarlo, borrarlo o, con `updateUser`, quitarle esas llaves (el servidor reemplaza el conjunto entero).
Corrección: en `lib/auth/admin-user-scope.ts` agregar `isProtectedFromActor(db, session, userId)` (rol administrador **o** algún permiso con `isSensitiveGrant`) y usarlo en las tres acciones y en el filtro de `page.tsx` (mismo predicado en ambos lados).
Novedad: Nuevo.

### AUT-04 — Reportes: el menú «Exportar Excel» ofrece 10 informes y 5 devuelven 403 a quien sólo tiene `reports:view`
Severidad: Medium
Regla: app/(app)/AGENTS.md TB3 (líneas 185-192: «Si la acción no corresponde al usuario, se muestra el estado sin botón. Qué acciones existen para esa fila y ese usuario lo decide el servidor»); `ExportDialog.canExport` (`components/export-dialog.tsx:43,73,84`) existe justamente para esto.
Rutas: `/reportes` (probado con `prev` = prevencionista_faena; aplica también a `prevencionista` y `jefe_mantencion` en «Facturación y cobranza»).
Archivo:
- `app/(app)/reportes/reports-export-menu.tsx:19-59` (lista fija) y `:75-100` (los 10 ítems y los 10 diálogos se montan para todos; no se pasa `canExport`)
- `components/export-dialog.tsx:73,84` (`canExport = true` por defecto; existe la compuerta pero esta pantalla no la usa)
- `app/api/reportes/export/route.ts:23-37,66-72` (`TYPE_PERMISSIONS` por informe; 403 si falta)
- `app/(app)/reportes/page.tsx:52,224` (la guarda de la página es sólo `reports:view`)
Evidencia: [ejecución] sesión `prev`, `GET /api/reportes/export?tipo=…`: `items_sin_oc` 200, `gasto_faena` 200, `oc_por_estado` 200, `bodega_valorizacion` 200, `bodega_rotacion` 200,
`oc_cerradas_sin_factura` **403**, `dte_libro_compras` **403**, `dte_conciliacion` **403**, `dte_facturas_sin_oc` **403**, `facturacion_cobranza` **403** (application/json). Menú con 10 ítems:
`qa/reports/uiux-2026-12-03/AUT-reportes-exportar-prev-desktop.png`.
Impacto: el prevencionista elige «Libro de compras DTE», completa el diálogo y «Descargar» es un `<a href download>` contra una ruta que responde 403: el navegador marca una descarga fallida (o guarda el JSON de error) sin explicar nada.
El menú además expone al usuario los nombres de informes financieros que no le corresponden.
Corrección: derivar la visibilidad del mismo mapa que usa el servidor: exportar `TYPE_PERMISSIONS`/`TYPE_REQUIRES_ALL_PERMISSIONS` a un módulo compartido (p. ej. `lib/reports/export-permissions.ts`), calcular en `reportes/page.tsx` los `tipo` permitidos con `can(...)` y pasarlos a `ReportsExportMenu`; filtrar `REPORT_EXPORTS`. Con la lista vacía, ocultar el botón.
Novedad: Nuevo.

### AUT-05 — El opt-in `warehouse:export` se esquiva por la puerta genérica `/api/reportes/export?tipo=bodega_*`
Severidad: Medium
Regla: Prioridad: autorización; «Decisión 2026-11-16: exportar es opt-in con `warehouse:export`» (comentario de `stock/export` y `kardex/export`); mismo patrón que la corrección de `facturacion_cobranza` en esa misma ruta.
Rutas: `/bodega` (UI), `/reportes` (menú), `GET /api/reportes/export?tipo=bodega_valorizacion|bodega_rotacion`.
Archivo:
- `app/api/reportes/export/route.ts:36-37` (`["reports:view","warehouse:view_stock"]`, basta uno)
- `app/api/bodega/stock/export/route.ts:20-21` y `app/api/bodega/kardex/export/route.ts:26-27` (exigen `view_stock` **y** `warehouse:export`)
- `app/(app)/bodega/page.tsx:101,103` (la UI oculta la exportación sin `warehouse:export`)
- `lib/reports/export-module/bodega-valorizacion.ts:17-52` (existencias por faena + precio de referencia + valor)
Evidencia: [sólo estático] En la base de prueba los tres roles que tienen `warehouse:view_stock` (solicitante, prevencionista_faena, jefemant) ya tienen también `warehouse:export` (clon de producción), así que no se pudo demostrar la diferencia con una sesión real; el código sí la permite a cualquier titular de `view_stock` o `reports:view` sin `warehouse:export` (p. ej. un usuario al que se le revoque el opt-in).
Impacto: quien no recibió el permiso de exportar bodega descarga igual el inventario valorizado (cantidad × precio) de las faenas de su alcance desde Reportes; revocar `warehouse:export` no tiene efecto sobre esa vía.
Corrección: en `TYPE_PERMISSIONS` usar `TYPE_REQUIRES_ALL_PERMISSIONS` para `bodega_valorizacion` y `bodega_rotacion` con `["warehouse:view_stock","warehouse:export"]` (como `facturacion_cobranza`) y aplicar el filtrado de AUT-04 al menú.
Novedad: Nuevo.

### AUT-06 — `persistDraft(session, formData)` es un Server Action exportado que recibe la sesión como argumento
Severidad: Medium
Regla: Prioridad: autorización; node_modules/next/dist/docs/01-app/02-guides/data-security.md:281-291 («treat Server Actions as reachable via direct POST … verify authentication and authorization inside each one»); convención del repo: las piezas comunes no viven en archivos `"use server"` (`lib/services/mantencion/work-orders/action-support.ts:10-12`) y `lib/__tests__/lib-no-use-server.test.ts:19-26` ya declara que un `"use server"` convierte cada export en un endpoint POST aunque «sólo lo importe otra server action».
Rutas: `/solicitudes/nueva`, `/solicitudes/[id]` (borradores de repuestos y servicios).
Archivo: `app/(app)/solicitudes/actions-module/draft.ts:48-52` (`export async function persistDraft(session: Session, formData: FormData)`); llamadores: `draft.ts:32`, `submit.ts:98`.
Evidencia: [sólo estático]
```
// draft.ts:48
export async function persistDraft(
  session: Session,
  formData: FormData,
): Promise<ActionState & { requestId?: string }> {
  const parsed = parseRequestForm(session, formData)   // can(session, …) y canAccessWorksite(session, …) sobre lo que llegue
```
Impacto: al estar exportada desde un archivo `"use server"` queda registrada como acción con su propio id; si ese id se conoce, el primer argumento lo controla quien llama: un `session` armado con `permissions`, `worksiteIds` o `isGlobal` a gusto pasa `parseRequestForm` y `persistDraft` del servicio (`requesterId !== session.user.id`). Hoy sólo la protege que ninguna importación cliente la referencia (Next quita el id del bundle), no el código. Las demás acciones derivan la sesión de `auth()` en su propio cuerpo.
Corrección: mover `persistDraft` a `lib/requests/…` (sin `"use server"`), dejando en `draft.ts` sólo `saveDraft`; `submit.ts` importa desde `lib/`. Extender `lib-no-use-server.test.ts` a `app/**`: que falle si un archivo `"use server"` exporta una función con un parámetro `session`/`actor`/`access`/`viewer` (hoy `persistDraft` es la única; revisado con grep sobre los 201 archivos).
Novedad: Nuevo.

### AUT-07 — Acciones exportadas sin ninguna comprobación (código muerto alcanzable)
Severidad: Low
Regla: Prioridad: autorización; data-security.md:281-291 (id removido del bundle ≠ autorización); app/(app)/AGENTS.md TB3.
Rutas: ninguna pantalla las usa (0 referencias en `app/`, `components/`, `lib/`).
Archivo:
- `app/(app)/combustibles/cargas/actions.ts:31-37` `resolveEntityWorksite(entityType, entityId)`: devuelve faena y rótulo «código · litros» de cualquier carga/TAE/registro por id, sin sesión
- `app/(app)/admin/parametros-operativos/actions.ts:45-47` `getOperationalSettingsAction()`: lee los parámetros operativos sin sesión
- `app/(app)/admin/pdtp-catalogos/actions.ts:178-180` `loadAdminRoleSlugsAction()`: lista los slugs de rol sin sesión
- `app/(app)/combustibles/actions-module/export.ts:21` `optionalNumber` y `app/(app)/combustibles/actions-module/loads.ts:142` `dbErrMsg`: helpers puros exportados como acciones (sin datos)
Evidencia: [sólo estático]
```
// cargas/actions.ts:31-37
export async function resolveEntityWorksite(entityType: string, entityId: string) {
  const ctx = await resolveFuelLogEntity(entityType, entityId)
  return ctx && ctx.worksiteId ? { worksiteId: ctx.worksiteId, worksiteName: ctx.worksiteName, label: ctx.label } : null
}
```
Impacto: baja mientras Next quite los ids no referenciados; si alguien los referencia mañana (o el id se filtra) son lecturas sin sesión, y `resolveEntityWorksite` revela a qué faena y equipo pertenece una carga ajena.
Corrección: borrarlas (no tienen llamadores) y mover `optionalNumber`/`dbErrMsg` a un módulo sin `"use server"`; si alguna se conserva, `guardPermission(...)` + `canAccessWorksite` antes de leer.
Novedad: Nuevo.

### AUT-08 — Acciones que escriben sin `recordAudit` (TB3)
Severidad: Medium
Regla: app/(app)/AGENTS.md TB3 («Toda acción que escribe lleva `recordAudit`»); AGENTS.md prioridad 1 (integridad de datos).
Rutas: `/combustibles/ajustes/puntos` (punto de carga TAE), `/prevencion/campanas`.
Archivo:
- `app/(app)/combustibles/tae/actions.ts:81-113` `createTaeLoadingPointAction` (`tx.insert(fuelTaeLoadingPoints)` en `:102`, sin auditoría; la hermana `setTaeLoadingPointStorageAction` sí audita en `:129`)
- `app/(app)/prevencion/campanas/actions.ts:93-117` → `lib/services/prevention-campaigns.ts:113-131` (`setCampaignPdtpActivities`, sin ninguna traza) y `:160-225` (`closeCampaign`: sólo `recordPdtpTriggerEventSafe`, evento del conector PDTP, no `audit_logs`)
Evidencia: [sólo estático]
```
// tae/actions.ts:102  (alta del punto, sin recordAudit en todo el bloque 81-113)
await tx.insert(fuelTaeLoadingPoints).values({ id: nanoid(), worksiteId: input.worksiteId, name, type: input.type, storageLocationId: input.storageLocationId || null })
// tae/actions.ts:129  (la reasignación del mismo registro sí audita)
await recordAudit({ ... entityType: "fuel_tae_loading_point", ... })
```
Impacto: un punto de carga define dónde se generan los enlaces públicos TAE y de qué estanque se descuenta el saldo; no queda quién lo creó ni cuándo (sólo `created_at`). Cerrar una campaña o cambiar la actividad PDTP que acredita altera cumplimiento sin rastro en `audit_logs`.
Corrección: `recordAudit(..., tx)` dentro de la transacción en `createTaeLoadingPointAction`, y en `setCampaignPdtpActivities`/`closeCampaign` (en el servicio, con `before/after`).
Novedad: Nuevo.

### AUT-09 — Una página protegida responde 200 con un `<meta refresh>` a `/forbidden`, no 307/403
Severidad: Informational
Regla: Prioridad: autorización (observabilidad de la evidencia); app/AGENTS.md (páginas con `loading.tsx`).
Rutas: toda ruta con `loading.tsx` y guarda `redirect("/forbidden")` (p. ej. `/admin/backups`, `/admin/cargos`).
Archivo: `app/(app)/admin/backups/page.tsx` (guarda por `requirePermission`) con su `loading.tsx`; patrón general de `app/(app)/**/page.tsx`.
Evidencia: [ejecución] `solicitante` → `GET /admin/backups` sin seguir redirecciones: `status 200`, cuerpo de 105 kB con `<meta http-equiv="refresh" content="1;url=/forbidden"/>` y `<template data-dgst="NEXT_REDIRECT;replace;/forbidden;307;">`. No hay datos de la página, sólo la carcasa (sidebar del rol + esqueleto).
Impacto: la autorización se cumple, pero la señal HTTP es 200: cualquier verificación por código de estado (el rastreo de la fase D, un monitor, un test de humo) marca «accesible» una ruta que no lo es. El rol ve además un instante la carcasa con su menú antes del salto.
Corrección: no cambia el código; al interpretar `crawl.ndjson` de la matriz de roles usar `finalUrl`/`redirected` tras la navegación real, nunca `status`, y en pruebas de integración buscar `NEXT_REDIRECT;…;/forbidden` en el cuerpo.
Novedad: Nuevo.
