# UIUX-55 — Trece gráficos son `role="img"` con un `<svg tabindex="0" role="application">` adentro: control anidado que la guarda de gráficos no ve

Severidad: Medium · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3176-3202._

---

#### UIUX-55 — Trece gráficos son `role="img"` con un `<svg tabindex="0" role="application">` adentro: control anidado que la guarda de gráficos no ve

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos › Drill-down («Nunca un enlace dentro de `role="img"` (axe `nested-interactive`)»); app/AGENTS.md regla 7 («la accesibilidad de los gráficos no se relaja»); WCAG 2.2 4.1.2 y 2.4.3

**Rutas afectadas:** por importación (`grep` de importadores; los gráficos de estas rutas estaban vacíos en el rastreo, así que axe no los vio): `/mantencion/panel` (Correctivo: `MonthlyWorkChart`, `HoursRecordsComboChart` y el ranking sin enlaces; Preventivo: `MonthlyComplianceChart`; «Reporte de equipos»), `/combustibles` (Panel) y `/combustibles/consumo/{rendimiento,litros,motor-en-vacio}`, `/flota/[id]/combustible`, y todo `BarRankingChart` sin `href` (`/flota/indicadores`, `/combustibles`, `/mantencion/panel`)

**Archivo y líneas:**
components/charts/bar-ranking-chart.tsx:155,158 (rama sin enlaces); components/charts/monthly-work-chart.tsx:49-50; components/charts/monthly-compliance-chart.tsx:53-54; components/charts/hours-records-combo-chart.tsx:62-65; app/(app)/mantencion/panel/reporte-equipos-charts.tsx:155-158; app/(app)/combustibles/consumo/_components/charts/idle-daily-chart.tsx:25-26, idle-liters-chart.tsx:24-25, idle-monthly-chart.tsx:23-24, overview-meter-chart.tsx:51-52, overview-monthly-chart.tsx:54-57, overview-ranking-chart.tsx:54-57, performance-dispersion-chart.tsx:43-44; app/(app)/flota/[id]/combustible/equipment-performance-chart.tsx:42-45

**Evidencia:** [sólo estático] Recharts 3.9 dibuja la capa de accesibilidad por defecto: `node_modules/recharts/es6/container/RootSurface.js:45` pone `tabIndex = hasAccessibilityLayer ? 0 : undefined` y `:50` `role = hasAccessibilityLayer ? 'application' : undefined`, y `state/rootPropsSlice.js:9` / `chart/CartesianChart.js:24` fijan `accessibilityLayer: true`. En los 13 puntos citados el `ChartContainer` lleva `role="img"` y el gráfico de adentro no pasa `accessibilityLayer={false}`:
```
<ChartContainer config={config} className="aspect-auto w-full" style={{ height }} role="img" aria-label={...}>   // monthly-work-chart.tsx:49
  <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>                                   // :50, sin accessibilityLayer={false}
```
El propio repositorio ya conoce y corrigió el defecto con la misma receta en seis archivos (`app/(app)/flota/[id]/combustible/equipment-liters-chart.tsx:45-50`: «esa capa pone un foco (`tabindex="0"`, `role="application"`) dentro de la imagen, y los hijos de una imagen no pueden ser interactivos (axe: `nested-interactive`)»; también `meter-rate-chart.tsx`, `lph-scatter-chart.tsx`, `tank-level-chart.tsx`, `evolution-by-vehicle-chart.tsx`, `ti-charts-inner.tsx`). `grep -n accessibilityLayer components/__tests__/chart-guard.test.ts components/__tests__/chart-guard-helpers.ts` → vacío: la guarda exige nombre, movimiento y densidad, pero no esto.

**Impacto concreto:** quien navega con teclado cae en un tope de tabulación por gráfico (un `application` sin nombre propio dentro de una imagen que ya tiene nombre) y el lector de pantalla trata los hijos de la imagen como presentacionales, de modo que el foco queda en un elemento que anuncia otra cosa; axe debería marcarlo como `nested-interactive` (así lo documenta el propio repositorio en `equipment-liters-chart.tsx:45-50`; no se verificó con axe porque estos gráficos estaban vacíos en el rastreo). Un tablero de 8 gráficos suma 8 paradas de Tab inútiles antes de llegar a «Ver datos».

**Corrección:** en `components/ui/chart.tsx` hacer que `ChartContainer`, cuando recibe `role="img"`, clone su hijo recharts con `accessibilityLayer={false}` (o exponer una prop `image` que lo haga), de modo que ningún gráfico nuevo vuelva a caer; mientras tanto añadir `accessibilityLayer={false}` en los 13 sitios. Agregar la regla 5 a `chart-guard.test.ts`: «si un ancestro del `*Chart` declara `role="img"`, el `*Chart` trae `accessibilityLayer={false}`» (mismo AST que la regla 2).

**Novedad:** Nuevo

**Origen:** GRF-01
