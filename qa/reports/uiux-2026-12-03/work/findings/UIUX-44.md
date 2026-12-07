# UIUX-44 — «Columnas» de `DataTable` es un `DropdownMenu` con casillas dentro: el teclado no puede marcar ninguna

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2871-2901._

---

#### UIUX-44 — «Columnas» de `DataTable` es un `DropdownMenu` con casillas dentro: el teclado no puede marcar ninguna

**Severidad:** Medium

**Ajuste de severidad:** El agente de primitivos lo marcó High; baja a Medium: el control (visibilidad de columnas) no bloquea la tarea principal de ninguna lista.

**Regla incumplida:** WCAG 2.2 2.1.1 Teclado (A) y 4.1.2; Checklist: keyboard accessibility and visible focus

**Rutas afectadas:** `/solicitudes` (verificada en ejecución); mismo código en `/compras`, `/control-operacional` (tabla de activos), `/ti/bajas`, `/ti/tickets`, `/ti/mantenciones`, `/ti/asignaciones`, `/ti/activos`, `/prevencion/pdtp/acciones`, `/admin/desviaciones`, `/admin/taxonomia-sst` (por `grep enableColumnToggle`, sólo estático)

**Archivo y líneas:**
components/ui/data-table.tsx:340-375 (casillas en 348-358); components/ui/dropdown-menu.tsx:29-55

**Evidencia:** [ejecución] En `/solicitudes` se abrió «Columnas»: `menu.querySelectorAll('[role=menuitem]').length === 0`, 9 `input[type=checkbox]`, `document.activeElement` = `DIV[role=menu]`. Tras 6 × Tab y 4 × ArrowDown el foco sigue en `DIV:menu` (nunca llega a una casilla). Captura `qa/reports/uiux-2026-12-03/PRI-columnas-menu-desktop.png`.
```
<DropdownMenuContent align="start" className="max-h-80 overflow-y-auto p-2">
  <div className="space-y-1.5">{columns.filter(...).map((column) => (
    <Checkbox key={column.key} id={`col-${column.key}`} label={...} checked={...} onChange={() => toggleColumn(column.key)} />
```
Radix `Menu` navega con flechas sólo entre `role=menuitem*` y bloquea Tab dentro del contenido; las casillas nativas quedan fuera de ambos mecanismos.
Además la lista incluye la columna de acciones con su clave interna: `label={column.label || column.key}` (data-table.tsx:354) pinta «_actions» como una casilla más (visible en la captura), porque el consumidor no marcó `toggleable: false`.

**Impacto concreto:** quien usa teclado o lector de pantalla no puede mostrar ni ocultar columnas en 11 listados (p. ej. una jefatura que quiere ver «Faena» en Solicitudes). La preferencia de columnas es además la única forma de ver datos ocultos por defecto (`defaultVisible: false`). Con puntero funciona, por eso no lo detecta la E2E.

**Corrección:** en `data-table.tsx` excluir del selector las columnas sin `label` (la de acciones) y reemplazar el contenido por `DropdownMenuCheckboxItem` (agregarlo a `components/ui/dropdown-menu.tsx`, con `onSelect={(e) => e.preventDefault()}` para que no cierre) o por un `Popover` con las casillas (Tab funciona dentro de un `Popover`). Agregar un test de teclado a `e2e/` que abra «Columnas» y marque una con Space.

**Novedad:** Nuevo

**Origen:** PRI-01
