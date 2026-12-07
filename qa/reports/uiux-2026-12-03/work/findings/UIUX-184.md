# UIUX-184 — Seguridad y bloqueos: «Liberar» aparece en filas que no están bloqueadas, la lista se corta en 500 y las claves son ilegibles

Severidad: Low · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6380-6401._

---

#### UIUX-184 — Seguridad y bloqueos: «Liberar» aparece en filas que no están bloqueadas, la lista se corta en 500 y las claves son ilegibles

**Severidad:** Low

**Regla incumplida:** TB3 (la acción sólo si corresponde a la fila); A4; Checklist: terminology consistency

**Rutas afectadas:** /admin/seguridad

**Archivo y líneas:**
app/(app)/admin/seguridad/rate-limit-list.tsx:98-103,138-143 (botón «Liberar» en todas las filas, también «Activo»/«Expirado»), 38-42 (`lockStatus`: «Activo» en verde para una clave con fallos pero sin bloqueo), 70-75 («Mostrando N de M registros» con la búsqueda sólo sobre las N), 127 (`r.key` en mono sin traducción); app/(app)/admin/seguridad/page.tsx:19 (`listRateLimitRecords(500)`)

**Evidencia:** [ejecución] Filas leídas del DOM (todas con «Activo», sin bloqueo y botón «Liberar»): `mant-device-issue:uiux-mecanico | 1 | 0 | Activo | Liberar`, `pwa-aviso-dev:ppa:6433fc2b-… | 2 | 0 | Activo | Liberar`, `pwa-aviso-ip:unresolved | 2 | 0 | Activo | Liberar`. Captura `qa/reports/uiux-2026-12-03/ADM-seguridad-liberar-desktop.png`. El estado «Activo» (verde) para una clave no bloqueada se confunde con «cuenta activa».

**Impacto concreto:** se «libera» una clave que no estaba bloqueada; si hay más de 500 claves, buscar un bloqueo reciente por correo no lo encuentra porque la búsqueda es sólo sobre las 500 cargadas.

**Corrección:** mostrar «Liberar» sólo si `lockUntil > now`; renombrar estados («Bloqueada», «Con fallos», «Libre»); explicar la clave («Inicio de sesión · correo/IP») y mover la búsqueda al servidor (`ROUTES_WITH_OWN_SEARCH`) o ordenar por bloqueo vigente primero.

**Novedad:** Nuevo

**Origen:** ADM-35
