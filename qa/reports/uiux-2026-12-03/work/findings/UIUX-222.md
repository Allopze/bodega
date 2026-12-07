# UIUX-222 — «Exportar Excel» queda activo con la lista vacía en Cargas, Facturas y Tarjeta y terreno, pero Litros y Rendimiento lo condicionan a tener datos

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7260-7281._

---

#### UIUX-222 — «Exportar Excel» queda activo con la lista vacía en Cargas, Facturas y Tarjeta y terreno, pero Litros y Rendimiento lo condicionan a tener datos

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Exportar / consistencia de `ExportButton` (mismo criterio en todo el módulo)

**Rutas afectadas:** `/combustibles/cargas`, `/combustibles/pagos`, `/combustibles/cuadratura/tarjeta-y-terreno`, `/combustibles/cuadratura/sellos` (ver CMB2-16)

**Archivo y líneas:**
`app/(app)/combustibles/cargas/export-button.tsx:32`; `app/(app)/combustibles/pagos/page.tsx:83-85`; `app/(app)/combustibles/cuadratura/tarjeta-y-terreno/page.tsx:76`; contraste: `app/(app)/combustibles/consumo/litros/page.tsx:192` (`loads.loadCount > 0`) y `app/(app)/combustibles/consumo/rendimiento/[familia]/page.tsx:117` (`anyLoads.data !== false`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cargas-desktop.png` (diciembre sin cargas): «Exportar Excel» habilitado junto a «Aún no hay cargas diciembre»; `CMB2-pagos-desktop.png`: ídem con «No hay facturas diciembre». El tablero (`BoardExportButton`) en cambio se deshabilita con `title="Ningún gráfico de la pantalla tiene datos que exportar"`.

**Impacto concreto:** el primer día de cada mes se puede bajar un libro vacío; el comportamiento cambia de una pantalla a otra del mismo módulo.

**Corrección:** un criterio único en el primitivo (`ExportButton disabled` + `title` cuando `rows === 0`), igual que `BoardExportButton`.

**Novedad:** Nuevo

**Origen:** CMB2-22
