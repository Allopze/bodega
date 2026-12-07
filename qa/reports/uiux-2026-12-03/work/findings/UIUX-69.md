# UIUX-69 — «Plantillas de correo» vacío no ofrece forma de restaurar las plantillas base (la acción existe pero ninguna pantalla la usa)

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3525-3546._

---

#### UIUX-69 — «Plantillas de correo» vacío no ofrece forma de restaurar las plantillas base (la acción existe pero ninguna pantalla la usa)

**Severidad:** Medium

**Regla incumplida:** A4 (estado vacío con CTA real); Checklist: empty state + real CTA

**Rutas afectadas:** /admin/plantillas

**Archivo y líneas:**
app/(app)/admin/plantillas/template-list.tsx:36-50 (EmptyState: «Restaurar las plantillas base permite volver a enviar…» con CTA «Revisar configuración» → `/admin/configuracion`); app/(app)/admin/plantillas/actions.ts:69 (`seedTemplatesAction`, sin ningún importador: `grep -rn seedTemplatesAction app` → sólo su definición)

**Evidencia:** [ejecución] En la base de auditoría la lista está vacía y la única acción visible es el enlace «Revisar configuración» (captura `qa/reports/uiux-2026-12-03/ADM-plantillas-vacio-desktop.png`; `emptyHints` del crawl: «No hay plantillas de correo activas»). `/admin/configuracion` no contiene nada de plantillas.

**Impacto concreto:** con las plantillas vacías el sistema no envía invitaciones ni recuperaciones (el propio texto lo dice) y el administrador queda sin salida: el botón que debería «restaurar» lleva a otra pantalla.

**Corrección:** CTA «Restaurar plantillas base» que llame a `seedTemplatesAction` (con `ConfirmDialog` si ya hay plantillas personalizadas) y quitar el enlace a configuración; mostrar el mismo botón en la cabecera cuando falten claves.

**Novedad:** Nuevo

**Origen:** ADM-08
