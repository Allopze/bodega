# UIUX-209 — Resumen previo a importar tarjeta/planilla: 8 tiles (A1), `Stat` con una clase que no existe, período en ISO crudo y cifra final sin formato

Severidad: Low · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6960-6981._

---

#### UIUX-209 — Resumen previo a importar tarjeta/planilla: 8 tiles (A1), `Stat` con una clase que no existe, período en ISO crudo y cifra final sin formato

**Severidad:** Low

**Regla incumplida:** A1 (máx. 4 tiles; secundarias en tira de texto), A6 (fechas con `formatDate`; cifras es-CL), DESIGN.md § Tipografía/Tokens («Nunca hardcodear», sólo tokens del tema), Exportar (`ExportButton`/`downloadBase64Xlsx`, «No se arman enlaces de descarga a mano»)

**Rutas afectadas:** `/combustibles/fuentes/agregar/tarjeta`, `/combustibles/fuentes/agregar/planilla`

**Archivo y líneas:**
`app/(app)/combustibles/importar/import-wizard.tsx:167-176` y `operations-import-wizard.tsx:151-160` (dos filas de 4 `Stat`); `lib/combustibles/wizard-helpers.tsx:44` (`text-muted-foreground`: no hay `--color-muted-foreground` en `app/globals.css`, la clase no genera nada y el rótulo hereda el color del cuerpo); `operations-import-wizard.tsx:154` (`` `${preview.totales.periodoDesde} a ${preview.totales.periodoHasta}` `` = `2026-10-01 a 2026-10-31`, texto `text-lg` dentro de una celda de 2 columnas); `import-wizard.tsx:143` y `operations-import-wizard.tsx:119` (`{result.imported}` sin `formatQty`: 2246 en vez de 2.246); `import-wizard-primitives.tsx:30` y `lib/combustibles/wizard-helpers.tsx:3-32` (la descarga de errores arma el `Blob` y el `<a>` a mano en vez de `downloadBase64Xlsx`)

**Evidencia:** [sólo estático] `grep -rn "muted-foreground"` en `app/`, `components/` y `lib/` devuelve sólo `wizard-helpers.tsx:44`; `periodoDesde` es `YYYY-MM-DD` (`lib/combustibles/operations-import-shared.ts:66-77`). El resumen que sí es correcto está en `control/importar/import-preview.tsx` (3 cifras, `formatDate`, qué pasará con cada fila).

**Impacto concreto:** la pantalla donde se decide importar un archivo con miles de filas muestra ocho cajas del mismo peso (cuatro secundarias), una fecha en formato técnico y rótulos sin el gris del sistema; la descarga de errores es la única exportación que no pasa por `ExportButton`.

**Corrección:** reducir a una tira de 4 cifras (válidas, rechazadas, litros, monto) con las demás en texto; `Stat` → `text-[var(--color-text-muted)]` o reemplazar por `SummaryBar`/`MetricBar`; `formatDate(periodoDesde)`; `formatQty(result.imported)`; que `ImportErrorList` use `downloadBase64Xlsx` (o `ExportButton` con una acción de servidor).

**Novedad:** Nuevo, salvo la descarga manual del Excel de errores: Ya reportado (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, `lib/combustibles/wizard-helpers.tsx`) — sigue vigente

**Origen:** CMB1-13
