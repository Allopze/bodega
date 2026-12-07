# UIUX-33 — A6: códigos y enums internos visibles como texto de usuario en Administración (acción y entidad del log de auditoría, tipo de notificación, errores de DTE)

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2466-2523._

---

#### UIUX-33 — A6: códigos y enums internos visibles como texto de usuario en Administración (acción y entidad del log de auditoría, tipo de notificación, errores de DTE)

**Severidad:** Medium

**Regla incumplida:** A6 (lenguaje de usuario; enums crudos); Checklist: terminology consistency

· A6 («nunca muestres el valor crudo de enum; mapéalo a label en español»)

· A6 (enums crudos → etiqueta en español + Badge); Checklist: terminology consistency

· A6 (enums crudos); TB2

**Rutas afectadas:** /admin/dte, /admin/almacenamiento, /admin/correo-smtp, /admin/flota-catalogos/productos-combustible, /admin/parametros-operativos, /admin/suplencias, /admin/contenedores/[id]

Además (SCN-39): `/admin/dte`

Además (ADM-05): /admin/auditoria

Además (ADM-37): /admin/notificaciones

**Archivo y líneas:**
app/(app)/admin/dte/dte-sync-list.tsx:61,65 (`run.error`/`run.reconciliationError` con prefijo `DTE_TIMEOUT:` / `DTE_RECONCILIATION_PENDING:`; el segundo con `truncate max-w-[32ch]` y sin `title`); lib/services/dte-portal/sync.ts:359; lib/services/dte-portal/failure.ts:36; app/(app)/admin/almacenamiento/credentials-form.tsx:122,135-146 («keyring», `SST_STORAGE_BACKEND`, `docker compose run …`); app/(app)/admin/dte/credentials-form.tsx:85-90 («legacy», «sobres cifrados», «keyring requiere revisión en el host») frente a «llavero» en `components/admin/secret-setting-field.tsx:106` y en SMTP; app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22 (el `item.code` técnico `HISTORICAL_UNSPECIFIED` bajo el nombre); app/(app)/admin/parametros-operativos/ops-settings-form.tsx:273 («Chromium», «pdfcn»); app/(app)/admin/suplencias/suplencias-client.tsx:138 («(R7)»); app/(app)/admin/contenedores/[id]/page.tsx:70 («Versión del registro»)

Además (SCN-39): `app/(app)/admin/dte/dte-sync-list.tsx:61` (`run.error`) y `:65` (`run.reconciliationError`)

Además (ADM-05): app/(app)/admin/auditoria/audit-log.tsx:77,118 (el `MetaBadge` imprime `e.action` tal cual), 30-49 (`ENTITY_LABELS` con 17 entradas; 79,121 caen a `e.entityType` crudo)

Además (ADM-37): app/(app)/admin/notificaciones/notification-admin-list.tsx:86 (`<ResponsiveDataListField label="Tipo">{r.type}</ResponsiveDataListField>`), 112 (`<TableCell className="text-xs">{r.type}</TableCell>`); `entityHref` llega al cliente (app/(app)/admin/notificaciones/page.tsx) y no se usa

**Evidencia:** [ejecución] `rawEnums` del crawl: 7 coincidencias en /admin/dte (`DTE_TIMEOUT: El portal DTE no respondió…`, `DTE_RECONCILIATION_PENDING: 2 vínculos con diferencia de monto…`), 2 en almacenamiento, 1 en correo-smtp, 1 en productos-combustible (`HISTORICAL_UNSPECIFIED`). El mismo concepto se llama «keyring» (DTE, almacenamiento) y «llavero» (SMTP, Talana, callout compartido).

Evidencia adicional (SCN-39): [ejecución] `crawl.ndjson` `rawEnums` en `/admin/dte`: `p.mt-1.max-w-[40ch]: DTE_TIMEOUT`, `…: DTE_RECONCILIATION_PENDING` (dos celdas). Los `<code>` de `DTE_SETTINGS_KEYRING` / `GENERATED_DOCS_ARCHIVE_ENABLED` en `/admin/almacenamiento`, `/admin/correo-smtp` y `/admin/dte` son nombres de variable de entorno en una pantalla de administración y no se reportan.

Evidencia adicional (ADM-05): [ejecución] Columna «Acción» del DOM: `update, create, status_change, cancel` (la BD trae además `delete`, `export`); columna «Entidad»: `request_item, mant_historical_import, mant_device_credential, mant_work_order, fleet_operation_shift, fleet_operation_shift_import, dispatch_guide, contract_vehicle_assignment`. `select entity_type, count(*) from audit_log` devuelve 108 tipos distintos (`risk_legal:risk:miper`, `inspection:run`, `training_occurrence_evidence`…); sólo `user, worksite, cost_center, supplier, product, product_category, fleet_owner` y 9 configuraciones tienen etiqueta. Captura: `qa/reports/uiux-2026-12-03/ADM-auditoria-enums-desktop.png`.

Evidencia adicional (ADM-37): [ejecución] `select type, count(*) from notifications group by 1`: `system_alert 2883`, `request_submitted 298`, `oc_sent 246`, `request_approved 174`, `receipt_done 115`, `feedback_sla_overdue 87`…; la tabla los imprime tal cual (captura `qa/reports/uiux-2026-12-03/ADM-notificaciones-admin-tipos-crudos-desktop.png`). `system_alert` ocupa ~80 % de las filas.

**Impacto concreto:** el administrador no técnico lee códigos de error y comandos de consola; el mismo concepto cambia de nombre según la pantalla, lo que dificulta buscarlo en la ayuda.

También (SCN-39): el administrador lee el código interno donde espera la causa («La conciliación del período sigue pendiente»).

También (ADM-05): quien audita («¿quién anuló esta entrega?») debe descifrar nombres de tablas; filtrar con la búsqueda de la barra exige escribir el nombre técnico en inglés.

También (ADM-37): el administrador ve códigos de programador y no puede enlazar a la entidad aunque el dato exista.

**Corrección:** mostrar sólo el resumen en el historial DTE (guardar el código aparte y exponerlo en `title`/detalle), usar «llavero de cifrado» en todas partes, mover comandos de servidor a un enlace «Cómo configurarlo», ocultar slugs de sistema y quitar «(R7)».

Variante (SCN-39): mapa `DTE_ERROR_LABELS` con la causa en español y la acción («Reintentar sincronización»), con el código en el `title`.

Variante (ADM-05): `AUDIT_ACTION_LABELS` y `AUDIT_ENTITY_LABELS` en `lib/audit-labels.ts` (compartidos con la bitácora de otros módulos), badge con etiqueta («Cambio de estado», «Credencial de dispositivo»), y fallback legible; test que compare los `entityType` usados en `recordAudit(...)` del código con el mapa.

Variante (ADM-37): etiqueta en español por tipo (mapa compartido con la campana de notificaciones), `Badge` sólo para el tipo no habitual, y enlace a `entityHref` desde el título.

**Novedad:** Nuevo

**Origen:** ADM-26, SCN-39, ADM-05, ADM-37
