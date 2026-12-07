# UIUX-37 — Gráficos sin alternativa en datos («Ver datos»): seis del Inicio, dos de PDTP, los de Sellos y ~15 de Combustibles; `ChartFrame` no tiene prop `data`

Severidad: Medium · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2646-2683._

---

#### UIUX-37 — Gráficos sin alternativa en datos («Ver datos»): seis del Inicio, dos de PDTP, los de Sellos y ~15 de Combustibles; `ChartFrame` no tiene prop `data`

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos › Reglas («Cada gráfico tiene nombre accesible y una alternativa en datos»); WCAG 2.2 1.1.1 y 1.4.1 (el estado del PDTP sólo por color)

· DESIGN.md § Gráficos («Cada gráfico tiene nombre accesible y una alternativa en datos»; `ChartSection`/`ChartDataTable`)

**Rutas afectadas:** `/dashboard` (Resumen y Adquisiciones: `OperationalTrendChart`; Flota: `FuelConsumptionChart`; Finanzas: `BillingFlowChart`; Prevención: `SstTrendChart`, `SstAccidentChart`, `MaterialEnvironmentalChart`), `/prevencion/pdtp`, `/combustibles/cuadratura/sellos`

Además (CMB2-28): `/combustibles/pagos` (bloque «Gráficos de facturación»), `/combustibles/consumo/litros?seccion=tarjetas`, `/combustibles/consumo/litros?seccion=planilla` (incluido su «Gasto por faena y por proveedor»)

**Archivo y líneas:**
app/(app)/dashboard/charts/trend-charts.tsx:149,169; app/(app)/dashboard/charts/sst-charts.tsx:151,246,319; app/(app)/dashboard/charts/fleet-charts.tsx:144; app/(app)/dashboard/sections/finance-section.tsx:358; components/charts/chart-frame.tsx:16-48 (`ChartFrame` no tiene prop `data`); app/(app)/prevencion/pdtp/pdtp-dashboard-charts.tsx:58,61; app/(app)/combustibles/cuadratura/sellos/group-chart.tsx:30 y sellos/page.tsx:122,126

Además (CMB2-28): `app/(app)/combustibles/pagos/invoice-charts.tsx:45`, `:49`, `:55`, `:59`; `app/(app)/combustibles/consumo/litros/cards-analysis.tsx:95`, `:97`, `:105`, `:119`, `:123`, `:138`, `:147`, `:152`, `:157`, `:162`; `app/(app)/combustibles/consumo/litros/planilla-analysis.tsx:46`, `:57`, `:70`, `:75`; implementaciones: `app/(app)/combustibles/consumption-charts.tsx`, `fuel-charts.tsx`, `scatter-charts.tsx`, `operations-category-chart.tsx`, `worksite-equipment-heatmap.tsx`

**Evidencia:** [ejecución + estático] `grep -rn "ChartDataTable\|Ver datos\|<table" app/(app)/dashboard/charts components/charts/billing-flow-chart.tsx` → sólo comentarios; `shots/admin-desktop/dashboard.jpg`: «Tendencia operativa» (Solicitudes/OC/Recepciones, 6 meses) no trae «Ver datos» y la leyenda sólo muestra cifras cuando se apunta un mes. El nombre accesible existe pero es sólo el título («Tendencia operativa», «Consumo de combustibles»), sin una cifra. El PDTP además codifica el estado por color sin leyenda ni cifra visible:
```
<Cell key={entry.name} fill={entry.percent === null ? "var(--color-border)" : entry.percent >= 80 ? "var(--color-success)" : entry.percent >= 50 ? "var(--color-warning-ink)" : "var(--color-danger)"} />   // pdtp-dashboard-charts.tsx:61
```
(la cifra sale sólo en el tooltip). `sellos/group-chart.tsx:30` pone `aria-label` en un `<div>` sin rol (lo ignoran los lectores). `chart-guard.test.ts` no tiene regla «un gráfico trae `ChartDataTable` o `ChartSection`» (CMB2-28 ya pidió agregarla). Las dos tiras `StatusShareBar`/`CompositionDonutChart` del Inicio sí dicen sus cifras en su leyenda y no entran aquí; `TiCharts` y los tres tableros de Control operacional sí traen «Ver datos».

Evidencia adicional (CMB2-28): [sólo estático] `grep -n "ChartDataTable|ChartSection|Ver datos"` en `consumption-charts.tsx`, `fuel-charts.tsx`, `scatter-charts.tsx`, `operations-category-chart.tsx` y `worksite-equipment-heatmap.tsx` no devuelve ninguna coincidencia; sólo «Evolución por equipo» (`cards-analysis.tsx:132`) trae `ChartDataTable`. Los gráficos de Panel, Rendimiento mensual, Motor en vacío, Estanques y Casos por semana sí la traen. El nombre accesible existe (títulos/`aria-label` en la raíz) pero un lector de pantalla recibe «Ranking de patentes por cantidad» sin ninguna cifra; sólo bajo 360 px los rankings pasan a `RankedList` (`DenseChart`). Además `consumption-charts.tsx:109`, `:170`, `:249`, `:325` ponen `aria-label` en un `<div>` sin rol (lo ignoran los lectores de pantalla; el nombre real sale del `title` del gráfico).

**Impacto concreto:** la pantalla de entrada de toda la plataforma (y la de gerencia) tiene seis series que un lector de pantalla recibe como «Tendencia operativa» sin ninguna cifra, y que nadie puede copiar o exportar a Excel; en el PDTP, quien no distingue verde de rojo no puede saber qué faena está bajo 50 % sin apuntar con el ratón.

También (CMB2-28): quien no ve el dibujo (lector de pantalla) o necesita copiar una cifra no tiene tabla ni Excel; son justamente los análisis que usa Control de gestión para decidir sobre patentes.

**Corrección:** en `chart-frame.tsx` aceptar `data?: { caption?; headers; rows; excel? }` y pintar `ChartDataTable` dentro del marco (así lo resuelven una vez los tableros que usan `ChartFrame`), pasar `data` en los seis gráficos del Inicio (los datos ya están en `data`/`points`), añadir a las barras del PDTP una leyenda de bandas y la cifra al final de cada barra (como `BarRankingChart`), y agregar la regla a la guarda (sobre el AST: un `*Chart` dentro de `ChartFrame` exige `data=` o un `ChartDataTable` hermano).

Variante (CMB2-28): envolver cada uno con `ChartFrame`/`ChartSection` o añadir `<ChartDataTable … excel={excel} />` bajo el gráfico (como hace `evolutionTable`), y quitar los `aria-label` huérfanos de los `<div>`; en la guarda `chart-guard.test.ts` agregar la regla «un gráfico trae `ChartDataTable` o `ChartSection`».

**Novedad:** Nuevo

**Origen:** GRF-03, CMB2-28
