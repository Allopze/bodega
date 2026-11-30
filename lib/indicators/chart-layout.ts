/**
 * Reparto de las celdas de un panel de gráficos sin huecos en la grilla.
 *
 * `DashboardPanel` tiene 1 columna en móvil y 2 en `xl`; desde `2xl` tiene 3 (`cols="charts"`)
 * o se queda en 2 (`cols="charts2"`). `ChartSlot` ofrece cuatro anchos `[xl, 2xl]`: `one` [1,1],
 * `wide` [2,2], `fillXl` [2,1] y `full` [2,3]. Como cuáles celdas existen se sabe en el servidor,
 * `layoutChartGrid` simula el flujo de la grilla (sin `dense`) y elige, a la vez, el ancho de cada
 * celda y las columnas de `2xl`:
 *
 * - Nunca deja una columna vacía en ningún corte. Antes se toleraba un hueco en `2xl` (dos gráficos
 *   en una grilla de tres) y, como cada celda sólo dibuja su borde izquierdo y el superior, la
 *   columna vacía se leía como una tarjeta del doble de ancho con media tarjeta en blanco
 *   (Planificación del Panel de Mantención, 2026-11-30).
 * - Usa 3 columnas en `2xl` sólo si cierran todas las filas sin ensanchar más celdas que la grilla
 *   de 2: tres o seis gráficos van de a tres; dos o cuatro, de a dos.
 */

export type SlotKind = "one" | "wide" | "full"
export type SlotSpan = "one" | "wide" | "fillXl" | "full"
/** Columnas de la grilla en `2xl`: 3 (`cols="charts"`) o 2 (`cols="charts2"`). En `xl` siempre son 2. */
export type ChartColumns = 2 | 3

export interface ChartGrid {
  spans: SlotSpan[]
  columns: ChartColumns
}

const WIDTHS: Record<SlotSpan, readonly [number, number]> = { one: [1, 1], wide: [2, 2], fillXl: [2, 1], full: [2, 3] }
/** Ancho propio de cada tipo `[xl, 2xl]`: lo que pase de ahí es ensanchar la celda. */
const BASE: Record<SlotKind, readonly [number, number]> = { one: [1, 1], wide: [2, 2], full: [2, 3] }
/** Anchos posibles por tipo, de la más fiel a la que más se aparta, en la grilla de 3 columnas. */
const OPTIONS_3: Record<SlotKind, readonly SlotSpan[]> = { one: ["one", "fillXl", "full"], wide: ["wide", "full"], full: ["full"] }
/** En la grilla de 2 columnas `2xl` repite `xl`: sólo sirven anchos sin variante de `2xl`. */
const OPTIONS_2: Record<SlotKind, readonly SlotSpan[]> = { one: ["one", "wide"], wide: ["wide"], full: ["wide"] }

/** Columnas sin ocupar de una grilla de `columns` donde las celdas entran en orden. */
export function unusedColumns(widths: readonly number[], columns: number): number {
  let used = 0
  let unused = 0
  for (const width of widths) {
    const span = Math.min(width, columns)
    if (used + span > columns) {
      unused += columns - used
      used = 0
    }
    used += span
    if (used === columns) used = 0
  }
  return unused + (used > 0 ? columns - used : 0)
}

/** Ancho efectivo de una celda en cada corte para unas columnas de `2xl`. */
function widthsOf(span: SlotSpan, columns: ChartColumns): readonly [number, number] {
  const [xl, xxl] = WIDTHS[span]
  return columns === 3 ? [xl, xxl] : [xl, xl]
}

/** El reparto sin huecos que menos ensancha celdas para unas columnas de `2xl`; `null` si no hay. */
function bestFor(kinds: readonly SlotKind[], columns: ChartColumns): { spans: SlotSpan[]; cost: number } | null {
  const options = columns === 3 ? OPTIONS_3 : OPTIONS_2
  let best: { spans: SlotSpan[]; cost: number } | null = null
  const walk = (index: number, spans: SlotSpan[], cost: number) => {
    if (best !== null && cost > best.cost) return
    if (index === kinds.length) {
      const widths = spans.map((span) => widthsOf(span, columns))
      const gaps = unusedColumns(widths.map((width) => width[0]), 2) + unusedColumns(widths.map((width) => width[1]), columns)
      if (gaps === 0 && (best === null || cost < best.cost)) best = { spans: [...spans], cost }
      return
    }
    const kind = kinds[index]!
    const [baseXl, baseXxl] = BASE[kind]
    for (const span of options[kind]) {
      const [xl, xxl] = widthsOf(span, columns)
      // Ensanchar es el costo: cuánto pasa la celda de su ancho propio en cada corte.
      const widened = Math.max(0, xl - baseXl) + Math.max(0, xxl - Math.min(baseXxl, columns))
      spans.push(span)
      walk(index + 1, spans, cost + widened)
      spans.pop()
    }
  }
  walk(0, [], 0)
  return best
}

export function layoutChartGrid(kinds: readonly SlotKind[]): ChartGrid {
  if (kinds.length === 0) return { spans: [], columns: 3 }
  const three = bestFor(kinds, 3)
  // La grilla de 2 siempre cierra: un `one` impar se ensancha a la fila.
  const two = bestFor(kinds, 2)!
  return three !== null && three.cost <= two.cost ? { spans: three.spans, columns: 3 } : { spans: two.spans, columns: 2 }
}

/**
 * Reparto de celdas que pueden faltar (`present` falso: el gráfico no se dibuja y no cuenta).
 * Devuelve `null` para las ausentes, en el mismo orden.
 */
export function layoutPresentSlots(slots: ReadonlyArray<{ kind: SlotKind; present: boolean }>): { spans: (SlotSpan | null)[]; columns: ChartColumns } {
  const grid = layoutChartGrid(slots.filter((slot) => slot.present).map((slot) => slot.kind))
  let next = 0
  return { spans: slots.map((slot) => (slot.present ? (grid.spans[next++] ?? "one") : null)), columns: grid.columns }
}
