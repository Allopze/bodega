/**
 * Piezas compartidas de los indicadores del Panel: la consulta del período (`MantIndicatorQuery`), los baldes de tiempo
 * (días civiles de Chile) y la variación contra el período anterior. No leen la base.
 */
import type { DateRange, IndicatorGranularity } from "@/lib/indicators/period"

export interface MantIndicatorQuery {
  /** El período medido (cortado en hoy): cifras, totales, rankings. */
  from: string
  to: string
  granularity: IndicatorGranularity
  previous: DateRange
  /**
   * Ventana de los gráficos de evolución (`period.chart`): el propio período si abarca tres meses o más; si no,
   * los seis meses que terminan en él, por mes. Las series (`points`) la siguen; los totales y las cifras
   * contra el período anterior, no.
   */
  chart: { from: string; to: string; granularity: IndicatorGranularity }
  /** Faena elegida; `undefined` = todas las visibles. */
  worksiteId?: string
  /** Equipo elegido (`?equipo=`, ya validado contra el alcance); acota las OT, los días fuera de servicio y las pautas. */
  vehicleId?: string
  today?: string
}

/** Último día civil de un balde: el mismo día, o el último del mes. */
export function bucketLastDay(key: string, granularity: IndicatorGranularity): string {
  if (granularity === "day") return key
  const [year = 1970, month = 1] = key.split("-").map(Number)
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

/** Primer día civil de un balde. */
export function bucketFirstDay(key: string, granularity: IndicatorGranularity): string {
  return granularity === "day" ? key : `${key.slice(0, 7)}-01`
}

/**
 * Ventana de un balde recortada al rango pedido y a hoy (no se mide el futuro): `[from, to]`
 * inclusive. Un balde que empieza antes del rango (primer mes parcial) arranca en `rangeFrom`.
 */
export function bucketWindow(
  key: string,
  granularity: IndicatorGranularity,
  range: DateRange,
  today: string,
): DateRange {
  const first = bucketFirstDay(key, granularity)
  const last = bucketLastDay(key, granularity)
  const end = [last, range.to, today].reduce((min, value) => (value < min ? value : min))
  return { from: first > range.from ? first : range.from, to: end }
}

/**
 * Variación porcentual contra el período anterior. `null` sin base de comparación (el anterior
 * fue 0): «subió ∞ %» no es una cifra, y el tile prefiere no mostrar variación.
 */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null
  return ((current - previous) / previous) * 100
}
