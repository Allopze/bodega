# UIUX-167 — Tamaños de texto literales fuera de la escala (`text-[13px]`, `text-[28px]`, `text-[1.375rem]`…)

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5977-5998._

---

#### UIUX-167 — Tamaños de texto literales fuera de la escala (`text-[13px]`, `text-[28px]`, `text-[1.375rem]`…)

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Escala tipográfica (`text-sm`=13 px, `text-xs`=12 px, `text-xl`=22 px, `text-2xl`/`text-display`=28 px); app/(app)/AGENTS.md A6

**Rutas afectadas:** `/dashboard`, `/flota/indicadores`, `/prevencion/pdtp`, `/prevencion/documentacion`, `/reportes`, `/bodega`, `/prevencion/incidentes/[id]` (RE-20), `/combustibles` y las piezas compartidas de gráficos/KPI

**Archivo y líneas:**
`components/charts/chart-frame.tsx:53`, `components/charts/debt-aging-chart.tsx:199`, `components/dashboard/board-scope.tsx:44`, `components/layout/command-palette.tsx:195`, `components/ui/kpi-card.tsx:128`, `components/ui/summary-bar-stat-cell.tsx:40`, `components/prevention/document-tile.tsx:116`, `app/(app)/flota/indicadores/gps-charts.tsx:105`, `app/(app)/bodega/bodega-sections.tsx:83`, `:96`, `app/(app)/reportes/reports-scope-controls.tsx:48`, `app/(app)/dashboard/views/resumen-view.tsx:258`, `app/(app)/dashboard/recent-activity.tsx:47`, `app/(app)/dashboard/dashboard-control-center.tsx:239`, `app/(app)/dashboard/today-block.tsx:222`, `:226`, `app/(app)/dashboard/pdtp-compliance-card.tsx:114`, `app/(app)/dashboard/dashboard-scope-controls.tsx:89`, `:113`, `app/(app)/prevencion/pdtp/pdtp-indicators-panel.tsx:99`, `:131`, `:268`, `app/(app)/prevencion/incidentes/[id]/re20/stages/investigacion/causal-diagram.tsx:127`, `:131`

**Evidencia:** [sólo estático] 24 usos en 18 archivos: `text-[13px]`×12, `text-[28px]`×4, `text-[1.375rem]`×4, `text-[12px]`×2, `text-[17px]`, `text-[15px]` (comando: `rg -o 'text-\[[0-9.]+(px|rem)\]' | grep -v 1rem`). Excluidos: `text-[1rem]` (5, a propósito para que iOS no haga zoom, `components/ui/input.tsx:31-34`).

**Impacto concreto:** el piso (11 px) y los tamaños de la escala no se pueden cambiar en un solo lugar; las cifras de KPI se declaran con tres literales distintos (`28px`, `1.375rem`, `17px`) que se desalinean con `KpiCard`/`SummaryBar` si cambia el token.

**Corrección:** `text-[13px]`→`text-sm`, `text-[12px]`→`text-xs`, `text-[15px]`→`text-base`, `text-[17px]`→`text-lg`, `text-[1.375rem]`→`text-xl`, `text-[28px]`→`text-2xl`/`text-display`; las cifras de KPI deben salir de `KpiCard numerals`/`SummaryBarStatCell`, no de un literal local (`gps-charts.tsx:105`, `pdtp-compliance-card.tsx:114`, `pdtp-indicators-panel.tsx:99,131,268`).

**Novedad:** Nuevo

**Origen:** SCN-06
