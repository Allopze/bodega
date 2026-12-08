"use client"

import { lazyChart } from "@/components/charts/lazy-chart"
import { Skeleton } from "@/components/ui/skeleton"
import type { BillingFlowChartProps } from "@/components/charts/billing-flow-chart"

/**
 * Carga diferida de «Facturado y cobrado» en `/facturacion`.
 *
 * La página es un Server Component y recharts pesa ~168 kB: un import estático
 * lo metería en el chunk inicial de la ruta (UIUX-002 lo midió en el tablero).
 * `ssr: false` sólo se admite en un módulo cliente, de ahí este archivo aparte;
 * el esqueleto conserva la altura del gráfico (`h-56` + la leyenda) para que al
 * llegar el chunk el contenido no salte.
 *
 * `lazyChart` lo envuelve en `ChartErrorBoundary`: si recharts revienta, la
 * tarjeta dice que no se pudo dibujar y «Ver datos» sigue entregando las mismas
 * cifras; si el chunk no llegó, «Reintentar» lo vuelve a pedir (M3).
 */
function BillingFlowSkeleton() {
  return (
    <div role="status" aria-label="Cargando gráfico" className="flex h-[17.5rem] flex-col gap-3">
      <span className="sr-only">Cargando gráfico</span>
      <Skeleton className="w-full flex-1" />
      <Skeleton className="h-6 w-40" />
    </div>
  )
}

export const BillingFlowChartLazy = lazyChart<BillingFlowChartProps>(
  () => import("@/components/charts/billing-flow-chart").then((module) => module.BillingFlowChart),
  "el flujo de facturación",
  undefined,
  false,
  BillingFlowSkeleton,
)
