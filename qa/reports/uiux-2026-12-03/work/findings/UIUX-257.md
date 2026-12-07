# UIUX-257 — Una página protegida responde 200 con un `<meta refresh>` a `/forbidden`, no 307/403

Severidad: Informational · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8124-8145._

---

#### UIUX-257 — Una página protegida responde 200 con un `<meta refresh>` a `/forbidden`, no 307/403

**Severidad:** Informational

**Regla incumplida:** Prioridad: autorización (observabilidad de la evidencia); app/AGENTS.md (páginas con `loading.tsx`).

**Rutas afectadas:** toda ruta con `loading.tsx` y guarda `redirect("/forbidden")` (p. ej. `/admin/backups`, `/admin/cargos`).

**Archivo y líneas:**
`app/(app)/admin/backups/page.tsx` (guarda por `requirePermission`) con su `loading.tsx`; patrón general de `app/(app)/**/page.tsx`.

**Evidencia:** [ejecución] `solicitante` → `GET /admin/backups` sin seguir redirecciones: `status 200`, cuerpo de 105 kB con `<meta http-equiv="refresh" content="1;url=/forbidden"/>` y `<template data-dgst="NEXT_REDIRECT;replace;/forbidden;307;">`. No hay datos de la página, sólo la carcasa (sidebar del rol + esqueleto).

**Impacto concreto:** la autorización se cumple, pero la señal HTTP es 200: cualquier verificación por código de estado (el rastreo de la fase D, un monitor, un test de humo) marca «accesible» una ruta que no lo es. El rol ve además un instante la carcasa con su menú antes del salto.

**Corrección:** no cambia el código; al interpretar `crawl.ndjson` de la matriz de roles usar `finalUrl`/`redirected` tras la navegación real, nunca `status`, y en pruebas de integración buscar `NEXT_REDIRECT;…;/forbidden` en el cuerpo.

**Novedad:** Nuevo.

**Origen:** AUT-09
