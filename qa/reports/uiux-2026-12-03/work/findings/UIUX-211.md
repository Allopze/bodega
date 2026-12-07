# UIUX-211 — Puntos de carga: sólo se pueden crear; no hay cómo renombrar ni desactivar uno, y «Nuevo punto de carga» deshabilitado se explica sólo con `title`

Severidad: Low · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7006-7027._

---

#### UIUX-211 — Puntos de carga: sólo se pueden crear; no hay cómo renombrar ni desactivar uno, y «Nuevo punto de carga» deshabilitado se explica sólo con `title`

**Severidad:** Low

**Regla incumplida:** A3/A4 (acciones de la lista; CTA real); TB4 (editar/desactivar en el menú de la fila); WCAG 2.2 3.3.2 (el motivo de un botón deshabilitado debe estar a la vista, no en un tooltip)

**Rutas afectadas:** `/combustibles/ajustes/puntos-de-carga`

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/puntos-de-carga/loading-points-panel.tsx:96-139` (columna «Acciones» sólo con «Generar QR»; `Badge` «Inactivo» en la línea 116 sin ninguna forma de llegar a ese estado), `ajustes/puntos-de-carga/new-loading-point-button.tsx:27` (`disabled={worksites.length === 0} title={…}`), `app/(app)/combustibles/tae/actions.ts` (sólo `createTaeLoadingPointAction`, `setTaeLoadingPointStorageAction`, `createTaePublicLinkAction`, `revokeTaePublicLinkAction`)

**Evidencia:** [sólo estático] la tabla pinta «Inactivo» pero ninguna acción cambia `isActive` ni el nombre; un punto creado con un error de tipeo queda para siempre (y «Generar QR» sólo se deshabilita en los inactivos).

**Impacto concreto:** la jefatura que crea «Surtidor principa» en vez de «principal» no puede corregirlo ni retirarlo del formulario de terreno; en móvil el `title` del botón deshabilitado no se ve.

**Corrección:** añadir «Renombrar» y «Desactivar» (con `ConfirmDialog`, revocando sus QR vigentes) en un `RowActions`, y dejar el motivo del botón deshabilitado como texto visible bajo el encabezado.

**Novedad:** Nuevo

**Origen:** CMB1-19
