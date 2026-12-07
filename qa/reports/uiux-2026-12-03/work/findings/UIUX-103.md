# UIUX-103 — En móvil la cabecera y los filtros empujan la primera tarjeta bajo el pliegue; el ícono «¿Qué significa?» queda solo en una fila

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4317-4338._

---

#### UIUX-103 — En móvil la cabecera y los filtros empujan la primera tarjeta bajo el pliegue; el ícono «¿Qué significa?» queda solo en una fila

**Severidad:** Medium

**Regla incumplida:** A2/A3 (la página es la lista), TB6 («en vistas de faena la tarjeta es la unidad principal»), test de los 5 segundos

**Rutas afectadas:** `/combustibles/cargas`, `/combustibles/revisar`, `/combustibles/pagos` (verificadas a 390×844); misma composición en `/combustibles/pagos/estados` y `/combustibles/cuadratura/*` (cabecera con período + acciones)

**Archivo y líneas:**
`components/combustibles/fuel-header-actions.tsx:35-56` (período en su fila + acciones en `flex-wrap` + `FuelGlossaryButton` al final); `app/(app)/combustibles/cargas/cargas-workbench.tsx:92-98`; `app/(app)/combustibles/cargas/cargas-filters.tsx:289-319` (4 filtros primarios + «Más filtros» apilados a ancho completo); `app/(app)/combustibles/pagos/invoice-filters.tsx:75-156`

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cargas-mobile.png` (390×844): período (1 fila), «Agregar datos / Exportar Excel / Registrar carga» (1 fila) y el ícono «?» solo en una tercera; luego pestañas, 4 celdas de atención (2 filas), búsqueda, 3 filas de selectores y «340 cargas octubre…»: la primera tarjeta empieza en y≈716 de 844 px. `CMB2-revisar-mobile.png`: período + «?» huérfano, pestañas, segmentado en 2 filas y faena antes de la primera carga (y≈590); cada fila es una tarjeta de ~250 px con siete líneas (insignia, equipo, faena, dato, «Datos de marzo 2026», «Venció el 10 nov», «Espera 31 días») y su botón «Decidir» en una línea aparte. `CMB2-pagos-mobile.png`: período, dos filas de botones (Exportar Excel, Agregar datos, Nueva factura), pestañas, resumen, búsqueda y cuatro filtros apilados antes de la primera factura (y≈700).

**Impacto concreto:** quien revisa desde el teléfono tiene que desplazarse ~700 px antes de ver la primera carga; con 50 tarjetas por página «Por revisar» obliga a recorrer ~12.000 px.

**Corrección:** en `< sm`, «Exportar Excel» y «Agregar datos» pasan a un menú «Más acciones» (la acción primaria queda visible) y el glosario va en la misma fila que el período; los filtros tras un botón «Filtros (N)» (`FilterToolbar` ya tiene `overflowFilters`); la tarjeta de la bandeja muestra identidad + motivo + «Espera N días» y el resto en la hoja de decisión (TB6).

**Novedad:** Nuevo

**Origen:** CMB2-26
