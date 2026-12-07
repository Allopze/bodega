# UIUX-68 — El log de auditoría no muestra qué cambió, se corta en 500 eventos sin avisarlo y envía al navegador estados que no dibuja

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3502-3523._

---

#### UIUX-68 — El log de auditoría no muestra qué cambió, se corta en 500 eventos sin avisarlo y envía al navegador estados que no dibuja

**Severidad:** Medium

**Regla incumplida:** Checklist: 5-second comprehension / A4; Prioridad: integridad (trazabilidad usable)

**Rutas afectadas:** /admin/auditoria

**Archivo y líneas:**
app/(app)/admin/auditoria/page.tsx:27 (`.limit(500)` sin filtros de fecha/usuario/entidad), 59-60 (`oldState`, `newState` serializados), 40-50 (descripción «N eventos»); app/(app)/admin/auditoria/audit-log.tsx:16-17 (`oldState`/`newState` en el tipo, nunca renderizados), 129-131 (motivo en `line-clamp-1` sin `title`)

**Evidencia:** [ejecución] El encabezado dice «500 eventos · 6 acciones · 4 usuarios · 35 entidades» (captura ADM-auditoria-enums-desktop.png) y `select count(*) from audit_log` da 6.934 filas; la única ruta a más historia es la URL `?entidad=<id>` (no enlazada desde ninguna pantalla). Las columnas son fecha, usuario, acción, entidad, código y motivo: no hay «antes → después» aunque `old_state/new_state` viajan en el payload RSC de las 500 filas.

**Impacto concreto:** el administrador no puede responder «qué valor tenía antes» ni retroceder más allá de los últimos 500 eventos (en la base de auditoría, una semana: 22-11 a 28-11); el contador «500 eventos» se lee como total. El payload lleva JSON de estados que podrían incluir datos personales sin uso en pantalla.

**Corrección:** (1) detalle por fila (fila expandible o `Sheet`) con diff `oldState → newState` legible; (2) filtros de período, usuario y entidad en el servidor con paginación (`ServerPagination`) y el total real en la descripción; (3) no serializar `oldState/newState` hasta abrir el detalle (cargarlos por `id`); (4) `title` en el motivo truncado.

**Novedad:** Nuevo

**Origen:** ADM-06
