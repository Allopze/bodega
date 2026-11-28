/**
 * Límites de calendario que usa el centro operacional.
 *
 * Este módulo es deliberadamente puro: no importa la base de datos ni ningún
 * servicio server-only. El alcance del dashboard también se consume desde
 * Client Components para construir enlaces, por lo que el cálculo de fechas
 * debe poder viajar al navegador sin arrastrar `postgres`.
 */

import { chileDayStartInstant } from "@/lib/utils"

/** Largo de la ventana que compara el dashboard. Calendario, no rolling. */
export type OperationalPeriodSpan = "mes" | "trimestre" | "anio"

/**
 * Límites `[start, end)` de las ventanas. Los cuatro primeros son INSTANTES ISO
 * (el inicio del día civil chileno, 03:00 o 04:00 UTC según el horario) para
 * comparar contra columnas `timestamptz`; los `*Day` son la misma frontera como
 * fecha civil `YYYY-MM-DD`, para columnas `date` o de texto.
 */
export interface OperationalPeriodBounds {
  currentStart: string
  currentEnd: string
  previousStart: string
  previousEnd: string
  currentStartDay: string
  currentEndDay: string
  previousStartDay: string
  previousEndDay: string
}

const CHILE_MONTH_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "2-digit",
})

/**
 * Primer día del mes como fecha civil. `Date.UTC` normaliza el desborde de
 * `month`, así que trimestre y año salen sin aritmética propia.
 */
function plainStartOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
}

/**
 * Ventanas del período en curso y del inmediatamente anterior, en calendario
 * chileno.
 *
 * `plainStartOfMonth` acepta meses fuera de `0..11` porque `Date.UTC` normaliza el
 * desborde, así que trimestre y año se expresan con la misma primitiva sin
 * aritmética de fechas propia: enero menos un mes cae en diciembre del año
 * anterior solo.
 *
 * Las fronteras son el inicio del día civil CHILENO (`chileDayStartInstant`), no
 * la medianoche UTC: con `Date.UTC` el 1 de diciembre empezaba a las 21:00 del
 * 30 de noviembre y lo registrado entre las 21:00 y la medianoche caía en el
 * mes siguiente (PAN-1).
 */
export function getOperationalCalendarBounds(
  now = new Date(),
  period: OperationalPeriodSpan = "mes",
): OperationalPeriodBounds {
  const dateParts = CHILE_MONTH_FORMATTER.formatToParts(now)
  const year = Number(dateParts.find((part) => part.type === "year")?.value)
  const month = Number(dateParts.find((part) => part.type === "month")?.value) - 1

  // Mes de inicio del período que contiene a `month`, y su largo en meses.
  const [startMonth, span] = period === "anio"
    ? [0, 12]
    : period === "trimestre"
      ? [Math.floor(month / 3) * 3, 3]
      : [month, 1]

  const currentStartDay = plainStartOfMonth(year, startMonth)
  const currentEndDay = plainStartOfMonth(year, startMonth + span)
  const previousStartDay = plainStartOfMonth(year, startMonth - span)
  return {
    currentStart: chileDayStartInstant(currentStartDay),
    currentEnd: chileDayStartInstant(currentEndDay),
    previousStart: chileDayStartInstant(previousStartDay),
    previousEnd: chileDayStartInstant(currentStartDay),
    currentStartDay,
    currentEndDay,
    previousStartDay,
    previousEndDay: currentStartDay,
  }
}
