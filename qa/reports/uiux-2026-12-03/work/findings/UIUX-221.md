# UIUX-221 — Panel: «Sin datos del proveedor» se dice en la tira de cifras y en el aviso de cobertura a la vez (CoverageNotice debe ser la única representación)

Severidad: Low · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7237-7258._

---

#### UIUX-221 — Panel: «Sin datos del proveedor» se dice en la tira de cifras y en el aviso de cobertura a la vez (CoverageNotice debe ser la única representación)

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Aviso de cobertura de datos («es el único lugar de una pantalla que dice “sin datos del proveedor”: no se repite… en el detalle de un tile ni en una nota al pie»), A5

**Rutas afectadas:** `/combustibles` (sección «Consumo»)

**Archivo y líneas:**
`app/(app)/combustibles/_indicadores/consumo-section.tsx:199-201` (celda «Costo del libro de Copec» con `value: "Sin datos del proveedor en este período"`) y `:236` (`<CoverageNotice …/>` de la misma sección); `app/(app)/combustibles/_indicadores/indicators-charts.tsx:92`, `:123` (titular y pie del tooltip repiten «sin datos del proveedor»)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-panel-desktop.png`: la tira dice «Costo del libro de Copec · Sin datos del proveedor en este período» y la línea inmediata inferior del aviso de cobertura dice «Sin datos del proveedor en dic-2026: los litros y el costo del libro de Copec no incluyen ese mes. Ver cobertura de las fuentes». El gráfico de costo marca además el mes vacío en su titular al apuntarlo.

**Impacto concreto:** la misma salvedad tres veces en 60 px de alto; el aviso pierde su función de «una sola frase, una sola redacción» y la tira queda ocupada por un mensaje en vez de una cifra.

**Corrección:** cuando `cost.amount === null` por hueco de proveedor, omitir la celda de costo de la tira (el aviso ya lo nombra) y dejar el texto del titular/tooltip como marca del hueco («—»), como indica DESIGN.md («el gráfico marca el hueco; el aviso lo nombra»).

**Novedad:** Nuevo

**Origen:** CMB2-19
