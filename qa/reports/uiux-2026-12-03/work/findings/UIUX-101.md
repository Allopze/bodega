# UIUX-101 — Tablas anchas que se salen del pozo a 1440 px: en Facturas «Total» y «Estado» quedan fuera de pantalla

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4271-4292._

---

#### UIUX-101 — Tablas anchas que se salen del pozo a 1440 px: en Facturas «Total» y «Estado» quedan fuera de pantalla

**Severidad:** Medium

**Regla incumplida:** Checklist «responsive overflow and clipping»; DESIGN.md § Table («primero intenta que las columnas quepan»); TB2 (sobran columnas); TB6 (en móvil, tarjeta)

**Rutas afectadas:** `/combustibles/pagos` (1403 px de tabla en 1126 px de pozo), `/combustibles/cargas` (1171 en 1126); por estructura también `/combustibles/cuadratura/sellos?vista=detalle` (13 columnas con `whitespace-nowrap`, sin `min-w`) y `/combustibles/consumo/motor-en-vacio` (11 columnas)

**Archivo y líneas:**
`app/(app)/combustibles/pagos/invoices-table.tsx:94-111` (13 `TableHead`, `min-w-[1040px]`); `app/(app)/combustibles/cargas/bitacora-table.tsx:239` (`min-w-[1000px]`); `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:46-62`; `app/(app)/combustibles/consumo/motor-en-vacio/equipment-month-table.tsx:35-49`

**Evidencia:** [ejecución] sondeo propio a 1440×900, `?periodo=2026-10`: Facturas → tabla 1403 px, contenedor 1126 px (277 px de desplazamiento horizontal); Cargas → 1171 vs 1126 px. Captura `qa/reports/uiux-2026-12-03/CMB2-pagos-nov-desktop.png`: la última columna visible es «IVA»; «Total», «Estado» y «Ver» exigen desplazar. Captura `qa/reports/uiux-2026-12-03/CMB2-sellos-det-oct-desktop.png` (Sellos › Detalle por equipo, octubre): la columna «Cadena de sellos» —lo que esa vista existe para revisar— queda cortada en el borde derecho («Cadena…»), y «Observaciones» y «Fotos» están fuera de pantalla. No hay `scrollHint` en ninguna de estas tablas (`TableRoot scrollHint` está apagado por defecto). En 390 px, Sellos › Detalle por equipo sigue siendo la tabla de 13 columnas con desplazamiento horizontal, sin `renderMobileCard` (`qa/reports/uiux-2026-12-03/CMB2-cuad-sellos-det-mobile.png`; sus enlaces de equipo miden 34×13 px).

**Impacto concreto:** en Facturas, la cifra que importa (Total a pagar) y el estado de la factura son justo lo que queda escondido, y en Sellos lo es la cadena rota; el usuario no sabe que hay más columnas porque no hay pista de desplazamiento.

**Corrección:** reducir columnas (quitar «Estado» y «Ver», fundir Proveedor+Tarjeta y Faena+Producto en una celda, TB1/TB2), mover «Total» junto a la identidad o a la primera columna numérica, y activar `scrollHint` en las que sigan siendo anchas.

**Novedad:** Nuevo

**Origen:** CMB2-20
