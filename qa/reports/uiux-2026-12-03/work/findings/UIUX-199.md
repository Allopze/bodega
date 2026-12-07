# UIUX-199 — «Exportar Excel» de Stock y Movimientos vive en la cabecera de la tabla, no en `PageHeader.actions`

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6725-6746._

---

#### UIUX-199 — «Exportar Excel» de Stock y Movimientos vive en la cabecera de la tabla, no en `PageHeader.actions`

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, nunca en una toolbar dentro del componente de lista); A6 «Exportar»

**Rutas afectadas:** `/bodega`, `/bodega?vista=kardex`

**Archivo y líneas:**
`app/(app)/bodega/stock-table.tsx:411-414` (`StockExportButton` en la cabecera de la sección); `app/(app)/bodega/kardex-table.tsx:122` (`KardexExportButton`); `app/(app)/bodega/page.tsx:500-514` (`PageHeader.actions` sólo trae «Registrar movimiento»)

**Evidencia:** [estático] En `/flota`, `/flota/traslados` y `/ti/activos` el botón sí está en `PageHeader.actions` (`flota/page.tsx:124`, `traslados/page.tsx:63`, `activos/page.tsx:138-140`).

**Impacto concreto:** la acción se desplaza con la tabla y cambia de sitio según la pestaña; en móvil queda dentro de la tarjeta de la tabla.

**Corrección:** levantar el `ExportDialog` al `PageHeader.actions` de `BodegaPage` (una sola entrada que exporta la vista activa: stock o movimientos).

**Novedad:** Nuevo

**Origen:** OPE-16
