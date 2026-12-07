# UIUX-31 — Rutas sin `loading.tsx` propio ni heredado: Facturación (9 rutas), Guías de bodega y cuatro rutas de Administración

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2368-2413._

---

#### UIUX-31 — Rutas sin `loading.tsx` propio ni heredado: Facturación (9 rutas), Guías de bodega y cuatro rutas de Administración

**Severidad:** Medium

**Regla incumplida:** DESIGN.md §Estados de UI («Carga inicial: `loading.tsx` por ruta»); Checklist «loading feedback»

· DESIGN.md «Estados de UI» (carga inicial = `loading.tsx` por ruta); app/AGENTS.md regla 1; Checklist: loading feedback

· DESIGN.md «Estados de UI» (carga inicial = `loading.tsx` por ruta); app/AGENTS.md regla 2 (el título del TopBar lo pone el `PageHeader`)

**Rutas afectadas:** `/facturacion`, `/facturacion/facturas`, `/facturacion/facturas/[id]`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/duplicados`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/sincronizacion` (también sin carga propia: `/combustibles` — resuelve con `Suspense` internos —, `/mantencion/ayuda`, `/mantencion/ir`, `/modulo-inactivo`, estáticas)

Además (ADM-33): /admin/almacenamiento, /admin/escenarios-emergencia, /admin/contenedores/[id], /admin/inventario-faena/[id] (sin `loading.tsx`); /modulo-inactivo y /[...not-found] (barra de búsqueda inerte)

Además (OPE-17): `/bodega/guias`, `/bodega/guias/[id]`, `/bodega/guias/[id]/editar`

**Archivo y líneas:**
no existe `app/(app)/facturacion/**/loading.tsx` (`find "app/(app)/facturacion" -name loading.tsx` → vacío); tampoco hereda de `app/(app)/loading.tsx` (no existe). Cadena de herencia real calculada con `node loading.mjs`.

Además (ADM-33): `find app/(app)/admin -name page.tsx` sin `loading.tsx` hermano: almacenamiento, escenarios-emergencia, contenedores/[id], inventario-faena/[id]; app/(app)/modulo-inactivo/page.tsx:22 (`Destino solicitado: {desde}` sin `safeInternalPath`) y 23-25 (un solo botón «Volver al inicio»); components/layout/top-bar.tsx:68-110 (ni `/modulo-inactivo` ni sus equivalentes están en los patrones sin búsqueda; `/forbidden` sí)

Además (OPE-17): `app/(app)/bodega/loading.tsx:5-19` (PageHeader «Bodega» + `SkeletonPage`); ausencia de `app/(app)/bodega/guias/loading.tsx`

**Evidencia:** [sólo estático] 238 páginas con UI: 205 con `loading.tsx` propio, 20 heredan del ancestro (p. ej. `/bodega/guias` → `app/(app)/bodega/loading.tsx`, `/prevencion/faenas` → `app/(app)/prevencion/loading.tsx`), 13 sin ninguno (9 de Facturación/Combustibles + 4 más). `<Suspense>` sin `fallback`: 0; `fallback={null}`: 5 (layouts y paneles auxiliares).

Evidencia adicional (ADM-33): [ejecución] /admin/almacenamiento lee tres servicios (Cloudreve, cola de documentos, ajustes) antes de pintar; sin `loading.tsx` la navegación queda en la pantalla anterior. [ejecución] /modulo-inactivo y la 404 (`/ruta-inexistente-uiux`, h1 «Recurso no encontrado») muestran el input «Filtrar en esta página...» (`topbarSearch: 1` en ambas) sin nada que filtrar; /modulo-inactivo imprime «Destino solicitado: /prevencion/miper» y sólo ofrece «Volver al inicio». Capturas: `qa/reports/uiux-2026-12-03/ADM-modulo-inactivo-desktop.png`.

Evidencia adicional (OPE-17): [ejecución] `qa/reports/uiux-2026-12-03/OPE-guias-mobile.png` (admin, 390 px, `/bodega/guias`): mientras la ruta carga la pantalla dice «Bodega» con un esqueleto de filas de stock, y el crawl propio leyó `h1 = «Bodega»` en `/bodega/guias` y en `/bodega/guias/[id]`. [estático] `find app/(app)/bodega -type d` sin `loading.tsx`: `bodega/guias`, `bodega/guias/[id]`, `bodega/guias/[id]/editar` (las otras subcarpetas de `ti/` y `flota/` sí lo tienen).

**Impacto concreto:** cada navegación dentro de Facturación (consultas pesadas de DTE/facturas) deja la pantalla anterior congelada hasta que responde el servidor; sólo se ve la barra fina de `NavigationProgress`.

También (ADM-33): sensación de pantalla colgada al entrar; en el aviso de módulo apagado el usuario ve un buscador que no hace nada y no puede volver a donde estaba (como sí ofrece `/forbidden`).

También (OPE-17): mientras carga una guía (la conexión de faena es lenta) el TopBar dice «Bodega» y el esqueleto es de la lista de stock; al llegar la página el título cambia.

**Corrección:** `app/(app)/facturacion/loading.tsx` con el esqueleto de lista (heredado por las 9 rutas) y uno específico para `facturas/[id]`.

Variante (ADM-33): `loading.tsx` con `Skeleton` en las cuatro rutas; en `modulo-inactivo` usar `safeInternalPath`/`sectionLabelFromPath` como `forbidden/page.tsx` y agregar `/^\/modulo-inactivo$/` (y la 404) a `OWN_SEARCH_PATTERNS`.

Variante (OPE-17): `loading.tsx` con `PageHeader title="Guías de despacho"` (y uno propio para el detalle).

**Novedad:** Nuevo

**Origen:** SCN-32, ADM-33, OPE-17
