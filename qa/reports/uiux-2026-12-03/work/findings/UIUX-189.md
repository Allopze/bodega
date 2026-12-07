# UIUX-189 — Analítica: la barra de filtros rotula con «eyebrows» sobre los controles, las tablas de ranking cortan en 8 sin aviso y vacían sin acción, y «Alertas accionables» no enlaza a nada

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6495-6516._

---

#### UIUX-189 — Analítica: la barra de filtros rotula con «eyebrows» sobre los controles, las tablas de ranking cortan en 8 sin aviso y vacían sin acción, y «Alertas accionables» no enlaza a nada

**Severidad:** Low

**Regla incumplida:** DESIGN.md A2 («Los controles de la barra llevan el rótulo adentro o un texto vacío que se explica solo, nunca un eyebrow encima, y miden lo mismo (34 px)») · A4 (vacío con CTA real) · TB3 · AGENTS.md «ALWAYS use Field»

**Rutas afectadas:** `/analitica`

**Archivo y líneas:**
`app/(app)/analitica/analytics-filters.tsx:51,61,142` (`<span class="text-xs …">Período</span>` y `<label>` propios sobre cada `Select`; tarjeta con sombra propia para los filtros); `app/(app)/analitica/analytics-ranking-table.tsx:36` (`rows.slice(0, 8)` sin «mostrando 8 de N» ni enlace a la lista completa) y `:49` (`EmptyText` sólo texto: «Sin egresos de bodega para el período.»); `app/(app)/analitica/page.tsx:315-335` («Alertas accionables»: `alert.action` es texto plano y `entityLabel` no enlaza).

**Evidencia:** [ejecución] `shots/admin-desktop/analitica.jpg`: los cuatro filtros llevan el rótulo encima; «Rotación de bodega» y «EPP entregados» son dos cajas con una frase («Sin egresos de bodega para el período.») y ningún camino a Bodega/Entregas; «Alertas accionables» muestra «Copec S.A. · Concentra 98 % del gasto · Validar dependencia operativa…» sin un enlace a los proveedores ni a Compras.

**Impacto concreto:** la misma pantalla de filtros se ve distinta a Facturación/Combustible; quien ve 8 filas no sabe si hay más; la alerta dice qué hacer pero no lleva a hacerlo.

**Corrección:** pasar la barra a `FilterToolbar`/controles con rótulo interno (como `/facturacion/facturas`); `RankingTable` con `total` y `href` «Ver todos» + `ChartEmpty` con `ctaHref` hacia Bodega/Entregas; un `href` por alerta (proveedor → `/analitica?proveedor=…`, vehículo → ficha).

**Novedad:** Nuevo

**Origen:** ADQ-25
