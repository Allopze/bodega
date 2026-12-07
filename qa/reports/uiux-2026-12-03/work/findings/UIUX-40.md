# UIUX-40 — Reportes: el menú «Exportar Excel» ofrece 10 informes y 5 devuelven 403 a quien sólo tiene `reports:view`

Severidad: Medium · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2755-2782._

---

#### UIUX-40 — Reportes: el menú «Exportar Excel» ofrece 10 informes y 5 devuelven 403 a quien sólo tiene `reports:view`

**Severidad:** Medium

**Regla incumplida:** app/(app)/AGENTS.md TB3 (líneas 185-192: «Si la acción no corresponde al usuario, se muestra el estado sin botón. Qué acciones existen para esa fila y ese usuario lo decide el servidor»); `ExportDialog.canExport` (`components/export-dialog.tsx:43,73,84`) existe justamente para esto.

**Rutas afectadas:** `/reportes` (probado con `prev` = prevencionista_faena; aplica también a `prevencionista` y `jefe_mantencion` en «Facturación y cobranza»).

**Archivo y líneas:**
- `app/(app)/reportes/reports-export-menu.tsx:19-59` (lista fija) y `:75-100` (los 10 ítems y los 10 diálogos se montan para todos; no se pasa `canExport`)
- `components/export-dialog.tsx:73,84` (`canExport = true` por defecto; existe la compuerta pero esta pantalla no la usa)
- `app/api/reportes/export/route.ts:23-37,66-72` (`TYPE_PERMISSIONS` por informe; 403 si falta)
- `app/(app)/reportes/page.tsx:52,224` (la guarda de la página es sólo `reports:view`)

**Evidencia:** [ejecución] sesión `prev`, `GET /api/reportes/export?tipo=…`: `items_sin_oc` 200, `gasto_faena` 200, `oc_por_estado` 200, `bodega_valorizacion` 200, `bodega_rotacion` 200,
`oc_cerradas_sin_factura` **403**, `dte_libro_compras` **403**, `dte_conciliacion` **403**, `dte_facturas_sin_oc` **403**, `facturacion_cobranza` **403** (application/json). Menú con 10 ítems:
`qa/reports/uiux-2026-12-03/AUT-reportes-exportar-prev-desktop.png`.

**Impacto concreto:** el prevencionista elige «Libro de compras DTE», completa el diálogo y «Descargar» es un `<a href download>` contra una ruta que responde 403: el navegador marca una descarga fallida (o guarda el JSON de error) sin explicar nada.
El menú además expone al usuario los nombres de informes financieros que no le corresponden.

**Corrección:** derivar la visibilidad del mismo mapa que usa el servidor: exportar `TYPE_PERMISSIONS`/`TYPE_REQUIRES_ALL_PERMISSIONS` a un módulo compartido (p. ej. `lib/reports/export-permissions.ts`), calcular en `reportes/page.tsx` los `tipo` permitidos con `can(...)` y pasarlos a `ReportsExportMenu`; filtrar `REPORT_EXPORTS`. Con la lista vacía, ocultar el botón.

**Novedad:** Nuevo.

**Origen:** AUT-04
