import type { ChartDataExcel } from "@/components/charts/chart-data-table"
import type { WiderPeriod } from "@/components/mantencion/panel/looker/filter-bar"
import type { ChartWindow, IndicatorGranularity } from "@/lib/indicators/period"
import { layoutChartGrid, type ChartColumns, type SlotSpan } from "@/lib/indicators/chart-layout"
import { LEAD_TIME_MIN_SAMPLE } from "@/lib/services/analytics-module/lead-time-shape"
import { formatQty } from "@/lib/utils"

/**
 * Piezas que comparten las secciones de los Indicadores de mantención: el contrato `Common` (período,
 * ventana de los gráficos, alcance y permiso de exportar), los enlaces, las anchuras de los gráficos y el Excel.
 * Sin JSX: lo usan `ordenes-trabajo-section.tsx`, `pautas-section.tsx`, `pautas-hoy-chart.tsx` y
 * `ranking-reparacion-chart.tsx`; el índice `../indicators-sections.tsx` reexporta lo que consumen
 * `hoy-tab.tsx`, `trinorma-sections.tsx` y `reporte-equipos-section.tsx`.
 */

export interface Common {
  from: string
  to: string
  granularity: IndicatorGranularity
  /**
   * Ventana de los gráficos de evolución (`period.chart`): el período, o los seis meses que terminan en él.
   * Las cifras de la tira, los rankings y lo de «hoy» siguen al período (`from`/`to`); las series, a ésta.
   */
  chart: ChartWindow
  /** «Últimos 6 meses, hasta noviembre de 2026 · todas las faenas»: va bajo el título de los gráficos de evolución. */
  chartNote: string
  /** Faena elegida (ya validada contra el alcance), o `null` = todas. */
  worksiteId: string | null
  /** Equipo elegido (ya validado contra el alcance), o `null`/ausente = toda la flota: los enlaces a las OT lo llevan. */
  equipmentId?: string | null
  /** «01-09-2026 al 13-11-2026 · todas las faenas»: el período; va bajo el título de los rankings y listas. */
  scopeNote: string
  canExport: boolean
  /**
   * Salida de un vacío que se mide sobre el período («Ver últimos 30 días», con la misma faena y equipo): `null` si el
   * período ya cubre los últimos 90 días (crítica 2026-12-01, R2).
   */
  widerPeriod?: WiderPeriod | null
  /**
   * Lo mismo para un vacío que se mide sobre la ventana de los gráficos (los seis meses que terminan en el período):
   * sólo si el período terminó antes de hoy. Si llega a hoy, un rango reciente cae dentro de esa misma ventana y
   * mostraría el mismo vacío.
   */
  widerWindow?: WiderPeriod | null
}

/**
 * Una tasa o un plazo del Panel con menos de esta muestra dice «Datos insuficientes» y no un número (DESIGN.md,
 * «Gráficos › Reglas»): el mismo umbral que los plazos de Analítica (`LEAD_TIME_MIN_SAMPLE`). La `n` va siempre al lado.
 */
export const MIN_RATE_SAMPLE = LEAD_TIME_MIN_SAMPLE
export const INSUFFICIENT_DATA = "Datos insuficientes"

/** ¿La muestra alcanza para publicar una tasa o un promedio? */
export function enoughSample(n: number): boolean {
  return n >= MIN_RATE_SAMPLE
}

const PERIOD_VS = "vs. período anterior"

/** Código primero y la patente después, sin repetir: la misma regla que el resto del Panel (UI-TRV-2). */
export function equipmentText(code: string, plate: string): string {
  const parts = [code, plate].filter((part, index, all) => part && all.indexOf(part) === index)
  return parts.join(" · ") || "Equipo"
}

export function withParams(base: string, params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value)
  const text = query.toString()
  return text ? `${base}?${text}` : base
}

/**
 * Anchos de los gráficos que de verdad se pintan, en su orden, y las columnas de la grilla en `2xl`
 * (`layoutChartGrid`): todos son de tipo «one» y el reparto no deja columnas vacías en ningún corte
 * (dos o cuatro van de a dos; tres o seis, de a tres). Los que no se pintan no ocupan lugar.
 */
export function spansFor<T extends string>(cells: Array<{ id: T; visible: boolean }>): { spans: Record<T, SlotSpan>; columns: ChartColumns } {
  const shown = cells.filter((cell) => cell.visible)
  const grid = layoutChartGrid(shown.map(() => "one" as const))
  const spans = {} as Record<T, SlotSpan>
  for (const cell of cells) spans[cell.id] = "one"
  shown.forEach((cell, index) => { spans[cell.id] = grid.spans[index]! })
  return { spans, columns: grid.columns }
}

/** «+50 % vs. período anterior»: la variación va como texto en la tira, junto a la cifra. */
export function trendHint(change: number | null): string | undefined {
  if (change === null) return undefined
  const rounded = Math.round(change)
  return `${rounded > 0 ? "+" : ""}${formatQty(rounded)} % ${PERIOD_VS}`
}

/** `note`: el del período (`scopeNote`) o el de la ventana de un gráfico de evolución (`chartNote`). */
export function excelFor(common: Common, note: string): ChartDataExcel | undefined {
  return common.canExport ? { permission: "mant:export", notes: [note] } : undefined
}
