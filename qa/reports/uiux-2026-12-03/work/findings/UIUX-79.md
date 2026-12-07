# UIUX-79 — Aprobaciones: los formularios inline no anuncian el error, no usan `Field` y el campo de cantidad mide 28 px; un grupo de 1 ítem ofrece tres vías para aprobar

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3755-3776._

---

#### UIUX-79 — Aprobaciones: los formularios inline no anuncian el error, no usan `Field` y el campo de cantidad mide 28 px; un grupo de 1 ítem ofrece tres vías para aprobar

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «ALWAYS use Field» (label accesible + `error` con `role="alert"`) · Checklist: «mutation success/error feedback», «destructive-action confirmation» · DESIGN.md Accesibilidad (`role="alert"` en errores) · TB4/A5 (una acción, un control)

**Rutas afectadas:** `/aprobaciones`

**Archivo y líneas:**
`app/(app)/aprobaciones/approve-form.tsx:30,53` (`<label>` crudos), `:45` (`className="h-7 w-28"`), `:73` (`<p className="text-xs text-danger …">` sin `role`); `app/(app)/aprobaciones/reason-form.tsx:29,42` (idem); `app/(app)/aprobaciones/request-group.tsx:166-189` («Seleccionar todos» + «Aprobar todos (N)» por grupo) y `item-row.tsx:74-81,137-150` (casilla + «Aprobar» por ítem).

**Evidencia:** [ejecución] Captura `shots/admin-desktop/aprobaciones.jpg`: ocho solicitudes de 1 ítem muestran, cada una, «Seleccionar todos», «Aprobar todos (1)», una casilla del ítem y «Aprobar»/«Rechazar»: tres maneras de hacer lo mismo sobre un único registro. El `Input` de cantidad aprobada mide 28 px también en móvil, donde el resto de la plataforma usa 44. [sólo estático] los mensajes de error del servidor (`approveState.message`, `state.message`) se pintan en un `<p>` sin `role="alert"` ni `aria-live`.

**Impacto concreto:** quien aprueba con un lector de pantalla o en un teléfono con conexión lenta no se entera de que el servidor rechazó la decisión (cantidad inválida, ítem ya decidido) y la fila se queda abierta sin explicación; el campo de 28 px en la acción irreversible de la bandeja es el que más se falla con el pulgar; la redundancia de controles hace dudar qué hace cada casilla.

**Corrección:** `Field` + `Input`/`Textarea` del sistema (hereda `role="alert"`, altura 44 px en móvil); `role="alert"` en los dos `<p>` de error; ocultar «Seleccionar todos» y «Aprobar todos» cuando el grupo tiene un único ítem (la barra en lote y el botón del ítem cubren el caso).

**Novedad:** Nuevo

**Origen:** ADQ-14
