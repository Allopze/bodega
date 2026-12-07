# UIUX-08 — Los enlaces «OC emitidas» del tablero, Analítica y Reportes aterrizan en una bandeja de Compras que no contiene esas OC

Severidad: High · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 927-950._

---

#### UIUX-08 — Los enlaces «OC emitidas» del tablero, Analítica y Reportes aterrizan en una bandeja de Compras que no contiene esas OC

**Severidad:** High

**Regla incumplida:** A1 (cada tile lleva a su subconjunto, no al total) · DESIGN.md «Drill-down» («El gráfico cuenta lo mismo que lista la tabla») · Checklist: KPI count and actionability

**Rutas afectadas:** `/analitica`, `/dashboard` (vistas Resumen, Adquisiciones y Finanzas), `/reportes`, destino `/compras`

**Archivo y líneas:**
`app/(app)/compras/list-scope.ts:33-38` (la bandeja sólo admite `draft`/`cancelled`, o `COMPLETED_RECEIPT_ORDER_STATUSES` con `factura=pendiente`); enlaces: `app/(app)/analitica/page.tsx:164,174` (tiles «Gasto total» y «Órdenes de compra» → `/compras` sin período), `app/(app)/analitica/page.tsx:96-101` (Pareto → `/compras?desde&hasta&proveedor`), `app/(app)/dashboard/sections/finance-section.tsx:293-300` (ranking de proveedores) y `:314` (ranking de faenas → `/compras?faena=`), `app/(app)/dashboard/sections/acquisitions-section.tsx:81` (tile «OC emitidas» → `/compras`), `app/(app)/dashboard/views/resumen-view.tsx:344,477` (`periodWindowHref(…, "/compras")`), `app/(app)/reportes/page.tsx:191` (tile «OC emitidas»).

**Evidencia:** [ejecución] En la base de auditoría las OC emitidas del período son `closed` (OC-2026-9082, 0058, 0061: son las 3 que cuenta Analítica). Con `proveedor=mock-mant-sup-2` (Hidráulica Concepción, $960.413 en el Pareto) `/compras?desde=2026-11-04&hasta=2026-12-03&proveedor=mock-mant-sup-2` responde «Sin solicitudes por comprar … No hay órdenes que coincidan con los filtros aplicados» en las dos secciones. Sin proveedor, `/compras?desde=2026-11-04&hasta=2026-12-03` lista dos OC **anuladas** (0062, 0059) —que la cifra no cuenta— y ninguna de las 3 emitidas. Captura: `qa/reports/uiux-2026-12-03/ADQ-01-compras-drilldown-desktop.png`. El comentario de `finance-section.tsx:291` afirma que «la lista reproduce exactamente el período que suma el ranking»; no es así.

**Impacto concreto:** quien mira «OC emitidas: 3 · $1.073.106» y hace clic para ver cuáles son llega a una lista vacía (o a otra población) y concluye que la cifra está mal o que perdió datos; el camino para auditar el gasto desde el tablero está roto en 6 puntos de entrada. La cifra y la lista dicen cosas distintas.

**Corrección:** en la capa de destino, no en cada tile: que `/compras` reconozca el parámetro de período/proveedor/faena con una vista «Emitidas en el período» (p. ej. `?estado=emitidas`, tab propia con las OC `sent…closed` emitidas en la ventana, `issuedOrderPredicate`) o que los 6 enlaces apunten a la lista que sí contiene esas OC (`/recepcion?estado=<todas>` con `proveedor`/`faena`, o el detalle `/compras/[id]` cuando hay una sola). Añadir un test que asegure que el recuento del tile y el de la lista destino coinciden.

**Novedad:** Nuevo

**Verificación del agente principal:** Verificado por el agente principal: `app/(app)/compras/list-scope.ts:33-38` limita la bandeja a `draft`/`cancelled` (o facturación pendiente).

**Origen:** ADQ-01
