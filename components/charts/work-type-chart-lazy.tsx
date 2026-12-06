"use client"

import { lazyChart } from "./lazy-chart"

/**
 * «Trabajos de mantención por tipo» diferido: recharts sólo se carga cuando la pantalla lo pinta
 * (ver `lazy-chart.tsx`). Lo importa el Historial, un componente de servidor, así que no depende de
 * `app/` (UI-HIS-14).
 */
export const WorkTypeChart = lazyChart(
  () => import("./work-type-chart").then((module) => module.WorkTypeChart),
  "los trabajos por tipo",
  "h-96",
  true,
)
