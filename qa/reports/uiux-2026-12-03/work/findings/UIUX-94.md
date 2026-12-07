# UIUX-94 — Ajustes: las tablas de Puntos de carga y Reglas (`min-w-[860px]`) no caben en el área de contenido a 1440 px: el botón «Generar QR» queda cortado y hay scroll horizontal; ninguna de las tablas de Ajustes tiene versión de tarjetas en móvil

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4110-4131._

---

#### UIUX-94 — Ajustes: las tablas de Puntos de carga y Reglas (`min-w-[860px]`) no caben en el área de contenido a 1440 px: el botón «Generar QR» queda cortado y hay scroll horizontal; ninguna de las tablas de Ajustes tiene versión de tarjetas en móvil

**Severidad:** Medium

**Regla incumplida:** Checklist: «responsive overflow and clipping»; app/(app)/AGENTS.md TB6 y DESIGN.md § Mobile («`renderMobileCard` en tablas»); WCAG 2.2 1.4.10

**Rutas afectadas:** `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas` (desbordan en escritorio); `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/medios`, `/combustibles/ajustes/familias` (sin tarjetas en móvil)

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/layout.tsx:29-33` (columna de submenú `md:w-72` + `PageContainer` con su propio `px-8` dentro de `flex-1`), `ajustes/puntos-de-carga/loading-points-panel.tsx:97` (`<Table className="min-w-[860px]">`), `ajustes/reglas/rule-catalog.tsx:61` (`min-w-[860px]`), `:101` (tabla «Avanzado» `min-w-[680px]`); las cinco tablas usan `TableRoot`/`Table` crudos, no `DataTable` con `renderMobileCard`

**Evidencia:** [ejecución] `crawl.ndjson` a 1440×900: `/combustibles/ajustes/puntos-de-carga` → `tables[0].scrollWrapper = {scrollW: 860, clientW: 838}` y `/combustibles/ajustes/reglas` → `{scrollW: 860, clientW: 838}`; la captura `shots/admin-desktop/combustibles__ajustes__puntos-de-carga.jpg` muestra «Generar QR» recortado en el borde derecho de todas las filas. [ejecución] a 390×844 (`qa/reports/uiux-2026-12-03/CMB1-ajustes-puntos-mobile.png`): la tabla mide 860 px dentro de 356 px, así que sólo se ven «Punto de carga», «Faena» y «Tipo»; «Estanque» y «Generar QR» quedan fuera de pantalla; el submenú de Ajustes es una fila de 1492 px dentro de 390 px donde la sección actual («Puntos de carga y QR») ni siquiera está a la vista. [sólo estático] en las otras cuatro tablas el código tampoco ofrece tarjetas.

**Impacto concreto:** a 1440 px (el escritorio habitual) la acción principal de cada fila de Puntos de carga está parcialmente fuera de la tabla y obliga a desplazar; en el teléfono la jefatura que revisa reglas o medios lee tablas de 6–7 columnas con scroll lateral.

**Corrección:** bajar los `min-w` a lo que de verdad caben (≈ 780 px) o quitar columnas (CMB1-15); reducir el submenú de Ajustes a pestañas horizontales bajo 1536 px (el componente móvil ya existe en `AjustesNav`) para devolver 288 px al contenido; `DataTable` + `renderMobileCard` (identidad + una señal + dos datos) en las cinco tablas.

**Novedad:** Nuevo

**Origen:** CMB1-16
