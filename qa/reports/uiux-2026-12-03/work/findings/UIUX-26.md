# UIUX-26 — Los errores de operación se pintan como texto normal (`role="status"` o `<p>` sin `role="alert"`) en 61 diálogos y formularios, y duplican el toast

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2122-2155._

---

#### UIUX-26 — Los errores de operación se pintan como texto normal (`role="status"` o `<p>` sin `role="alert"`) en 61 diálogos y formularios, y duplican el toast

**Severidad:** Medium

**Regla incumplida:** UI Audit Checklist «mutation success/error feedback»; DESIGN.md § Estados de UI / Accesibilidad («role=alert en errores de formulario»)

· DESIGN.md «Accesibilidad» (`role="alert"` en errores de formulario); WCAG 2.2 4.1.3

**Rutas afectadas:** /prevencion/cphs/[committeeId] (+ programa, certificacion), /prevencion/emergencias/[planId] (10), /prevencion/higiene (+grupos, programas), /prevencion/faenas/[worksiteId], /prevencion/requisitos-legales, /prevencion/capa (alta manual), /prevencion/coordinacion, /prevencion/cgrd/mapa, /prevencion/documentacion/[id] (RIOHS)

Además (ADM-31): todas las hojas de catálogo de /admin (faenas, trabajadores, proveedores, equipos, centros de costo, propietarios, tipos de activo, contenedores…), /admin/roles, /admin/usuarios, /admin/plantillas, /admin/configuracion, /admin/parametros-operativos, /admin/folios

**Archivo y líneas:**
patrón `<p role="status" className="text-sm">{operation.message}</p>` — 61 coincidencias: cphs/cphs-dialogs.tsx:76,120,270; cphs/[committeeId]/committee-lifecycle-dialogs.tsx:54,89,157,193; cphs/[committeeId]/programa/program-panel.tsx:282,332,424,509,551; cphs/[committeeId]/certificacion/certification-panel.tsx:289,343,400,428,482,532; emergencias/[planId]/plan-detail.tsx:156,410,463,537,605,651,692,734,777,935,978; higiene/hygiene-dialogs.tsx:79,138,199; requisitos-legales/legal-requirements-workbench.tsx:42,72,82,88,94… El hook ya expone el tono: lib/hooks/use-operation.ts:130 `return { pending, message, messageTone, … }`

Además (ADM-31): components/admin/catalog-form-sheet.tsx:114-116 (`<p className="mb-4 text-[var(--color-danger)]">{state.message}</p>`, además de `toast.error` en 65-66); app/(app)/admin/roles/role-form.tsx:134-136; app/(app)/admin/usuarios/user-form.tsx:85-87 (mismo bloque); app/(app)/admin/configuracion/config-form.tsx:40-42; app/(app)/admin/parametros-operativos/ops-settings-form.tsx:58-62; app/(app)/admin/plantillas/template-list.tsx:131-133; app/(app)/admin/folios/sequence-list.tsx:161-163

**Evidencia:** [código] `messageTone` («success|error|neutral») sólo lo consumen 4 componentes de Mantención y `integration-settings-dialog.tsx:198` (`role={tone==="error"?"alert":"status"}` + color). En Prevención ninguno.

Evidencia adicional (ADM-31): [sólo estático] `Field` sí emite `role="alert"` por campo (DESIGN.md); el mensaje general no. Ese `<p>` está al inicio del cuerpo de la hoja, que scrollea: quien envía desde el pie no lo ve.

**Impacto concreto:** un rechazo del servidor («No tienes permiso…», «El registro cambió, recarga…», «Sin conexión: no se pudo enviar») se ve con el mismo color y tamaño que el cuerpo del diálogo, sin ícono, y como `status` (cortés) en vez de `alert`: el lector de pantalla no lo interrumpe y la persona que mira el botón «Guardar» no nota que falló.

También (ADM-31): un rechazo del servidor («ya existe un rol con ese nombre») no se anuncia a lectores de pantalla y puede quedar fuera de vista en formularios largos.

**Corrección:** componente compartido `OperationMessage({ operation })` (o `Field`-level) que renderice `role="alert"` + `text-danger-ink` para `error`, `role="status"` + `text-success-ink` para `success`; reemplazar los 61 sitios. Un test que rechace `role="status"` junto a `.message}` evita la reincidencia.

Variante (ADM-31): en `CatalogFormSheet` (capa compartida) renderizar el mensaje con `Callout tone="danger" role="alert"` y llevar el foco/scroll a él al fallar; reutilizar el componente en los formularios de página completa.

**Novedad:** Nuevo

**Origen:** PV2-08, ADM-31
