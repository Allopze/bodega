/**
 * Reglas puras sobre una serie de lecturas de medidor (odómetro u horómetro).
 *
 * Las comparten el detector de anomalías (que objeta una lectura) y Flota (que
 * calcula el recorrido de la ventana): si cada uno tuviera su propia vara, Flota
 * sumaría un avance que el detector ya marcó como imposible. Sin acceso a datos:
 * lo importan el servidor y las pruebas.
 */

import { todayInChile } from "@/lib/utils"

/**
 * Config JSON de una regla de anomalía (`fuel_anomaly_rules.config`); `{}` si falta o no es JSON.
 */
export const configOf = (rule: { config: string | null }): Record<string, unknown> => {
  try { return rule.config ? JSON.parse(rule.config) : {} } catch { return {} }
}

/** Buscar un override por tipo de equipo en `config.equipmentTypes[slug][key]`.
 *  Los detectores batch pueden definir umbrales distintos por tipo de equipo
 *  en el JSON de configuración de la regla, sin necesidad de crear una regla
 *  por cada combinación. Ejemplo de config:
 *  ```json
 *  { "thresholdPct": 50, "equipmentTypes": { "cargadora_frontal": { "thresholdPct": 30 } } }
 *  ``` */
export function readEqTypeOverride(cfg: Record<string, unknown>, slug: string, key: string): unknown {
  const eqTypes = cfg["equipmentTypes"]
  if (!eqTypes || typeof eqTypes !== "object") return undefined
  const typeCfg = (eqTypes as Record<string, unknown>)[slug]
  if (!typeCfg || typeof typeCfg !== "object") return undefined
  return (typeCfg as Record<string, unknown>)[key]
}

/** Días calendario entre dos instantes, con piso de 1: dos cargas del mismo día
 *  no dividen por cero, y un salto grande entre ellas sigue siendo implausible. */
export function elapsedDays(from: string, to: string): number {
  const ms = new Date(to).getTime() - new Date(from).getTime()
  if (!Number.isFinite(ms)) return 1
  return Math.max(1, Math.round(ms / 86_400_000))
}

export interface MeterPoint { value: number; occurredAt: string }

/**
 * ¿El retroceso o salto entre `series[i - 1]` y `series[i]` es culpa de la ANTERIOR? Un tecleo errado
 * en el surtidor hacía que la lectura siguiente, que estaba bien, pareciera un retroceso o un salto, y
 * el caso caía sobre ella (prod, 2026-12-11: ~140 tecleos daban 315 casos, y tras limpiar quedaban ~20
 * casos sobre lecturas correctas). Comparar sólo con la vecina no basta: la referencia es la serie.
 *
 * `series[i]` está en la serie si encaja con la última lectura distinta antes de la anterior (`anchor`:
 * se saltan las filas repetidas del mismo tecleo, Copec manda a veces dos por transacción) y con la
 * siguiente distinta (`next`), sin bajar y a un ritmo posible. Entonces:
 *
 * - `"high"`: la anterior quedó por encima (también sobre `next`, o con un salto imposible desde
 *   `anchor` si no hay siguiente) → el retroceso de `series[i]` no es un caso; el error es la anterior.
 * - `"low"`: la anterior quedó por debajo de `anchor` → el salto de `series[i]` no es un caso.
 *
 * Un cambio de medidor real no encaja con `anchor` (la serie sigue desde el valor bajo): `null`, y la
 * regla abre su caso como siempre. Sin `anchor` ni `next` no hay con qué juzgar: `null`.
 */
export function prevOutOfSeries(series: readonly MeterPoint[], i: number, maxPerDay: number): "high" | "low" | null {
  const prev = series[i - 1], curr = series[i]
  if (!prev || !curr || prev.value === curr.value) return null
  let a = i - 2
  while (a >= 0 && series[a]!.value === prev.value) a--
  let n = i + 1
  while (n < series.length && series[n]!.value === curr.value) n++
  const anchor = a >= 0 ? series[a] : undefined
  const next = series[n]
  const fits = (from: MeterPoint, to: MeterPoint) =>
    to.value >= from.value && (to.value - from.value) / elapsedDays(from.occurredAt, to.occurredAt) <= maxPerDay
  if ((!anchor && !next) || (anchor && !fits(anchor, curr)) || (next && !fits(curr, next))) return null
  if (prev.value > curr.value) return (next ? prev.value > next.value : !fits(anchor!, prev)) ? "high" : null
  return anchor && prev.value < anchor.value ? "low" : null
}

/**
 * Techo de avance diario del medidor. `maxKmPerDay` para odómetro y
 * `maxHoursPerDay` para horómetro, ambos con override por tipo de equipo.
 *
 * Los valores por omisión son cotas físicas, no metas de operación: 1.500 km en
 * un día es más de lo que rinde un camión conduciendo sin parar, y un motor no
 * puede acumular más de 24 horas por día.
 */
export function maxMeterRatePerDayOf(rule: { config: string | null }, meterType: "km" | "hora", equipmentTypeSlug?: string): number {
  const key = meterType === "hora" ? "maxHoursPerDay" : "maxKmPerDay"
  const fallback = meterType === "hora" ? 24 : 1_500
  const cfg = configOf(rule)
  if (equipmentTypeSlug) {
    const override = readEqTypeOverride(cfg, equipmentTypeSlug, key)
    if (typeof override === "number" && override > 0) return override
  }
  if (typeof cfg[key] === "number" && (cfg[key] as number) > 0) return cfg[key] as number
  return fallback
}

export interface MeterSeriesPoint {
  value: number
  /** Instante ISO de la lectura. */
  occurredAt: string
  /** Un caso de medidor regresivo sobre ESTA lectura se cerró como `reset_medidor`: el medidor se reemplazó o reinició aquí. */
  acceptedReset?: boolean
}

/**
 * ¿La serie cubre el período para dividir un gasto del mismo período? No basta
 * con tener dos puntos: una serie que empezó ayer divide un gasto de 12 meses y
 * publica un costo inflado. Se exige que el primer y el último punto caigan
 * dentro de una tolerancia proporcional al largo de la ventana (mínimo 7 días).
 */
export function meterSeriesCoversPeriod(
  points: readonly MeterSeriesPoint[],
  from: string,
  to: string,
  options: { minToleranceDays?: number; ratio?: number } = {},
): boolean {
  if (points.length < 2) return false
  const pointDay = (value: string): string =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayInChile(value)
  const first = points[0]?.occurredAt ? pointDay(points[0].occurredAt) : ""
  const last = points.at(-1)?.occurredAt ? pointDay(points.at(-1)!.occurredAt) : ""
  if (!first || !last || first < from || last > to) return false
  const windowDays = elapsedDays(from, to)
  const tolerance = Math.max(options.minToleranceDays ?? 7, Math.ceil(windowDays * (options.ratio ?? 0.05)))
  return elapsedDays(from, first) <= tolerance && elapsedDays(last, to) <= tolerance
}

export interface MeterSeriesAdvance {
  /** Suma de los avances que ningún control objeta; `null` si la serie no tiene ni un par así. */
  advance: number | null
  /** Pares consecutivos que no se sumaron. Con `> 0`, `advance` es una cota inferior y no el recorrido completo. */
  discardedPairs: number
}

/**
 * Qué pasó con un par de lecturas consecutivas:
 * - `counted`: el avance es creíble y se suma;
 * - `discarded`: el detector de anomalías lo objetaría (retroceso, salto imposible o base en duda);
 * - `reset`: la lectura que lo cierra es un reset aceptado, así que la serie parte de nuevo ahí.
 */
export type MeterSegmentStatus = "counted" | "discarded" | "reset"

export interface MeterSeriesSegment {
  /** Lectura que abre el par y la que lo cierra (el avance se atribuye al instante de ésta). */
  from: MeterSeriesPoint
  to: MeterSeriesPoint
  /** `to.value − from.value`. En un par `discarded` o `reset` es sólo informativo: no es recorrido. */
  advance: number
  status: MeterSegmentStatus
}

/**
 * Cada par consecutivo de una serie ya ordenada por instante (de un solo equipo,
 * medidor y fuente), con su veredicto. Es la regla de `meterSeriesAdvance` par por
 * par; los gráficos que arman un mes con los pares que cierra (CHART-016) la
 * necesitan así, y `meterSeriesAdvance` se calcula desde acá para que las dos
 * cuentas no puedan discrepar. Ver `meterSeriesAdvance` para el detalle de las
 * reglas.
 */
export function meterSeriesSegments(points: readonly MeterSeriesPoint[], maxPerDay: number): MeterSeriesSegment[] {
  const segments: MeterSeriesSegment[] = []
  // `false` justo después de un par objetado: la lectura que lo causó no es base fiable.
  let baselineTrusted = true

  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]!
    const to = points[i]!
    const advance = to.value - from.value
    if (to.acceptedReset) {
      baselineTrusted = true
      segments.push({ from, to, advance, status: "reset" })
      continue
    }
    if (!baselineTrusted) {
      baselineTrusted = true
      segments.push({ from, to, advance, status: "discarded" })
      continue
    }
    if (advance < 0 || advance / elapsedDays(from.occurredAt, to.occurredAt) > maxPerDay) {
      baselineTrusted = false
      segments.push({ from, to, advance, status: "discarded" })
      continue
    }
    segments.push({ from, to, advance, status: "counted" })
  }

  return segments
}

/**
 * Recorrido de una serie de lecturas ya ordenada por instante (de un solo
 * equipo, medidor y fuente): suma de los avances entre lecturas consecutivas.
 *
 * Un par se descarta —no se suma— cuando el detector de anomalías lo objetaría:
 * - la lectura **retrocede** (`kilometraje_regresivo`/`horometro_regresivo`) y no
 *   hay un reset aceptado sobre ella, o
 * - el medidor **avanza más de lo posible** para los días transcurridos
 *   (`salto_medidor_implausible`, con la cota `maxPerDay` de esa regla).
 *
 * El detector deja el caso sobre la lectura *actual* del par, así que esa
 * lectura queda en duda y **no sirve de base** para el par siguiente: sin esto,
 * un error de tipeo que baja la lectura (72.000 en lugar de 720.325) se sumaba de
 * vuelta como un salto "razonable" hasta la lectura buena (+648.000 km). Ese par
 * siguiente también se descarta, y la lectura que lo cierra vuelve a ser base.
 *
 * Un **reset aceptado** (`acceptedReset`) declara que la serie parte de nuevo en
 * esa lectura: el tramo anterior → reset no se suma (el medidor nuevo no dice
 * cuánto recorrió el viejo) pero tampoco cuenta como par descartado, porque no es
 * un error de dato sino un hecho físico. Un caso cerrado como `lectura_corregida`
 * NO es un reset: la lectura siguió siendo un error y se descarta igual.
 *
 * `isExcludedDay` (uso personal del equipo, `lib/fleet/personal-use.ts`): un par
 * que recorre algún día excluido no se suma, ni cuenta como descartado. Las
 * lecturas NO se quitan: si se quitaran, el par que salta el hueco sumaría los
 * km del uso personal. Sin la función, el resultado es el de siempre.
 *
 * Nunca devuelve un valor negativo, y cada par sumado cabe bajo la cota física.
 */
export function meterSeriesAdvance(
  points: readonly MeterSeriesPoint[],
  maxPerDay: number,
  isExcludedDay?: (day: string) => boolean,
): MeterSeriesAdvance {
  let advance = 0
  let counted = 0
  let discardedPairs = 0
  for (const segment of meterSeriesSegments(points, maxPerDay)) {
    if (segment.status === "counted" && isExcludedDay && segmentTouchesExcludedDay(segment, isExcludedDay)) continue
    if (segment.status === "counted") {
      advance += segment.advance
      counted++
    } else if (segment.status === "discarded") {
      discardedPairs++
    }
  }
  return { advance: counted > 0 ? advance : null, discardedPairs }
}

function pointDay(occurredAt: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(occurredAt) ? occurredAt : todayInChile(occurredAt)
}

/**
 * ¿El par recorre algún día excluido? Mira los días calendario de Chile desde el
 * día siguiente a la lectura inicial hasta el de la lectura final, ambos
 * inclusivos (dentro de un mismo día, ese día). El tramo que sale del período
 * desde su último día recorre días de la operación y sí cuenta.
 */
export function segmentTouchesExcludedDay(segment: Pick<MeterSeriesSegment, "from" | "to">, isExcludedDay: (day: string) => boolean): boolean {
  const fromDay = pointDay(segment.from.occurredAt)
  const toDay = pointDay(segment.to.occurredAt)
  if (fromDay === toDay) return isExcludedDay(toDay)
  let cursor = Date.parse(`${fromDay}T00:00:00Z`) + 86_400_000
  const end = Date.parse(`${toDay}T00:00:00Z`)
  for (; cursor <= end; cursor += 86_400_000) {
    if (isExcludedDay(new Date(cursor).toISOString().slice(0, 10))) return true
  }
  return false
}
