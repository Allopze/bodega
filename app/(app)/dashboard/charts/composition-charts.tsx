"use client"

import * as React from "react"
import {
  Cell,
  Label,
  Pie,
  PieChart,
} from "recharts"
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "@/components/ui/chart"
import {
  ChartTooltipCard,
  useChartMotion,
  useTooltipProps,
} from "@/components/ui/chart-interactions"
import { formatCLP, formatQty } from "@/lib/utils"
import { CHART_COLORS, CHART_SERIES } from "@/lib/chart-palette"
import { ChartFrame, ChartHeadlineValue } from "./chart-frame"
import { InteractiveLegend, useSeriesFocus, type LegendEntry } from "./chart-parts"


// ── 9. Dona de composición ───────────────────────────────────────────────────

export interface CompositionSlice {
  key: string
  label: string
  value: number
  /**
   * Color estable de la categoría. Un estado (`vigente`, `vencido`) lo declara
   * con los semánticos; sin él la categoría toma un tono de `CHART_SERIES`
   * fijado por su **clave**, no por su tamaño: el mismo estado no puede cambiar
   * de color según cuántos documentos haya hoy.
   */
  color?: string
}

/** Tope de arcos de una dona: de la sexta categoría en adelante va «Otros» en `reference`. */
const MAX_COMPOSITION_SLICES = 6

/**
 * Dona para **composición de un total** (gasto por módulo, estados
 * documentales): responde "de qué está hecho" mejor que una barra, porque el
 * total va al centro y cada arco se lee como parte de él.
 *
 * Sólo para composición. Para comparar magnitudes entre categorías la barra
 * sigue ganando —los ángulos se comparan peor que las longitudes—, y por eso el
 * ranking por faena o por producto no usa esto.
 */
export function CompositionDonutChart({ data, title, description, totalLabel, format = "count" }: {
  data: CompositionSlice[]
  title: string
  description: string
  totalLabel: string
  /**
   * Discriminador y **no** una función: este componente lo instancia un Server
   * Component, y las funciones no cruzan la frontera RSC — pasar `formatCLP`
   * directo tiraba la página entera al `error.tsx` del dashboard.
   */
  format?: "count" | "clp"
}) {
  /*
   * Se fusionan las porciones que comparten etiqueta antes de dibujar.
   *
   * `spendByModule` mapea varios módulos a "Otros", así que la leyenda mostraba
   * **"Otros" dos veces** con dos colores: dos porciones indistinguibles entre
   * sí. Lo detectó la pasada visual; ningún test lo veía.
   */
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null)
  const motion = useChartMotion()
  const tooltip = useTooltipProps()
  const focus = useSeriesFocus()
  const slices = React.useMemo(() => {
    const merged = new Map<string, CompositionSlice>()
    for (const slice of data) {
      if (slice.value <= 0) continue
      const current = merged.get(slice.label)
      if (current) current.value += slice.value
      else merged.set(slice.label, { ...slice })
    }
    const ordered = [...merged.values()].sort((left, right) => right.value - left.value)
    // El color de una categoría no puede depender de su posición en el ranking: se
    // asigna por clave ordenada, así el mismo estado sale del mismo tono todos los días.
    const byKey = [...ordered].sort((left, right) => left.key.localeCompare(right.key))
    const palette = new Map(byKey.map((slice, index) => [slice.key, CHART_SERIES[index % CHART_SERIES.length]]))
    const colored = ordered.map((slice) => ({ ...slice, color: slice.color ?? palette.get(slice.key) ?? CHART_COLORS.neutral }))
    if (colored.length <= MAX_COMPOSITION_SLICES) return colored
    // Más categorías que colores: las últimas se agrupan en «Otros», en `reference`,
    // en vez de reciclar el color de la primera.
    const head = colored.slice(0, MAX_COMPOSITION_SLICES - 1)
    const rest = colored.slice(MAX_COMPOSITION_SLICES - 1)
    return [...head, { key: "__otros", label: "Otros", value: rest.reduce((sum, slice) => sum + slice.value, 0), color: CHART_COLORS.neutral }]
  }, [data])
  const total = React.useMemo(() => slices.reduce((sum, slice) => sum + slice.value, 0), [slices])
  const config = React.useMemo<ChartConfig>(
    () => Object.fromEntries(slices.map((slice) => [slice.key, { label: slice.label, color: slice.color }])),
    [slices],
  )
  if (slices.length === 0) return null

  const formatted = (value: number) => (format === "clp" ? formatCLP(value) : formatQty(value))
  // Una porción se resalta al apuntar su arco o su rótulo en la leyenda.
  const highlightedKey = focus.focusedKey ?? (activeIndex === null ? null : slices[activeIndex]?.key ?? null)
  const legend: LegendEntry[] = slices.map((slice) => ({
    key: slice.key,
    label: slice.label,
    color: slice.color ?? CHART_COLORS.neutral,
    swatch: "box",
    value: formatted(slice.value),
  }))

  return (
    <ChartFrame title={title} description={description}>
      {slices.length <= 2 ? (
        /* I-09: una dona de 1-2 categorías es decoración (Tufte) — la misma
           composición cabe en una barra apilada de 12 px y la tarjeta deja de
           reservar 192 px de alto para un solo dato. */
        <div>
          <p className="flex items-baseline gap-2">
            <ChartHeadlineValue>{formatted(total)}</ChartHeadlineValue>
            <span className="text-xs text-[var(--color-text-muted)]">{totalLabel}</span>
          </p>
          <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-[var(--color-surface-2)]" aria-hidden>
            {slices.map((slice) => (
              <div key={slice.key} style={{ width: `${(slice.value / total) * 100}%`, background: slice.color }} />
            ))}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {slices.map((slice) => (
              <li key={slice.key} className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                <span className="size-2 rounded-full" style={{ background: slice.color }} aria-hidden />
                {slice.label}: <span className="font-semibold tabular-nums text-[var(--color-text)]">{formatted(slice.value)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <ChartContainer config={config} className="h-44 w-full" data-chart-kind="donut">
            <PieChart aria-label={title} accessibilityLayer onMouseLeave={() => setActiveIndex(null)}>
              <ChartTooltip
                {...tooltip}
                cursor={false}
                content={<ChartTooltipCard valueFormat={format === "clp" ? "clp" : "count"} />}
              />
              <Pie data={slices} dataKey="value" nameKey="label" innerRadius={52} outerRadius={78} strokeWidth={2} paddingAngle={2} {...motion}>
                {slices.map((slice, index) => (
                  <Cell
                    key={slice.key}
                    fill={slice.color}
                    opacity={highlightedKey === null || highlightedKey === slice.key ? 1 : 0.4}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseLeave={() => setActiveIndex(null)}
                    className="cursor-pointer transition-opacity duration-200"
                  />
                ))}
                <Label content={({ viewBox }) => {
                  if (!viewBox || !("cx" in viewBox)) return null
                  return (
                    <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                      <tspan x={viewBox.cx} y={viewBox.cy} className="fill-[var(--color-text)] text-lg font-semibold tabular-nums">{formatted(total)}</tspan>
                      <tspan x={viewBox.cx} y={(viewBox.cy ?? 0) + 18} className="fill-[var(--color-text-muted)] text-xs">{totalLabel}</tspan>
                    </text>
                  )
                }} />
              </Pie>
            </PieChart>
          </ChartContainer>
          <InteractiveLegend entries={legend} focus={focus} label={`Porciones de ${title}`} />
        </>
      )}
    </ChartFrame>
  )
}


// ── 11. Barra apilada 100% de estados ────────────────────────────────────────

export interface StatusShare {
  key: string
  label: string
  value: number
  /**
   * Color semántico de la categoría (brand/signal/danger/neutral). Sin él se
   * asigna por índice sobre las categorías **presentes**, y eso pintaba "Por
   * mejorar" con el verde de marca cuando "Satisfactorios" venía en cero
   * (I-11): quien tenga semántica de estado debe declararla.
   */
  color?: string
}

/**
 * Una sola barra al 100% partida por estado.
 *
 * Para "cómo se reparte una población entre estados" cuando el total absoluto
 * ya está dicho en el KPI de al lado: la proporción se lee de un vistazo y no
 * compite con la cifra. Los conteos exactos van en el tooltip y en la leyenda.
 */
export function StatusShareBar({ data, title, description }: {
  data: StatusShare[]
  title: string
  description: string
}) {
  const slices = React.useMemo(() => data.filter((slice) => slice.value > 0), [data])
  const total = React.useMemo(() => slices.reduce((sum, slice) => sum + slice.value, 0), [slices])
  if (total === 0) return null

  return (
    <ChartFrame title={title} description={description}>
      <div className="flex h-6 w-full overflow-hidden rounded-full bg-[var(--color-surface-2)]" role="img" aria-label={slices.map((s) => `${s.label}: ${s.value}`).join(", ")}>
        {slices.map((slice, index) => (
          <div
            key={slice.key}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(slice.value / total) * 100}%`, backgroundColor: slice.color ?? CHART_SERIES[index % CHART_SERIES.length] }}
            title={`${slice.label}: ${slice.value} (${Math.round((slice.value / total) * 100)}%)`}
          />
        ))}
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {slices.map((slice, index) => (
          <li key={slice.key} className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: slice.color ?? CHART_SERIES[index % CHART_SERIES.length] }} aria-hidden />
            {slice.label}
            <span className="font-semibold tabular-nums text-[var(--color-text)]">{slice.value}</span>
          </li>
        ))}
      </ul>
    </ChartFrame>
  )
}
