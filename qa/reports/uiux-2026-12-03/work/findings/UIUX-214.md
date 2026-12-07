# UIUX-214 — Pagos: botón «Ver» en cada fila y tarjetas móviles con 5–6 datos (TB4/TB6)

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7075-7096._

---

#### UIUX-214 — Pagos: botón «Ver» en cada fila y tarjetas móviles con 5–6 datos (TB4/TB6)

**Severidad:** Low

**Regla incumplida:** TB4 («el detalle se abre con clic en la fila o en la identidad, no con un botón «Ver»»), TB6 (tarjeta = identidad + señal + a lo más dos datos)

**Rutas afectadas:** `/combustibles/pagos`, `/combustibles/pagos/estados`, `/combustibles/cargas` (móvil)

**Archivo y líneas:**
`app/(app)/combustibles/pagos/invoices-table.tsx:70-87` (6 campos + botón primario «Ver factura» por tarjeta), `:142-148` (botón «Ver» por fila); `app/(app)/combustibles/pagos/estados/statements-table.tsx:168-173` (botón «Ver»), `:196-205` (5 datos en la tarjeta); `app/(app)/combustibles/cargas/bitacora-table.tsx:294-297` (4 campos + «Abrir»)

**Evidencia:** [ejecución + estático] `qa/reports/uiux-2026-12-03/CMB2-pagos-estados-mobile.png`: cada estado de cuenta es una tarjeta con 5 datos (Litros, Total, Pagado, Por pagar, Vence) y un botón primario «Ver estado de cuenta» ancho; en Facturas (`CMB2-pagos-mobile.png`) son 6 datos. La identidad de la factura (`VehicleIdentity`) no lleva `href` y el número de factura tampoco es enlace: la única entrada al detalle es el botón. En móvil cada tarjeta de Facturas es un botón primario ancho «Ver factura N°…» repetido 25 veces en la página.

**Impacto concreto:** en una lista de 25-50 filas el botón «Ver» (ghost) repetido compite con la señal real (estado, anulada); en el teléfono la tarjeta pasa de una pantalla.

**Corrección:** pasar `href` a `VehicleIdentity` / hacer el N.º de factura el enlace y quitar los «Ver»; en `renderMobileCard` dejar identidad, estado y Total + N.º de factura; el desglose Neto/IEC/IVA/litros queda en el detalle.

**Novedad:** Nuevo

**Origen:** CMB2-06
