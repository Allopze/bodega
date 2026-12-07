# UIUX-56 — `ChartErrorBoundary` se traga el fallo (no llega a Sentry), no ofrece reintento y promete una tabla que a veces no existe; el esqueleto de carga no se anuncia

Severidad: Medium · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3204-3228._

---

#### UIUX-56 — `ChartErrorBoundary` se traga el fallo (no llega a Sentry), no ofrece reintento y promete una tabla que a veces no existe; el esqueleto de carga no se anuncia

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Estados de UI («Error: causa + reintentar»; A4); WCAG 2.2 4.1.3 Mensajes de estado; Prioridad: integridad/operación (un fallo de render invisible para el equipo)

**Rutas afectadas:** todo gráfico cargado con `lazyChart` (los únicos que pasan por `ChartErrorBoundary`; el resto ver GRF-13) — `/dashboard` (8 gráficos), `/mantencion/panel` (Indicadores y Reporte de equipos, `HoursRecordsComboChartLazy`, `MonthlyWorkChartLazy`, `MonthlyComplianceChartLazy`, `BarRankingChartLazy`), `/flota/indicadores`, `/combustibles` (Panel), `/mantencion/historial` (`WorkTypeChart`)

**Archivo y líneas:**
components/chart-error-boundary.tsx:17-41 (sólo `getDerivedStateFromError`; sin `componentDidCatch` ni `reportBoundaryError`), :33 («Los datos siguen disponibles en la tabla»), :30 (`<div>` sin `role="alert"`, sin botón); components/charts/lazy-chart.tsx:24-34 (esqueleto sin `role="status"`/`aria-busy`), :48; lib/observability/sentry-client.ts:52-60; components/charts/stacked-buckets-chart.tsx:154,218 (la tabla «Ver datos» vive dentro del mismo chunk)

**Evidencia:** [sólo estático] `grep -c "reportBoundaryError\|componentDidCatch" components/chart-error-boundary.tsx` → `0`. `sentry-client.ts:52-54` explica el porqué: «React 19 no lo propaga a `window.onerror`, así que sin esto un fallo de render en el navegador nunca llega a Sentry», y `app/(app)/error.tsx`, `pendientes/error.tsx`, `solicitudes/[id]/error.tsx`, `(mecanico)/error.tsx` y `global-error.tsx` sí lo llaman. El mensaje de la línea 33 es falso cuando el gráfico trae su propia tabla dentro del chunk que falló (`WorkTypeChart`, `work-type-chart-lazy.tsx` → `StackedBucketsChart:218`) y cuando no existe tabla alguna (los seis gráficos de serie de `/dashboard`, ver GRF-03).
```
No se pudo dibujar {this.props.chartName ?? "este gráfico"}. Los datos siguen disponibles en la tabla.   // chart-error-boundary.tsx:33
```

**Impacto concreto:** un gráfico que revienta (datos con forma inesperada, chunk que no carga en una red de faena) desaparece del tablero sin que el equipo reciba nada, mientras el usuario lee «los datos siguen disponibles en la tabla» y no hay tabla ni forma de reintentar; el esqueleto de 192–400 px que lo precedía tampoco se anunció a un lector de pantalla.

**Corrección:** en `chart-error-boundary.tsx` añadir `componentDidCatch(error) { reportBoundaryError(error) }`, `role="alert"` en el contenedor, un botón «Reintentar» que haga `setState({ hasError: false })` (re-monta el chunk) y quitar la promesa de la tabla salvo que `lazyChart` reciba `hasDataTable`; en `chartSkeleton` agregar `role="status" aria-busy="true"` con texto `sr-only` «Cargando {chartName}…».

**Novedad:** Nuevo

**Origen:** GRF-02
