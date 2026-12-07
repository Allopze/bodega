# UIUX-174 — Tarjeta clicable sin teclado y botón con `title` como único nombre

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6145-6166._

---

#### UIUX-174 — Tarjeta clicable sin teclado y botón con `title` como único nombre

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.1.1 y 4.1.2; Checklist «keyboard accessibility»

**Rutas afectadas:** `/mantencion/panel` (tablas preventivas en el teléfono), `/prevencion/pdtp/aplicabilidad`

**Archivo y líneas:**
`components/mantencion/panel/looker/preventive-tables.tsx:136` (`<div onClick={href ? () => open(href) : undefined}>` sin `role`, `tabIndex` ni `onKeyDown`); `app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:249-256` (`<Button size="icon" title="Configurar parámetros R1/R2">` sin `aria-label`)

**Evidencia:** [sólo estático] Escaneos AST: 104 botones de sólo ícono (todos con `aria-label` salvo ése, que tiene sólo `title`); `<img>` sin `alt`: 0; `tabIndex` positivo: 0; `<a href="#">`: 0; `target="_blank"` sin `rel`: 1 (`re20-workspace-shell.tsx:66`, un `Link` de Next); `<select>` nativos: 0; `window.confirm/alert/prompt`: 0.

**Impacto concreto:** quien navega con teclado no puede abrir la tarjeta del equipo; el lector de pantalla anuncia el botón de configuración sin nombre fiable.

**Corrección:** la tarjeta como enlace (`<Link>` con el `href`) y `aria-label="Configurar parámetros R1/R2 de <actividad>"`.

**Novedad:** Nuevo

**Origen:** SCN-31
