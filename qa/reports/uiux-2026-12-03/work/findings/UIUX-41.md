# UIUX-41 — El opt-in `warehouse:export` se esquiva por la puerta genérica `/api/reportes/export?tipo=bodega_*`

Severidad: Medium · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2784-2808._

---

#### UIUX-41 — El opt-in `warehouse:export` se esquiva por la puerta genérica `/api/reportes/export?tipo=bodega_*`

**Severidad:** Medium

**Regla incumplida:** Prioridad: autorización; «Decisión 2026-11-16: exportar es opt-in con `warehouse:export`» (comentario de `stock/export` y `kardex/export`); mismo patrón que la corrección de `facturacion_cobranza` en esa misma ruta.

**Rutas afectadas:** `/bodega` (UI), `/reportes` (menú), `GET /api/reportes/export?tipo=bodega_valorizacion|bodega_rotacion`.

**Archivo y líneas:**
- `app/api/reportes/export/route.ts:36-37` (`["reports:view","warehouse:view_stock"]`, basta uno)
- `app/api/bodega/stock/export/route.ts:20-21` y `app/api/bodega/kardex/export/route.ts:26-27` (exigen `view_stock` **y** `warehouse:export`)
- `app/(app)/bodega/page.tsx:101,103` (la UI oculta la exportación sin `warehouse:export`)
- `lib/reports/export-module/bodega-valorizacion.ts:17-52` (existencias por faena + precio de referencia + valor)

**Evidencia:** [sólo estático] En la base de prueba los tres roles que tienen `warehouse:view_stock` (solicitante, prevencionista_faena, jefemant) ya tienen también `warehouse:export` (clon de producción), así que no se pudo demostrar la diferencia con una sesión real; el código sí la permite a cualquier titular de `view_stock` o `reports:view` sin `warehouse:export` (p. ej. un usuario al que se le revoque el opt-in).

**Impacto concreto:** quien no recibió el permiso de exportar bodega descarga igual el inventario valorizado (cantidad × precio) de las faenas de su alcance desde Reportes; revocar `warehouse:export` no tiene efecto sobre esa vía.

**Corrección:** en `TYPE_PERMISSIONS` usar `TYPE_REQUIRES_ALL_PERMISSIONS` para `bodega_valorizacion` y `bodega_rotacion` con `["warehouse:view_stock","warehouse:export"]` (como `facturacion_cobranza`) y aplicar el filtrado de AUT-04 al menú.

**Novedad:** Nuevo.

**Origen:** AUT-05
