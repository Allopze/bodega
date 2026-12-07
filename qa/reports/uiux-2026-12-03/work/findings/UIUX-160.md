# UIUX-160 — Sólo los tableros cargan sus gráficos con `lazyChart`: 4 pantallas importan los suyos estáticamente y 9 usan `next/dynamic` crudo sin boundary (otras 5 lo agregan a mano); la guarda no lo verifica

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5806-5827._

---

#### UIUX-160 — Sólo los tableros cargan sus gráficos con `lazyChart`: 4 pantallas importan los suyos estáticamente y 9 usan `next/dynamic` crudo sin boundary (otras 5 lo agregan a mano); la guarda no lo verifica

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Excepción de los tableros («`lazyChart` para todo gráfico de Recharts»); components/AGENTS.md («a recharts chart loaded statically → use `lazyChart`»); app/(app)/AGENTS.md (estado de error de gráficos, A4)

**Rutas afectadas:** estáticos: `/mantencion/panel` (Correctivo), `/prevencion/inspecciones`, `/prevencion/ppa`, `/combustibles/cuadratura/sellos`. `dynamic` crudo y sin `ChartErrorBoundary`: `/bodega` (saldo), `/compras/dte`, `/combustibles/cuadratura/estanques`, `/combustibles/revisar` (`CaseWeeksChart`), `/combustibles/pagos` (`invoice-charts`), `/combustibles/consumo/litros` (planilla y, salvo «Evolución mensual», tarjetas), `/ti`, `/prevencion/pdtp`, `/prevencion/indicadores-material-ambiental`

**Archivo y líneas:**
components/mantencion/panel/looker/corrective-panel.tsx:1,161,202 (`BarRankingChart` estático, existiendo `BarRankingChartLazy`); app/(app)/prevencion/inspecciones/inspection-trend-section.tsx:3,90,104 y app/(app)/prevencion/ppa/ppa-charts-section.tsx:3,51 (`MonthlyTrendChart` estático; no existe una versión lazy); app/(app)/combustibles/cuadratura/sellos/page.tsx:35,122,126 (`TaeGroupChart`, cliente con recharts, importado por la página); `dynamic` crudo: app/(app)/ti/ti-charts.tsx:12, app/(app)/prevencion/indicadores-material-ambiental/material-environmental-dashboard.tsx:12, components/combustibles/inbox/case-weeks-chart-lazy.tsx:3,11, app/(app)/combustibles/fuel-charts-lazy.ts:3,16,21, y los módulos `stock-balance-chart-lazy.tsx`, `reconciliation-charts-lazy.tsx`, `tank-level-chart-lazy.tsx`, `pdtp-dashboard-charts-lazy.tsx`, `operations-charts-lazy.tsx`, `consumption-charts-lazy.tsx`

**Evidencia:** [sólo estático] `grep -rl "next/dynamic" app components | xargs grep -l Chart` → 18 archivos, 17 de ellos módulos de gráficos que no usan `lazyChart`; `grep -rln ChartErrorBoundary app components` → sólo `lazy-chart.tsx` y, a mano, `analitica/page.tsx:231`, `facturacion/billing-flow-lazy.tsx`, `cards-analysis.tsx:94` (un solo gráfico), los gráficos de Consumo/Motor en vacío y `flota/[id]/combustible`. Cada sitio decide por su cuenta: el mismo tipo de gráfico tiene boundary en una pantalla y no en la vecina. Los cuatro estáticos arrastran recharts (~168 kB, UIUX-002) al paquete inicial de su página. Donde falta el boundary, un fallo de render reemplaza la página entera (`error.tsx`, que sí reporta a Sentry). `components/__tests__/chart-guard.test.ts` no tiene una regla de importación.

**Impacto concreto:** en esas nueve pantallas un gráfico con datos de forma inesperada deja a la persona con «Algo salió mal» en lugar de un recuadro «No se pudo dibujar» y el resto del tablero; en los cuatro estáticos, además, más JS en pantallas de terreno.

**Corrección:** crear `MonthlyTrendChartLazy` y usar `BarRankingChartLazy` en `corrective-panel.tsx`; migrar los módulos `*-lazy` a `lazyChart(load, nombre, alto)` (mantiene `ssr: false` y suma boundary y esqueleto con alto) y quitar los `ChartErrorBoundary` manuales; agregar a `chart-guard.test.ts` la regla 5: «un `.tsx` que importa un valor de un archivo que importa recharts debe importarlo desde un módulo cuyo export salga de `lazyChart`» (grafo de importación sobre `git ls-files`).

**Novedad:** Nuevo

**Origen:** GRF-13
