"use client"

import { COMPACT_ROW_HEIGHT, useCompactBoard } from "@/lib/hooks/use-compact-board"
import type { MouseEvent } from "react"
import { useRouter } from "next/navigation"
import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from "recharts"
import { DenseChart } from "@/components/charts/dense-chart"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { useChartMotion } from "@/components/ui/chart-interactions"
import { RankedList } from "@/components/ui/ranked-list"
import { CHART_COLORS } from "@/lib/chart-palette"
import { formatCompactQty, formatQty } from "@/lib/utils"

/**
 * Ranking o reparto por categoría dibujado como barras horizontales: equipos con más
 * km, faenas con más litros, OT abiertas por estado. Es la forma de gráfico de un
 * ranking en los tableros (Indicadores de Control operacional): una lista de barras
 * (`RankedList`) se lee como tabla, no como gráfico.
 *
 * - Un solo tono por defecto: el largo codifica la cifra y el color no agrega nada.
 *   `item.color` sólo cuando el color sí codifica algo (el estado de una OT).
 * - La cifra va escrita al final de cada barra: se lee sin apuntar.
 * - Con `href`, el rótulo de la categoría es un enlace del SVG (enfocable con el
 *   teclado) y la barra navega al hacer clic.
 * - Bajo 360 px de pantalla se reemplaza por el mismo ranking como `RankedList`
 *   (`DenseChart`), que conserva los enlaces.
 * - Con enlaces, el gráfico es un grupo con nombre y no una imagen: `role="img"` oculta
 *   sus hijos a los lectores de pantalla y un enlace adentro es un control anidado (axe
 *   `nested-interactive`; crítica de Control operacional 2026-11-15, paso 6). Sin enlaces
 *   sigue siendo una imagen con nombre, y «Ver datos» trae las cifras.
 * - Un ranking que además es filtro (Panel de Mantención) marca la fila elegida con
 *   `selectedKey`: su rótulo lleva `aria-current` y las demás barras se atenúan. Con
 *   `linkMode="replace"` el clic cambia la URL sin apilar historial ni mover el scroll.
 *   Bajo 360 px esa marca no llega: `RankedList` no admite selección (pendiente).
 */

export interface BarRankingItem {
  key: string
  label: string
  value: number
  /** Texto secundario del tooltip y de la lista angosta («Camioneta · JGZH-30»). */
  detail?: string
  href?: string
  /** Sólo si el color codifica algo; si no, todas las barras van en `color`. */
  color?: string
}

export interface BarRankingChartProps {
  items: BarRankingItem[]
  /** Nombre del gráfico para lectores de pantalla. */
  ariaLabel: string
  /** Sufijo de la cifra («km», « h», « L», « OT»). Se escribe tal cual tras el número. */
  unit?: string
  /** Decimales de la cifra escrita al final de la barra. */
  digits?: number
  /** «desc»: de mayor a menor (ranking). «input»: el orden de llegada (estados de un flujo). */
  order?: "desc" | "input"
  limit?: number
  color?: string
  /** Clave de la fila elegida (filtro del tablero). Sólo se marca si está entre las filas dibujadas. */
  selectedKey?: string | null
  /** Cómo navega un clic: `push` (por defecto) o `replace` sin mover el scroll, para filtros en la URL. */
  linkMode?: "push" | "replace"
  /**
   * Alto de cada fila, en px (30 por defecto). Con enlaces en el rótulo, 44 da el objetivo táctil mínimo en el teléfono;
   * el área del enlace de cada fila mide lo mismo que la fila.
   */
  rowHeight?: number
}

const DEFAULT_ROW_HEIGHT = 30
/** Opacidad de las barras no elegidas cuando hay una elegida (mismo criterio que `MonthlyWorkChart`). */
const DIMMED_OPACITY = 0.25
const MAX_LABEL = 22

function truncate(label: string) {
  return label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1)}…` : label
}

/**
 * Rótulos únicos de eje. El eje se indexa por este texto, así que dos categorías que
 * coinciden al truncar (dos equipos «…Cholguán 01» y «…02») caían en la misma franja y
 * una barra desaparecía bajo la otra (UIUX-159). Con colisión se distingue por índice.
 */
function uniqueShorts(rows: Array<{ label: string }>): string[] {
  const used = new Map<string, number>()
  return rows.map((row) => {
    const base = truncate(row.label)
    const seen = used.get(base) ?? 0
    used.set(base, seen + 1)
    return seen === 0 ? base : `${base.slice(0, MAX_LABEL - 3)} (${seen + 1})`
  })
}

export function BarRankingChart({
  items,
  ariaLabel,
  unit = "",
  digits = 0,
  order = "desc",
  limit = 8,
  color = CHART_COLORS.brand,
  selectedKey = null,
  linkMode = "push",
  rowHeight: requestedRowHeight = DEFAULT_ROW_HEIGHT,
}: BarRankingChartProps) {
  const motion = useChartMotion()
  // Tablero compacto desde `xl`: filas de 24 px (ver `useCompactBoard`).
  const [boardRef, compact] = useCompactBoard<HTMLDivElement>()
  const rowHeight = compact ? Math.min(requestedRowHeight, COMPACT_ROW_HEIGHT) : requestedRowHeight
  const router = useRouter()
  const rows = (order === "desc" ? [...items].sort((a, b) => b.value - a.value) : items).slice(0, limit)
  if (rows.length === 0) return null

  const format = (value: number) => `${formatQty(value, undefined, { maximumFractionDigits: digits })}${unit}`
  const shorts = uniqueShorts(rows)
  const data = rows.map((row, index) => ({ ...row, short: shorts[index]! }))
  const byShort = new Map(data.map((row) => [row.short, row]))
  const longest = Math.max(...data.map((row) => row.short.length))
  // Ancho del eje de rótulos según el más largo: ni corta «Cholguan - Arauco» ni deja 130 px vacíos para «CA-17».
  const labelWidth = Math.min(160, Math.max(56, Math.round(longest * 6.6) + 12))
  const config: ChartConfig = { value: { label: ariaLabel, color } }
  const clickable = rows.some((row) => row.href)
  // La elegida atenúa a las demás sólo si está dibujada: un filtro fuera del límite no deja el gráfico apagado.
  const focusKey = selectedKey !== null && rows.some((row) => row.key === selectedKey) ? selectedKey : null

  const go = (href: string | undefined) => (event?: MouseEvent) => {
    if (!href) return
    // Abrir en otra pestaña (Ctrl/Cmd, Mayús, Alt) o con el botón central es del navegador:
    // interceptarlo reemplazaba el tablero cuando el usuario quería comparar dos equipos (UIUX-159).
    if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)) return
    event?.preventDefault()
    if (linkMode === "replace") router.replace(href, { scroll: false })
    else router.push(href)
  }

  // Bajo 360 px el ranking es `RankedList`, que sólo sabe navegar con `push`. Con `replace` el clic
  // se resuelve aquí, en captura, antes de que el `Link` de la lista lo tome (`next/link` no navega
  // si el evento ya viene `defaultPrevented`). Los clics con modificador siguen siendo del navegador.
  const replaceNarrowLink = (event: MouseEvent<HTMLDivElement>) => {
    if (linkMode !== "replace" || event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null
    const href = anchor?.getAttribute("href")
    if (!href) return
    event.preventDefault()
    router.replace(href, { scroll: false })
  }

  const ranking = (
    <div onClickCapture={replaceNarrowLink}>
      <RankedList
        ariaLabel={ariaLabel}
        format="count"
        unit={unit}
        order={order === "desc" ? "desc" : "input"}
        limit={rows.length}
        showShare={false}
        items={rows.map((row) => ({ key: row.key, label: row.label, value: row.value, detail: row.detail, href: row.href }))}
      />
    </div>
  )

  return (
    <DenseChart fallback={ranking}>
      <ChartContainer
        ref={boardRef}
        config={config}
        // `max-h-none`: el alto sale de las filas; el tope del tablero compacto lo aplastaría.
        className="aspect-auto w-full board-compact:max-h-none!"
        // El mínimo cubre un ranking de una fila; con 120 px, uno de dos filas separaba sus barras más que
        // el de cuatro de al lado (crítica 2026-11-15, «Uso por faena» en km y en horas).
        style={{ height: Math.max(72, data.length * rowHeight + 24) }}
        role={clickable ? "group" : "img"}
        aria-label={clickable ? ariaLabel : `${ariaLabel}; «Ver datos» trae las cifras exactas`}
      >
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 88, left: 0, bottom: 0 }}>
          <XAxis type="number" hide domain={[0, "dataMax"]} tickFormatter={formatCompactQty} />
          <YAxis
            type="category"
            dataKey="short"
            tickLine={false}
            axisLine={false}
            width={labelWidth}
            interval={0}
            tick={({ x, y, payload }: { x?: number | string; y?: number | string; payload?: { value?: unknown } }) => {
              const value = String(payload?.value ?? "")
              const row = byShort.get(value)
              const selected = focusKey !== null && row?.key === focusKey
              const text = (
                <text x={x} y={y} dy={4} textAnchor="end" fontSize={12} fill="var(--color-text)" fontWeight={selected ? 600 : undefined}>
                  {value}
                </text>
              )
              // El enlace cubre la fila entera del rótulo (su ancho y el alto de la fila), no sólo los
              // 12 px del texto: es el objetivo que se toca en móvil (crítica 2026-11-15, paso 6).
              return row?.href ? (
                <a
                  href={row.href}
                  onClick={go(row.href)}
                  aria-current={selected ? "true" : undefined}
                  // El nombre del enlace lleva la cifra: sin esto el lector de pantalla oye sólo el rótulo y el
                  // valor queda suelto en el SVG (revisión E2E 2026-11-30, ranking de conductores).
                  aria-label={`${row.label}: ${format(row.value)}`}
                  className="cursor-pointer hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
                >
                  <title>{row.label}</title>
                  <rect x={Number(x ?? 0) - labelWidth} y={Number(y ?? 0) - rowHeight / 2} width={labelWidth} height={rowHeight} fill="transparent" />
                  {text}
                </a>
              ) : (
                <g>
                  <title>{row?.label ?? value}</title>
                  {text}
                </g>
              )
            }}
          />
          <ChartTooltip
            cursor={{ fill: "var(--color-surface-2)" }}
            content={
              <ChartTooltipContent
                hideIndicator
                labelFormatter={(_, payload) => {
                  const row = payload[0]?.payload as BarRankingItem | undefined
                  return row ? [row.label, row.detail].filter(Boolean).join(" · ") : ""
                }}
                formatter={(value) => <span className="tabular-nums">{format(Number(value))}</span>}
              />
            }
          />
          <Bar
            dataKey="value"
            fill={color}
            radius={[0, 3, 3, 0]}
            barSize={18}
            cursor={clickable ? "pointer" : undefined}
            // El tercer argumento de recharts es el evento del navegador: sin él, un Ctrl/Cmd-clic
            // sobre la barra tampoco podía abrirse en otra pestaña.
            onClick={(entry: { payload?: BarRankingItem }, _index: number, event: MouseEvent) => go(entry.payload?.href)(event)}
            {...motion}
          >
            {data.map((row) => (
              <Cell key={row.key} fill={row.color ?? color} fillOpacity={focusKey !== null && row.key !== focusKey ? DIMMED_OPACITY : 1} />
            ))}
            <LabelList
              dataKey="value"
              // Un `<text>` propio y no el de recharts: el suyo parte la cifra en dos líneas
              // («35.366 / km») cuando el margen derecho le queda justo.
              content={({ x, y, width, height, value }) => (
                <text
                  x={Number(x ?? 0) + Number(width ?? 0) + 8}
                  y={Number(y ?? 0) + Number(height ?? 0) / 2}
                  dy={4}
                  fontSize={12}
                  fill="var(--color-text-muted)"
                  className="tabular-nums"
                  style={{ whiteSpace: "nowrap" }}
                >
                  {format(Number(value))}
                </text>
              )}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
    </DenseChart>
  )
}
