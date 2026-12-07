# UIUX-249 — Biblioteca documental: tarjeta `role="button"` con controles anidados, acciones sólo al pasar el puntero y Papelera sin fecha ni autor

Severidad: Low · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7937-7958._

---

#### UIUX-249 — Biblioteca documental: tarjeta `role="button"` con controles anidados, acciones sólo al pasar el puntero y Papelera sin fecha ni autor

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 4.1.2 (axe `nested-interactive`); DESIGN.md § Accesibilidad; A4/TB1 (identidad + fecha)

**Rutas afectadas:** /prevencion/documentacion (vista cuadrícula), /prevencion/documentacion/papelera

**Archivo y líneas:**
components/prevention/document-tile.tsx:47 (`role="button"` con `onClick={onOpen}`), :83-91 (`Checkbox` interno), :93-107 (`<button aria-label="Acciones de …">` sólo si `hovered || selected`); app/(app)/prevencion/documentacion/papelera/papelera-view.tsx:129-150 y :164-185 (la vista lista muestra nombre y faena, no `archivedAt`, aunque la carpeta lo trae en :19/:97)

**Evidencia:** [código] un `role="button"` no puede contener otro control interactivo (los hijos pasan a presentacionales para el lector de pantalla); el botón «⋯» y la casilla sólo se renderizan con `hovered`/`selected`, de modo que el puntero táctil depende de emular `mouseenter`. En la Papelera la vista cuadrícula pasa `onOpen={() => undefined}` y `canManage={false}`: restaurar sólo ocurre por «⋯» (hover) o por menú contextual.

**Impacto concreto:** usuarios de lector de pantalla no alcanzan «Acciones de …» ni «Seleccionar …»; en la Papelera nadie puede saber cuándo ni quién archivó lo que va a restaurar, y en táctil el restaurar de la cuadrícula es poco descubrible.

**Corrección:** tarjeta como `<article>` con enlace/botón principal y los controles hermanos (siempre visibles en táctil, `opacity-0 group-hover:opacity-100` en puntero); Papelera: columna/subtítulo «Archivado el 12-11-2026 por …» con `formatDate`.

**Novedad:** Nuevo

**Origen:** PV2-20
