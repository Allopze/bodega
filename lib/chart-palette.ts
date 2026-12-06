/**
 * Paleta categórica única de **todos** los gráficos del producto.
 *
 * Vivía en `app/(app)/dashboard/` y convivía con otras dos (G-07); se movió a
 * `lib/` para que cualquier pantalla la consuma. Hasta la Fase 1 de la auditoría
 * de visualizaciones (2026-11-03) mezclaba tokens con ocho hex de Tailwind
 * (azul, violeta, rosa, índigo, cielo…) que no salían del mundo de la marca ni
 * tenían contraste verificado. Ahora **todo** es token: `--color-chart-1…6` y
 * `--color-chart-reference` en `app/globals.css`, con contraste ≥3:1 sobre
 * `surface` y `surface-2` (WCAG 1.4.11) comprobado por
 * `components/__tests__/design-tokens-contrast.test.ts`.
 *
 * Reglas (ver DESIGN.md § Gráficos):
 * - Un **estado** (cumple, vencido, pendiente, grave) usa los semánticos
 *   (`success`, `warning`, `danger`, `signal`), nunca la serie categórica.
 * - Una **categoría** sin semántica (faena, módulo, proveedor, medio) usa
 *   `CHART_SERIES` en orden. Son seis: con más, se resalta una y el resto va en
 *   `reference`, o se parte en small multiples; nunca se recicla el color.
 * - El **plan, la meta o el período anterior** —lo que se compara— va en
 *   `reference`.
 *
 * ── Daltonismo (UIUX-155) ──────────────────────────────────────────────────
 *
 * El matiz de OKLCH no sobrevive a una simulación de deficiencia de visión del
 * color, así que el orden de `CHART_SERIES` se decidió midiendo la distancia en
 * OKLab **después** de simular deuteranopía y protanopía (Machado 2009,
 * severidad 1,0). Con `CVD_MIN_SEPARATION = 0,06` como umbral (ΔE ≈ 0,02 es el
 * «apenas perceptible»; una serie que se apoya en otra necesita más):
 *
 *   vecinas en el orden de asignación — normal / deuteranopía / protanopía
 *   chart-1~chart-2   0,128 / 0,128 / 0,134
 *   chart-2~chart-3   0,219 / 0,219 / 0,181
 *   chart-3~chart-4   0,260 / 0,187 / 0,189
 *   chart-4~chart-5   0,117 / 0,063 / 0,126
 *   chart-5~chart-6   0,150 / 0,150 / 0,186
 *
 * Las cinco vecinas pasan el umbral, y por eso el orden no se toca: es el que
 * mantiene separadas las series que quedan **pegadas** en una pila. Los pares
 * que no son vecinos (chart-1~chart-6 0,044 en deuteranopía) sí se acercan bajo
 * daltonismo; ahí el color no va solo — cada serie lleva su rótulo en la leyenda
 * y su cifra en el tooltip y en «Ver datos».
 *
 * La otra trampa es un **par de estados**: verde contra rojo (`success` y
 * `danger` son el mismo tono en protanopía, ΔE 0,015). Un dibujo que enfrente
 * «cumple» con «no cumple» usa `CHART_STATE_PAIR`, cuyo rojo es la variante
 * `-ink` (ΔE 0,074 en deuteranopía y 0,164 en protanopía contra el verde).
 */
export const CHART_COLORS = {
  /** Verde esmeralda de marca — completado, positivo, la serie protagonista. */
  brand:   "var(--color-primary)",
  /** Naranja Chome — pendiente, en curso (semántico, no categórico). */
  signal:  "var(--color-signal)",
  /** Rojo del sistema — severidad, evento negativo (semántico). */
  danger:  "var(--color-danger)",
  /** Azul tinta (`--color-chart-2`). */
  blue:    "var(--color-chart-2)",
  /** Ocre (`--color-chart-3`). */
  amber:   "var(--color-chart-3)",
  /** Ciruela (`--color-chart-4`). */
  violet:  "var(--color-chart-4)",
  /** Verde azulado (`--color-chart-5`). */
  teal:    "var(--color-chart-5)",
  /** Pizarra oscura (`--color-chart-6`): sexta categoría. */
  slate:   "var(--color-chart-6)",
  /** Gris de referencia — plan, meta, acumulados, «sin dato»: lo que no es protagonista. */
  neutral: "var(--color-chart-reference)",
} as const

/**
 * Orden de asignación para series y barras categóricas sin semántica de alerta.
 * Seis tonos: las vecinas se separan bajo daltonismo (ver la tabla de arriba y
 * `lib/__tests__/chart-palette-daltonismo.test.ts`).
 */
export const CHART_SERIES = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
  "var(--color-chart-5)",
  "var(--color-chart-6)",
] as const

/** Distancia mínima en OKLab entre dos series que se apoyan una en otra, ya simulada la deficiencia. */
export const CVD_MIN_SEPARATION = 0.06

/**
 * El par «cumple / no cumple» de un dibujo que enfrenta dos estados.
 *
 * `success` contra `danger` es indistinguible en protanopía (ΔE 0,015): el rojo
 * del par es `danger-ink`, que conserva el régimen de 4,5:1 sobre blanco y se
 * separa del verde 0,074 en deuteranopía y 0,164 en protanopía.
 */
export const CHART_STATE_PAIR = {
  good: "var(--color-primary)",
  bad: "var(--color-danger-ink)",
} as const

/**
 * Estilo del tooltip de los gráficos que usan recharts directo (sin
 * `ChartContainer`).
 *
 * Había **cuatro copias** de esta función —combustibles, anomalías,
 * material-ambiental y analítica— y una ya había derivado: `/analitica` usaba
 * `8px` de radio y 12px de fuente contra `var(--radius)` y 13px de las otras
 * tres, así que su tooltip se veía distinto sin que nadie lo decidiera.
 */
export function chartTooltipStyle() {
  return {
    background: "var(--color-surface)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius)",
    color: "var(--color-text)",
    fontSize: "13px",
  }
}
