import { getOperationalCalendarBounds, type OperationalPeriodSpan } from "@/lib/services/operational-period-bounds"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import type { OperationalPeriodSummaryEntry } from "../dashboard-control-center"

/**
 * ¿El período elegido todavía no terminó? (UIUX-09, ADQ-21.)
 *
 * El 3 de diciembre, Inicio dibujaba el mes en curso como una caída a 0 y lo
 * comparaba con noviembre **completo**: «0 solicitudes en diciembre ↓20 vs.
 * nov» y «Flujo del mes · 0 ↓20 vs. nov». La caída era del 100 % y era sólo
 * calendario — el mes llevaba tres días. Un período a medias no se compara
 * contra uno cerrado (DESIGN.md § Gráficos: «un mes en curso se marca, nunca se
 * dibuja como una caída») y tampoco se le pone una variación que parezca una
 * decisión de la operación.
 *
 * La convención es la del repositorio —`isPartialMonth` en
 * `lib/services/dashboard-fuel.ts` y `buildMonthlyTrend` en
 * `analytics-module/helpers.ts`—: el último día del período ya **no** es
 * parcial. Si acá dijera lo contrario, el tablero marcaría parcial un mes que
 * Analítica da por completo, y volvería la discrepancia entre pantallas que
 * esta auditoría está cerrando.
 *
 * Vive en la capa de la vista y no en `dashboard-scope.ts` porque `scope` es
 * capa compartida de otro carril; este módulo sólo la consume.
 */
export function isPeriodInProgress(period: OperationalPeriodSpan, now: Date = new Date()): boolean {
  const bounds = getOperationalCalendarBounds(now, period)
  // `currentEndDay` es el primer día del período siguiente (exclusivo): el
  // período deja de estar en curso cuando hoy es el último día que contiene.
  return todayInChile(now) < addDaysToPlainDate(bounds.currentEndDay, -1)
}

/** Día del período en curso y días que tiene: «día 4 de 31». */
export function periodProgress(period: OperationalPeriodSpan, now: Date = new Date()): { day: number; days: number } {
  const bounds = getOperationalCalendarBounds(now, period)
  const total = Math.round(
    (Date.parse(`${bounds.currentEndDay}T00:00:00Z`) - Date.parse(`${bounds.currentStartDay}T00:00:00Z`)) / 86_400_000,
  )
  const elapsed = Math.round(
    (Date.parse(`${todayInChile(now)}T00:00:00Z`) - Date.parse(`${bounds.currentStartDay}T00:00:00Z`)) / 86_400_000,
  ) + 1
  return { day: Math.min(Math.max(elapsed, 1), total), days: total }
}

/**
 * Lo que dice la fila del flujo mientras el período no cierra. Reemplaza a la
 * variación: sin un período comparable del mismo largo, el número sería una
 * caída calendario y no de la operación.
 */
export function periodInProgressLabel(period: OperationalPeriodSpan, now: Date = new Date()): string {
  const { day, days } = periodProgress(period, now)
  const noun = period === "anio" ? "Año" : period === "trimestre" ? "Trimestre" : "Mes"
  return `${noun} en curso · día ${day} de ${days}; la comparación aparece al cerrarlo`
}

/**
 * ¿El mes del último punto de una serie mensual está en curso? Es lo que marca
 * el tramo parcial de la tendencia operativa (`OperationalTrendChart`), que es
 * siempre mensual aunque el período del tablero sea otro.
 */
export function isCurrentMonthInProgress(now: Date = new Date()): boolean {
  return isPeriodInProgress("mes", now)
}

/**
 * «Flujo del mes» mientras el período está en curso (UIUX-09, ADQ-21).
 *
 * El 3 de diciembre la lista decía «0 ↓20 vs. nov»: comparaba tres días de
 * diciembre contra **noviembre completo**. La caída era del 100 % y era sólo
 * calendario. Un período a medias no se compara contra uno cerrado, así que
 * mientras no cierre se quita la variación y la fila dice cuánto lleva en
 * curso; la comparación vuelve sola el último día del período.
 *
 * Es una transformación de la presentación y vive aparte de
 * `buildOperationalPeriodSummary` para que el armado de las cifras siga
 * devolviendo los datos crudos del servicio: quien los necesite (exportaciones,
 * pruebas) los sigue teniendo.
 */
export function withPeriodProgress(
  entries: OperationalPeriodSummaryEntry[],
  period: OperationalPeriodSpan,
  now: Date = new Date(),
): OperationalPeriodSummaryEntry[] {
  if (!isPeriodInProgress(period, now)) return entries
  const note = periodInProgressLabel(period, now)
  return entries.map((entry) => ({
    ...entry,
    comparison: note,
    // `value: null` es "sin variación que dibujar": la fila muestra su
    // `comparison`, que es la nota del período en curso.
    delta: entry.delta ? { ...entry.delta, value: null } : undefined,
  }))
}

/**
 * Marca como parcial el último punto de una serie mensual que termina en el mes
 * de hoy, si ese mes todavía no cierra (M26, revisión 2026-12-08).
 *
 * Es la única fuente de la marca: las vistas la aplican en el servidor y
 * `OperationalTrendChart` sólo lee `partial`. Antes el gráfico la deducía de la
 * etiqueta («Dic» = mes de hoy) y el titular del flujo con `isPeriodInProgress`;
 * el último día del mes el gráfico decía «el último mes es parcial» y no
 * comparaba, mientras el flujo ya comparaba el mes como cerrado.
 */
export function markPartialTail<T extends object>(points: readonly T[], now: Date = new Date()): Array<T & { partial: boolean }> {
  const inProgress = isCurrentMonthInProgress(now)
  return points.map((point, index) => ({ ...point, partial: inProgress && index === points.length - 1 }))
}
