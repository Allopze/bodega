# UIUX-173 — Botón «Nuevo tipo» como barra de herramientas inline sobre la tabla

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6120-6143._

---

#### UIUX-173 — Botón «Nuevo tipo» como barra de herramientas inline sobre la tabla

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`)

**Rutas afectadas:** `/admin/flota-catalogos/tipos-equipo`

**Archivo y líneas:**
`app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:31` (`<div className="mb-3 flex justify-end"><Button size="sm" onClick={create}>Nuevo tipo`); la página (`…/tipos-equipo/page.tsx:34`) pasa `PageHeader` sin `actions`

**Evidencia:** [sólo estático] Escaneo AST de botones «Nuevo/Crear/Agregar/Importar/Exportar» fuera de `PageHeader actions` y de diálogos: el resto son disparadores de `Sheet/Dialog` ubicados en `*-actions.tsx` que la página inyecta en `actions`.

**Impacto concreto:** la creación de un tipo de equipo se hace desde una fila suelta que se va con el scroll; las otras 3 páginas de `flota-catalogos` sí usan el encabezado.

**Corrección:** mover el botón a `PageHeader actions` (elevando el estado `open` al componente que renderiza `PageHeader`, que aquí ya lo contiene).

**Novedad:** Nuevo

Resultados limpios del escaneo 5 (sin hallazgo): de 291 `page.tsx` de `app/(app)`, 53 son sólo `redirect()/notFound()`; las 238 restantes llegan a `PageHeader` y a `PageContainer` (directo o por un componente importado, profundidad ≤ 3): 0 sin cabecera, 0 sin contenedor. `<main>` anidado: 0. Wrapper con `p-*`/`py-*` alrededor de `PageContainer`: 0. `<h1>` propio: sólo `/forbidden`, `/compras/[id]` (OC eliminada) y `NotFoundPanel` (pantallas de estado, documentado en `forbidden/page.tsx:12-17`). Ancho de `PageContainer`: `workbench` 50, `form` 34, `wide` 19.

**Origen:** SCN-29
