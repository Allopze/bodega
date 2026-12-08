"use client"

import { lazyChart } from "@/components/charts/lazy-chart"
import { Skeleton } from "@/components/ui/skeleton"
import type { LphComparisonView } from "@/lib/combustibles/control/calc/lph-comparison"
import type { IdleDailyPoint } from "./idle-daily-chart"
import type { IdleLitersPoint } from "./idle-liters-chart"
import type { IdleMonthlyPoint } from "./idle-monthly-chart"

/** Recharts pesa: se descarga solo cuando la vista de motor en vacío llega al navegador (patrón de `fuel-charts-lazy`). */
const Loading = () => <Skeleton className="h-72 w-full" />

// `lazyChart` y no `dynamic()` a secas: su «Reintentar» vuelve a pedir el chunk
// que no llegó (un `dynamic()` guarda el rechazo y relanzaba el mismo error, M3).
export const IdleMonthlyChartLazy = lazyChart<{ data: IdleMonthlyPoint[] }>(
  () => import("./idle-monthly-chart").then((m) => m.IdleMonthlyChart), "Horas por mes", undefined, false, Loading,
)

export const IdleLitersChartLazy = lazyChart<{ data: IdleLitersPoint[] }>(
  () => import("./idle-liters-chart").then((m) => m.IdleLitersChart), "Litros en vacío por mes", undefined, false, Loading,
)

export const IdleDailyChartLazy = lazyChart<{ data: IdleDailyPoint[]; ariaLabel?: string }>(
  () => import("./idle-daily-chart").then((m) => m.IdleDailyChart), "Horas por día", undefined, false, Loading,
)

/** CHART-021: telemetría contra cargas (L/h), un punto por equipo y mes. */
export const LphScatterChartLazy = lazyChart<{ view: LphComparisonView }>(
  () => import("./lph-scatter-chart").then((m) => m.LphScatterChart), "Telemetría contra cargas", undefined, false, Loading,
)
