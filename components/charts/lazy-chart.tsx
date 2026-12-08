"use client"

import dynamic from "next/dynamic"
import * as React from "react"
import type { ComponentType } from "react"
import { ChartErrorBoundary } from "@/components/chart-error-boundary"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Carga diferida de un gráfico dentro de un `ChartSlot`.
 *
 * Recharts pesa ~168 kB y ya se coló una vez en el chunk inicial del Centro de
 * Control por un import estático (UIUX-002: 1281 kB → 816 kB al arreglarlo).
 * Por eso los tableros (Inicio y los Indicadores de Control operacional) no
 * importan ningún gráfico estáticamente: todo pasa por `next/dynamic` con
 * `ssr: false`, envuelto además en `ChartErrorBoundary` para que un gráfico que
 * reviente no tumbe la página entera.
 */

/**
 * Esqueleto sin superficie: va dentro de un `ChartSlot` (el panel pone borde,
 * fondo y radio). Conserva el `p-5` que `ChartFrame` aplica al gráfico real,
 * para que al llegar el chunk el contenido no salte de lugar.
 */
function chartSkeleton(heightClass: string, chartName: string) {
  return function ChartSkeleton() {
    return (
      // `data-chart-loading`: las pruebas esperan a que no quede ninguno antes de
      // medir celdas vacías; un skeleton todavía no sabe si su gráfico tiene datos.
      <div
        data-chart-loading=""
        role="status"
        aria-busy="true"
        className={`flex flex-col p-5 ${heightClass} board-compact:h-60! board-compact:px-4 board-compact:py-3`}
      >
        <span className="sr-only">Cargando {chartName}…</span>
        <Skeleton className="mb-3 h-3 w-40" />
        <Skeleton className="w-full flex-1" />
      </div>
    )
  }
}

const options = { ssr: false } as const

/**
 * Difiere el gráfico y lo aísla tras un error boundary con su nombre.
 *
 * `hasDataTable` sólo cuando el gráfico dibuja su tabla «Ver datos» dentro del
 * mismo chunk: si el chunk no carga, prometer la tabla sería mentir.
 *
 * `skeleton` reemplaza al esqueleto de `ChartSlot` en un gráfico que vive fuera
 * de un panel (otra superficie, otra altura): así también recibe el reintento.
 */
export function lazyChart<P extends object>(
  load: () => Promise<ComponentType<P>>,
  chartName: string,
  height = "h-64",
  hasDataTable = false,
  skeleton?: () => React.ReactElement,
): ComponentType<P> {
  const loading = skeleton ?? chartSkeleton(height, chartName)
  const makeChart = () => dynamic(load, { ...options, loading })
  // Uno solo para todas las instancias: el chunk se pide una vez. Se cambia
  // por uno nuevo cuando alguien reintenta, así la próxima que se monte (al
  // volver a la pantalla) tampoco hereda el rechazo.
  let shared = makeChart()
  return function BoundedChart(props: P) {
    const [Chart, setChart] = React.useState(() => shared)
    // `next/dynamic` es un `React.lazy`, y un `lazy` guarda la promesa
    // rechazada: si el chunk no llegó (red móvil, deploy nuevo), «Reintentar»
    // remontaba el mismo `lazy` y relanzaba el mismo error sin pedir nada
    // (revisión UI/UX 2026-12-08, M3). Uno nuevo vuelve a llamar a `load`; si el
    // módulo ya estaba cargado, `import()` lo entrega de su caché.
    const retry = React.useCallback(() => {
      const fresh = makeChart()
      shared = fresh
      setChart(() => fresh)
    }, [])
    return (
      <ChartErrorBoundary chartName={chartName} hasDataTable={hasDataTable} onRetry={retry}>
        <Chart {...props} />
      </ChartErrorBoundary>
    )
  }
}
