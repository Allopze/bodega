# UIUX-216 — `ExportButton`: el nombre accesible no contiene el rótulo visible «Exportar Excel» (WCAG 2.5.3)

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7121-7142._

---

#### UIUX-216 — `ExportButton`: el nombre accesible no contiene el rótulo visible «Exportar Excel» (WCAG 2.5.3)

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.5.3 Label in Name; contrato del propio primitivo (`components/ui/export-button.tsx`: «debe contener el rótulo»)

**Rutas afectadas:** `/combustibles/pagos`, `/combustibles/consumo/litros` (2 botones), `/combustibles/consumo/rendimiento/[familia]`, `/combustibles/consumo/motor-en-vacio`

**Archivo y líneas:**
`app/(app)/combustibles/pagos/page.tsx:84`; `app/(app)/combustibles/consumo/litros/page.tsx:192`; `app/(app)/combustibles/consumo/litros/worksite-medium.tsx:43`; `app/(app)/combustibles/consumo/rendimiento/[familia]/page.tsx:117`; `app/(app)/combustibles/consumo/motor-en-vacio/idle-export-button.tsx:7`

**Evidencia:** `label="Exportar Excel" ariaLabel="Exportar a Excel los litros del período y la serie mensual"` (litros/page.tsx:192) y `ariaLabel="Exportar las facturas con montos a Excel"` (pagos/page.tsx:84): «Exportar Excel» no es subcadena de ninguno de los dos. En cambio Cargas (`"Exportar (N seleccionadas) a Excel"`), el tablero (`"Exportar Excel: …"`) y Tarjeta y terreno sí lo contienen.

**Impacto concreto:** quien usa control por voz dice «clic Exportar Excel» y no encuentra el botón; los lectores de pantalla anuncian otro nombre que el visible.

**Corrección:** prefijar «Exportar Excel» (p. ej. «Exportar Excel: litros del período y serie mensual») en los 5 usos y, en el primitivo, avisar en desarrollo si `ariaLabel` no incluye `label`.

**Novedad:** Nuevo

**Origen:** CMB2-08
