# UIUX-196 — Kardex y Documentos muestran las cantidades sin formato es-CL: «-0.06» y «201.94» junto a «201,94» de Stock

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6656-6677._

---

#### UIUX-196 — Kardex y Documentos muestran las cantidades sin formato es-CL: «-0.06» y «201.94» junto a «201,94» de Stock

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Tipografía» (cifras formateadas es-CL con `formatQty`); consistencia entre vistas de una misma pantalla

**Rutas afectadas:** `/bodega?vista=kardex`, `/bodega/documentos`

**Archivo y líneas:**
`app/(app)/bodega/kardex-table.tsx:171,176-179` (`{m.quantity > 0 ? "+" : ""}{m.quantity}`, `{m.stockBefore} →`, `{m.stockAfter}`) y 220,230 (tarjeta móvil); `app/(app)/bodega/documentos/documents-table.tsx:108,145,187` (`${doc.quantity}`, `{item.difference}`)

**Evidencia:** [BD+estático] hay movimientos con decimales reales (`inventory_movements`: cantidad -0.06, saldo 201.94, tipo `egreso_entrega`); `stock-table.tsx:630` y `guias/[id]/page.tsx:277` usan `formatQty` (coma decimal, separador de miles). Captura `OPE-kardex-desktop.png` (si se generó; ver cobertura).

**Impacto concreto:** la misma cifra se lee «201,94» en Stock y «201.94» en Movimientos; sin miles (`1234.5`) y con ruido de coma flotante posible (`0.30000000000000004`) porque el valor se imprime tal cual.

**Corrección:** pasar cantidad, saldo y diferencia por `formatQty` (con signo explícito) en las cuatro celdas/tarjetas.

**Novedad:** Nuevo

**Origen:** OPE-09
